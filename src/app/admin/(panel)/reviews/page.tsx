import type { Metadata } from "next";
import Link from "next/link";
import { safeLoad } from "@/components/admin/load";
import { ReviewActions } from "@/components/admin/moderation/moderation-actions";
import { DateTime, Forbidden, LoadError, PageHeader, table } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { requireAdminPage } from "@/server/security/admin-page";
import { listReviewsAdmin } from "@/server/services/admin/moderation";

export const metadata: Metadata = { title: "Reviews" };

const FILTERS = [
  { key: "pending", label: "Pending" },
  { key: "visible", label: "Visible" },
  { key: "hidden", label: "Hidden" },
  { key: "", label: "All" },
] as const;

export default async function ReviewsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireAdminPage("moderation.manage");
  if (!ctx.allowed) return <Forbidden need="moderation.manage" />;
  const sp = await searchParams;
  const status = typeof sp.status === "string" ? sp.status : "pending";
  const page = typeof sp.page === "string" ? sp.page : "1";
  const data = await safeLoad("reviews", () => listReviewsAdmin(ctx, { status: status || undefined, page }));
  const tone = { visible: "success", hidden: "neutral", pending: "warning" } as const;
  return (
    <>
      <PageHeader crumbs={[{ label: "Community" }, { label: "Reviews" }]} title="Reviews" description="Player ratings and comments. Reviews with links or flagged words arrive as pending. Only visible reviews count toward ratings." />
      <nav aria-label="Filter reviews" className="mb-4 flex flex-wrap gap-1">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={`/admin/reviews?status=${f.key}`}
            aria-current={status === f.key ? "page" : undefined}
            className={cx("rounded-sm px-3 py-1.5 text-sm", status === f.key ? "bg-raised text-fg" : "text-muted hover:bg-raised/60 hover:text-fg")}
          >
            {f.label}
          </Link>
        ))}
      </nav>
      {!data ? (
        <LoadError what="reviews" />
      ) : data.items.length === 0 ? (
        <EmptyState title={status === "pending" ? "Nothing waiting for review" : "No reviews here"} description={status === "pending" ? "New reviews that need moderation will appear here." : "Try another filter."} />
      ) : (
        <>
          <div className={table.wrap}>
            <table className={table.table}>
              <caption className={table.caption}>Reviews, newest first</caption>
              <thead>
                <tr>
                  <th scope="col" className={table.th}>Review</th>
                  <th scope="col" className={table.th}>Game</th>
                  <th scope="col" className={table.th}>Rating</th>
                  <th scope="col" className={table.th}>Status</th>
                  <th scope="col" className={table.th}>Date</th>
                  <th scope="col" className={`${table.th} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id} className={table.tr}>
                    <th scope="row" className={`${table.td} max-w-md font-normal`}>
                      <span className="block text-sm text-fg">{r.comment ?? <span className="text-faint">(rating only)</span>}</span>
                      <span className="text-xs text-faint">by {r.nickname ?? "anonymous"}</span>
                    </th>
                    <td className={table.td}>{r.game ? <Link href={`/admin/games/${r.game.id}/edit`} className="hover:text-frost">{r.game.title}</Link> : <span className="text-faint">(deleted)</span>}</td>
                    <td className={`${table.td} tabular-nums`}><span aria-label={`${r.rating} out of 5`}>{"★".repeat(r.rating)}<span className="text-faint">{"★".repeat(5 - r.rating)}</span></span></td>
                    <td className={table.td}><Badge tone={tone[r.status]}>{r.status}</Badge></td>
                    <td className={`${table.td} whitespace-nowrap text-xs text-muted`}><DateTime iso={r.createdAt} /></td>
                    <td className={`${table.td} text-right`}><ReviewActions id={r.id} status={r.status} label={`${r.rating}-star review on ${r.game?.title ?? "a deleted game"}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination className="mt-4" page={data.page} totalPages={data.totalPages} hrefFor={(p) => `/admin/reviews?status=${status}&page=${p}`} />
        </>
      )}
    </>
  );
}
