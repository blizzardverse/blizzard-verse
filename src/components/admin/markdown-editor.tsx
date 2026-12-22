"use client";
import { useId, useState } from "react";
import { cx } from "@/components/ui/cx";
import { MarkdownContent } from "@/components/ui/markdown";

/**
 * Markdown textarea with a Write/Preview switch. The preview uses the same
 * safe renderer as the public site (no raw HTML, http(s)/relative links only).
 */
export function MarkdownEditor({
  id,
  label,
  value,
  onChange,
  rows = 10,
  hint,
  error,
  maxLength,
  required,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  hint?: string;
  error?: string | null;
  maxLength?: number;
  required?: boolean;
}) {
  const [mode, setMode] = useState<"write" | "preview">("write");
  const base = useId();
  const hintId = `${id}-hint`;
  const errId = `${id}-error`;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-end justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-fg">
          {label}
        </label>
        <div role="tablist" aria-label={`${label} editor mode`} className="flex rounded-sm border border-line bg-sunken p-0.5 text-xs">
          {(["write", "preview"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              id={`${base}-${m}`}
              aria-selected={mode === m}
              aria-controls={`${base}-${m}-panel`}
              onClick={() => setMode(m)}
              className={cx("rounded-[4px] px-2.5 py-1 capitalize", mode === m ? "bg-raised text-fg" : "text-muted hover:text-fg")}
            >
              {m}
            </button>
          ))}
        </div>
      </div>
      <div id={`${base}-write-panel`} role="tabpanel" aria-labelledby={`${base}-write`} hidden={mode !== "write"}>
        <textarea
          id={id}
          rows={rows}
          value={value}
          maxLength={maxLength}
          required={required}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hint ? hintId : null, error ? errId : null].filter(Boolean).join(" ") || undefined}
          className="w-full resize-y rounded-sm border border-line bg-sunken px-3 py-2 font-mono text-[0.8125rem] leading-relaxed text-fg placeholder:text-faint hover:border-line-strong focus-visible:border-frost focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frost/30 aria-[invalid=true]:border-danger"
        />
      </div>
      <div
        id={`${base}-preview-panel`}
        role="tabpanel"
        aria-labelledby={`${base}-preview`}
        hidden={mode !== "preview"}
        tabIndex={0}
        className="min-h-32 rounded-sm border border-line bg-ink px-4 py-3 text-sm"
      >
        {value.trim() ? <MarkdownContent>{value}</MarkdownContent> : <p className="text-faint">Nothing to preview yet.</p>}
      </div>
      <div className="flex justify-between gap-3 text-xs">
        <span>
          {hint ? (
            <span id={hintId} className="text-muted">
              {hint}
            </span>
          ) : null}
          {error ? (
            <span id={errId} className="block font-medium text-danger">
              {error}
            </span>
          ) : null}
        </span>
        {maxLength ? <span className="shrink-0 tabular-nums text-faint">{value.length.toLocaleString("en")} / {maxLength.toLocaleString("en")}</span> : null}
      </div>
    </div>
  );
}
