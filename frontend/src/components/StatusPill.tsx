import type { EmailStatus } from "@/lib/api";

interface StatusPillProps {
  status: EmailStatus;
  label: string;
}

const styles: Record<EmailStatus, string> = {
  SCHEDULED: "bg-[#FFE9D6] text-[#C2410C] border-[#FBD3B0]",
  PROCESSING: "bg-[#E0ECFF] text-[#1D4ED8] border-[#C3D8FB]",
  SENT: "bg-[#E3F4E9] text-[#15803D] border-[#C6E8D1]",
  FAILED: "bg-[#FDE2E2] text-[#B91C1C] border-[#F8C7C7]",
};

function Icon({ status }: { status: EmailStatus }) {
  if (status === "SENT") {
    return (
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
        <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (status === "FAILED") {
    return (
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" strokeLinecap="round" />
    </svg>
  );
}

export default function StatusPill({ status, label }: StatusPillProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium ${styles[status]}`}
    >
      <Icon status={status} />
      {label}
    </span>
  );
}