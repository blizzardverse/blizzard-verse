import type { InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cx } from "./cx";
import { Icon } from "./icons";

export const fieldClasses =
  "w-full rounded-sm border border-line bg-sunken px-3 text-fg placeholder:text-faint transition-colors hover:border-line-strong focus-visible:border-frost focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frost/30 aria-[invalid=true]:border-danger disabled:opacity-60";

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(fieldClasses, "h-10", className)} {...rest} />;
}

export function Textarea({ className, rows = 4, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={rows} className={cx(fieldClasses, "min-h-24 resize-y py-2 leading-relaxed", className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={cx("relative inline-flex w-full", className)}>
      <select className={cx(fieldClasses, "h-10 appearance-none pr-9")} {...rest}>
        {children}
      </select>
      <Icon name="chevron-down" size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" />
    </span>
  );
}
