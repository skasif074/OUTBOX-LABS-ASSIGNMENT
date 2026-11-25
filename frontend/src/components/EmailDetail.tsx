"use client";

export interface DetailData {
  subject: string;
  body: string;
  fromName: string;
  fromEmail: string;
  toLabel: string;
  time: string | null;
  error?: string | null;
}

interface Props {
  data: DetailData;
  onBack: () => void;
}

export default function EmailDetail({ data, onBack }: Props) {
  return (
    <div className="flex h-full flex-col overflow-y-auto bg-white">
      <div className="flex items-center gap-4 px-6 py-4">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="rounded-full p-1 text-neutral-700 hover:bg-neutral-100"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M19 12H5M12 19l-7-7 7-7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <h1 className="truncate text-lg font-medium text-neutral-900">{data.subject}</h1>
      </div>

      <div className="mx-auto w-full max-w-3xl px-6 pb-10 pt-2">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#00C853] text-sm font-semibold text-white">
            {data.fromName.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs">
              <span className="font-semibold text-neutral-900">{data.fromName}</span>{" "}
              <span className="text-neutral-500">&lt;{data.fromEmail}&gt;</span>
            </p>
            <p className="text-[11px] text-neutral-500">{data.toLabel}</p>
          </div>
          {data.time && (
            <span className="shrink-0 text-[11px] text-neutral-500">
              {new Date(data.time).toLocaleString()}
            </span>
          )}
        </div>

        {data.error && (
          <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
            Failed: {data.error}
          </p>
        )}

        <div
          className="mt-6 text-xs leading-relaxed text-neutral-800 [&_img]:max-w-xs [&_img]:rounded-md [&_blockquote]:border-l-4 [&_blockquote]:border-yellow-400 [&_blockquote]:bg-yellow-50 [&_blockquote]:px-3 [&_blockquote]:py-2"
          dangerouslySetInnerHTML={{ __html: data.body }}
        />
      </div>
    </div>
  );
}