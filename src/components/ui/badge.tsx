import type { ReactNode } from "react";
import { cx } from "./cx";

export type BadgeTone = "neutral" | "frost" | "ember" | "success" | "danger" | "warning";

const tones: Record<BadgeTone, string> = {
  neutral: "bg-raised text-muted border-line",
  frost: "bg-frost-soft text-frost border-frost/25",
  ember: "bg-ember-soft text-ember border-ember/25",
  success: "bg-success-soft text-success border-success/25",
  danger: "bg-danger-soft text-danger border-danger/25",
  warning: "bg-warning/10 text-warning border-warning/25",
};

export function Badge({ tone = "neutral", children, className }: { tone?: BadgeTone; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex h-6 items-center gap-1 rounded-[4px] border px-2 text-xs font-medium leading-none", tones[tone], className)}>
      {children}
    </span>
  );
}
