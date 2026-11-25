import type { Email } from "@/lib/api";
import { formatPillTime, stripHtml } from "@/lib/format";
import StatusPill from "./StatusPill";

interface EmailRowProps {
  email: Email;
  mode: "scheduled" | "sent";
  onClick?: () => void;
}

function pillLabel(email: Email, mode: "scheduled" | "sent"): string {
  if (email.status === "FAILED") return "Failed";
  if (email.status === "PROCESSING") return "Sending";
  if (mode === "sent" && email.sentAt) return formatPillTime(email.sentAt);
  return formatPillTime(email.scheduledAt);
}

export default function EmailRow({ email, mode, onClick }: EmailRowProps) {
  const preview = stripHtml(email.body);

  return (
    <div
      title={email.error ?? undefined}
      onClick={onClick}
      className="flex cursor-pointer items-center gap-4 border-b border-neutral-100 px-4 py-3 text-xs hover:bg-neutral-50"
    >
      <span className="w-48 shrink-0 truncate font-medium text-neutral-900">
        To: {email.toEmail}
      </span>
      <StatusPill status={email.status} label={pillLabel(email, mode)} />
      <span className="min-w-0 flex-1 truncate">
        <span className="font-medium text-neutral-900">{email.subject}</span>
        {preview && <span className="text-neutral-400"> - {preview}</span>}
      </span>
    </div>
  );
}