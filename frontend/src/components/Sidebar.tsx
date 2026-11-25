"use client";

import { useState } from "react";
import type { SlackStatus, User } from "@/lib/api";

export type Tab = "scheduled" | "sent" | "inbox";

interface SidebarProps {
  user: User;
  tab: Tab;
  counts: { scheduled: number | null; sent: number | null; inbox: number | null };
  slack: SlackStatus | null;
  slackBusy: boolean;
  onTabChange: (tab: Tab) => void;
  onCompose: () => void;
  onLogout: () => void;
  onSlackConnect: () => void;
  onSlackDisconnect: () => void;
}

function Avatar({ user }: { user: User }) {
  if (user.avatar) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={user.avatar}
        alt={user.name}
        referrerPolicy="no-referrer"
        className="h-7 w-7 rounded-full object-cover"
      />
    );
  }
  return (
    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#00A844] text-xs font-semibold text-white">
      {user.name.charAt(0).toUpperCase()}
    </div>
  );
}

interface NavItemProps {
  label: string;
  count: number | null;
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
}

function NavItem({ label, count, active, onClick, icon }: NavItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs ${
        active ? "bg-[#E3F4E9] font-semibold text-neutral-900" : "text-neutral-700 hover:bg-neutral-50"
      }`}
    >
      {icon}
      <span className="flex-1 text-left">{label}</span>
      {count !== null && <span className="text-[11px] text-neutral-500">{count}</span>}
    </button>
  );
}

const clockIcon = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" strokeLinecap="round" />
  </svg>
);

const sendIcon = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" strokeLinejoin="round" />
  </svg>
);

const inboxIcon = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M22 12h-6l-2 3h-4l-2-3H2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M5.5 5h13l3.5 7v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z" strokeLinejoin="round" />
  </svg>
);

export default function Sidebar({
  user,
  tab,
  counts,
  slack,
  slackBusy,
  onTabChange,
  onCompose,
  onLogout,
  onSlackConnect,
  onSlackDisconnect,
}: SidebarProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <aside className="flex w-[200px] shrink-0 flex-col border-r border-neutral-100 bg-white px-3 py-4">
      <div className="mb-4 px-1 text-2xl font-black tracking-widest text-neutral-900">ONB</div>

      <div className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          className="flex w-full items-center gap-2 rounded-md bg-[#F4F6F5] px-2 py-2 text-left"
        >
          <Avatar user={user} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-neutral-900">{user.name}</span>
            <span className="block truncate text-[10px] text-neutral-500">{user.email}</span>
          </span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#9CA3AF" strokeWidth="2.5" aria-hidden="true">
            <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {menuOpen && (
          <div className="absolute left-0 right-0 top-full z-10 mt-1 rounded-md border border-neutral-200 bg-white py-1 shadow-md">
            <button
              type="button"
              onClick={onLogout}
              className="w-full px-3 py-2 text-left text-xs text-neutral-800 hover:bg-neutral-50"
            >
              Logout
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onCompose}
        className="mt-3 w-full rounded-full border border-[#00A844] py-2 text-xs font-medium text-[#00A844] transition hover:bg-[#E3F4E9]"
      >
        Compose
      </button>

      <p className="mb-1 mt-5 px-2 text-[10px] uppercase tracking-wide text-neutral-400">Core</p>
      <nav className="space-y-1">
        <NavItem
          label="Scheduled"
          count={counts.scheduled}
          active={tab === "scheduled"}
          onClick={() => onTabChange("scheduled")}
          icon={clockIcon}
        />
        <NavItem
          label="Sent"
          count={counts.sent}
          active={tab === "sent"}
          onClick={() => onTabChange("sent")}
          icon={sendIcon}
        />
        <NavItem
          label="Inbox"
          count={counts.inbox}
          active={tab === "inbox"}
          onClick={() => onTabChange("inbox")}
          icon={inboxIcon}
        />
      </nav>

      <div className="mt-auto border-t border-neutral-100 pt-3">
        {slack?.connected ? (
          <div className="rounded-md bg-[#F4F6F5] p-2">
            <p className="text-[11px] font-medium text-neutral-800">
              Slack connected{slack.teamName ? `: ${slack.teamName}` : ""}
            </p>
            <button
              type="button"
              disabled={slackBusy}
              onClick={onSlackDisconnect}
              className="mt-1 text-[11px] text-red-600 hover:underline disabled:opacity-50"
            >
              Disconnect
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={slackBusy || slack === null}
            onClick={onSlackConnect}
            className="w-full rounded-md border border-neutral-300 py-2 text-xs font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50"
          >
            {slackBusy ? "Redirecting..." : "Connect Slack"}
          </button>
        )}
      </div>
    </aside>
  );
}