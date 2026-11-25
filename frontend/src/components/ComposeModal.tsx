"use client";

import { useRef, useState, type ChangeEvent } from "react";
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
  const fileInputRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);

  const [senderId, setSenderId] = useState("");
  const [toEmail, setToEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [bodyHtml, setBodyHtml] = useState("");
  const [bodyText, setBodyText] = useState("");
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
  const isScheduledMode = Boolean(scheduledAt || leads.length > 0);

  function syncEditorState() {
    const el = editorRef.current;
    if (!el) return;
    setBodyHtml(el.innerHTML);
    setBodyText(el.innerText.trim());
  }

  function applyFormat(command: string, value?: string) {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    syncEditorState();
  }

  function openPicker() {
    setDraftValue(toDateTimeLocalValue(scheduledAt ?? new Date()));
    setPickerOpen((prev) => !prev);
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

  function clearLeads() {
    setLeads([]);
    setFileName("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleBulk() {
    if (!activeSender) return setError("No sender available.");
    if (!subject.trim()) return setError("Subject is required.");
    if (!bodyText) return setError("Message body is required.");
    const delay = Number(delaySeconds);
    const limit = Number(hourlyLimit);
    if (!Number.isFinite(delay) || delay < 0) return setError("Delay must be 0 or more seconds.");
    if (!Number.isInteger(limit) || limit < 1) return setError("Hourly limit must be a whole number, at least 1.");

    setSubmitting(true);
    try {
      const result = await api.createBulk({
        senderId: activeSender,
        subject: subject.trim(),
        body: bodyHtml || `<p>${bodyText}</p>`,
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
    if (!bodyText) return setError("Message body is required.");

    setSubmitting(true);
    try {
      const created = await api.createEmail({
        senderId: activeSender,
        toEmail: toEmail.trim(),
        subject: subject.trim(),
        body: bodyHtml || `<p>${bodyText}</p>`,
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
    <div className="fixed inset-y-0 right-0 left-[200px] z-40 flex flex-col bg-white text-neutral-900">
      <header className="flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="rounded-full p-1 text-neutral-700 transition hover:bg-neutral-100"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M19 12H5M12 19l-7-7 7-7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <h1 className="text-lg font-medium text-neutral-900">Compose New Email</h1>
        </div>

        <div className="relative flex items-center gap-3">
          <input
            ref={fileInputRef}
            id="leads"
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            onChange={handleFile}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Attach leads list"
            className={`relative rounded-full p-2 transition hover:bg-neutral-100 ${
              leads.length > 0 ? "text-[#00A844]" : "text-neutral-500"
            }`}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path
                d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {leads.length > 0 && (
              <span className="absolute -bottom-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-neutral-700 px-1 text-[9px] font-semibold text-white">
                {leads.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={openPicker}
            aria-label="Send later"
            className={`rounded-full p-2 transition hover:bg-neutral-100 ${
              scheduledAt ? "text-[#00A844]" : "text-neutral-500"
            }`}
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
            className="rounded-full border border-[#00A844] px-6 py-1.5 text-xs font-medium text-[#00A844] transition hover:bg-[#E3F4E9] disabled:opacity-50"
          >
            {submitting ? "Sending..." : isScheduledMode ? "Send Later" : "Send"}
          </button>

          {pickerOpen && (
            <div className="absolute right-0 top-12 z-20 w-72 rounded-xl border border-neutral-200 bg-white p-5 shadow-xl">
              <p className="mb-4 text-sm font-semibold text-neutral-900">Send Later</p>
              <div className="border-b border-neutral-200 pb-2">
                <input
                  type="datetime-local"
                  value={draftValue}
                  onChange={(e) => setDraftValue(e.target.value)}
                  className="w-full text-xs text-neutral-600 outline-none"
                />
              </div>
              <ul className="mt-3 space-y-1">
                {quickOptions.map((opt) => (
                  <li key={opt.label}>
                    <button
                      type="button"
                      onClick={() => setDraftValue(toDateTimeLocalValue(tomorrowAt(opt.hour)))}
                      className="w-full rounded-md px-1.5 py-2 text-left text-xs text-neutral-700 transition hover:bg-neutral-50"
                    >
                      {opt.label}
                    </button>
                  </li>
                ))}
              </ul>
              <div className="mt-5 flex items-center justify-end gap-4">
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  className="text-xs font-medium text-neutral-700 hover:text-neutral-900"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={applyDraft}
                  className="rounded-full border border-[#00A844] px-5 py-1.5 text-xs font-medium text-[#00A844] transition hover:bg-[#E3F4E9]"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col overflow-y-auto px-6 pb-8 pt-2">
        <div className="flex items-center gap-6 py-2.5">
          <label htmlFor="from" className="w-14 text-xs font-medium text-neutral-600">
            From
          </label>
          <div className="relative inline-flex items-center">
            <select
              id="from"
              value={activeSender}
              onChange={(e) => setSenderId(e.target.value)}
              className="appearance-none rounded-md bg-[#F4F6F5] py-1.5 pl-3 pr-7 text-xs font-medium text-neutral-800 outline-none transition hover:bg-neutral-200/70"
            >
              {senders.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 text-neutral-500"
            >
              <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>

        <div className="flex items-center gap-6 border-b border-neutral-100 py-2.5">
          <label htmlFor="to" className="w-14 text-xs font-medium text-neutral-600">
            To
          </label>
          <div className="flex flex-1 items-center justify-between gap-3">
            {leads.length > 0 ? (
              <div className="flex items-center gap-2 rounded-full bg-[#E3F4E9] px-3 py-1 text-xs font-medium text-[#00A844]">
                <span>
                  {fileName} ({leads.length} leads)
                </span>
                <button
                  type="button"
                  onClick={clearLeads}
                  aria-label="Remove uploaded list"
                  className="text-sm leading-none hover:text-neutral-900"
                >
                  ×
                </button>
              </div>
            ) : (
              <input
                id="to"
                type="email"
                value={toEmail}
                onChange={(e) => setToEmail(e.target.value)}
                placeholder="recipient@example.com"
                disabled={leads.length > 0}
                autoComplete="off"
                className="flex-1 text-xs text-neutral-900 outline-none placeholder:text-neutral-400"
              />
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-[#00A844] transition hover:opacity-80"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Upload List
            </button>
          </div>
        </div>

        <div className="flex items-center gap-6 border-b border-neutral-100 py-2.5">
          <label htmlFor="subject" className="w-14 text-xs font-medium text-neutral-600">
            Subject
          </label>
          <input
            id="subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject"
            className="flex-1 text-xs text-neutral-900 outline-none placeholder:text-neutral-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-6 py-3.5">
          <div className="flex items-center gap-3">
            <label htmlFor="delay" className="text-xs font-medium text-neutral-700">
              Delay between 2 emails
            </label>
            <input
              id="delay"
              type="number"
              min={0}
              placeholder="00"
              value={delaySeconds}
              onChange={(e) => setDelaySeconds(e.target.value)}
              className="w-14 rounded-md border border-neutral-200 px-2.5 py-1.5 text-center text-xs text-neutral-700 outline-none placeholder:text-neutral-300 focus:border-[#00A844]"
            />
          </div>

          <div className="flex items-center gap-3">
            <label htmlFor="limit" className="text-xs font-medium text-neutral-700">
              Hourly Limit
            </label>
            <input
              id="limit"
              type="number"
              min={1}
              placeholder="00"
              value={hourlyLimit}
              onChange={(e) => setHourlyLimit(e.target.value)}
              className="w-14 rounded-md border border-neutral-200 px-2.5 py-1.5 text-center text-xs text-neutral-700 outline-none placeholder:text-neutral-300 focus:border-[#00A844]"
            />
          </div>
        </div>

        {scheduledAt && (
          <p className="pb-2 text-[11px] text-[#C2410C]">
            Scheduled for {formatFullDate(scheduledAt.toISOString())}{" "}
            <button type="button" onClick={() => setScheduledAt(null)} className="underline">
              send now instead
            </button>
          </p>
        )}

        <div className="mt-1 flex min-h-[340px] flex-1 flex-col rounded-xl bg-[#FAFAFA] p-4">
          <div className="mb-3 inline-flex w-fit flex-wrap items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-neutral-600 shadow-xs">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyFormat("undo")}
              aria-label="Undo"
              className="rounded p-1 hover:bg-neutral-100"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M9 14L4 9l5-5" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11" strokeLinecap="round" />
              </svg>
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyFormat("redo")}
              aria-label="Redo"
              className="rounded p-1 hover:bg-neutral-100"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M15 14l5-5-5-5" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5v0A5.5 5.5 0 0 0 9.5 20H13" strokeLinecap="round" />
              </svg>
            </button>
            <span className="mx-1 h-3.5 w-px bg-neutral-200" />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyFormat("formatBlock", "H3")}
              aria-label="Heading"
              className="rounded px-1.5 py-0.5 text-[11px] font-semibold hover:bg-neutral-100"
            >
              TT
            </button>
            <span className="mx-1 h-3.5 w-px bg-neutral-200" />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyFormat("bold")}
              aria-label="Bold"
              className="rounded px-1.5 py-0.5 text-xs font-bold hover:bg-neutral-100"
            >
              B
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyFormat("italic")}
              aria-label="Italic"
              className="rounded px-1.5 py-0.5 text-xs italic hover:bg-neutral-100"
            >
              I
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyFormat("underline")}
              aria-label="Underline"
              className="rounded px-1.5 py-0.5 text-xs underline hover:bg-neutral-100"
            >
              U
            </button>
            <span className="mx-1 h-3.5 w-px bg-neutral-200" />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyFormat("justifyLeft")}
              aria-label="Align left"
              className="rounded p-1 hover:bg-neutral-100"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M3 6h18M3 12h12M3 18h15" strokeLinecap="round" />
              </svg>
            </button>
            <span className="mx-1 h-3.5 w-px bg-neutral-200" />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyFormat("insertOrderedList")}
              aria-label="Numbered list"
              className="rounded p-1 hover:bg-neutral-100"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyFormat("insertUnorderedList")}
              aria-label="Bullet list"
              className="rounded p-1 hover:bg-neutral-100"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" strokeLinecap="round" />
              </svg>
            </button>
            <span className="mx-1 h-3.5 w-px bg-neutral-200" />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyFormat("formatBlock", "BLOCKQUOTE")}
              aria-label="Quote"
              className="rounded px-1.5 py-0.5 font-serif text-xs font-bold hover:bg-neutral-100"
            >
              “
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyFormat("strikeThrough")}
              aria-label="Strikethrough"
              className="rounded px-1.5 py-0.5 text-xs line-through hover:bg-neutral-100"
            >
              S
            </button>
          </div>

          <div className="relative flex flex-1 flex-col">
            {!bodyText && (
              <span className="pointer-events-none absolute left-0 top-0 text-xs text-neutral-400">
                Type Your Reply...
              </span>
            )}
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              onInput={syncEditorState}
              role="textbox"
              aria-multiline="true"
              aria-label="Message body"
              className="w-full flex-1 text-xs leading-relaxed text-neutral-900 outline-none [&_blockquote]:border-l-2 [&_blockquote]:border-neutral-300 [&_blockquote]:pl-3 [&_blockquote]:text-neutral-600 [&_h3]:text-sm [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5"
            />
          </div>
        </div>

        {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
      </div>
    </div>
  );
}