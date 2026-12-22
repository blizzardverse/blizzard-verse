import type { InputHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

interface CheckProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: ReactNode;
  description?: ReactNode;
}

export function Checkbox({ label, description, className, id, ...rest }: CheckProps) {
  return (
    <label htmlFor={id} className={cx("flex cursor-pointer items-start gap-3", className)}>
      <input id={id} type="checkbox" className="mt-0.5 size-4 shrink-0 cursor-pointer rounded-[3px] accent-[var(--color-frost)]" {...rest} />
      <span className="text-sm">
        <span className="text-fg">{label}</span>
        {description ? <span className="mt-0.5 block text-muted">{description}</span> : null}
      </span>
    </label>
  );
}

/** Accessible switch: a checkbox with role="switch" styled as a track. */
export function Switch({ label, description, className, id, ...rest }: CheckProps) {
  return (
    <label htmlFor={id} className={cx("flex cursor-pointer items-start justify-between gap-6", className)}>
      <span className="text-sm">
        <span className="text-fg">{label}</span>
        {description ? <span className="mt-0.5 block text-muted">{description}</span> : null}
      </span>
      <span className="relative inline-flex shrink-0">
        <input id={id} type="checkbox" role="switch" className="peer sr-only" {...rest} />
        <span
          aria-hidden
          className="h-6 w-10 rounded-full border border-line-strong bg-sunken transition-colors peer-checked:border-frost peer-checked:bg-frost peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-frost peer-disabled:opacity-50"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute left-1 top-1 size-4 rounded-full bg-muted transition-transform duration-150 peer-checked:translate-x-4 peer-checked:bg-frost-ink"
        />
      </span>
    </label>
  );
}
