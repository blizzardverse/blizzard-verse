import type { ReactNode } from "react";
import { cx } from "./cx";
import { Icon, type IconName } from "./icons";

interface StateProps {
  title: string;
  description?: ReactNode;
  icon?: IconName;
  action?: ReactNode;
  className?: string;
  /** Heading level for the title (keeps document outline correct). */
  as?: "h1" | "h2" | "h3";
}

export function EmptyState({ title, description, icon = "sparkle", action, className, as: H = "h2" }: StateProps) {
  return (
    <div className={cx("flex flex-col items-start gap-3 rounded-md border border-dashed border-line px-6 py-10 sm:px-10", className)}>
      <span className="grid size-10 place-items-center rounded-sm bg-raised text-muted">
        <Icon name={icon} />
      </span>
      <H className="text-lg font-semibold text-fg">{title}</H>
      {description ? <div className="max-w-prose text-sm text-muted">{description}</div> : null}
      {action ? <div className="mt-2 flex flex-wrap gap-2">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ title, description, action, className, as: H = "h2" }: Omit<StateProps, "icon">) {
  return (
    <div role="alert" className={cx("flex flex-col items-start gap-3 rounded-md border border-danger/30 bg-danger-soft px-6 py-8", className)}>
      <span className="flex items-center gap-2 text-danger">
        <Icon name="alert" />
        <H className="text-lg font-semibold">{title}</H>
      </span>
      {description ? <div className="max-w-prose text-sm text-fg/85">{description}</div> : null}
      {action ? <div className="mt-1 flex flex-wrap gap-2">{action}</div> : null}
    </div>
  );
}
