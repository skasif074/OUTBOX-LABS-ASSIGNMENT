"use client";

import { useState, type ChangeEvent } from "react";
import { api, ApiError } from "@/lib/api";
import type { Email, Sender } from "@/lib/api";
import { formatFullDate, toDateTimeLocalValue } from "@/lib/format";
import { useToast } from "./Toast";

interface ComposeModalProps {
  senders: Sender[];
  onClose: () => void;
  onCreated: (email: Email) => void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function tomorrowAt(hour: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(hour, 0, 0, 0);
  return d;
}

function textToHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .split("\n")
    .map((line) => (line.trim() ? `<p>${line}</p>` : "<br>"))
    .join("");
}

function extractEmails(text: string): string[] {
  const found = text.match(/[^\s@,;"'<>()]+@[^\s@,;"'<>()]+\.[^\s@,;"'<>()]+/g) ?? [];
  return Array.from(new Set(found.map((e) => e.toLowerCase())));
}

const quickOptions: { label: string; hour: number }[] = [
  { label: "Tomorrow", hour: 9 },
  { label: "Tomorrow, 10:00 AM", hour: 10 },
  { label: "Tomorrow, 11:00 AM", hour: 11 },
  { label: "Tomorrow, 3:00 PM", hour: 15 },
];

export default function ComposeModal({ senders, onClose, onCreated }: ComposeModalProps) {
  const { showToast } = useToast();
  const [senderId, setSenderId] = useState("");
  const [toEmail, setToEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [scheduledAt, setScheduledAt] = useState<Date | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftValue, setDraftValue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [leads, setLeads] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [delaySeconds, setDelaySeconds] = useState("2");
  const [hourlyLimit, setHourlyLimit] = useState("100");

  const activeSender = senderId || senders[0]?.id || "";

  function openPicker() {
    setDraftValue(toDateTimeLocalValue(scheduledAt ?? new Date()));
    setPickerOpen(true);
  }

  function applyDraft() {
    if (draftValue) {
      const d = new Date(draftValue);
      if (!Number.isNaN(d.getTime())) setScheduledAt(d);
    }
    setPickerOpen(false);
  }

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) {
      setLeads([]);
      setFileName("");
      return;
    }
    const found = extractEmails(await file.text());
    setLeads(found);
    setFileName(file.name);
    if (found.length > 0) setToEmail("");
    setError(found.length === 0 ? "No email addresses found in that file." : "");
  }

  async function handleBulk() {
    if (!activeSender) return setError("No sender available.");
    if (!subject.trim()) return setError("Subject is required.");
    if (!body.trim()) return setError("Message body is required.");
    const delay = Number(delaySeconds);
    const limit = Number(hourlyLimit);
    if (!Number.isFinite(delay) || delay < 0) return setError("Delay must be 0 or more seconds.");
    if (!Number.isInteger(limit) || limit < 1) return setError("Hourly limit must be a whole number, at least 1.");

    setSubmitting(true);
    try {
      const result = await api.createBulk({
        senderId: activeSender,
        subject: subject.trim(),
        body: textToHtml(body),
        leads,
        startAt: (scheduledAt ?? new Date()).toISOString(),
        delaySeconds: delay,
        hourlyLimit: limit,
      });
      showToast(`${result.scheduled} emails scheduled`);
      onClose();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Could not reach the server.";
      setError(message);
      showToast(message, "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSend() {
    setError("");
    if (leads.length > 0) return handleBulk();
    if (!activeSender) return setError("No sender available.");
    if (!EMAIL_PATTERN.test(toEmail.trim())) return setError("Enter a valid recipient email.");
    if (!subject.trim()) return setError("Subject is required.");
    if (!body.trim()) return setError("Message body is required.");

    setSubmitting(true);
    try {
      const created = await api.createEmail({
        senderId: activeSender,
        toEmail: toEmail.trim(),
        subject: subject.trim(),
        body: textToHtml(body),
        scheduledAt: (scheduledAt ?? new Date()).toISOString(),
      });
      showToast(scheduledAt ? "Email scheduled" : "Email queued for sending");
      onCreated(created);
      onClose();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Could not reach the server.";
      setError(message);
      showToast(message, "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 px-4">
      <div className="relative w-full max-w-2xl rounded-lg bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-neutral-100 px-5 py-4">
          <h2 className="text-base font-semibold text-neutral-900">Compose New Email</h2>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={openPicker}
              aria-label="Send later"
              className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" strokeLinecap="round" />
              </svg>
            </button>
            <button
              type="button"
              onClick={handleSend}
              disabled={submitting}
              className="rounded-full border border-[#00A844] px-5 py-1.5 text-xs font-medium text-[#00A844] hover:bg-[#E3F4E9] disabled:opacity-50"
            >
              {submitting ? "Sending..." : scheduledAt || leads.length > 0 ? "Schedule" : "Send"}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="text-xl leading-none text-neutral-400 hover:text-neutral-700"
            >
              ×
            </button>
          </div>
        </div>

        {pickerOpen && (
          <div className="absolute right-5 top-16 z-10 w-64 rounded-lg border border-neutral-200 bg-white p-4 shadow-lg">
            <p className="mb-3 text-xs font-semibold text-neutral-900">Send Later</p>
            <input
              type="datetime-local"
              value={draftValue}
              onChange={(e) => setDraftValue(e.target.value)}
              className="w-full border-b border-neutral-200 pb-1 text-xs text-neutral-700 outline-none"
            />
            <ul className="mt-3 space-y-1">
              {quickOptions.map((opt) => (
                <li key={opt.label}>
                  <button
                    type="button"
                    onClick={() => setDraftValue(toDateTimeLocalValue(tomorrowAt(opt.hour)))}
                    className="w-full rounded px-1 py-1.5 text-left text-xs text-neutral-700 hover:bg-neutral-50"
                  >
                    {opt.label}
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="text-xs text-neutral-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={applyDraft}
                className="rounded-full border border-[#00A844] px-4 py-1 text-xs font-medium text-[#00A844] hover:bg-[#E3F4E9]"
              >
                Done
              </button>
            </div>
          </div>
        )}

        <div className="space-y-1 px-5 py-4">
          <div className="flex items-center gap-4 border-b border-neutral-100 py-2">
            <label htmlFor="from" className="w-14 text-xs text-neutral-600">From</label>
            <select
              id="from"
              value={activeSender}
              onChange={(e) => setSenderId(e.target.value)}
              className="rounded-md bg-[#F4F6F5] px-2 py-1.5 text-xs text-neutral-900 outline-none"
            >
              {senders.map((s) => (
                <option key={s.id} value={s.id}>{s.fromEmail}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-4 border-b border-neutral-100 py-2">
            <label htmlFor="to" className="w-14 text-xs text-neutral-600">To</label>
            <input
              id="to"
              type="email"
              value={toEmail}
              onChange={(e) => setToEmail(e.target.value)}
              placeholder="recipient@example.com"
              disabled={leads.length > 0}
              autoComplete="off"
              className="flex-1 text-xs outline-none placeholder:text-neutral-400"
            />
          </div>
          <div className="flex items-center gap-4 border-b border-neutral-100 py-2">
            <label htmlFor="subject" className="w-14 text-xs text-neutral-600">Subject</label>
            <input
              id="subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject"
              className="flex-1 text-xs outline-none placeholder:text-neutral-400"
            />
          </div>

          <div className="space-y-2 border-b border-neutral-100 py-3">
            <div className="flex items-center gap-4">
              <label htmlFor="leads" className="w-14 text-xs text-neutral-600">Leads</label>
              <input
                id="leads"
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                onChange={handleFile}
                className="text-xs"
              />
            </div>
            {fileName && (
              <p className="pl-[72px] text-[11px] text-neutral-600">
                {fileName}: {leads.length} email addresses detected
              </p>
            )}
            <div className="flex items-center gap-4">
              <label htmlFor="delay" className="w-14 text-xs text-neutral-600">Delay (s)</label>
              <input
                id="delay"
                type="number"
                min={0}
                value={delaySeconds}
                onChange={(e) => setDelaySeconds(e.target.value)}
                className="w-16 rounded-md bg-[#F4F6F5] px-2 py-1 text-xs outline-none"
              />
              <label htmlFor="limit" className="text-xs text-neutral-600">Hourly limit</label>
              <input
                id="limit"
                type="number"
                min={1}
                value={hourlyLimit}
                onChange={(e) => setHourlyLimit(e.target.value)}
                className="w-16 rounded-md bg-[#F4F6F5] px-2 py-1 text-xs outline-none"
              />
            </div>
          </div>

          {scheduledAt && (
            <p className="pt-2 text-[11px] text-[#C2410C]">
              Scheduled for {formatFullDate(scheduledAt.toISOString())}{" "}
              <button type="button" onClick={() => setScheduledAt(null)} className="underline">
                send now instead
              </button>
            </p>
          )}

          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Type Your Reply..."
            rows={9}
            className="mt-3 w-full resize-none rounded-md bg-[#FAFAFA] p-3 text-xs outline-none placeholder:text-neutral-400 focus:ring-1 focus:ring-[#00A844]"
          />

          {error && <p className="text-[11px] text-red-600">{error}</p>}
        </div>
      </div>
    </div>
  );
}