import type { Metadata } from "next";
import Link from "next/link";
import { BarList, TrendChart } from "@/components/admin/charts";
import { safeLoad } from "@/components/admin/load";
import { DateTime, LoadError, Notice, PageHeader, Panel, fmtBytes } from "@/components/admin/ui";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { formatDuration, formatNumber } from "@/lib/format";
import { requireAdminPage } from "@/server/security/admin-page";
import { dashboardMetrics, resolveRange } from "@/server/services/admin/analytics";
import { recentAudit } from "@/server/services/admin/audit-logs";
import { GAME_STATUS_INFO } from "@/server/services/admin/constants";
import { gameStatusCounts } from "@/server/services/admin/games";
import { moderationQueueCounts } from "@/server/services/admin/moderation";
import { dateRangeQuerySchema } from "@/server/services/admin/schemas";

export const metadata: Metadata = { title: "Dashboard" };

const PRESETS = [7, 30, 90] as const;

function Stat({ label, value, definition, sub }: { label: string; value: string; definition?: string; sub?: string }) {
  return (
    <div className="rounded-md border border-line bg-surface px-4 py-3.5">
      <dt className="flex items-center gap-1.5 text-[0.8125rem] text-muted">
        {label}
        {definition ? (
          <span className="group relative inline-flex">
            <button type="button" className="grid size-4 place-items-center rounded-full border border-line-strong text-[0.625rem] text-faint hover:text-fg" aria-describedby={undefined}>
              ?<span className="sr-only">Definition of {label}: {definition}</span>
            </button>
            <span role="tooltip" aria-hidden className="pointer-events-none absolute left-1/2 top-6 z-20 hidden w-64 -translate-x-1/2 rounded-sm border border-line-strong bg-raised px-2.5 py-2 text-xs text-fg shadow-[var(--shadow-card)] group-focus-within:block group-hover:block">
              {definition}
            </span>
          </span>
        ) : null}
      </dt>
      <dd className="mt-1 font-display text-2xl font-semibold tabular-nums tracking-tight text-fg">{value}</dd>
      {sub ? <dd className="mt-0.5 text-xs text-faint">{sub}</dd> : null}
    </div>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireAdminPage();
  const raw = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const q = dateRangeQuerySchema.parse(raw);
  let range: ReturnType<typeof resolveRange>;
  try {
    range = resolveRange(q.from, q.to);
  } catch {
    range = resolveRange();
  }
  const has = (p: Parameters<typeof ctx.permissions.has>[0]) => ctx.permissions.has(p);
  const [metrics, audit, counts, queue] = await Promise.all([
    has("analytics.read") ? safeLoad("dashboard metrics", () => dashboardMetrics(ctx, { from: range.from, to: range.to })) : Promise.resolve(undefined),
    has("audit.read") ? safeLoad("recent audit", () => recentAudit(ctx, 8)) : Promise.resolve(undefined),
    has("games.read") && !has("analytics.read") ? safeLoad("game counts", () => gameStatusCounts(ctx)) : Promise.resolve(undefined),
    has("moderation.manage") ? safeLoad("moderation queue", () => moderationQueueCounts(ctx)) : Promise.resolve(undefined),
  ]);

  const presetHref = (days: number) => {
    const to = new Date();
    const from = new Date(to.getTime() - (days - 1) * 86_400_000);
    return `/admin/dashboard?from=${from.toISOString().slice(0, 10)}&to=${to.toISOString().slice(0, 10)}`;
  };
  const days = Math.round((new Date(range.to).getTime() - new Date(range.from).getTime()) / 86_400_000) + 1;

  return (
    <>
      <PageHeader title={`Welcome back, ${ctx.user.name.split(" ")[0] ?? ctx.user.name}`} description="Catalog health, player activity and what needs attention." />

      {has("moderation.manage") ? (
        <section aria-label="Needs attention" className="mb-5 flex flex-wrap gap-2">
          {[
            { label: "Open reports", n: queue?.openReports, href: "/admin/reports" },
            { label: "Pending reviews", n: queue?.pendingReviews, href: "/admin/reviews?status=pending" },
            { label: "Flagged scores", n: queue?.flaggedScores, href: "/admin/reports?tab=scores" },
          ].map((x) => (
            <Link key={x.label} href={x.href} className="flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-2 text-sm hover:border-line-strong">
              <span className={`tabular-nums font-semibold ${x.n ? "text-warning" : "text-fg"}`}>{x.n === null || x.n === undefined ? "—" : formatNumber(x.n)}</span>
              <span className="text-muted">{x.label}</span>
            </Link>
          ))}
        </section>
      ) : null}

      {has("analytics.read") ? (
        <>
          <form method="get" className="mb-5 flex flex-wrap items-end gap-2 rounded-md border border-line bg-surface p-3" aria-label="Date range">
            <div className="flex flex-col gap-1">
              <label htmlFor="dash-from" className="text-xs text-muted">From</label>
              <Input id="dash-from" type="date" name="from" defaultValue={range.from} className="w-40" />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="dash-to" className="text-xs text-muted">To</label>
              <Input id="dash-to" type="date" name="to" defaultValue={range.to} className="w-40" />
            </div>
            <button type="submit" className={buttonClasses("secondary", "md")}>Apply</button>
            <span className="mx-1 hidden h-6 w-px bg-line sm:block" aria-hidden />
            {PRESETS.map((d) => (
              <Link key={d} href={presetHref(d)} className={buttonClasses(days === d ? "quiet" : "ghost", "sm")} aria-current={days === d ? "true" : undefined}>
                Last {d} days
              </Link>
            ))}
            <span className="ml-auto text-xs text-faint">All dates UTC</span>
          </form>

          {metrics === null ? (
            <LoadError what="dashboard metrics" />
          ) : metrics ? (
            <div className="flex flex-col gap-5">
              <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label="Game launches" value={formatNumber(metrics.launches)} definition={metrics.definitions.launches} />
                <Stat label="Unique visitors" value={formatNumber(metrics.uniqueVisitors)} definition={metrics.definitions.uniqueVisitors} />
                <Stat label="Play sessions" value={formatNumber(metrics.sessions.count)} definition={metrics.definitions.sessions} />
                <Stat
                  label="Avg. session length"
                  value={metrics.sessions.avgDurationMs !== null ? formatDuration(metrics.sessions.avgDurationMs) : "—"}
                  definition={metrics.definitions.avgSessionDurationMs}
                  sub={metrics.sessions.avgDurationMs === null ? "No completed sessions in range" : undefined}
                />
              </dl>

              <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
                <Panel title="Daily activity" description={metrics.definitions.daily}>
                  {metrics.daily.some((d) => d.counts.game_launch || d.counts.game_session_start || d.counts.game_impression) ? (
                    <TrendChart
                      title="Daily launches and sessions"
                      series={[
                        { name: "Launches", tone: "frost", points: metrics.daily.map((d) => ({ label: d.day, value: d.counts.game_launch })) },
                        { name: "Sessions", tone: "ember", points: metrics.daily.map((d) => ({ label: d.day, value: d.counts.game_session_start })) },
                      ]}
                    />
                  ) : (
                    <EmptyState title="No activity in this range" description="Events appear here once players launch games (and, in opt-in mode, accept analytics)." icon="clock" as="h3" />
                  )}
                </Panel>
                <Panel title="Catalog">
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                    {(["published", "scheduled", "draft", "unpublished", "archived"] as const).map((s) => (
                      <div key={s} className="flex justify-between gap-2 border-b border-line/60 pb-1.5">
                        <dt className="text-muted">{GAME_STATUS_INFO[s].label}</dt>
                        <dd className="tabular-nums text-fg">{formatNumber(metrics.games[s] ?? 0)}</dd>
                      </div>
                    ))}
                    <div className="flex justify-between gap-2 pb-1.5">
                      <dt className="font-medium text-fg">Total</dt>
                      <dd className="tabular-nums font-medium text-fg">{formatNumber(metrics.games.total)}</dd>
                    </div>
                  </dl>
                  <h3 className="mt-5 text-xs font-semibold uppercase tracking-wide text-faint">Storage</h3>
                  <p className="mt-1 text-sm text-fg" title={metrics.definitions.storage}>
                    {metrics.storage ? `${formatNumber(metrics.storage.objects)} objects · ${fmtBytes(metrics.storage.bytes)}` : "Not reported by this storage driver."}
                  </p>
                  <p className="mt-1 text-xs text-faint">Raw events kept {metrics.rawRetentionDays} days; daily rollups kept long-term.</p>
                </Panel>
              </div>

              <div className="grid gap-5 lg:grid-cols-3">
                <Panel title="Top games" description={metrics.definitions.topGames}>
                  {metrics.topGames.length ? (
                    <BarList title="Top games by launches" unit="launches" items={metrics.topGames.map((g) => ({ label: g.title || g.slug || "(deleted game)", value: g.launches, href: `/admin/games/${g.id}/edit` }))} />
                  ) : (
                    <p className="text-sm text-muted">No launches recorded in this range.</p>
                  )}
                </Panel>
                <Panel title="Top categories" description={metrics.definitions.topCategories}>
                  {metrics.topCategories.length ? (
                    <BarList title="Top categories by launches" unit="launches" items={metrics.topCategories.map((c) => ({ label: c.name || c.slug, value: c.launches }))} />
                  ) : (
                    <p className="text-sm text-muted">No category activity in this range.</p>
                  )}
                </Panel>
                <Panel title="Top searches" description={metrics.definitions.searchTopTerms}>
                  {metrics.searchTopTerms.length ? (
                    <BarList title="Top search terms" unit="searches" items={metrics.searchTopTerms.slice(0, 10).map((t) => ({ label: t.term, value: t.count }))} />
                  ) : (
                    <p className="text-sm text-muted">No searches recorded in this range.</p>
                  )}
                </Panel>
              </div>

              <details className="rounded-md border border-line bg-surface px-4 py-3 text-sm">
                <summary className="cursor-pointer font-medium text-fg">Metric definitions</summary>
                <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                  {Object.entries(metrics.definitions).map(([k, v]) => (
                    <div key={k}>
                      <dt className="font-medium text-fg">{k}</dt>
                      <dd className="text-muted">{v}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            </div>
          ) : null}
        </>
      ) : counts ? (
        <Panel title="Catalog">
          <dl className="flex flex-wrap gap-6 text-sm">
            {Object.entries(counts).map(([k, v]) => (
              <div key={k}>
                <dt className="capitalize text-muted">{k}</dt>
                <dd className="font-display text-xl font-semibold tabular-nums text-fg">{formatNumber(v)}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      ) : (
        <Notice>Your role doesn&apos;t include analytics. Use the navigation to get to the areas you manage.</Notice>
      )}

      {audit !== undefined ? (
        <Panel className="mt-5" title="Recent activity" actions={<Link href="/admin/audit-logs" className="text-sm text-frost underline-offset-4 hover:underline">Full audit log</Link>}>
          {audit === null ? (
            <LoadError what="recent activity" />
          ) : audit.length === 0 ? (
            <p className="text-sm text-muted">No admin activity recorded yet.</p>
          ) : (
            <ol className="divide-y divide-line/70">
              {audit.map((a) => (
                <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 text-sm">
                  <span>
                    <code className="text-[0.8125rem] text-frost">{a.action}</code>{" "}
                    <span className="text-muted">by {a.actorEmail ?? "system"}{a.targetType ? ` on ${a.targetType}` : ""}</span>
                  </span>
                  <span className="text-xs text-faint"><DateTime iso={a.createdAt} /></span>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      ) : null}
    </>
  );
}
