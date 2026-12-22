import "server-only";
import { z } from "zod";

/**
 * Parsing of browser CSP reports. Report bodies vary by browser, so known fields
 * are picked from non-strict objects (unknown keys stripped) and every value is
 * reduced to a short, non-identifying form.
 */
const str = z.string().max(2048).optional();
const legacyBody = z.object({
  "document-uri": str,
  "violated-directive": str,
  "effective-directive": str,
  "blocked-uri": str,
  disposition: str,
});
const legacy = z.object({ "csp-report": legacyBody });
const modernBody = z.object({ documentURL: str, effectiveDirective: str, blockedURL: str, disposition: str });
const modern = z.array(z.object({ type: z.string().max(64), body: modernBody })).max(50);

export interface CspViolation {
  directive: string;
  blocked: string;
  path: string;
  disposition: "enforce" | "report";
}

function blockedOf(v: string | undefined): string {
  if (!v) return "none";
  if (/^(inline|eval|wasm-eval|trusted-types-policy|trusted-types-sink|self|data|blob)$/i.test(v)) return v.toLowerCase().slice(0, 40);
  try {
    return new URL(v).origin.slice(0, 200);
  } catch {
    return v.replace(/[^a-z-]/gi, "").slice(0, 40) || "other";
  }
}

function pathOf(v: string | undefined): string {
  if (!v) return "";
  try {
    return new URL(v).pathname.slice(0, 200);
  } catch {
    return "";
  }
}

function directiveOf(v: string | undefined): string {
  return (v ?? "unknown").split(" ")[0]?.replace(/[^a-z-]/gi, "").slice(0, 48) || "unknown";
}

export function parseCspReports(data: unknown): CspViolation[] {
  const l = legacy.safeParse(data);
  if (l.success) {
    const b = l.data["csp-report"];
    return [{ directive: directiveOf(b["effective-directive"] ?? b["violated-directive"]), blocked: blockedOf(b["blocked-uri"]), path: pathOf(b["document-uri"]), disposition: b.disposition === "report" ? "report" : "enforce" }];
  }
  const m = modern.safeParse(data);
  if (m.success) {
    return m.data
      .filter((r) => r.type === "csp-violation")
      .map((r) => ({ directive: directiveOf(r.body.effectiveDirective), blocked: blockedOf(r.body.blockedURL), path: pathOf(r.body.documentURL), disposition: r.body.disposition === "report" ? "report" : "enforce" }));
  }
  return [];
}

const recent = new Map<string, number>();
const WINDOW_MS = 60_000;

/** Per-instance dedupe so a page looping on a violation produces one event per minute per signature. */
export function shouldEmitCspEvent(v: CspViolation, now = Date.now()): boolean {
  const key = `${v.disposition}|${v.directive}|${v.blocked}|${v.path}`;
  const last = recent.get(key);
  if (last !== undefined && now - last < WINDOW_MS) return false;
  recent.set(key, now);
  if (recent.size > 5000) for (const [k, t] of recent) if (now - t >= WINDOW_MS) recent.delete(k);
  return true;
}
