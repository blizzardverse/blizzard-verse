"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { cx } from "./cx";
import { IconButton } from "./button";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  /** "center" modal or a side "drawer". */
  variant?: "center" | "drawer-right" | "drawer-left";
  className?: string;
  footer?: ReactNode;
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Modal dialog on the native <dialog> element (top layer, inert background).
 * Adds an explicit Tab focus trap, Esc to close, backdrop click to close,
 * initial focus on the first field (or the panel) and focus return to the opener.
 */
export function Dialog({ open, onClose, title, description, children, variant = "center", className, footer }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      el.showModal();
      const first = el.querySelector<HTMLElement>("[data-autofocus]") ?? el.querySelector<HTMLElement>("input,textarea,select");
      (first ?? el).focus();
      const prevOverflow = document.documentElement.style.overflow;
      document.documentElement.style.overflow = "hidden";
      return () => {
        document.documentElement.style.overflow = prevOverflow;
        if (el.open) el.close();
        opener?.focus();
      };
    }
  }, [open]);

  function onKeyDown(e: React.KeyboardEvent<HTMLDialogElement>) {
    if (e.key !== "Tab") return;
    const nodes = [...e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && (document.activeElement === first || document.activeElement === e.currentTarget)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  const placement =
    variant === "center"
      ? "m-auto w-[min(32rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] rounded-lg"
      : cx("my-0 h-dvh max-h-dvh w-[min(22rem,88vw)]", variant === "drawer-right" ? "ml-auto mr-0 border-l" : "ml-0 mr-auto border-r");

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      tabIndex={-1}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={onKeyDown}
      className={cx(
        "border-line bg-surface p-0 text-fg shadow-[var(--shadow-card)] outline-none backdrop:bg-ink/75 open:flex open:flex-col",
        variant === "center" && "border",
        placement,
        className,
      )}
    >
      {open ? (
        <>
          <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div>
              <h2 id={titleId} className="text-lg font-semibold">
                {title}
              </h2>
              {description ? (
                <div id={descId} className="mt-1 text-sm text-muted">
                  {description}
                </div>
              ) : null}
            </div>
            <IconButton icon="close" label="Close" size="sm" onClick={onClose} className="-mr-1" />
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer ? <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer> : null}
        </>
      ) : null}
    </dialog>
  );
}

export function Drawer(props: Omit<DialogProps, "variant"> & { side?: "left" | "right" }) {
  const { side = "right", ...rest } = props;
  return <Dialog {...rest} variant={side === "right" ? "drawer-right" : "drawer-left"} />;
}
