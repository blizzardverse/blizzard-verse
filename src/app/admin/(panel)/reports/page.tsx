import type { Metadata } from "next";
import Link from "next/link";
import { safeLoad } from "@/components/admin/load";
import { ReportActions, ScoreActions } from "@/components/admin/moderation/moderation-actions";
import { DateTime, Forbidden, LoadError, PageHeader, table } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { formatDuration, formatNumber } from "@/lib/format";
import { requireAdminPage } from "@/server/security/admin-page";
import { listLeaderboardAdmin, listReportsAdmin } from "@/server/services/admin/moderation";

export const metadata: Metadata = { title: "Reports & scores" };

const REASON: Record<string, string> = { broken: "Broken", inappropriate: "Inappropriate", copyright: "Copyright", performance: "Performance", other: "Other" };

function Filters({ base, current, options }: { base: string; current: string; options: { key: string; label: string }[] }) {
  return (
    <nav aria-label="Filter" className="mb-4 flex flex-wrap gap-1">
      {options.map((f) => (
        <Link key={f.key} href={`${base}&status=${f.key}`} aria-current={current === f.key ? "page" : undefined} className={cx("rounded-sm px-3 py-1.5 text-sm", current === f.key ? "bg-raised text-fg" : "text-muted hover:bg-raised/60 hover:text-fg")}>
          {f.label}
        </Link>
      ))}
    </nav>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireAdminPage("moderation.manage");
  if (!ctx.allowed) return <Forbidden need="moderation.manage" />;
  const sp = await searchParams;
  const tab = sp.tab === "scores" ? "scores" : "reports";
  const page = typeof sp.page === "string" ? sp.page : "1";
  const status = typeof sp.status === "string" ? sp.status : tab === "scores" ? "flagged" : "open";

  return (
    <>
      <PageHeader crumbs={[{ label: "Community" }, { label: "Reports & scores" }]} title="Reports & scores" description="Player reports about games, and leaderboard scores flagged by anti-cheat checks." />
      <div role="tablist" aria-label="Moderation queues" className="mb-4 flex gap-1 border-b border-line">
        {(["reports", "scores"] as const).map((t) => (
          <Link
            key={t}
            role="tab"
            aria-selected={tab === t}
            href={`/admin/reports?tab=${t}`}
            className={cx("-mb-px flex h-11 items-center border-b-2 px-3 text-sm font-medium", tab === t ? "border-frost text-fg" : "border-transparent text-muted hover:text-fg")}
          >
            {t === "reports" ? "Game reports" : "Flagged scores"}
          </Link>
        ))}
      </div>
      <div role="tabpanel">{tab === "reports" ? <ReportsTab ctx={ctx} status={status} page={page} /> : <ScoresTab ctx={ctx} status={status} page={page} />}</div>
    </>
  );
}

type Ctx = Awaited<ReturnType<typeof requireAdminPage>>;

async function ReportsTab({ ctx, status, page }: { ctx: Ctx; status: string; page: string }) {
  const data = await safeLoad("reports", () => listReportsAdmin(ctx, { status: status || undefined, page }));
  const tone = { open: "warning", resolved: "success", dismissed: "neutral" } as const;
  return (
    <>
      <Filters base="/admin/reports?tab=reports" current={status} options={[{ key: "open", label: "Open" }, { key: "resolved", label: "Resolved" }, { key: "dismissed", label: "Dismissed" }, { key: "", label: "All" }]} />
      {!data ? (
        <LoadError what="reports" />
      ) : data.items.length === 0 ? (
        <EmptyState title={status === "open" ? "No open reports" : "No reports here"} description="Reports submitted by players from game pages appear here." />
      ) : (
        <>
          <div className={table.wrap}>
            <table className={table.table}>
              <caption className={table.caption}>Game reports, newest first</caption>
              <thead>
                <tr>
                  <th scope="col" className={table.th}>Report</th>
                  <th scope="col" className={table.th}>Game</th>
                  <th scope="col" className={table.th}>Status</th>
                  <th scope="col" className={table.th}>Received</th>
                  <th scope="col" className={`${table.th} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id} className={table.tr}>
                    <th scope="row" className={`${table.td} max-w-md font-normal`}>
                      <span className="font-medium">{REASON[r.reason] ?? r.reason}</span>
                      {r.details ? <span className="block text-sm text-muted">{r.details}</span> : null}
                      {r.note ? <span className="mt-1 block text-xs text-faint">Note: {r.note}</span> : null}
                    </th>
                    <td className={table.td}>{r.game ? <Link href={`/admin/games/${r.game.id}/edit`} className="hover:text-frost">{r.game.title}</Link> : <span className="text-faint">(deleted)</span>}</td>
                    <td className={table.td}>
                      <Badge tone={tone[r.status]}>{r.status}</Badge>
                      {r.resolvedByEmail ? <span className="mt-1 block text-xs text-faint">by {r.resolvedByEmail}</span> : null}
                    </td>
                    <td className={`${table.td} whitespace-nowrap text-xs text-muted`}><DateTime iso={r.createdAt} /></td>
                    <td className={`${table.td} text-right`}><ReportActions id={r.id} status={r.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination className="mt-4" page={data.page} totalPages={data.totalPages} hrefFor={(p) => `/admin/reports?tab=reports&status=${status}&page=${p}`} />
        </>
      )}
    </>
  );
}

async function ScoresTab({ ctx, status, page }: { ctx: Ctx; status: string; page: string }) {
  const data = await safeLoad("leaderboard", () => listLeaderboardAdmin(ctx, { status, page }));
  const tone = { accepted: "success", flagged: "warning", rejected: "danger" } as const;
  return (
    <>
      <Filters base="/admin/reports?tab=scores" current={status} options={[{ key: "flagged", label: "Flagged" }, { key: "accepted", label: "Accepted" }, { key: "rejected", label: "Rejected" }]} />
      {!data ? (
        <LoadError what="leaderboard entries" />
      ) : data.items.length === 0 ? (
        <EmptyState title={status === "flagged" ? "No flagged scores" : "No scores here"} description="Scores that fail plausibility checks (too fast, too high) are held here instead of appearing on leaderboards." />
      ) : (
        <>
          <div className={table.wrap}>
            <table className={table.table}>
              <caption className={table.caption}>Leaderboard entries</caption>
              <thead>
                <tr>
                  <th scope="col" className={table.th}>Player</th>
                  <th scope="col" className={table.th}>Game</th>
                  <th scope="col" className={`${table.th} text-right`}>Score</th>
                  <th scope="col" className={`${table.th} text-right`}>Run length</th>
                  <th scope="col" className={table.th}>Flags</th>
                  <th scope="col" className={table.th}>Status</th>
                  <th scope="col" className={`${table.th} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((s) => (
                  <tr key={s.id} className={table.tr}>
                    <th scope="row" className={`${table.td} font-normal`}>
                      {s.nickname}
                      <span className="block text-xs text-faint"><DateTime iso={s.createdAt} /></span>
                    </th>
                    <td className={table.td}>{s.game?.title ?? <span className="text-faint">(deleted)</span>}</td>
                    <td className={`${table.td} text-right tabular-nums`}>{formatNumber(s.score)}{s.verified ? <span className="ml-1 text-xs text-success">verified</span> : null}</td>
                    <td className={`${table.td} text-right tabular-nums`}>{formatDuration(s.durationMs)}</td>
                    <td className={`${table.td} text-xs text-muted`}>{s.flags.length ? s.flags.join(", ") : "—"}</td>
                    <td className={table.td}><Badge tone={tone[s.status]}>{s.status}</Badge></td>
                    <td className={`${table.td} text-right`}><ScoreActions id={s.id} status={s.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination className="mt-4" page={data.page} totalPages={data.totalPages} hrefFor={(p) => `/admin/reports?tab=scores&status=${status}&page=${p}`} />
        </>
      )}
    </>
  );
}
