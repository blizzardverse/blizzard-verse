import type { Metadata } from "next";
import Link from "next/link";
import { BarList, TrendChart } from "@/components/admin/charts";
import { safeLoad } from "@/components/admin/load";
import { Forbidden, LoadError, PageHeader, Panel, table } from "@/components/admin/ui";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/input";
import { formatDuration, formatNumber } from "@/lib/format";
import { ANALYTICS_EVENTS } from "@/server/models/types";
import { requireAdminPage } from "@/server/security/admin-page";
import { analyticsReport } from "@/server/services/admin/analytics";
import { searchGameRefs } from "@/server/services/admin/lookup";

export const metadata: Metadata = { title: "Analytics" };

const EVENT_LABEL: Record<string, string> = {
  game_impression: "Game card impressions",
  game_launch: "Game launches",
  game_session_start: "Play sessions started",
  game_session_end: "Play sessions ended",
  game_fullscreen: "Fullscreen toggles",
  favorite_added: "Favorites added",
  favorite_removed: "Favorites removed",
  search_performed: "Searches",
  category_view: "Category views",
  game_rating_submitted: "Ratings submitted",
  score_submitted: "Scores submitted",
};

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireAdminPage("analytics.read");
  if (!ctx.allowed) return <Forbidden need="analytics.read" />;
  const raw = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])) as Record<string, string | undefined>;
  const [report, games] = await Promise.all([safeLoad("analytics", () => analyticsReport(ctx, raw)), safeLoad("game list", () => searchGameRefs(ctx, "", 50))]);
  const qs = new URLSearchParams();
  if (report) {
    qs.set("from", report.from);
    qs.set("to", report.to);
    if (report.event) qs.set("event", report.event);
    if (report.game) qs.set("gameId", report.game.id);
  }
  const gameOptions = [...(games ?? [])];
  if (report?.game && !gameOptions.some((g) => g.id === report.game?.id)) gameOptions.unshift({ id: report.game.id, title: report.game.label, slug: "", status: "published", thumbnail: null });

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Overview" }, { label: "Analytics" }]}
        title="Analytics"
        description="First-party, cookieless event counts from daily rollups (UTC). Players in opt-in mode are only counted after consenting."
        actions={report ? <a href={`/api/admin/analytics/export?${qs}`} className={buttonClasses("secondary", "md")} download>Export CSV</a> : null}
      />
      <form method="get" className="mb-5 grid gap-2 rounded-md border border-line bg-surface p-3 sm:grid-cols-2 lg:grid-cols-[10rem_10rem_1fr_1fr_auto]" aria-label="Analytics filters">
        <div className="flex flex-col gap-1">
          <label htmlFor="an-from" className="text-xs text-muted">From</label>
          <Input id="an-from" type="date" name="from" defaultValue={report?.from ?? raw.from ?? ""} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="an-to" className="text-xs text-muted">To</label>
          <Input id="an-to" type="date" name="to" defaultValue={report?.to ?? raw.to ?? ""} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="an-event" className="text-xs text-muted">Event</label>
          <Select id="an-event" name="event" defaultValue={report?.event ?? ""}>
            <option value="">All events</option>
            {ANALYTICS_EVENTS.map((e) => <option key={e} value={e}>{EVENT_LABEL[e] ?? e}</option>)}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="an-game" className="text-xs text-muted">Game</label>
          <Select id="an-game" name="gameId" defaultValue={report?.game?.id ?? ""}>
            <option value="">All games</option>
            {gameOptions.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
          </Select>
        </div>
        <div className="flex items-end gap-2">
          <button type="submit" className={buttonClasses("secondary", "md")}>Apply</button>
          <Link href="/admin/analytics" className={buttonClasses("ghost", "md")}>Reset</Link>
        </div>
      </form>

      {!report ? (
        <LoadError what="analytics" />
      ) : (
        <div className="flex flex-col gap-5">
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: report.event ? EVENT_LABEL[report.event] ?? report.event : "Events", value: formatNumber(report.totals.events) },
              { label: "Unique visitors", value: report.totals.uniqueVisitors < 0 ? "n/a per game" : formatNumber(report.totals.uniqueVisitors) },
              { label: "Play sessions ended", value: formatNumber(report.totals.sessions) },
              { label: "Avg. session length", value: report.totals.avgSessionMs !== null ? formatDuration(report.totals.avgSessionMs) : "—" },
            ].map((s) => (
              <div key={s.label} className="rounded-md border border-line bg-surface px-4 py-3.5">
                <dt className="text-[0.8125rem] text-muted">{s.label}</dt>
                <dd className="mt-1 font-display text-2xl font-semibold tabular-nums text-fg">{s.value}</dd>
              </div>
            ))}
          </dl>
          <Panel title="Daily trend" description={`${report.event ? EVENT_LABEL[report.event] ?? report.event : "All events"}${report.game ? ` · ${report.game.label}` : ""} · ${report.from} to ${report.to}`}>
            {report.totals.events > 0 ? (
              <TrendChart title="Events per day" series={[{ name: report.event ? EVENT_LABEL[report.event] ?? report.event : "Events", tone: "frost", points: report.daily.map((d) => ({ label: d.day, value: d.count })) }]} />
            ) : (
              <EmptyState title="No events in this range" description="Try a wider date range or a different filter. Raw events are rolled up daily by the analytics job." icon="clock" as="h3" />
            )}
          </Panel>
          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="By event">
              {report.byEvent.length === 0 ? (
                <p className="text-sm text-muted">No events.</p>
              ) : (
                <table className={table.table}>
                  <caption className={table.caption}>Event totals for the range</caption>
                  <thead>
                    <tr>
                      <th scope="col" className={table.th}>Event</th>
                      <th scope="col" className={`${table.th} text-right`}>Count</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.byEvent.map((e) => (
                      <tr key={e.name} className={table.tr}>
                        <th scope="row" className={`${table.td} font-normal`}>
                          <Link href={`/admin/analytics?${new URLSearchParams({ from: report.from, to: report.to, event: e.name, ...(report.game ? { gameId: report.game.id } : {}) })}`} className="hover:text-frost">
                            {EVENT_LABEL[e.name] ?? e.name}
                          </Link>
                          <span className="block text-xs text-faint">{e.name}</span>
                        </th>
                        <td className={`${table.td} text-right tabular-nums`}>{formatNumber(e.count)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
            <Panel title="By game" description={report.event ? EVENT_LABEL[report.event] ?? report.event : "All game events"}>
              {report.byGame.length === 0 ? (
                <p className="text-sm text-muted">No game-level events.</p>
              ) : (
                <BarList
                  title="Events by game"
                  unit="events"
                  items={report.byGame.map((g) => ({ label: g.title, value: g.count, href: g.id ? `/admin/analytics?${new URLSearchParams({ from: report.from, to: report.to, gameId: g.id, ...(report.event ? { event: report.event } : {}) })}` : undefined }))}
                />
              )}
            </Panel>
          </div>
        </div>
      )}
    </>
  );
}
