"use client";
import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { cx } from "./cx";
import { Icon, type IconName } from "./icons";

export type ToastTone = "info" | "success" | "error" | "achievement";
interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  description?: string;
}
type Push = (t: Omit<ToastItem, "id">) => void;

const ToastContext = createContext<Push>(() => {});

export function useToast(): Push {
  return useContext(ToastContext);
}

const toneIcon: Record<ToastTone, IconName> = { info: "info", success: "check", error: "alert", achievement: "trophy" };
const toneColor: Record<ToastTone, string> = { info: "text-frost", success: "text-success", error: "text-danger", achievement: "text-ember" };

/** Toast region: polite live region for status, assertive for errors. Auto-dismiss after 5s. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = (id: number) => setToasts((all) => all.filter((t) => t.id !== id));
  const push: Push = (t) => {
    const id = nextId.current++;
    setToasts((all) => [...all.slice(-3), { ...t, id }]);
    setTimeout(() => dismiss(id), t.tone === "error" ? 7000 : 5000);
  };

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:items-end">
        <div role="status" aria-live="polite" className="contents">
          {toasts.filter((t) => t.tone !== "error").map((t) => <ToastCard key={t.id} toast={t} onDismiss={dismiss} />)}
        </div>
        <div role="alert" aria-live="assertive" className="contents">
          {toasts.filter((t) => t.tone === "error").map((t) => <ToastCard key={t.id} toast={t} onDismiss={dismiss} />)}
        </div>
      </div>
    </ToastContext.Provider>
  );
}

function ToastCard({ toast, onDismiss }: { toast: ToastItem; onDismiss: (id: number) => void }) {
  return (
    <div className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-md border border-line-strong bg-raised px-4 py-3 shadow-[var(--shadow-card)] transition-[opacity,translate] duration-200 ease-[var(--ease-out-soft)] starting:translate-y-2 starting:opacity-0">
      <Icon name={toneIcon[toast.tone]} className={cx("mt-0.5 shrink-0", toneColor[toast.tone])} />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-fg">{toast.title}</p>
        {toast.description ? <p className="mt-0.5 text-muted">{toast.description}</p> : null}
      </div>
      <button type="button" onClick={() => onDismiss(toast.id)} aria-label="Dismiss notification" className="-m-1 rounded-sm p-1 text-muted hover:text-fg">
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}
