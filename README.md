# ReachInbox Email Job Scheduler

A full-stack email scheduling service with a dashboard. Emails are scheduled for a future time, sent through Ethereal (fake SMTP) from multiple sender accounts, rate limited per sender, searchable through Elasticsearch, and monitored live. A Slack alert is sent when a sender hits its hourly limit.

- **Backend:** TypeScript, Express, BullMQ + Redis, MySQL (Prisma), Nodemailer, Elasticsearch
- **Frontend:** Next.js (App Router), Tailwind CSS, TypeScript
- **Auth:** Google OAuth login (httpOnly session cookie)
- **Integrations:** Slack OAuth ("Connect Slack"), Ethereal SMTP, Bull Board

> No cron is used anywhere. Every scheduled email is a BullMQ delayed job.

---

## Table of contents

1. [Features mapped to the requirements](#1-features-mapped-to-the-requirements)
2. [Architecture](#2-architecture)
3. [Project structure](#3-project-structure)
4. [Prerequisites](#4-prerequisites)
5. [Step-by-step setup](#5-step-by-step-setup)
6. [Environment variables](#6-environment-variables)
7. [Using the app](#7-using-the-app)
8. [Testing the important behaviours](#8-testing-the-important-behaviours)
9. [API reference](#9-api-reference)
10. [SMTP and free-tier hosting limitations](#10-smtp-and-free-tier-hosting-limitations)
11. [Troubleshooting](#11-troubleshooting)
12. [Assumptions and trade-offs](#12-assumptions-and-trade-offs)

---

## 1. Features mapped to the requirements

| Requirement | How it is met |
|---|---|
| Delayed sending, no cron | BullMQ delayed jobs (`delay = scheduledAt - now`), one job per email |
| Survives restarts, no duplicates | Redis AOF persistence, MySQL as source of truth, job id = email id, atomic claim, reconcile on worker start |
| Idempotency | Layer 1: `jobId = emailId`. Layer 2: atomic `SCHEDULED -> PROCESSING` claim in MySQL |
| Configurable concurrency | `WORKER_CONCURRENCY` |
| Minimum delay between sends | `MIN_DELAY_BETWEEN_EMAILS_MS` (default 2000 ms) using the BullMQ worker limiter (stored in Redis) |
| Hourly limit per sender, in Redis | `MAX_EMAILS_PER_HOUR_PER_SENDER`, atomic Lua counter per sender per hour window |
| Over-limit jobs are not dropped | The job is moved to the next hour window (`moveToDelayed`), it is not failed or retried |
| Slack OAuth + live alert | Real OAuth flow, bot token stored per user, DM when a limit is hit, silent skip when not connected |
| Connect Slack later without redeploy | The token is read from MySQL at alert time, so connecting later just works |
| 1000+ emails at once | Delayed jobs live in Redis, the worker pulls them under concurrency and limiter control (see section 2.7) |
| Elasticsearch | Every email is indexed on create and on each status change, `GET /api/emails/search` |
| Live queue dashboard | Bull Board at `/admin/queues` |
| Google login, user header | Google OAuth, header shows name, email, avatar, Logout |
| Dashboard tabs, compose, states | Scheduled and Sent tabs, Compose modal, loading and empty states, error toasts |

---

## 2. Architecture

```
 Browser (Next.js :3000)
        |  fetch, credentials: include (session cookie)
        v
 API (Express :4000) ------------------------------+
   - Google OAuth, Slack OAuth                     |
   - POST /api/emails -> MySQL row + delayed job   |
   - Bull Board (/admin/queues)                    |
        |                                          |
        v                                          v
 MySQL (source of truth)   <---->   Redis (BullMQ queue, rate-limit counters, Slack alert dedupe)
        ^                                          ^
        |                                          |
 Worker (separate process) -------------------------+
   - picks due jobs, enforces limits, sends via Ethereal SMTP
   - updates MySQL, indexes into Elasticsearch, notifies Slack
```

The API and the worker are **separate processes on purpose**. You can stop and restart either one without touching the other, which is what the restart demo shows.

### 2.1 Scheduling

1. `POST /api/emails` validates the body (zod), saves an `Email` row with status `SCHEDULED`, and calls `scheduleEmail(emailId, scheduledAt)`.
2. `scheduleEmail` adds a BullMQ delayed job to the `email-queue` with `delay = max(0, scheduledAt - now)` and `jobId = emailId`.
3. The job data holds only the `emailId`. All real data stays in MySQL, so there is one source of truth and nothing to drift.
4. When the delay expires BullMQ moves the job to the wait list and a worker picks it up.

### 2.2 Persistence across restarts

- Redis runs with `appendonly yes` and a Docker volume, so the delayed set survives a Redis restart.
- MySQL holds every email and its status.
- On **worker start**, `reconcile()` runs:
  - rows stuck in `PROCESSING` for longer than `STALE_PROCESSING_MS` (default 5 minutes) go back to `SCHEDULED`
  - every `SCHEDULED` email is guaranteed to have a live job (a lingering completed or failed job with the same id is removed and re-added)
- If the worker is down when an email becomes due, the job simply waits in Redis and is sent as soon as a worker starts. Nothing restarts from scratch.

### 2.3 Idempotency (no duplicate sends)

1. **Job id = email id.** Adding the same email twice does nothing.
2. **Status check.** The worker skips anything that is not `SCHEDULED`.
3. **Atomic claim.** `UPDATE ... WHERE id = ? AND status = 'SCHEDULED'` sets `PROCESSING`. Only the worker whose update affects one row continues. A worker that loses the claim releases its rate-limit slot and skips.
4. On failure the status returns to `SCHEDULED` for a retry (3 attempts, exponential backoff) and only becomes `FAILED` on the final attempt.

Known narrow window: if the worker crashes after the SMTP server accepted the message but before MySQL is updated, reconcile will send that email once more. This favours recovery over a possible silent loss. See section 12.

### 2.4 Rate limiting (per sender, in Redis)

- Key: `ratelimit:{senderId}:{hourWindowStart}`, expires after 2 hours.
- A Lua script increments the counter and, if the new value is above the maximum, decrements it again and refuses. Check and increment are one atomic step, so it is safe with many workers.
- `tryConsume(senderId)` returns `{ allowed, key, retryAt }` where `retryAt` is the start of the next hour window (windows are UTC hours).
- When a send is **not allowed** the worker calls `job.moveToDelayed(retryAt)` and throws BullMQ's `DelayedError`. The job is not failed, not counted as a retry, and not dropped. It wakes up at the next window and goes through the same check again.
- Jobs pushed to the same window keep their relative order because the minimum-delay limiter hands them out one by one, oldest first, as far as BullMQ's ordering allows. Order is preserved as much as possible, not guaranteed.
- If the claim step is lost after a slot was taken, the slot is given back with `release(key)`.

### 2.5 Concurrency and minimum delay

- `WORKER_CONCURRENCY` sets how many jobs one worker processes in parallel.
- `MIN_DELAY_BETWEEN_EMAILS_MS` is implemented with the BullMQ worker limiter `{ max: 1, duration: MIN_DELAY_BETWEEN_EMAILS_MS }`. The limiter state lives in Redis, so it applies across every worker process, not per process.
- **Chosen default: 2000 ms.** It is slow enough to look like human sending and avoids hammering the SMTP server, and fast enough to keep a demo moving. It caps the whole queue at about 1,800 sends per hour. Change it in `.env`.

### 2.6 Slack alerts

- "Connect Slack" runs a real OAuth v2 flow. Slack does not accept `http://localhost` redirect URLs, so the redirect goes through an ngrok HTTPS URL.
- The OAuth `state` is a signed 10-minute JWT carrying the user id. This is needed because the callback arrives on the ngrok domain, where the localhost session cookie is not sent.
- The bot token, the target channel (a DM to the connecting user) and the workspace name are stored per user in `SlackConnection`.
- When a limit is hit, `notifyRateLimit` looks up the sender's owner:
  - no Slack connection: silently returns
  - connection exists: sends `chat.postMessage`, deduplicated with `SET NX` per sender per hour window (one alert per window, not one per email)
  - dead token: the connection is removed
- Because the token is read from the database at alert time, connecting Slack later works immediately with no restart or redeploy.

### 2.7 Behaviour with 1000+ emails scheduled at once

- Scheduling is cheap: one MySQL insert and one Redis delayed job per email. Delayed jobs sit in a Redis sorted set, not in memory.
- When they become due, the worker does not burst. Concurrency, the global minimum delay and the per-sender hourly limit shape the flow. Nothing is dropped.
- Throughput is bounded by `1 email / MIN_DELAY` for the whole queue, and by `MAX_EMAILS_PER_HOUR_PER_SENDER` per sender. With the defaults (2 s, 100 per hour, 3 senders per user) a user can send at most 300 emails per hour. A batch larger than that is spread across later hour windows automatically.
- BullMQ applies the limiter when a job is picked up, before our processing function runs. A job that is bounced to the next hour therefore still uses one limiter slot each time it is evaluated. A very large over-limit backlog on one sender will spend time bouncing between windows. This is a known trade-off (section 12).

### 2.8 Search

Every email is indexed in Elasticsearch (`emails` index) when created and again on every status change. Search uses `multi_match` with fuzziness, filtered by user. If Elasticsearch is down, indexing errors are logged and swallowed, so **a search outage never blocks sending**. Run the backfill script to re-index everything.

---

## 3. Project structure

```
OutboxLabs/
  docker-compose.yml          MySQL, Redis, Elasticsearch
  backend/
    prisma/schema.prisma      User, Sender, Email, SlackConnection
    src/
      config.ts               env loading and typed config
      db.ts, redis.ts         Prisma and ioredis clients
      queue.ts                BullMQ queue, scheduleEmail
      rateLimiter.ts          Redis Lua hourly limiter
      worker.ts               worker: limits, claim, send, retry
      reconcile.ts            startup recovery
      search.ts               Elasticsearch index, search, backfill
      ethereal.ts             creates Ethereal sender accounts
      slack.ts                Slack OAuth + rate-limit alert
      server.ts               Express app, Bull Board
      middleware/auth.ts      session cookie check
      routes/                 auth.ts, emails.ts, slack.ts
      scripts/                backfillSearch.ts, createSenders.ts, testSchedule.ts
  frontend/
    src/
      app/page.tsx            login page
      app/dashboard/page.tsx  dashboard
      components/             Sidebar, ComposeModal, EmailRow, StatusPill, ListStates, Toast
      lib/                    api.ts (typed client), format.ts
```

---

## 4. Prerequisites

Install these first:

| Tool | Version | Why |
|---|---|---|
| Node.js | 20.9 or newer (22 LTS recommended) | backend and frontend |
| npm | comes with Node | package manager |
| Docker Desktop | recent | runs MySQL, Redis and Elasticsearch |
| Git | any | clone the repo |
| ngrok account + CLI | free plan is enough | HTTPS redirect URL for Slack OAuth |
| Google account | any | create a Google OAuth client and log in |
| Slack workspace | one you can add apps to | create the Slack app |

Free ports needed: 3000 (frontend), 4000 (API), 3307 (MySQL), 6379 (Redis), 9200 (Elasticsearch). MySQL is mapped to **3307** on the host so it does not clash with a local MySQL on 3306. Elasticsearch needs roughly 1 to 2 GB of free RAM for Docker.

---

## 5. Step-by-step setup

### Step 1. Get the code

```
git clone https://github.com/skasif074/OUTBOX-LABS-ASSIGNMENT
cd OutboxLabs
```

### Step 2. Start the infrastructure

Make sure Docker Desktop is running, then from the repo root:

```
docker compose up -d
docker compose ps
```

All three containers (MySQL 8.0, Redis 7, Elasticsearch 8.13.4) should be `running`. Elasticsearch takes up to a minute to be ready. Check it:

```
curl http://localhost:9200
```

You should get JSON with `"number" : "8.13.4"`. (Security is turned off and it runs as a single node. This is for development only.)

Credentials used by the compose file: MySQL user `root`, password `rootpass`, database `reachinbox`.

### Step 3. Create a Google OAuth client

1. Open https://console.cloud.google.com/ and create a project (or choose an existing one).
2. Go to **APIs & Services -> OAuth consent screen**. Choose **External**, fill the app name and your email.
3. While the app is in **Testing** mode, only accounts listed under **Test users** can log in. **Add the Google account you will log in with** (and any reviewer accounts).
4. Go to **APIs & Services -> Credentials -> Create credentials -> OAuth client ID -> Web application**.
5. Under **Authorized redirect URIs** add exactly:
   ```
   http://localhost:4000/auth/google/callback
   ```
6. Copy the **Client ID** and **Client secret** for the `.env` file.

### Step 4. Create the Slack app (needed for the Slack alert feature)

1. Open https://api.slack.com/apps and choose **Create New App -> From scratch**. Name it (for example `ReachInbox Alerts`) and pick your workspace.
2. Open **OAuth & Permissions**:
   - Under **Scopes -> Bot Token Scopes** add: `chat:write`, `chat:write.public`, `channels:read`.
   - Under **Redirect URLs** add (after step 5): `https://<your-ngrok-domain>/slack/callback`
3. Open **Basic Information -> App Credentials** and copy the **Client ID** and **Client Secret**.

### Step 5. Start ngrok (only for Slack)

Slack rejects `http://localhost` redirect URLs, so the OAuth redirect goes through ngrok.

```
ngrok config add-authtoken <your-ngrok-token>
ngrok http 4000
```

Copy the `https://....ngrok-free.dev` (or `.app`) URL. Free ngrok accounts can claim one fixed domain in the ngrok dashboard, which is worth doing so the URL does not change each time (see the ngrok docs for the flag to use your fixed domain). Put that URL into the Slack app redirect list from step 4, and into `SLACK_REDIRECT_URI` below. Keep this terminal open while you use Slack. ngrok may show a "Visit Site" warning page the first time, click through it.

Everything except Slack works without ngrok.

### Step 6. Configure the backend

```
cd backend
npm install
```

Create `backend/.env` with the following (replace the values in angle brackets):

```
DATABASE_URL=mysql://root:rootpass@localhost:3307/reachinbox
PORT=4000
REDIS_URL=redis://localhost:6379
ELASTICSEARCH_URL=http://localhost:9200

WORKER_CONCURRENCY=5
MIN_DELAY_BETWEEN_EMAILS_MS=2000
MAX_EMAILS_PER_HOUR_PER_SENDER=100
STALE_PROCESSING_MS=300000

JWT_SECRET=<a-long-random-string>
FRONTEND_URL=http://localhost:3000

GOOGLE_CLIENT_ID=<from step 3>
GOOGLE_CLIENT_SECRET=<from step 3>
GOOGLE_REDIRECT_URI=http://localhost:4000/auth/google/callback

SLACK_CLIENT_ID=<from step 4>
SLACK_CLIENT_SECRET=<from step 4>
SLACK_REDIRECT_URI=https://<your-ngrok-domain>/slack/callback
```

Generate a good `JWT_SECRET` with:

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Each key must appear **once**. If a key is duplicated the last value silently wins.

### Step 7. Create the database tables

Still in `backend/`:

```
npx prisma migrate deploy
npx prisma generate
```

### Step 8. Run the backend (two terminals, both in `backend/`)

Terminal A, the API:

```
npm run dev
```

Terminal B, the worker:

```
npm run worker
```

You should see the API listening on port 4000 and the worker print `Reconcile done: recovered=0, requeued=0`.

Both commands use `tsx watch`, which reloads on code changes but **does not reload `.env`**. After editing `.env`, stop (Ctrl+C) and start the process again.

Check the API: open http://localhost:4000/health. Check the queue dashboard: http://localhost:4000/admin/queues.

### Step 9. Run the frontend

In a third terminal:

```
cd frontend
npm install
npm run dev
```

Open http://localhost:3000. The frontend talks to `http://localhost:4000` by default. To change that, create `frontend/.env.local`:

```
NEXT_PUBLIC_API_URL=http://localhost:4000
```

Always use `localhost` (not `127.0.0.1`) in the browser, so the session cookie is shared consistently.

### Step 10. First login

1. Click **Login with Google** and sign in with a test user from step 3.
2. On the first login the backend automatically creates **3 Ethereal sender accounts** for you.
3. You land on the dashboard. The header area shows your name, email, avatar and a Logout option.
4. Click **Connect Slack** (bottom of the sidebar), approve in Slack, and you return to the dashboard with a "Slack connected" toast.

### Step 11 (optional). Rebuild the search index

If you ever clear Elasticsearch, re-index from MySQL:

```
npx tsx src/scripts/backfillSearch.ts
```

### Stopping and resetting

```
docker compose stop        # stop containers, keep data
docker compose down        # remove containers, keep volumes
docker compose down -v     # remove containers AND all data (full reset)
```

---

## 6. Environment variables

All in `backend/.env`.

| Key | Default / example | Meaning |
|---|---|---|
| `DATABASE_URL` | `mysql://root:rootpass@localhost:3307/reachinbox` | MySQL connection |
| `PORT` | `4000` | API port |
| `REDIS_URL` | `redis://localhost:6379` | BullMQ, rate limiter, alert dedupe |
| `ELASTICSEARCH_URL` | `http://localhost:9200` | search |
| `WORKER_CONCURRENCY` | `5` | jobs processed in parallel per worker |
| `MIN_DELAY_BETWEEN_EMAILS_MS` | `2000` | global minimum gap between sends (Redis-backed) |
| `MAX_EMAILS_PER_HOUR_PER_SENDER` | `100` | hourly cap per sender |
| `STALE_PROCESSING_MS` | `300000` | age after which a `PROCESSING` row is considered stuck |
| `JWT_SECRET` | random string | signs the session cookie and Slack OAuth state |
| `FRONTEND_URL` | `http://localhost:3000` | CORS origin and post-login redirect |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | from Google Cloud | login |
| `GOOGLE_REDIRECT_URI` | `http://localhost:4000/auth/google/callback` | must match Google exactly |
| `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET` | from Slack app | Slack OAuth |
| `SLACK_REDIRECT_URI` | `https://<ngrok-domain>/slack/callback` | must match the Slack app exactly |

Never commit `.env`. It is listed in `.gitignore`.

---

## 7. Using the app

- **Compose:** opens a modal with From (one of your 3 Ethereal senders), To, Subject and a message. Click **Send** to send immediately, or the clock icon to pick a date and time (or a quick option like "Tomorrow, 10:00 AM") and then **Schedule**.
- **Scheduled tab:** emails that are `SCHEDULED` or being sent. Each row shows a time pill with the scheduled time.
- **Sent tab:** emails that are `SENT` or `FAILED`, with the sent time or a Failed pill.
- **Live updates:** the lists refresh every 5 seconds and the sidebar counts follow, so a scheduled email moves to Sent by itself.
- **Search:** the search box queries Elasticsearch (debounced) and filters within the current tab.
- **Slack:** Connect or Disconnect at the bottom of the sidebar.
- **Where did the email go?** Ethereal does not deliver to real inboxes. When an email is sent, the **worker terminal prints a preview URL** (`https://ethereal.email/message/...`). Open it to see the message exactly as it would have arrived. You can also log in at https://ethereal.email/ with the sender's credentials.

---

## 8. Testing the important behaviours

### 8.1 Restart persistence

1. Schedule an email for 2 to 3 minutes from now.
2. Stop both the API and the worker (Ctrl+C in both terminals).
3. Wait until after the scheduled time.
4. Start the API and the worker again.
5. The worker runs reconcile and sends the email, once. The dashboard shows it in Sent. Starting the services in the other order, or restarting only one of them, behaves the same.

To also test Redis persistence, run `docker compose restart redis` while an email is still scheduled for later. It still sends on time.

### 8.2 Hourly limit, reschedule and Slack alert

1. Set `MAX_EMAILS_PER_HOUR_PER_SENDER=2` in `.env` and restart the worker.
2. Connect Slack.
3. Schedule 5 emails from the same sender for "now".
4. Expected: 2 are sent. The other 3 print `[rate-limit] ... moved to <next hour>` in the worker, appear as delayed jobs in Bull Board, and stay in Scheduled. You receive **one** Slack DM for that sender and hour. At the next hour window they are sent about 2 seconds apart.
5. Set the value back to `100` and restart the worker.

### 8.3 Idempotency

Scheduling or re-queuing the same email never produces a second job (same job id), and a second worker cannot claim an email that is already `PROCESSING` or `SENT`.

### 8.4 Many emails

Schedule a large batch (for example by scripting `POST /api/emails` calls from the browser console while logged in) and watch Bull Board at `/admin/queues`. Sends are paced by the minimum delay and per-sender limit, nothing fails, and the dashboard stays responsive.

---

## 9. API reference

Base URL `http://localhost:4000`. All `/api/*` routes need the session cookie (log in through the browser first).

| Method | Path | Description |
|---|---|---|
| GET | `/auth/google` | start Google login |
| GET | `/auth/google/callback` | Google redirect target, sets the session, redirects to `/dashboard` |
| GET | `/auth/me` | current user `{ id, name, email, avatar }` |
| POST | `/auth/logout` | clear the session |
| GET | `/api/senders` | your sender accounts |
| POST | `/api/emails` | create and schedule an email: `senderId`, `toEmail`, `subject`, `body`, `scheduledAt` (ISO string) |
| GET | `/api/emails/scheduled` | emails that are `SCHEDULED` or `PROCESSING` |
| GET | `/api/emails/sent` | emails that are `SENT` or `FAILED` |
| GET | `/api/emails/search?q=` | Elasticsearch search |
| GET | `/api/slack/connect` | returns `{ url }` to start Slack OAuth |
| GET | `/api/slack/status` | `{ connected, teamName }` |
| DELETE | `/api/slack` | disconnect Slack |
| GET | `/slack/callback` | Slack redirect target, then redirects to `/dashboard?slack=connected\|error` |
| GET | `/health` | health check |
| GET | `/admin/queues` | Bull Board |

Because the API needs the session cookie, plain `curl` returns "Not authenticated". Test from the browser console on a `localhost:4000/admin/queues` tab using `fetch(url, { credentials: "include" })`.

---

## 10. SMTP and free-tier hosting limitations

This project is designed to run **locally**. Read this section before deploying it to a free host.

### 10.1 Ethereal is a sandbox

- Ethereal accepts mail over SMTP but **never delivers it** to the recipient. Messages can only be viewed through the preview URL or the Ethereal web inbox. A "sent" status here means the Ethereal SMTP server accepted the message.
- Ethereal accounts are disposable test accounts. If one stops working, create fresh senders (see `src/scripts/createSenders.ts`).
- To send real email you need a real SMTP provider or an email API and different sender credentials in the `Sender` table.

### 10.2 Many free hosts block outbound SMTP

Cloud providers block SMTP to fight spam. The sender accounts here connect to `smtp.ethereal.email` on a standard SMTP port (587 or 465), which is exactly what several free tiers block. The symptom is **connection timeouts**, not authentication errors: `[fail]` lines in the worker log, emails ending up as `FAILED` after 3 attempts, while everything works on your laptop.

As of late 2026:

| Platform | Status |
|---|---|
| **Render** (free web services) | Outbound traffic to ports 25, 465 and 587 has been blocked since September 2025. Paid instances can use 465 and 587, port 25 stays blocked for everyone. |
| **Railway** | SMTP is disabled on Free, Trial and Hobby plans and only available on Pro and above. Free plans must use email services with an HTTPS API. |
| **DigitalOcean, Vultr, Oracle Cloud, Heroku, AWS EC2** | Port 25 is blocked by default or for new accounts. Some also restrict 465 and 587 (DigitalOcean is widely reported to). Check the provider docs. |

Provider policies change. Always verify against the provider's current documentation, and test from the deployed server with `nc -zv smtp.ethereal.email 587`.

Ways around it:

1. **Run locally** (what the demo does). Your home network does not block SMTP.
2. **Use a paid tier or a VPS** that allows outbound 465 or 587.
3. **Use an HTTPS email API** (Resend, SendGrid, Mailgun, Postmark and similar). They send over port 443, which is never blocked. This needs a change in `worker.ts` to replace the Nodemailer transport with the provider's API client. It is not implemented here.

### 10.3 Other free-tier limits that affect this design

| Component | Why a free tier is a poor fit |
|---|---|
| **Always-on worker** | The worker must run continuously to pick up delayed jobs. Render free web services spin down after 15 minutes without inbound traffic, and background workers do not have a free instance type on Render. A sleeping worker means emails are late (they send when it wakes, never lost). |
| **Redis (BullMQ)** | BullMQ talks to Redis constantly even when idle. Pay-per-command free tiers run out quickly. Upstash's free plan, for example, allows 500K commands per month, and its own BullMQ guide recommends a fixed plan for BullMQ workloads. Use a Redis you host yourself (a container or VPS) with persistence (AOF) enabled. |
| **Elasticsearch** | Needs memory (1 to 2 GB) and there is no free always-on managed option. Search is optional by design (outages never block sending), so you can run without it. |
| **MySQL** | Free MySQL hosts have small connection and storage limits. Fine for a demo. |
| **Ephemeral disks** | Free containers lose local files on redeploy. All state here is in MySQL and Redis, but those need real persistent storage. |
| **Slack OAuth** | Needs a public HTTPS redirect URL. Locally that is ngrok. In production it is your real domain. |

### 10.4 Recommended deployment if you do host it

One small VPS (any provider that allows outbound 587 or that you use with an HTTPS email API) running `docker compose` for MySQL, Redis (AOF on) and optionally Elasticsearch, plus the API, the worker and the frontend as separate processes under a process manager. Keep the API and the worker as separate services.

Sources for the platform notes above: Render changelog "Free web services will no longer allow outbound traffic to SMTP ports", Railway docs "Outbound Networking", Render docs "Deploy for Free", Upstash docs "BullMQ with Upstash Redis" and "Billing".

---

## 11. Troubleshooting

| Symptom | Fix |
|---|---|
| `port is already allocated` on 3306 | MySQL is mapped to 3307 on purpose. Do not change `DATABASE_URL` back to 3306. |
| Elasticsearch client rejected by server | The client must be v8 to match server 8.13.4: `npm install @elastic/elasticsearch@8`. |
| Prisma errors after `npm install` | The project pins Prisma v6 (`prisma@6`, `@prisma/client@6`). Run `npx prisma generate` again. |
| Changed `.env` but nothing changed | `tsx watch` does not reload `.env`. Stop and restart the API/worker. |
| Google "Access blocked" or `redirect_uri_mismatch` | Add your account as a **Test user**, and make sure the redirect URI is exactly `http://localhost:4000/auth/google/callback`. |
| Slack `redirect_uri` error | `SLACK_REDIRECT_URI` must equal the URL in the Slack app **and** your current ngrok URL. Restart the API after editing. |
| Slack connect page stuck on ngrok warning | Click "Visit Site" once. |
| Dashboard keeps going back to login | Use `http://localhost:3000` (not `127.0.0.1`), and check the API is running and `FRONTEND_URL` is `http://localhost:3000`. |
| `Not authenticated` from curl | Expected, the API needs the session cookie. Use the browser console with `credentials: "include"`. |
| Emails stay in Scheduled | Check the worker terminal is running and not showing `[rate-limit]`. Check Bull Board for delayed or failed jobs. |
| Emails `FAILED` with timeout errors | The host blocks outbound SMTP (section 10), or the Ethereal account is no longer valid. |
| Nothing in search | Elasticsearch not ready yet, or empty. Run the backfill script. |
| Slack alert not arriving | Slack must be connected, only one alert is sent per sender per hour window, and the limit must actually have been hit. |

---

## 12. Assumptions and trade-offs

- **Minimum delay is global: 2 s.** It limits the whole queue, not each sender. It is simple and safe, but it lowers peak throughput to about 1,800 emails per hour. Per-sender delay would need per-sender queues or BullMQ groups.
- **Hourly windows are UTC clock hours.** In IST the windows start at :30 past the hour.
- **Over-limit jobs are bounced, not pre-spread.** A job rejected by the limiter moves to the next window and is evaluated again there, each evaluation costs one limiter slot. A big backlog for one sender works correctly but wastes some capacity. A possible improvement is to spread rejected jobs across several future windows in one step.
- **Order is preserved as much as possible, not strictly.** Retries, concurrency above 1 and window boundaries can reorder emails slightly.
- **Possible duplicate in one crash window.** A crash after SMTP accepted the message but before the database update leads to one more send after recovery. Preventing it fully would need an outbox or a provider-side idempotency key, which Ethereal does not offer.
- **MySQL is the source of truth, Redis is the scheduler.** If Redis data is lost, reconcile rebuilds every job from MySQL on worker start.
- **Elasticsearch is best effort.** Indexing failures are logged, never block sending. Run the backfill script to repair the index.
- **Slack alerts go to the connecting user as a DM**, once per sender per hour window.
- **Email and password login is not supported.** The login page shows those fields to match the design, but only Google login is implemented, as required.
- **Compose uses a plain textarea.** The text is stored as HTML paragraphs. There is no rich-text toolbar, attachment support, per-email delay or per-email hourly limit (those are global settings in `.env`).
- **The queue dashboard (`/admin/queues`) is not password protected.** It is left open on purpose so it can be shown live. Put it behind authentication or a reverse proxy before exposing the API publicly.
- **Development-grade infrastructure.** Elasticsearch runs with security disabled and the MySQL root password is in the compose file. Change both for anything beyond local use.
