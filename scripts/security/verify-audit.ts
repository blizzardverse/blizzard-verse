/**
 * Forensic verification of the tamper-evident audit-log hash chain.
 *
 *   pnpm security:verify-audit                 # newest 10 000 entries (+ link to the one before)
 *   pnpm security:verify-audit --limit 1000000 # (near-)full chain
 *   pnpm security:verify-audit --json          # machine-readable (incident evidence)
 *
 * Exit 0 = chain intact, 1 = tampering/gaps detected or error, 2 = usage error.
 * Record the printed headHash/headSeq in the incident ticket: a later run that
 * reports a different hash for the same seq proves rewriting.
 */
import "../lib/env";
import { parseArgs } from "node:util";
import { adminDb } from "../../src/server/db/client";
import { verifyAuditChain } from "../../src/server/security/audit";
import { runMain } from "../lib/shutdown";

runMain(async () => {
  const { values } = parseArgs({ options: { limit: { type: "string", default: "10000" }, json: { type: "boolean", default: false } }, strict: true });
  const limit = Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1) {
    console.error("Usage: pnpm security:verify-audit [--limit N] [--json]");
    process.exitCode = 2;
    return;
  }
  const started = Date.now();
  // Read through the migration identity (MONGODB_ADMIN_URI when set) like the other operator scripts.
  const v = await verifyAuditChain(limit, await adminDb());
  if (values.json) {
    console.log(JSON.stringify({ ...v, verifiedAt: new Date().toISOString(), ms: Date.now() - started }, null, 2));
  } else {
    console.log(`Audit chain: ${v.ok ? "INTACT" : "BROKEN"}`);
    console.log(`  entries checked : ${v.checked}`);
    console.log(`  seq range       : ${v.firstSeq ?? "-"} .. ${v.headSeq ?? "-"}`);
    console.log(`  head hash       : ${v.headHash ?? "-"}`);
    if (v.issues.length) {
      console.log(`  issues (${v.issues.length}):`);
      for (const i of v.issues.slice(0, 50)) console.log(`    - ${i.kind} at seq ${i.seq ?? "?"} (_id ${i.id})`);
      if (v.issues.length > 50) console.log(`    … ${v.issues.length - 50} more (use --json)`);
    }
  }
  if (!v.ok) process.exitCode = 1;
});
