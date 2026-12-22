"use client";
import { useCallback, useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { errorMessage, fieldErrors } from "./admin-session";

/**
 * Runs an async mutation with busy state, field errors (from 422 responses)
 * and success/failure toasts based on the real response.
 */
export function useMutation() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const run = useCallback(
    async <T,>(fn: () => Promise<T>, opts: { success?: string; successDetail?: string; failure?: string } = {}): Promise<T | undefined> => {
      setBusy(true);
      setFormError(null);
      try {
        const res = await fn();
        setErrors({});
        if (opts.success) toast({ tone: "success", title: opts.success, description: opts.successDetail });
        return res;
      } catch (err) {
        const fields = fieldErrors(err);
        setErrors(fields);
        const msg = errorMessage(err);
        setFormError(msg);
        toast({ tone: "error", title: opts.failure ?? "Couldn't save", description: msg });
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );

  /** Error for a dotted path, or for any nested path under it. */
  const err = useCallback(
    (path: string): string | null => {
      if (errors[path]) return errors[path] ?? null;
      const nested = Object.keys(errors).find((k) => k.startsWith(`${path}.`));
      return nested ? (errors[nested] ?? null) : null;
    },
    [errors],
  );

  return { busy, errors, setErrors, formError, setFormError, run, err };
}

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  tone?: "danger" | "primary";
  /** When set, the user must type this exact phrase to enable the confirm button. */
  typedConfirmation?: string;
  onConfirm: () => Promise<boolean | void>;
  children?: ReactNode;
  disabled?: boolean;
}

/** Confirmation for destructive/irreversible actions. Stays open and shows the error if the action fails. */
export function ConfirmDialog({ open, onClose, title, description, confirmLabel, tone = "danger", typedConfirmation, onConfirm, children, disabled }: ConfirmDialogProps) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const inputId = useId();
  const ok = !typedConfirmation || typed.trim() === typedConfirmation;

  async function confirm() {
    if (!ok || busy) return;
    setBusy(true);
    try {
      const res = await onConfirm();
      if (res !== false) {
        setTyped("");
        onClose();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!busy) {
          setTyped("");
          onClose();
        }
      }}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant={tone === "danger" ? "danger" : "primary"} onClick={confirm} loading={busy} disabled={!ok || disabled}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void confirm();
        }}
        className="flex flex-col gap-4"
      >
        {children}
        {typedConfirmation ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={inputId} className="text-sm text-fg">
              Type <code className="rounded-[3px] bg-raised px-1.5 py-0.5 text-[0.85em] text-frost">{typedConfirmation}</code> to confirm
            </label>
            <Input id={inputId} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} data-autofocus />
          </div>
        ) : null}
      </form>
    </Dialog>
  );
}

/** Small inline progress bar (uploads). */
export function ProgressBar({ value, label }: { value: number; label: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-xs text-muted">
        <span>{label}</span>
        <span>{pct}%</span>
      </div>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-1.5 overflow-hidden rounded-full bg-raised">
        <div className="h-full rounded-full bg-frost transition-[width] duration-150" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Convert a datetime-local value (browser local time) to ISO, or null. */
export function localInputToIso(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Convert ISO to a datetime-local value in the browser's time zone. */
export function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}
