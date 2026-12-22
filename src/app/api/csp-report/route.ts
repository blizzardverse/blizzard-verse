import type { NextRequest } from "next/server";
import { ApiError } from "@/server/http/errors";
import { publicRoute } from "@/server/http/handler";
import { enforce } from "@/server/security/rate-limit";
import { parseCspReports, shouldEmitCspEvent } from "@/server/security/csp-report";
import { emitSecurityEvent } from "@/server/security/egress";

const MAX_BYTES = 16 * 1024;
const TYPES = ["application/csp-report", "application/reports+json", "application/json"];

/**
 * CSP / Trusted Types violation reports (report-uri and Reporting API).
 * Same-origin (publicRoute), rate-limited per IP hash, 16 KiB cap. Reports are
 * reduced to directive + blocked origin + document path (no query strings,
 * no script samples) and stored as deduplicated `csp.violation` security events.
 */
export const POST = publicRoute(async (req: NextRequest, meta) => {
  await enforce("public.track", `csp:${meta.ipHash}`);
  const type = (req.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (!TYPES.includes(type)) throw new ApiError("unsupported_media_type", "Unsupported report type.");
  if (Number(req.headers.get("content-length") ?? "0") > MAX_BYTES) throw new ApiError("payload_too_large", "Report too large.");
  const text = await req.text();
  if (Buffer.byteLength(text) > MAX_BYTES) throw new ApiError("payload_too_large", "Report too large.");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ApiError("bad_request", "Malformed report.");
  }
  for (const r of parseCspReports(data).slice(0, 10)) {
    if (!shouldEmitCspEvent(r)) continue;
    emitSecurityEvent({ type: "csp.violation", ipHash: meta.ipHash, meta: { directive: r.directive, blocked: r.blocked, path: r.path, disposition: r.disposition } });
  }
  return new Response(null, { status: 204 });
});
