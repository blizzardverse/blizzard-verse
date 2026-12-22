import type { Metadata } from "next";
import Link from "next/link";
import { safeLoad } from "@/components/admin/load";
import { AlertActions, BlockIpForm, KillSwitch, LockdownControl, UnblockButton } from "@/components/admin/security/security-actions";
import { DateTime, Forbidden, KeyValue, LoadError, Notice, PageHeader, Panel, table } from "@/components/admin/ui";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import type { SecuritySeverity } from "@/server/models/types";
import { requireAdminPage } from "@/server/security/admin-page";
import { getAlertDetail, getSecurityOverview, listAlerts, listBlocks, listEvents } from "@/server/services/security/admin";
import type { AdminRefDTO, SecurityOverviewDTO } from "@/server/services/security/dto";

export const metadata: Metadata = { title: "Security center" };

const TABS = [
  { key: "alerts", label: "Alerts" },
  { key: "events", label: "Events" },
  { key: "blocks", label: "Blocked IPs" },
  { key: "rules", label: "Detection rules" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const SEVERITY_TONE: Record<SecuritySeverity, BadgeTone> = { info: "neutral", low: "frost", medium: "warning", high: "ember", critical: "danger" };
const SEVERITIES: SecuritySeverity[] = ["info", "low", "medium", "high", "critical"];

function Sev({ s }: { s: SecuritySeverity }) {
  return <Badge tone={SEVERITY_TONE[s]}>{s}</Badge>;
}

function Who({ a }: { a: AdminRefDTO | null }) {
  if (!a) return <span className="text-faint">—</span>;
  return <span title={a.id}>{a.email ?? a.name ?? `${a.id.slice(0, 8)}…`}</span>;
}

function Hash({ h }: { h: string | null }) {
  if (!h) return <span className="text-faint">—</span>;
  return (
    <code className="rounded-[3px] bg-raised px-1.5 py-0.5 text-xs" title={h}>
      {h.slice(0, 12)}…
    </code>
  );
}

function fmtWindow(sec: number): string {
  if (sec >= 3600) return `${Math.round(sec / 3600)} h`;
  return `${Math.round(sec / 60)} min`;
}

function metaText(meta: Record<string, string | number | boolean | null>): string {
  return Object.entries(meta)
    .filter(([, v]) => v !== null && v !== "")
    .map(([k, v]) => `${k}=${String(v)}`)
    .join(" · ");
}

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function SecurityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireAdminPage("security.manage");
  if (!ctx.allowed) return <Forbidden need="security.manage" />;
  const sp = await searchParams;
  const raw = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, one(v)]).filter((e): e is [string, string] => typeof e[1] === "string"));
  const tabParam = raw.tab;
  const tab: Tab = TABS.some((t) => t.key === tabParam) ? (tabParam as Tab) : "alerts";
  const overview = await safeLoad("security overview", () => getSecurityOverview(ctx));

  return (
    <>
      <PageHeader
        crumbs={[{ label: "System" }, { label: "Security" }]}
        title="Security center"
        description="Detection alerts, security events, IP blocks and emergency controls. Client IPs only ever appear as keyed hashes."
      />
      {!overview ? <LoadError what="the security overview" /> : <Overview o={overview} />}

      <div role="tablist" aria-label="Security sections" className="mb-4 mt-6 flex gap-1 overflow-x-auto border-b border-line">
        {TABS.map((t) => (
          <Link
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            href={`/admin/security?tab=${t.key}`}
            className={cx("-mb-px flex h-11 items-center whitespace-nowrap border-b-2 px-3 text-sm font-medium", tab === t.key ? "border-frost text-fg" : "border-transparent text-muted hover:text-fg")}
          >
            {t.label}
          </Link>
        ))}
      </div>
      <div role="tabpanel">
        {tab === "alerts" ? <AlertsTab ctx={ctx} raw={raw} /> : null}
        {tab === "events" ? <EventsTab ctx={ctx} raw={raw} /> : null}
        {tab === "blocks" ? <BlocksTab ctx={ctx} raw={raw} /> : null}
        {tab === "rules" ? <RulesTab rules={overview?.rules ?? null} /> : null}
      </div>
    </>
  );
}

type Ctx = Awaited<ReturnType<typeof requireAdminPage>>;

