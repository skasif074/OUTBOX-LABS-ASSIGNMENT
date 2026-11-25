import jwt from "jsonwebtoken";
import { prisma } from "./db";
import { redis } from "./redis";
import { config } from "./config";

export function buildSlackAuthUrl(userId: string) {
  const state = jwt.sign({ userId, purpose: "slack" }, config.jwtSecret, { expiresIn: "10m" });
  const params = new URLSearchParams({
    client_id: config.slack.clientId,
    scope: "chat:write,chat:write.public,channels:read",
    redirect_uri: config.slack.redirectUri,
    state,
  });
  return `https://slack.com/oauth/v2/authorize?${params}`;
}

export function readSlackState(state: string): string | null {
  try {
    const payload = jwt.verify(state, config.jwtSecret) as { userId: string; purpose: string };
    return payload.purpose === "slack" ? payload.userId : null;
  } catch {
    return null;
  }
}

export async function exchangeSlackCode(code: string) {
  const res = await fetch("https://slack.com/api/oauth.v2.access", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.slack.clientId,
      client_secret: config.slack.clientSecret,
      redirect_uri: config.slack.redirectUri,
    }),
  });
  const data = (await res.json()) as {
    ok: boolean;
    error?: string;
    access_token?: string;
    team?: { name?: string };
    authed_user?: { id: string };
  };
  if (!data.ok || !data.access_token || !data.authed_user) {
    throw new Error(`Slack token exchange failed: ${data.error ?? "unknown"}`);
  }
  return {
    accessToken: data.access_token,
    channelId: data.authed_user.id,
    teamName: data.team?.name ?? null,
  };
}

const DEAD_TOKEN_ERRORS = ["invalid_auth", "token_revoked", "account_inactive", "not_authed"];

export async function notifyRateLimit(params: {
  userId: string;
  senderEmail: string;
  limit: number;
  retryAt: number;
  senderId: string;
}) {
  try {
    const connection = await prisma.slackConnection.findUnique({ where: { userId: params.userId } });
    if (!connection) return;

    const key = `slack-notified:${params.senderId}:${params.retryAt}`;
    const first = await redis.set(key, "1", "EX", 7200, "NX");
    if (first !== "OK") return;

    const text =
      `:warning: Hourly limit reached for sender *${params.senderEmail}* (${params.limit} emails/hour). ` +
      `Remaining emails are rescheduled to ${new Date(params.retryAt).toISOString()}.`;

    const res = await fetch("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${connection.accessToken}`,
      },
      body: JSON.stringify({ channel: connection.channelId, text }),
    });
    const data = (await res.json()) as { ok: boolean; error?: string };

    if (data.ok) {
      console.log(`[slack] notified user ${params.userId} about ${params.senderEmail}`);
      return;
    }
    console.error(`[slack] post failed: ${data.error}`);
    if (data.error && DEAD_TOKEN_ERRORS.includes(data.error)) {
      await prisma.slackConnection.delete({ where: { userId: params.userId } }).catch(() => {});
    }
  } catch (err) {
    console.error("[slack] notify error", err);
  }
}