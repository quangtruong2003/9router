"use client";

import { Input } from "@/shared/components";

/** Reusable endpoint row component — adapts cleanly on narrow mobile screens */
export default function EndpointRow({ label, url, copyId, copied, onCopy, badge, actions }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2">
      <span
        className={`text-xs font-mono px-2 py-1 rounded-md shrink-0 self-start sm:self-auto sm:min-w-[88px] text-center font-medium ${
          badge === "CF" || badge === "TS"
            ? "bg-primary/10 text-primary"
            : "bg-surface-2 text-text-muted"
        }`}
      >
        {label}
      </span>
      <div className="flex items-center gap-1.5 flex-1 min-w-0">
        <Input value={url} readOnly className="flex-1 min-w-0" inputClassName="font-mono text-sm py-2" />
        <button
          type="button"
          onClick={() => onCopy(url, copyId)}
          aria-label={`Copy ${label} URL`}
          title={`Copy ${label} URL`}
          className="flex size-11 sm:size-9 items-center justify-center rounded-lg border border-border-subtle bg-surface-2/60 hover:bg-surface-2 text-text-muted hover:text-primary transition-colors duration-[140ms] shrink-0"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
            {copied === copyId ? "check" : "content_copy"}
          </span>
        </button>
        {actions}
      </div>
    </div>
  );
}
