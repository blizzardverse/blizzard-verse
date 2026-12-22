# Incident response runbook

Roles: **Incident lead** (decides, communicates), **Operator** (executes), **Scribe** (timeline in the incident ticket).
Every action below is logged in the ticket with UTC time. Preserve evidence **before** you destroy it.

Severity: **SEV1** = confirmed compromise of admin, database or secrets, or malicious content being served. **SEV2** = active attack,
no confirmed compromise. **SEV3** = vulnerability report or suspicious signal.

## 0. First 15 minutes (any SEV1/SEV2)

1. Open the incident ticket and start the timeline.
2. **Snapshot evidence:**
   - `pnpm security:verify-audit --json > audit-$(date -u +%FT%TZ).json` (records `headSeq`/`headHash`, see §6).
   - Export Admin → Security → events and alerts for the window. Pull the Vercel logs (log drain) and the Atlas database audit log
     (Atlas UI → Project → Database Access History / Download Logs).
3. **Contain** (§1/§2), then **eradicate** (§3–§5), then **recover and verify** (§7).

## 1. Lockdown (read-only admin)

Effect: admin mutations are denied unless the user holds `security.manage` with an active JIT elevation (stream A enforces
it in `adminRoute`). Public reads keep working.

- UI: Admin → Security → **Lockdown** (requires an elevation that includes `security.manage`).
- API: `PUT /api/admin/security/lockdown` (CSRF header + session) with body `{ "enabled": true, "reason": "<ticket id>" }`.
- Automatic: B's `lockdownOnCritical` setting turns lockdown on when a critical detection fires.
- Exit: same endpoint with `enabled: false` once §7 passes.

## 2. Kill switch (sessions & elevations)

`POST /api/admin/security/kill-switch` with body `{ "reason": "<ticket id>", "confirm": "REVOKE ALL SESSIONS" }` (Admin → Security; requires `security.manage` elevation). It deletes every admin session **except the caller's** and revokes all
other active JIT grants. Then:
- Reset the passwords of suspected accounts and require MFA re-enrollment (Admin users).
- Block attacking IPs: Admin → Security → Blocks (app-level). For a persistent edge block, add them to `blocked_ips` in
  `infra/terraform/vercel` (and to the Cloudflare rules if proxied), then plan and apply.
- Extreme case: take the site down by promoting a maintenance deployment in Vercel, or by setting the Vercel Firewall
  "Attack Challenge Mode" / a deny-all custom rule.

## 3. Application key rotation (data at rest)

Keyring: `DATA_ENCRYPTION_KEYS="kid:base64(32 bytes)[,…]"`. The first entry is active, and older entries are still accepted for decryption.

```bash
NEW="k$(date +%Y%m%d):$(openssl rand -base64 32)"
# 1. Prepend the new key in EVERY runtime (Vercel env for the environment) and redeploy:
#    DATA_ENCRYPTION_KEYS="$NEW,<old entries>"
# 2. From a trusted machine with the same env plus the migration identity (MONGODB_ADMIN_URI):
pnpm security:rotate-keys --dry-run
pnpm security:rotate-keys            # resumable; exit 1 while anything is still under an old key
# 3. When it prints "remaining under old keys: mfa 0, audit ip 0", remove the old entry from the env and redeploy.
```
If the run reports `failed > 0`, a key needed to decrypt some values is missing. **Do not drop any key**: restore the
missing key to the ring, then re-run.

Signing secrets (`SESSION_SECRET`, `SCORE_SIGNING_SECRET`, `CRON_SECRET`, `ANON_ID_SALT`): generate each one separately
(`openssl rand -base64 48`), update it in Vercel (`infra/terraform/vercel`: new `TF_VAR_secrets`, `secrets_version + 1`), and redeploy.
- `SESSION_SECRET`: invalidates sessions. Expected; everyone signs in again.
- `SCORE_SIGNING_SECRET`: in-flight score sessions fail. Harmless.
- `ANON_ID_SALT`: anonymous ids and IP hashes change. Rate-limit and analytics continuity resets. Rotate only if it leaked.
- `CRON_SECRET`: Vercel Cron reads it from the env, so no other change is needed.

## 4. Credential rotation (infrastructure)