function Overview({ o }: { o: SecurityOverviewDTO }) {
  const c = o.counters;
  const stats = [
    { label: "Open alerts", value: c.openAlerts, tone: c.openAlerts > 0 ? "text-warning" : "text-fg" },
    { label: "High + critical events (24 h)", value: c.bySeverity.high + c.bySeverity.critical, tone: c.bySeverity.critical > 0 ? "text-danger" : "text-fg" },
    { label: "Security events (24 h)", value: c.total, tone: "text-fg" },
    { label: "Blocked IPs", value: c.activeBlocks, tone: "text-fg" },
  ];
  return (
    <div className="flex flex-col gap-4">
      {o.lockdown.enabled ? (
        <Notice tone="danger">
          <strong>Lockdown is active</strong> since <DateTime iso={o.lockdown.since} />
          {o.lockdown.by ? <> (by <Who a={o.lockdown.by} />)</> : " (automatic)"}. {o.lockdown.reason ? `Reason: ${o.lockdown.reason}` : null} Admin changes are refused unless the admin holds an
          active security.manage elevation.
        </Notice>
      ) : null}
      {o.notifications.misconfigured.length ? (
        <Notice tone="warning">Invalid configuration ignored: {o.notifications.misconfigured.join(", ")}. Check the environment variables.</Notice>
      ) : null}
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-md border border-line bg-surface px-4 py-3">
            <dt className="text-xs text-muted">{s.label}</dt>
            <dd className={cx("mt-1 text-2xl font-semibold tabular-nums", s.tone)}>{s.value.toLocaleString("en-US")}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Lockdown" description="Freeze admin changes during an incident." actions={<LockdownControl enabled={o.lockdown.enabled} />}>
          <KeyValue
            items={[
              { label: "Status", value: o.lockdown.enabled ? <Badge tone="danger">active</Badge> : <Badge tone="success">off</Badge> },
              { label: "Auto-lockdown", value: o.autoResponse.lockdownOnCritical ? "on critical alerts" : "off" },
            ]}
          />
        </Panel>
        <Panel title="Automatic responses" description="Configured in Settings → Security.">
          <KeyValue
            items={[
              { label: "Block attacking IPs", value: o.autoResponse.blockIps ? "on (15 min → 1 h → 24 h)" : "off" },
              { label: "Revoke hijacked sessions", value: o.autoResponse.revokeSessionsOnHijack ? "on" : "off" },
              { label: "Webhook", value: o.notifications.webhookConfigured ? "configured" : "not configured" },
              { label: "Email", value: o.notifications.emailConfigured ? "configured" : "not configured" },
            ]}
          />
        </Panel>
        <Panel title="Kill switch" description="Sign out every other admin and drop their elevations." actions={<KillSwitch />}>
          <p className="text-sm text-muted">Your own session stays signed in. Use when an admin account or session may be compromised.</p>
        </Panel>
      </div>
      {c.topTypes.length ? (
        <Panel title="Top event types (24 h)">
          <ul className="flex flex-wrap gap-2 text-sm">
            {c.topTypes.map((t) => (
              <li key={t.type}>
                <Link href={`/admin/security?tab=events&type=${encodeURIComponent(t.type)}&window=24h`} className="rounded-sm border border-line px-2 py-1 hover:bg-raised">
                  {t.type} <span className="tabular-nums text-muted">{t.count}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}

async function AlertDetail({ ctx, id }: { ctx: Ctx; id: string }) {
  const d = await safeLoad("alert", () => getAlertDetail(ctx, id));
  if (!d) return <LoadError what="the alert" detail="It may have been deleted, or the id is invalid." />;
  const a = d.alert;
  return (
    <Panel title={a.ruleTitle} description={a.summary} actions={<><AlertActions id={a.id} status={a.status} /><Link href="/admin/security?tab=alerts" className={buttonClasses("ghost", "sm")}>Close</Link></>} className="mb-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <KeyValue
          items={[
            { label: "Severity", value: <Sev s={a.severity} /> },
            { label: "Status", value: a.status },
            { label: "Rule", value: <code className="text-xs">{a.rule}</code> },
            { label: "Occurrences", value: a.count },
            { label: "First seen", value: <DateTime iso={a.firstSeenAt} /> },
            { label: "Last seen", value: <DateTime iso={a.lastSeenAt} /> },
            { label: "IP hash", value: <Hash h={a.ipHash} /> },
            { label: "Admin", value: <Who a={a.actor} /> },
          ]}
        />
        <KeyValue
          items={[
            { label: "Actions taken", value: a.actionsTaken.length ? a.actionsTaken.join(", ") : "none" },
            { label: "Notified", value: [a.notified.webhook ? "webhook" : null, a.notified.email ? "email" : null].filter(Boolean).join(", ") || "no" },
            { label: "Acknowledged", value: a.acknowledgedBy ? <><Who a={a.acknowledgedBy} /> · <DateTime iso={a.acknowledgedAt} /></> : "—" },
            { label: "Resolved", value: a.resolvedAt ? <>{a.resolvedBy ? <Who a={a.resolvedBy} /> : "automatically"} · <DateTime iso={a.resolvedAt} /></> : "—" },
            { label: "Note", value: a.note ?? "—" },
          ]}
        />
      </div>
      {a.ipHash && !a.actionsTaken.some((x) => x.startsWith("ip_blocked")) ? (
        <div className="mt-4 border-t border-line pt-4">
          <h3 className="mb-2 text-sm font-semibold text-fg">Block this IP</h3>
          <BlockIpForm presetIpHash={a.ipHash} />
        </div>
      ) : null}
      <h3 className="mb-2 mt-5 text-sm font-semibold text-fg">Related events</h3>
      {d.related.length === 0 ? <p className="text-sm text-muted">No related events in the alert window.</p> : <EventsTable items={d.related} caption="Events related to the alert" />}
    </Panel>
  );
}

async function AlertsTab({ ctx, raw }: { ctx: Ctx; raw: Record<string, string> }) {
  const status = raw.status ?? "active";
  const data = await safeLoad("alerts", () => listAlerts(ctx, { status, severity: raw.severity || undefined, page: raw.page }));
  const filters = [
    { key: "active", label: "Open & acknowledged" },
    { key: "open", label: "Open" },
    { key: "acknowledged", label: "Acknowledged" },
    { key: "resolved", label: "Resolved" },
    { key: "all", label: "All" },
  ];
  const statusTone = { open: "warning", acknowledged: "frost", resolved: "success" } as const;
  return (
    <>
      {raw.alert ? <AlertDetail ctx={ctx} id={raw.alert} /> : null}
      <nav aria-label="Filter alerts" className="mb-4 flex flex-wrap gap-1">
        {filters.map((f) => (
          <Link key={f.key} href={`/admin/security?tab=alerts&status=${f.key}`} aria-current={status === f.key ? "page" : undefined} className={cx("rounded-sm px-3 py-1.5 text-sm", status === f.key ? "bg-raised text-fg" : "text-muted hover:bg-raised/60 hover:text-fg")}>
            {f.label}
          </Link>
        ))}
      </nav>
      {!data ? (
        <LoadError what="alerts" />
      ) : data.items.length === 0 ? (
        <EmptyState title={status === "active" ? "No open alerts" : "No alerts here"} description="Alerts are raised when detection rules match (see the Detection rules tab)." />
      ) : (
        <>
          <div className={table.wrap}>
            <table className={table.table}>
              <caption className={table.caption}>Security alerts, most recent activity first</caption>
              <thead>
                <tr>
                  <th scope="col" className={table.th}>Alert</th>
                  <th scope="col" className={table.th}>Severity</th>
                  <th scope="col" className={table.th}>Subject</th>
                  <th scope="col" className={`${table.th} text-right`}>Count</th>
                  <th scope="col" className={table.th}>Last seen</th>
                  <th scope="col" className={table.th}>Status</th>
                  <th scope="col" className={`${table.th} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((a) => (
                  <tr key={a.id} className={table.tr}>
                    <th scope="row" className={`${table.td} max-w-md font-normal`}>
                      <Link href={`/admin/security?tab=alerts&status=${status}&alert=${a.id}`} className="font-medium hover:text-frost">
                        {a.ruleTitle}
                      </Link>
                      <span className="block text-xs text-muted">{a.summary}</span>
                      {a.actionsTaken.length ? <span className="mt-0.5 block text-xs text-faint">{a.actionsTaken.join(", ")}</span> : null}
                    </th>
                    <td className={table.td}><Sev s={a.severity} /></td>
                    <td className={`${table.td} text-xs`}>
                      {a.actor ? <Who a={a.actor} /> : null}
                      {a.actor && a.ipHash ? <br /> : null}
                      {a.ipHash ? <Hash h={a.ipHash} /> : null}
                      {!a.actor && !a.ipHash ? <span className="text-faint">server</span> : null}
                    </td>
                    <td className={`${table.td} text-right tabular-nums`}>{a.count}</td>
                    <td className={`${table.td} whitespace-nowrap text-xs text-muted`}><DateTime iso={a.lastSeenAt} /></td>
                    <td className={table.td}><Badge tone={statusTone[a.status]}>{a.status}</Badge></td>
                    <td className={`${table.td} text-right`}><AlertActions id={a.id} status={a.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination className="mt-4" page={data.page} totalPages={data.totalPages} hrefFor={(p) => `/admin/security?tab=alerts&status=${status}&page=${p}`} />
        </>
      )}
    </>
  );
}

function EventsTable({ items, caption }: { items: Awaited<ReturnType<typeof listEvents>>["items"]; caption: string }) {
  return (
    <div className={table.wrap}>
      <table className={table.table}>
        <caption className={table.caption}>{caption}</caption>
        <thead>
          <tr>
            <th scope="col" className={table.th}>Time</th>
            <th scope="col" className={table.th}>Type</th>
            <th scope="col" className={table.th}>Severity</th>
            <th scope="col" className={table.th}>IP hash</th>
            <th scope="col" className={table.th}>Admin</th>
            <th scope="col" className={table.th}>Details</th>
          </tr>
        </thead>
        <tbody>
          {items.map((e) => (
            <tr key={e.id} className={table.tr}>
              <td className={`${table.td} whitespace-nowrap text-xs text-muted`}><DateTime iso={e.createdAt} /></td>
              <th scope="row" className={`${table.td} whitespace-nowrap font-normal`}><code className="text-xs">{e.type}</code></th>
              <td className={table.td}><Sev s={e.severity} /></td>
              <td className={table.td}>
                {e.ipHash ? (
                  <Link href={`/admin/security?tab=events&ipHash=${encodeURIComponent(e.ipHash)}&window=7d`} className="hover:text-frost">
                    <Hash h={e.ipHash} />
                  </Link>
                ) : (
                  <Hash h={null} />
                )}
              </td>
              <td className={`${table.td} text-xs`}><Who a={e.actor} /></td>
              <td className={`${table.td} max-w-md break-words text-xs text-muted`}>{metaText(e.meta) || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function EventsTab({ ctx, raw }: { ctx: Ctx; raw: Record<string, string> }) {
  const input = { type: raw.type ?? "", severity: raw.severity ?? "", window: raw.window ?? "24h", ipHash: raw.ipHash ?? "", page: raw.page ?? "1" };
  const data = await safeLoad("security events", () => listEvents(ctx, input));
  const hrefFor = (p: number) => {
    const s = new URLSearchParams({ tab: "events" });
    if (data?.filter.type) s.set("type", data.filter.type);
    if (data?.filter.severity) s.set("severity", data.filter.severity);
    if (data?.filter.ipHash) s.set("ipHash", data.filter.ipHash);
    s.set("window", data?.filter.window ?? "24h");
    if (p > 1) s.set("page", String(p));
    return `/admin/security?${s}`;
  };
  return (
    <>
      <form method="get" role="search" aria-label="Filter security events" className="mb-4 grid gap-2 rounded-md border border-line bg-surface p-3 sm:grid-cols-2 lg:grid-cols-[1fr_10rem_10rem_1fr_auto]">
        <input type="hidden" name="tab" value="events" />
        <div className="flex flex-col gap-1">
          <label htmlFor="ev-type" className="text-xs text-muted">Event type</label>
          <Input id="ev-type" name="type" defaultValue={data?.filter.type ?? input.type} placeholder="auth.login.failed" maxLength={60} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="ev-sev" className="text-xs text-muted">Minimum severity</label>
          <Select id="ev-sev" name="severity" defaultValue={data?.filter.severity ?? ""}>
            <option value="">Any</option>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="ev-win" className="text-xs text-muted">Time range</label>
          <Select id="ev-win" name="window" defaultValue={data?.filter.window ?? "24h"}>
            <option value="1h">Last hour</option>
            <option value="24h">Last 24 hours</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="ev-ip" className="text-xs text-muted">IP hash</label>
          <Input id="ev-ip" name="ipHash" defaultValue={data?.filter.ipHash ?? ""} maxLength={64} spellCheck={false} />
        </div>
        <div className="flex items-end gap-2">
          <button type="submit" className={buttonClasses("secondary", "md")}>Filter</button>
          <Link href="/admin/security?tab=events" className={buttonClasses("ghost", "md")}>Reset</Link>
        </div>
      </form>
      {!data ? (
        <LoadError what="security events" detail="Check the filters (event types look like auth.login.failed) or reload the page." />
      ) : data.items.length === 0 ? (
        <EmptyState title="No events match" description="Try a longer time range or a lower minimum severity." />
      ) : (
        <>
          <p className="mb-2 text-xs text-muted">{data.total >= 10_000 ? "10,000+" : data.total.toLocaleString("en-US")} events</p>
          <EventsTable items={data.items} caption="Security events, newest first" />
          <Pagination className="mt-4" page={data.page} totalPages={data.totalPages} hrefFor={hrefFor} />
        </>
      )}
    </>
  );
}

async function BlocksTab({ ctx, raw }: { ctx: Ctx; raw: Record<string, string> }) {
  const data = await safeLoad("IP blocks", () => listBlocks(ctx, { page: raw.page }));
  return (
    <>
      <Panel title="Block an IP" description="Blocked clients get a generic 403 on every page and API. Your own current IP can't be blocked." className="mb-4">
        <BlockIpForm />
      </Panel>
      {!data ? (
        <LoadError what="IP blocks" />
      ) : data.items.length === 0 ? (
        <EmptyState title="No IPs are blocked" description="Automatic blocks (credential stuffing, injection or SSRF probing) and manual blocks appear here until they expire." />
      ) : (
        <>
          <div className={table.wrap}>
            <table className={table.table}>
              <caption className={table.caption}>Active IP blocks</caption>
              <thead>
                <tr>
                  <th scope="col" className={table.th}>IP hash</th>
                  <th scope="col" className={table.th}>Reason</th>
                  <th scope="col" className={table.th}>Source</th>
                  <th scope="col" className={table.th}>Blocked</th>
                  <th scope="col" className={table.th}>Expires</th>
                  <th scope="col" className={`${table.th} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((b) => (
                  <tr key={b.id} className={table.tr}>
                    <th scope="row" className={`${table.td} font-normal`}><Hash h={b.ipHash} /></th>
                    <td className={`${table.td} max-w-sm text-sm`}>{b.reason}</td>
                    <td className={table.td}>
                      <Badge tone={b.source === "auto" ? "ember" : "neutral"}>{b.source}</Badge>
                      {b.createdBy ? <span className="mt-1 block text-xs text-faint">by <Who a={b.createdBy} /></span> : null}
                    </td>
                    <td className={`${table.td} whitespace-nowrap text-xs text-muted`}><DateTime iso={b.createdAt} /></td>
                    <td className={`${table.td} whitespace-nowrap text-xs text-muted`}><DateTime iso={b.expiresAt} /></td>
                    <td className={`${table.td} text-right`}><UnblockButton id={b.id} ipHash={b.ipHash} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination className="mt-4" page={data.page} totalPages={data.totalPages} hrefFor={(p) => `/admin/security?tab=blocks&page=${p}`} />
        </>
      )}
    </>
  );
}

function RulesTab({ rules }: { rules: SecurityOverviewDTO["rules"] | null }) {
  if (!rules) return <LoadError what="detection rules" />;
  return (
    <>
      <p className="mb-3 max-w-3xl text-sm text-muted">
        Read-only. Thresholds are defined in code (src/server/security/detection/rules.ts) and reviewed with the code. Automatic responses only run when enabled in Settings → Security; IP
        blocks are never applied to signed-in admins.
      </p>
      <div className={table.wrap}>
        <table className={table.table}>
          <caption className={table.caption}>Detection rules and thresholds</caption>
          <thead>
            <tr>
              <th scope="col" className={table.th}>Rule</th>
              <th scope="col" className={table.th}>Condition</th>
              <th scope="col" className={table.th}>Events</th>
              <th scope="col" className={`${table.th} text-right`}>Threshold</th>
              <th scope="col" className={table.th}>Window</th>
              <th scope="col" className={table.th}>Severity</th>
              <th scope="col" className={table.th}>Response</th>
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.id} className={table.tr}>
                <th scope="row" className={`${table.td} font-normal`}>
                  <span className="font-medium">{r.title}</span>
                  <code className="block text-xs text-faint">{r.id}</code>
                </th>
                <td className={`${table.td} max-w-sm text-sm text-muted`}>{r.condition}</td>
                <td className={`${table.td} text-xs`}>{r.events.join(", ")}</td>
                <td className={`${table.td} text-right tabular-nums`}>
                  {r.threshold}
                  {r.distinctMin ? <span className="block text-xs text-faint">≥ {r.distinctMin} distinct</span> : null}
                </td>
                <td className={`${table.td} whitespace-nowrap`}>{fmtWindow(r.windowSec)}</td>
                <td className={table.td}><Sev s={r.severity} /></td>
                <td className={`${table.td} text-xs`}>{r.responses.length ? r.responses.join(", ") : "alert only"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
