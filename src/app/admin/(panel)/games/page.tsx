import type { Metadata } from "next";
import Link from "next/link";
import { GameRowActions } from "@/components/admin/games/game-row-actions";
import { safeLoad } from "@/components/admin/load";
import { DateTime, Forbidden, GameStatusBadge, LoadError, PageHeader, table } from "@/components/admin/ui";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { formatNumber } from "@/lib/format";
import { requireAdminPage } from "@/server/security/admin-page";
import { categoryOptions } from "@/server/services/admin/categories";
import { GAME_STATUS_INFO } from "@/server/services/admin/constants";
import { listGamesAdmin } from "@/server/services/admin/games";
import { GAME_SORTS, GAME_STATUSES, gameListQuerySchema } from "@/server/services/admin/schemas";

export const metadata: Metadata = { title: "Games" };

const SORT_LABEL: Record<(typeof GAME_SORTS)[number], string> = {
  updated: "Recently updated",
  created: "Recently created",
  title: "Title A–Z",
  plays: "Most played",
  priority: "Editorial priority",
};

export default async function GamesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireAdminPage("games.read");
  if (!ctx.allowed) return <Forbidden need="games.read" />;
  const raw = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const q = gameListQuerySchema.parse(raw);
  const [data, cats] = await Promise.all([safeLoad("games", () => listGamesAdmin(ctx, raw)), safeLoad("categories", () => categoryOptions(ctx))]);
  // games.write_own admins see every game read-only; row actions are limited to their own (row.canEdit).
  const canWrite = ctx.permissions.has("games.write") || ctx.permissions.has("games.write_own");
  const filtered = Boolean(q.q || q.status || q.category);

  const hrefFor = (page: number) => {
    const p = new URLSearchParams();
    if (q.q) p.set("q", q.q);
    if (q.status) p.set("status", q.status);
    if (q.category) p.set("category", q.category);
    if (q.sort !== "updated") p.set("sort", q.sort);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return `/admin/games${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Catalog" }, { label: "Games" }]}
        title="Games"
        description="Every game in the catalog, in any status. Public pages only show published games."
        actions={canWrite ? <Link href="/admin/games/new" className={buttonClasses("primary", "md")}>New game</Link> : null}
      />
      <form method="get" role="search" aria-label="Filter games" className="mb-4 grid gap-2 rounded-md border border-line bg-surface p-3 sm:grid-cols-2 lg:grid-cols-[1fr_11rem_13rem_12rem_auto]">
        <label className="sr-only" htmlFor="games-q">Search by title or slug</label>
        <Input id="games-q" name="q" defaultValue={q.q ?? ""} placeholder="Search title or slug…" maxLength={80} />
        <label className="sr-only" htmlFor="games-status">Status</label>
        <Select id="games-status" name="status" defaultValue={q.status ?? ""}>
          <option value="">All statuses</option>
          {GAME_STATUSES.map((s) => (
            <option key={s} value={s}>{GAME_STATUS_INFO[s].label}</option>
          ))}
        </Select>
        <label className="sr-only" htmlFor="games-category">Category</label>
        <Select id="games-category" name="category" defaultValue={q.category ?? ""}>
          <option value="">All categories</option>
          {(cats ?? []).map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </Select>
        <label className="sr-only" htmlFor="games-sort">Sort</label>
        <Select id="games-sort" name="sort" defaultValue={q.sort}>
          {GAME_SORTS.map((s) => (
            <option key={s} value={s}>{SORT_LABEL[s]}</option>
          ))}
        </Select>
        <div className="flex gap-2">
          <button type="submit" className={buttonClasses("secondary", "md")}>Apply</button>
          {filtered ? <Link href="/admin/games" className={buttonClasses("ghost", "md")}>Reset</Link> : null}
        </div>
      </form>

      {!data ? (
        <LoadError what="games" />
      ) : data.items.length === 0 ? (
        filtered ? (
          <EmptyState title="No games match these filters" description="Try a different search or reset the filters." action={<Link href="/admin/games" className={buttonClasses("secondary", "sm")}>Reset filters</Link>} />
        ) : (
          <EmptyState
            title="No games yet"
            description="Create a game, then upload its ZIP package or add an allowlisted embed URL. Games stay drafts until you publish them."
            action={canWrite ? <Link href="/admin/games/new" className={buttonClasses("primary", "sm")}>New game</Link> : null}
          />
        )
      ) : (
        <>
          <p className="mb-2 text-sm text-muted" aria-live="polite">
            {formatNumber(data.total)} game{data.total === 1 ? "" : "s"}
            {data.totalPages > 1 ? ` · page ${data.page} of ${data.totalPages}` : ""}
          </p>
          <div className={table.wrap}>
            <table className={table.table}>
              <caption className={table.caption}>Games, sorted by {SORT_LABEL[q.sort].toLowerCase()}</caption>
              <thead>
                <tr>
                  <th scope="col" className={table.th}>Game</th>
                  <th scope="col" className={table.th}>Status</th>
                  <th scope="col" className={table.th}>Category</th>
                  <th scope="col" className={table.th}>Source</th>
                  <th scope="col" className={`${table.th} text-right`}>Plays</th>
                  <th scope="col" className={`${table.th} text-right`}>Rating</th>
                  <th scope="col" className={table.th}>Updated</th>
                  <th scope="col" className={`${table.th} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((g) => (
                  <tr key={g.id} className={table.tr}>
                    <th scope="row" className={`${table.td} font-normal`}>
                      <div className="flex min-w-56 items-center gap-3">
                        <div className="aspect-video w-16 shrink-0 overflow-hidden rounded-[4px] border border-line bg-sunken">
                          {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnail */}
                          {g.thumbnail ? <img src={g.thumbnail} alt="" className="h-full w-full object-cover" loading="lazy" /> : null}
                        </div>
                        <div className="min-w-0">
                          <Link href={`/admin/games/${g.id}/edit`} className="block truncate font-medium text-fg hover:text-frost">{g.title}</Link>
                          <span className="block truncate text-xs text-faint">/{g.slug}{g.flags.featured ? " · featured" : ""}{g.flags.editorsPick ? " · editor's pick" : ""}</span>
                        </div>
                      </div>
                    </th>
                    <td className={table.td}>
                      <GameStatusBadge status={g.status} />
                      {g.status === "scheduled" && g.publishAt ? <span className="mt-1 block text-xs text-muted"><DateTime iso={g.publishAt} /></span> : null}
                    </td>
                    <td className={`${table.td} text-muted`}>{g.category?.label ?? "—"}</td>
                    <td className={`${table.td} capitalize text-muted`}>{g.sourceType}</td>
                    <td className={`${table.td} text-right tabular-nums`}>{formatNumber(g.plays)}</td>
                    <td className={`${table.td} text-right tabular-nums`}>{g.rating ? `${g.rating.average.toFixed(1)} (${g.rating.count})` : "—"}</td>
                    <td className={`${table.td} whitespace-nowrap text-muted`}><DateTime iso={g.updatedAt} dateOnly /></td>
                    <td className={`${table.td} text-right`}><GameRowActions game={g} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination className="mt-4" page={data.page} totalPages={data.totalPages} hrefFor={hrefFor} />
        </>
      )}
    </>
  );
}
