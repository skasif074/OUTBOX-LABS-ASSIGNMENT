"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import type { Email, ReceivedEmail, Sender, SlackStatus, User } from "@/lib/api";
import ComposeModal from "@/components/ComposeModal";
import EmailDetail from "@/components/EmailDetail";
import type { DetailData } from "@/components/EmailDetail";
import EmailRow from "@/components/EmailRow";
import InboxRow from "@/components/InboxRow";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ListStates";
import Sidebar from "@/components/Sidebar";
import type { Tab } from "@/components/Sidebar";
import { ToastProvider, useToast } from "@/components/Toast";

const POLL_MS = 5000;

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : "Could not reach the server.";
}

function belongsToTab(email: Email, tab: Tab): boolean {
  const scheduledStatus = email.status === "SCHEDULED" || email.status === "PROCESSING";
  return tab === "scheduled" ? scheduledStatus : !scheduledStatus;
}

function sortEmails(list: Email[], tab: Tab): Email[] {
  const copy = [...list];
  if (tab === "scheduled") {
    return copy.sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
  }
  const time = (e: Email) => new Date(e.sentAt ?? e.scheduledAt).getTime();
  return copy.sort((a, b) => time(b) - time(a));
}

function toDetail(email: Email, userName: string, userEmail: string): DetailData {
  return {
    subject: email.subject,
    body: email.body,
    fromName: userName,
    fromEmail: userEmail,
    toLabel: `to ${email.toEmail}`,
    time: email.sentAt ?? email.scheduledAt,
    error: email.status === "FAILED" ? email.error : null,
  };
}

