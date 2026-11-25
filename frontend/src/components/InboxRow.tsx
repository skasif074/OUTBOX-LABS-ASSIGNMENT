import type { ReceivedEmail } from "@/lib/api";

export default function InboxRow({ email, onClick }: { email: ReceivedEmail; onClick?: () => void }) {
  const preview = email.body.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  return (
    <div onClick={onClick} className="flex cursor-pointer items-center gap-4 border-b border-neutral-100 px-4 py-3 text-xs hover:bg-neutral-50">
      <div className="w-56 shrink-0">
        <p className="truncate font-medium text-neutral-900">{email.fromName}</p>
        <p className="truncate text-[11px] text-neutral-500">{email.fromEmail}</p>
      </div>
      <p className="min-w-0 flex-1 truncate">
        <span className="font-medium text-neutral-900">{email.subject}</span>
        <span className="text-neutral-500"> - {preview}</span>
      </p>
      <span className="shrink-0 text-[11px] text-neutral-500">
        {email.sentAt ? new Date(email.sentAt).toLocaleString() : ""}
      </span>
    </div>
  );
}