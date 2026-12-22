/** Server-safe admin presentational helpers (no hooks). */
import Link from "next/link";
import type { ReactNode } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Breadcrumbs, type Crumb } from "@/components/ui/breadcrumbs";
import { cx } from "@/components/ui/cx";
import { ErrorState } from "@/components/ui/empty-state";
import type { GameStatus, Permission } from "@/server/models/types";
import { GAME_STATUS_INFO, PERMISSION_INFO } from "@/server/services/admin/constants";
import { AdminIcon } from "./admin-icons";

export function PageHeader({ crumbs, title, description, actions }: { crumbs?: Crumb[]; title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3">
      {crumbs && crumbs.length ? <Breadcrumbs items={[{ label: "Admin", href: "/admin/dashboard" }, ...crumbs]} className="text-[0.8125rem]" /> : null}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-fg">{title}</h1>
          {description ? <p className="mt-1 max-w-3xl text-sm text-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}

export function Panel({ title, description, actions, children, className, id }: { title?: string; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} aria-labelledby={title && id ? `${id}-title` : undefined} className={cx("rounded-md border border-line bg-surface", className)}>
      {title || actions ? (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="min-w-0">
            {title ? (
              <h2 id={id ? `${id}-title` : undefined} className="text-[0.9375rem] font-semibold text-fg">
                {title}
              </h2>
            ) : null}
            {description ? <p className="mt-0.5 text-[0.8125rem] text-muted">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className="px-4 py-4 sm:px-5">{children}</div>
    </section>
  );
}

/** 403 state rendered by pages when the session lacks a permission. */
export function Forbidden({ need }: { need?: Permission | Permission[] }) {
  const list = need ? (Array.isArray(need) ? need : [need]) : [];
  return (
    <div className="mx-auto mt-10 max-w-lg rounded-md border border-line bg-surface p-8">
      <span className="grid size-11 place-items-center rounded-md bg-danger-soft text-danger">
        <AdminIcon name="lock" size={22} />
      </span>
      <h1 className="mt-4 text-xl font-semibold text-fg">You don&apos;t have access to this page</h1>
      <p className="mt-2 text-sm text-muted">
        Your role doesn&apos;t include {list.length ? list.map((p) => `“${PERMISSION_INFO[p].label}”`).join(" and ") : "the required permission"}. Ask an owner or an
        admin who manages users to update your role.
      </p>
      <p className="mt-1 text-xs text-faint">Error 403</p>
      <Link href="/admin/dashboard" className="mt-5 inline-flex h-9 items-center rounded-sm border border-line-strong bg-raised px-3 text-sm text-fg hover:bg-line">
        Back to dashboard
      </Link>
    </div>
  );
}

export function LoadError({ what, detail }: { what: string; detail?: string }) {
  return (
    <ErrorState
      title={`Couldn't load ${what}`}
      description={detail ?? "The database didn't respond. Reload the page to try again; if it keeps failing, check the server logs."}
    />
  );
}

const STATUS_TONE: Record<string, BadgeTone> = { neutral: "neutral", success: "success", warning: "warning", info: "frost", muted: "neutral" };

export function GameStatusBadge({ status }: { status: GameStatus }) {
  const info = GAME_STATUS_INFO[status];
  return <Badge tone={STATUS_TONE[info.tone] ?? "neutral"}>{info.label}</Badge>;
}

export function Tone({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return <Badge tone={tone}>{children}</Badge>;
}

/** Deterministic UTC formatting (identical on server and client; no hydration drift). */
const dtf = new Intl.DateTimeFormat("en-GB", { year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "UTC", hour12: false });
const df = new Intl.DateTimeFormat("en-GB", { year: "numeric", month: "short", day: "2-digit", timeZone: "UTC" });

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : `${dtf.format(d)} UTC`;
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : df.format(d);
}

export function DateTime({ iso, dateOnly }: { iso: string | null | undefined; dateOnly?: boolean }) {
  if (!iso) return <span className="text-faint">—</span>;
  return <time dateTime={iso}>{dateOnly ? fmtDate(iso) : fmtDateTime(iso)}</time>;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/* Table primitives: consistent, accessible (caption + th scope). */
export const table = {
  wrap: "overflow-x-auto rounded-md border border-line bg-surface",
  table: "w-full border-collapse text-left text-sm",
  caption: "sr-only",
  th: "whitespace-nowrap border-b border-line bg-surface px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-faint first:pl-4 last:pr-4",
  td: "border-b border-line/70 px-3 py-2.5 align-middle text-fg first:pl-4 last:pr-4",
  tr: "transition-colors hover:bg-raised/40",
};

export function KeyValue({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
      {items.map((i) => (
        <div key={i.label} className="contents">
          <dt className="text-muted">{i.label}</dt>
          <dd className="min-w-0 text-fg">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Notice({ tone = "info", children, className }: { tone?: "info" | "warning" | "danger" | "success"; children: ReactNode; className?: string }) {
  const styles = {
    info: "border-frost/25 bg-frost-soft text-fg",
    warning: "border-warning/30 bg-warning/10 text-fg",
    danger: "border-danger/30 bg-danger-soft text-fg",
    success: "border-success/30 bg-success-soft text-fg",
  }[tone];
  const icon = tone === "success" ? "check" : tone === "info" ? "info" : "alert";
  const iconColor = { info: "text-frost", warning: "text-warning", danger: "text-danger", success: "text-success" }[tone];
  return (
    <div className={cx("flex items-start gap-2.5 rounded-md border px-3.5 py-2.5 text-sm", styles, className)}>
      <AdminIcon name={icon} size={17} className={cx("mt-0.5 shrink-0", iconColor)} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