function Dashboard() {
  const router = useRouter();
  const { showToast } = useToast();

  const [user, setUser] = useState<User | null>(null);
  const [senders, setSenders] = useState<Sender[]>([]);
  const [scheduled, setScheduled] = useState<Email[] | null>(null);
  const [sent, setSent] = useState<Email[] | null>(null);
  const [inbox, setInbox] = useState<ReceivedEmail[] | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("scheduled");
  const [query, setQuery] = useState("");
  const [searchState, setSearchState] = useState<{ q: string; items: Email[] } | null>(null);
  const [slack, setSlack] = useState<SlackStatus | null>(null);
  const [slackBusy, setSlackBusy] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [detail, setDetail] = useState<DetailData | null>(null);

  const loadLists = useCallback(
    async (silent: boolean) => {
      try {
        const [s, d, r] = await Promise.all([api.scheduled(), api.sent(), api.received()]);
        setScheduled(s);
        setSent(d);
        setInbox(r);
        setError("");
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/");
          return;
        }
        if (!silent) setError(errorMessage(err));
      }
    },
    [router]
  );

  useEffect(() => {
    async function init() {
      try {
        setUser(await api.me());
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/");
        } else {
          setError(errorMessage(err));
        }
        return;
      }
      loadLists(false);
      api.senders().then(setSenders).catch((err) => showToast(errorMessage(err), "error"));
      api.slackStatus().then(setSlack).catch(() => setSlack({ connected: false }));
    }
    init();
  }, [router, loadLists, showToast]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const flag = params.get("slack");
    if (flag) {
      showToast(
        flag === "connected" ? "Slack connected" : "Slack connection failed",
        flag === "connected" ? "success" : "error"
      );
      window.history.replaceState(null, "", "/dashboard");
    }
  }, [showToast]);

  useEffect(() => {
    if (!user) return;
    const id = setInterval(() => loadLists(true), POLL_MS);
    return () => clearInterval(id);
  }, [user, loadLists]);

  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    let cancelled = false;
    const id = setTimeout(() => {
      api
        .search(q)
        .then((items) => {
          if (!cancelled) setSearchState({ q, items });
        })
        .catch((err) => {
          if (!cancelled) {
            setSearchState({ q, items: [] });
            showToast(errorMessage(err), "error");
          }
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [query, showToast]);

  const searchQuery = query.trim();
  const searchActive = searchQuery.length > 0;
  const searching = searchActive && searchState?.q !== searchQuery;
  const results = searchActive && searchState ? searchState.items : null;

  const visible = useMemo(() => {
    const source = results ? results.filter((e) => belongsToTab(e, tab)) : tab === "scheduled" ? scheduled : sent;
    return source ? sortEmails(source, tab) : null;
  }, [results, scheduled, sent, tab]);

  async function handleLogout() {
    try {
      await api.logout();
    } catch (err) {
      showToast(errorMessage(err), "error");
      return;
    }
    router.replace("/");
  }

  async function handleSlackConnect() {
    setSlackBusy(true);
    try {
      const { url } = await api.slackConnectUrl();
      window.location.href = url;
    } catch (err) {
      showToast(errorMessage(err), "error");
      setSlackBusy(false);
    }
  }

  async function handleSlackDisconnect() {
    setSlackBusy(true);
    try {
      await api.slackDisconnect();
      setSlack({ connected: false });
      showToast("Slack disconnected");
    } catch (err) {
      showToast(errorMessage(err), "error");
    } finally {
      setSlackBusy(false);
    }
  }

  function handleCreated() {
    setTab("scheduled");
    loadLists(true);
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white">
        {error ? (
          <ErrorState message={error} onRetry={() => window.location.reload()} />
        ) : (
          <p className="text-xs text-neutral-500">Loading...</p>
        )}
      </div>
    );
  }

  const loading = visible === null && !error;

  return (
    <div className="flex h-screen bg-white text-neutral-900">
      <Sidebar
        user={user}
        tab={tab}
        counts={{ scheduled: scheduled?.length ?? null, sent: sent?.length ?? null, inbox: inbox?.length ?? null }}
        slack={slack}
        slackBusy={slackBusy}
        onTabChange={(t) => {
          setDetail(null);
          setTab(t);
        }}
        onCompose={() => setComposeOpen(true)}
        onLogout={handleLogout}
        onSlackConnect={handleSlackConnect}
        onSlackDisconnect={handleSlackDisconnect}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-3 px-4 py-3">
          <div className="flex flex-1 items-center gap-2 rounded-full bg-[#F4F6F5] px-4 py-2">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6B7280" strokeWidth="2" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M21 21l-4.3-4.3" strokeLinecap="round" />
            </svg>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
              className="w-full bg-transparent text-xs outline-none placeholder:text-neutral-500"
            />
          </div>
          <button
            type="button"
            onClick={() => loadLists(false)}
            aria-label="Refresh"
            className="rounded-md p-2 text-neutral-500 hover:bg-neutral-100"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M21 12a9 9 0 1 1-3-6.7M21 4v5h-5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>

        {detail ? (
          <EmailDetail data={detail} onBack={() => setDetail(null)} />
        ) : null}
        <div className={detail ? "hidden" : "flex-1 overflow-y-auto"}>
          {tab === "inbox" ? (
            inbox === null ? (
              <LoadingRows />
            ) : inbox.length > 0 ? (
              inbox.map((m) => (
                <InboxRow
                  key={m.id}
                  email={m}
                  onClick={() =>
                    setDetail({
                      subject: m.subject,
                      body: m.body,
                      fromName: m.fromName,
                      fromEmail: m.fromEmail,
                      toLabel: "to me",
                      time: m.sentAt,
                    })
                  }
                />
              ))
            ) : (
              <EmptyState title="Inbox is empty" hint="Emails sent to your Google address appear here." />
            )
          ) : error && visible === null ? (
            <ErrorState message={error} onRetry={() => loadLists(false)} />
          ) : loading || (searching && results === null) ? (
            <LoadingRows />
          ) : visible && visible.length > 0 ? (
            visible.map((email) => (
              <EmailRow
                key={email.id}
                email={email}
                mode={tab as "scheduled" | "sent"}
                onClick={() => setDetail(toDetail(email, user.name, user.email))}
              />
            ))
          ) : searchActive ? (
            <EmptyState title="No results" hint="Try a different search term." />
          ) : tab === "scheduled" ? (
            <EmptyState title="No scheduled emails" hint="Click Compose to schedule one." />
          ) : (
            <EmptyState title="No sent emails yet" hint="Emails appear here once they are sent." />
          )}
        </div>
      </main>

      {composeOpen && (
        <ComposeModal
          senders={senders}
          onClose={() => setComposeOpen(false)}
          onCreated={handleCreated}
        />
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <ToastProvider>
      <Dashboard />
    </ToastProvider>
  );
}