/**
 * Shared result model and rendering for the security posture scripts.
 * Pure: no I/O besides the `render*` helpers returning strings.
 */
export type Status = "pass" | "warn" | "fail" | "skip";

export type Category = "env" | "repo" | "headers" | "atlas" | "storage" | "lockfile";

export interface CheckResult {
  /** Stable machine id, e.g. `env.redis.tls`. */
  id: string;
  category: Category;
  title: string;
  status: Status;
  /** Human explanation; never contains secret values. */
  detail: string;
}

export type Target = "development" | "staging" | "production";

export function result(category: Category, id: string, title: string, status: Status, detail = ""): CheckResult {
  return { id: `${category}.${id}`, category, title, status, detail };
}

/**
 * A rule that is mandatory for deployed environments. In a development target it is
 * reported as `warn` ("would fail in production") so local runs stay green but visible.
 */
export function prodRule(target: Target, category: Category, id: string, title: string, ok: boolean, failDetail: string, passDetail = ""): CheckResult {
  if (ok) return result(category, id, title, "pass", passDetail);
  if (target === "development") return result(category, id, title, "warn", `${failDetail} (required in staging/production)`);
  return result(category, id, title, "fail", failDetail);
}

export interface Summary {
  pass: number;
  warn: number;
  fail: number;
  skip: number;
}

export function summarize(results: readonly CheckResult[]): Summary {
  const s: Summary = { pass: 0, warn: 0, fail: 0, skip: 0 };
  for (const r of results) s[r.status] += 1;
  return s;
}

const LABEL: Record<Status, string> = { pass: "PASS", warn: "WARN", fail: "FAIL", skip: "SKIP" };

function truncate(s: string, n: number): string {
  return s.length <= n ? s : `${s.slice(0, n - 1)}…`;
}

/** Plain-text table (CI-log friendly, no colours). */
export function renderTable(results: readonly CheckResult[], width = 160): string {
  const idW = Math.min(36, Math.max(5, ...results.map((r) => r.id.length)));
  const titleW = Math.min(44, Math.max(5, ...results.map((r) => r.title.length)));
  const detailW = Math.max(20, width - idW - titleW - 12);
  const lines = [`${"STATUS".padEnd(6)}  ${"CHECK".padEnd(idW)}  ${"TITLE".padEnd(titleW)}  DETAIL`, "-".repeat(Math.min(width, 6 + idW + titleW + detailW + 6))];
  for (const r of results) {
    lines.push(`${LABEL[r.status].padEnd(6)}  ${truncate(r.id, idW).padEnd(idW)}  ${truncate(r.title, titleW).padEnd(titleW)}  ${truncate(r.detail, detailW)}`);
  }
  const s = summarize(results);
  lines.push("", `${s.pass} passed, ${s.warn} warnings, ${s.fail} failed, ${s.skip} skipped`);
  return lines.join("\n");
}

/** Markdown table (used for GitHub issue bodies and job summaries). */
export function renderMarkdown(results: readonly CheckResult[]): string {
  const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
  const rows = results.map((r) => `| ${LABEL[r.status]} | \`${r.id}\` | ${esc(r.title)} | ${esc(r.detail)} |`);
  const s = summarize(results);
  return [`**${s.fail} failed**, ${s.warn} warnings, ${s.pass} passed, ${s.skip} skipped`, "", "| Status | Check | Title | Detail |", "|---|---|---|---|", ...rows].join("\n");
}
