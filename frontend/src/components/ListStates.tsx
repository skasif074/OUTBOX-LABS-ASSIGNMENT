interface EmptyStateProps {
  title: string;
  hint?: string;
}

interface ErrorStateProps {
  message: string;
  onRetry: () => void;
}

export function LoadingRows({ count = 6 }: { count?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading emails">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="flex animate-pulse items-center gap-4 border-b border-neutral-100 px-4 py-3"
        >
          <div className="h-3 w-48 shrink-0 rounded bg-neutral-100" />
          <div className="h-5 w-28 shrink-0 rounded bg-neutral-100" />
          <div className="h-3 flex-1 rounded bg-neutral-100" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ title, hint }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-24 text-center">
      <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#9CA3AF" strokeWidth="1.5" aria-hidden="true">
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="M3 7l9 6 9-6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <p className="mt-3 text-sm font-medium text-neutral-800">{title}</p>
      {hint && <p className="mt-1 text-xs text-neutral-500">{hint}</p>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: ErrorStateProps) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-24 text-center">
      <p className="text-sm font-medium text-red-700">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 rounded-md border border-neutral-300 px-3 py-1.5 text-xs text-neutral-700 hover:bg-neutral-50"
      >
        Try again
      </button>
    </div>
  );
}