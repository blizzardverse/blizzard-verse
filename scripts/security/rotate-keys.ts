/**
 * Re-encrypt data at rest under the active DATA_ENCRYPTION_KEYS entry.
 *
 * Procedure (see docs/security/INCIDENT-RESPONSE.md §Key rotation):
 *   1. Prepend a new key and deploy:  DATA_ENCRYPTION_KEYS="k2:<openssl rand -base64 32>,k1:<old>"
 *   2. pnpm security:rotate-keys --dry-run      # counts only
 *   3. pnpm security:rotate-keys                # resumable, compare-and-swap writes
 *   4. When it reports remaining 0, remove k1 from the env and deploy.
 *
 * Needs MONGODB_ADMIN_URI (migration user); the runtime user should not rewrite audit rows.
 * Exit 0 = nothing left under old keys, 1 = values remain or errors, 2 = usage error.
 */
import "../lib/env";
import { parseArgs } from "node:util";
import { countStaleCiphertexts, rotateEncryptionKeys } from "../../src/server/security/key-rotation";
import { runMain } from "../lib/shutdown";

runMain(async () => {
  const { values } = parseArgs({
    options: { "dry-run": { type: "boolean", default: false }, "batch-size": { type: "string", default: "200" }, "max-batches": { type: "string", default: "1000" }, json: { type: "boolean", default: false } },
    strict: true,
  });
  const batchSize = Number(values["batch-size"]);
  const maxBatches = Number(values["max-batches"]);
  if (!Number.isInteger(batchSize) || batchSize < 1 || !Number.isInteger(maxBatches) || maxBatches < 1) {
    console.error("Usage: pnpm security:rotate-keys [--dry-run] [--batch-size N] [--max-batches N] [--json]");
    process.exitCode = 2;
    return;
  }
  if (!process.env.MONGODB_ADMIN_URI) console.warn("warning: MONGODB_ADMIN_URI not set; using the runtime connection (it may lack write access to audit logs).");

  const { activeKid, results } = await rotateEncryptionKeys({
    dryRun: values["dry-run"],
    batchSize,
    maxBatches,
    onProgress: values.json ? undefined : (s) => process.stdout.write(`\r  ${s.target}: scanned ${s.scanned}, rotated ${s.rotated}, failed ${s.failed}   `),
  });
  const remaining = await countStaleCiphertexts();
  const failed = results.reduce((n, r) => n + r.failed, 0);
  const left = remaining.mfa + remaining.auditIp;
  if (values.json) console.log(JSON.stringify({ activeKid, dryRun: values["dry-run"], results, remaining }, null, 2));
  else {
    console.log(`\nActive key: ${activeKid}${values["dry-run"] ? " (dry run: nothing written)" : ""}`);
    for (const r of results) console.log(`  ${r.target.padEnd(8)} scanned ${r.scanned}, ${values["dry-run"] ? "would rotate" : "rotated"} ${r.rotated}, failed ${r.failed}, changed concurrently ${r.skippedConcurrent}`);
    console.log(`Remaining under old keys: mfa ${remaining.mfa}, audit ip ${remaining.auditIp}`);
    if (left === 0 && !values["dry-run"]) console.log("All data is under the active key: old keys can be removed from DATA_ENCRYPTION_KEYS.");
    if (failed > 0) console.log("Some values failed to decrypt: an old key needed for them is missing from DATA_ENCRYPTION_KEYS. Do NOT drop keys.");
  }
  if (failed > 0 || (left > 0 && !values["dry-run"])) process.exitCode = 1;
});
