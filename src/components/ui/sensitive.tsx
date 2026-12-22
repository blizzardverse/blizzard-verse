"use client";
/**
 * Inputs and displays for sensitive values (passwords, MFA codes, recovery
 * codes, API secrets, emails/IP hashes in admin lists).
 *
 * - PasswordInput / OneTimeCodeInput are UNCONTROLLED: no `value` prop, so
 *   React never mirrors the secret into the DOM `value` attribute (attribute
 *   selectors / DOM snapshots / session-replay tools can't read it). Read the
 *   value from the form (FormData) or via `onValueChange`.
 * - spellcheck/autocorrect/autocapitalize off so the browser never sends the
 *   value to a spell-check service.
 * - SecretReveal masks by default, reveals only on click, auto-hides after
 *   30 s, and can copy without ever rendering the secret.
 * - MaskedText shows only a short prefix of an identifier.
 */
import { forwardRef, useEffect, useId, useRef, useState, type InputHTMLAttributes } from "react";
import { cx } from "./cx";
import { fieldClasses } from "./input";

type BaseInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "defaultValue" | "onChange" | "autoComplete" | "spellCheck" | "autoCapitalize" | "autoCorrect">;

export interface PasswordInputProps extends BaseInputProps {
  /** "current-password" for sign-in/re-auth, "new-password" for set/reset (lets managers generate one). */
  autoComplete: "current-password" | "new-password";
  onValueChange?: (value: string) => void;
}

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(function PasswordInput({ autoComplete, onValueChange, className, id, ...rest }, ref) {
  const [visible, setVisible] = useState(false);
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <span className={cx("relative flex w-full", className)}>
      <input
        {...rest}
        ref={ref}
        id={inputId}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        className={cx(fieldClasses, "h-10 pr-16")}
        onChange={(e) => onValueChange?.(e.currentTarget.value)}
      />
      <button
        type="button"
        aria-controls={inputId}
        aria-pressed={visible}
        aria-label={visible ? "Hide password" : "Show password"}
        onClick={() => setVisible((v) => !v)}
        className="absolute inset-y-1 right-1 rounded-sm px-2 text-xs font-medium text-muted hover:bg-raised hover:text-fg"
      >
        {visible ? "Hide" : "Show"}
      </button>
    </span>
  );
});

export interface OneTimeCodeInputProps extends BaseInputProps {
  /** Digits expected (TOTP: 6). */
  length?: number;
  onValueChange?: (value: string) => void;
}

/** TOTP / email code field: autocomplete one-time-code, numeric keypad, digits only. */
export const OneTimeCodeInput = forwardRef<HTMLInputElement, OneTimeCodeInputProps>(function OneTimeCodeInput({ length = 6, onValueChange, className, ...rest }, ref) {
  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode="numeric"
      pattern={`[0-9]{${length}}`}
      maxLength={length}
      autoComplete="one-time-code"
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      className={cx(fieldClasses, "h-10 font-mono tracking-[0.3em] tabular-nums", className)}
      onChange={(e) => {
        const digits = e.currentTarget.value.replace(/\D+/g, "").slice(0, length);
        if (digits !== e.currentTarget.value) e.currentTarget.value = digits;
        onValueChange?.(digits);
      }}
    />
  );
});

export const SECRET_AUTO_HIDE_MS = 30_000;

/** Mask a secret for display: fixed-length bullets (never reveals the length). */
export function maskSecret(): string {
  return "•".repeat(12);
}

/**
 * A secret (recovery code, API key) that stays masked until the user clicks
 * Reveal; re-masks after 30 s. "Copy" writes it to the clipboard without
 * rendering it and reminds the user to clear the clipboard.
 */
export function SecretReveal({ secret, label, autoHideMs = SECRET_AUTO_HIDE_MS, className }: { secret: string; label: string; autoHideMs?: number; className?: string }) {
  const [revealed, setRevealed] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!revealed) return;
    timer.current = setTimeout(() => setRevealed(false), autoHideMs);
    const hide = () => setRevealed(false);
    window.addEventListener("pagehide", hide);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      window.removeEventListener("pagehide", hide);
    };
  }, [revealed, autoHideMs]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(secret);
      setStatus("Copied. Paste it somewhere safe, then clear your clipboard.");
    } catch {
      setStatus("Couldn't copy. Reveal it and copy it manually.");
    }
  }

  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <div className="flex items-center gap-2">
        <code aria-label={revealed ? label : `${label} (hidden)`} className="min-w-0 flex-1 truncate rounded-sm bg-sunken px-3 py-2 font-mono text-sm text-fg" translate="no">
          {revealed ? secret : maskSecret()}
        </code>
        <button type="button" aria-pressed={revealed} onClick={() => setRevealed((v) => !v)} className="rounded-sm px-2 py-1 text-xs font-medium text-muted hover:bg-raised hover:text-fg">
          {revealed ? "Hide" : "Reveal"}
        </button>
        <button type="button" onClick={copy} className="rounded-sm px-2 py-1 text-xs font-medium text-muted hover:bg-raised hover:text-fg">
          Copy
        </button>
      </div>
      <p aria-live="polite" className="min-h-4 text-xs text-muted">
        {status ?? (revealed ? `Hides again in ${Math.round(autoHideMs / 1000)} seconds.` : null)}
      </p>
    </div>
  );
}

/** Show only the first `visible` characters (emails: first chars of the local part + domain). */
export function maskValue(value: string, opts: { visible?: number; kind?: "email" | "id" } = {}): string {
  const visible = Math.max(0, opts.visible ?? (opts.kind === "email" ? 2 : 6));
  if (opts.kind === "email") {
    const at = value.lastIndexOf("@");
    if (at > 0) return `${value.slice(0, Math.min(visible, at))}…@${value.slice(at + 1)}`;
  }
  return value.length <= visible ? value : `${value.slice(0, visible)}…`;
}

/** Masked identifier for admin lists; full value never reaches the DOM (no title attribute). */
export function MaskedText({ value, kind = "id", visible, className }: { value: string; kind?: "email" | "id"; visible?: number; className?: string }) {
  return (
    <span className={cx("font-mono", className)} translate="no">
      {maskValue(value, { kind, visible })}
    </span>
  );
}