| Credential | Rotate | Then |
|---|---|---|
| **Atlas DB password exposed** (`MONGODB_URI` with SCRAM leaked) | **Immediately:** Atlas → Database Access → Edit user → change the password, or delete the user. Check the Atlas **database audit log** (`atype: authenticate` by that user, from unknown IPs) and the Atlas access list for added entries. | Move to passwordless auth: `infra/terraform/atlas` with `runtime_auth = "x509"`. Set `MONGODB_AUTH_MECHANISM=X509` and `MONGODB_TLS_CERT_KEY_PEM`, remove the SCRAM user. If you are still on `0.0.0.0/0`, restrict the IP list now. If data access is suspected, assess exposure (collections read), restore from PITR if data was tampered with, and follow the notification duties for any personal data. |
| Atlas X.509 cert/key exposed | `terraform apply -replace='mongodbatlas_x509_authentication_database_user.runtime[0]'`. Atlas-managed certificates cannot be revoked individually, so also **delete and recreate the user** (`-replace` the `mongodbatlas_database_user.runtime` too) | Update `MONGODB_TLS_CERT_KEY_PEM` and redeploy. |
| Atlas API key / service account | Atlas org → Access Manager → revoke, create a new one | Update the `posture` GitHub environment secrets and the CI Terraform credentials. |
| R2 token / S3 keys | Bump `token_rotation_anchor` in `infra/terraform/cloudflare` and apply (new tokens), or revoke in the dashboard first if exposed | Update `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY`, redeploy. Review R2 objects for tampering (`games/` keys are immutable by contract, so any new or changed object outside known package ids is suspect). |
| Redis password / ACL | `ACL SETUSER bv-app resetpass >NEW` (or rotate in the provider console) | Update `REDIS_URL`/`REDIS_PASSWORD`, redeploy. |
| Resend API key | Resend dashboard → revoke, create | Update `RESEND_API_KEY`. |
| Vercel token / GitHub token | Revoke in the account settings | Review the Vercel and GitHub audit logs for deployments and env changes made with it. |
| Signing identity (CI) | Nothing to rotate (keyless). If a malicious image was signed by a compromised workflow, delete that image digest from GHCR | Admission already ties images to `supply-chain.yml@main`, so fix the workflow or branch protection. |

## 5. Malicious content (games, media, homepage)

1. Unpublish the game in Admin and block the uploader account (kill switch if it was an admin).
2. Packages live under `games/<packageId>/`. Delete that prefix (Admin → package, or R2) and purge the CDN cache for the game host.
3. Remember that games run on a separate site in an opaque-origin sandbox. Check `csp.violation` events and the frame's network
   activity to judge reach.

## 6. Forensic audit-chain verification

The audit log is hash-chained (`seq`, `prevHash`, `hash`). Tampering with any entry, a deletion or a reorder breaks the chain.

```bash
pnpm security:verify-audit                  # newest 10 000 entries + link to the preceding one
pnpm security:verify-audit --limit 1000000  # whole history
pnpm security:verify-audit --json > evidence.json
```
- `INTACT` → record `headSeq` and `headHash` in the ticket. A later run that shows a different hash for the same `seq` proves rewriting.
- `BROKEN` → each issue lists `kind` (`hash_mismatch`, `broken_link`, `seq_gap`, `missing_hash`) and the entry `_id`/`seq`.
  Treat the entries from the first issue onward as untrusted. Compare them with an Atlas **PITR restore to a new cluster** from
  before the suspected time, which gives you independent evidence.
- Entries flagged `meta._unchained` were written under extreme contention. They are not tampering, but review them anyway.

Run it with the migration identity (`MONGODB_ADMIN_URI`) from a trusted machine. Keep the JSON output with the incident evidence.

## 7. Recovery & verification checklist

- [ ] `pnpm security:posture --target production --url https://<site> --remote` has no failures
- [ ] `pnpm security:verify-audit` reports INTACT (record the new head)
- [ ] All rotated credentials are deployed, and the old ones are confirmed revoked
- [ ] Lockdown is off, and admins have re-enrolled MFA where required
- [ ] The CI security workflows pass on `main`
- [ ] Post-incident review within 5 business days: root cause, the controls that failed, and follow-up issues
