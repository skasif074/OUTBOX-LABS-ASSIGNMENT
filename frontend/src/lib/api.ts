const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export type EmailStatus = "SCHEDULED" | "PROCESSING" | "SENT" | "FAILED";

export interface User {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
}

export interface Sender {
  id: string;
  fromEmail: string;
  label: string;
}

export interface Email {
  id: string;
  senderId: string;
  toEmail: string;
  subject: string;
  body: string;
  scheduledAt: string;
  sentAt: string | null;
  status: EmailStatus;
  error: string | null;
}

export interface ReceivedEmail {
  id: string;
  subject: string;
  body: string;
  sentAt: string | null;
  fromName: string;
  fromEmail: string;
}

export interface NewEmailInput {
  senderId: string;
  toEmail: string;
  subject: string;
  body: string;
  scheduledAt: string;
}

export interface BulkEmailInput {
  senderId: string;
  subject: string;
  body: string;
  leads: string[];
  startAt: string;
  delaySeconds: number;
  hourlyLimit: number;
}

export interface BulkResult {
  scheduled: number;
  failed: number;
  firstAt: string;
  lastAt: string;
}

export interface SlackStatus {
  connected: boolean;
  teamName?: string | null;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      (data && (data.error || data.message)) || `Request failed (${res.status})`;
    throw new ApiError(res.status, typeof message === "string" ? message : "Request failed");
  }
  return data as T;
}

function toList<T>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === "object") {
    const values = Object.values(data as Record<string, unknown>);
    const found = values.find(Array.isArray);
    if (found) return found as T[];
  }
  return [];
}

export const api = {
  googleLoginUrl: `${API_URL}/auth/google`,
  me: () => request<User>("/auth/me"),
  logout: () => request<{ ok: boolean }>("/auth/logout", { method: "POST" }),
  senders: async () => toList<Sender>(await request<unknown>("/api/senders")),
  scheduled: async () => toList<Email>(await request<unknown>("/api/emails/scheduled")),
  sent: async () => toList<Email>(await request<unknown>("/api/emails/sent")),
  received: async () => toList<ReceivedEmail>(await request<unknown>("/api/emails/received")),
  search: async (q: string) =>
    toList<Email>(await request<unknown>(`/api/emails/search?q=${encodeURIComponent(q)}`)),
  createEmail: (input: NewEmailInput) =>
    request<Email>("/api/emails", { method: "POST", body: JSON.stringify(input) }),
  createBulk: (input: BulkEmailInput) =>
    request<BulkResult>("/api/emails/bulk", { method: "POST", body: JSON.stringify(input) }),
  slackStatus: () => request<SlackStatus>("/api/slack/status"),
  slackConnectUrl: () => request<{ url: string }>("/api/slack/connect"),
  slackDisconnect: () => request<{ ok: boolean }>("/api/slack", { method: "DELETE" }),
};