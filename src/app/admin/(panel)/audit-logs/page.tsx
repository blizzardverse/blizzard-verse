import type { Metadata } from "next";
import Link from "next/link";
import { RevealIp } from "@/components/admin/audit/reveal-ip";
import { safeLoad } from "@/components/admin/load";
import { DateTime, Forbidden, LoadError, PageHeader, table } from "@/components/admin/ui";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { formatNumber } from "@/lib/format";
import { requireAdminPage } from "@/server/security/admin-page";
import { listAuditLogs } from "@/server/services/admin/audit-logs";
import { auditQuerySchema } from "@/server/services/admin/schemas";

export const metadata: Metadata = { title: "Audit log" };

function metaText(meta: Record<string, string | number | boolean | null>): string {
  return Object.entries(meta)
    .filter(([, v]) => v !== null && v !== "")
    .map(([k, v]) => `${k}=${String(v)}`)
    .join(" · ");
}

export default async function AuditLogsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireAdminPage("audit.read");
  if (!ctx.allowed) return <Forbidden need="audit.read" />;
  const raw = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const q = auditQuerySchema.parse(raw);
  const data = await safeLoad("audit logs", () => listAuditLogs(ctx, raw));
  const filtered = Boolean(q.action || q.actor || q.from || q.to || q.targetType || q.targetId);
  const hrefFor = (p: number) => {
    const s = new URLSearchParams();
    for (const k of ["action", "actor", "from", "to", "targetType", "targetId"] as const) {
      const v = q[k];
      if (v) s.set(k, v);
    }
    if (p > 1) s.set("page", String(p));
    return `/admin/audit-logs?${s}`;
  };
  return (
    <>
      <PageHeader crumbs={[{ label: "System" }, { label: "Audit log" }]} title="Audit log" description="Append-only, hash-chained record of sign-ins and every admin change. Secrets are never logged; client IPs are stored hashed and encrypted, and revealing one is itself audited." />
      <form method="get" role="search" aria-label="Filter audit log" className="mb-4 grid gap-2 rounded-md border border-line bg-surface p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_10rem_10rem_auto]">
        <div className="flex flex-col gap-1">
          <label htmlFor="al-action" className="text-xs text-muted">Action starts with</label>
          <Input id="al-action" name="action" defaultValue={q.action ?? ""} placeholder="game. or auth.login" maxLength={80} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="al-actor" className="text-xs text-muted">Actor email</label>
          <Input id="al-actor" name="actor" type="email" defaultValue={q.actor ?? ""} maxLength={254} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="al-from" className="text-xs text-muted">From</label>
          <Input id="al-from" name="from" type="date" defaultValue={q.from ?? ""} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="al-to" className="text-xs text-muted">To</label>
          <Input id="al-to" name="to" type="date" defaultValue={q.to ?? ""} />
        </div>
        <div className="flex items-end gap-2">
          {q.targetType ? <input type="hidden" name="targetType" value={q.targetType} /> : null}
          {q.targetId ? <input type="hidden" name="targetId" value={q.targetId} /> : null}
          <button type="submit" className={buttonClasses("secondary", "md")}>Filter</button>
          {filtered ? <Link href="/admin/audit-logs" className={buttonClasses("ghost", "md")}>Reset</Link> : null}
        </div>
      </form>
      {q.targetType ? <p className="mb-3 text-sm text-muted">Showing entries for {q.targetType} <code className="text-xs">{q.targetId}</code>.</p> : null}
      {!data ? (
        <LoadError what="the audit log" />
      ) : data.items.length === 0 ? (
        <EmptyState title={filtered ? "No entries match" : "No entries yet"} description={filtered ? "Try different filters." : "Sign-ins and admin changes will be recorded here."} />
      ) : (
        <>
          <p className="mb-2 text-sm text-muted">{formatNumber(data.total)} entries</p>
          <div className={table.wrap}>
            <table className={table.table}>
              <caption className={table.caption}>Audit log entries, newest first</caption>
              <thead>
                <tr>
                  <th scope="col" className={table.th}>When (UTC)</th>
                  <th scope="col" className={table.th}>Action</th>
                  <th scope="col" className={table.th}>Actor</th>
                  <th scope="col" className={table.th}>Target</th>
                  <th scope="col" className={table.th}>Details</th>
                  <th scope="col" className={table.th}>IP (hash)</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((a) => (
                  <tr key={a.id} className={table.tr}>
                    <td className={`${table.td} whitespace-nowrap text-xs text-muted`}><DateTime iso={a.createdAt} /></td>
                    <th scope="row" className={`${table.td} font-normal`}><code className="text-[0.8125rem] text-frost">{a.action}</code></th>
                    <td className={`${table.td} text-muted`}>{a.actorEmail ?? "system"}</td>
                    <td className={`${table.td} text-xs text-muted`}>
                      {a.targetType ? (
                        <Link href={`/admin/audit-logs?targetType=${encodeURIComponent(a.targetType)}${a.targetId ? `&targetId=${encodeURIComponent(a.targetId)}` : ""}`} className="hover:text-frost">
                          {a.targetType}
                          {a.targetId ? ` ${a.targetId.slice(-6)}` : ""}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={`${table.td} max-w-md break-words text-xs text-muted`}>{metaText(a.meta) || "—"}</td>
                    <td className={`${table.td} whitespace-nowrap text-xs text-faint`}>
                      <RevealIp id={a.id} ipHash={a.ipHash} revealable={a.ipRevealable} />
                    </td>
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
