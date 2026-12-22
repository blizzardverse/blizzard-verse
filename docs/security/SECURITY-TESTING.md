# Security testing programme

| Cadence | What | Where | Gate |
|---|---|---|---|
| Every PR / push to main | Typecheck, lint (incl. frontend security rules), unit + security-script tests, frontend-security tests, build + client-bundle leak check, integration tests on MongoDB 7 / Redis 7, game suites, lockfile hygiene, `pnpm audit --prod` | `.github/workflows/ci.yml` | required checks |
| Every PR / push to main | CodeQL (security-extended), Semgrep (OWASP Top 10, Next.js, secrets, TypeScript), gitleaks (full history), Trivy fs (vulns, secrets, IaC misconfig), OSV-Scanner, dependency review (high + license), actionlint + zizmor | `.github/workflows/security.yml` | fail on HIGH/CRITICAL or any secret |
| Every PR / push to main | Container build + Trivy image gate. On main/tags: signature, provenance and SBOM attestations, verification | `.github/workflows/supply-chain.yml` | HIGH/CRITICAL fail |
| main / on demand | E2E journeys incl. authorization and security regressions (`tests/e2e/specs`) | `ci.yml` → `e2e` | — |
| Weekly (Mon) | All of `security.yml` re-run (new CVEs, no code change needed), OpenSSF Scorecard | schedule | issue/alerts in Security tab |
| Weekly (Wed) + every release candidate | **OWASP ZAP baseline** (passive) against staging (`vars.ZAP_DEFAULT_TARGET`) or a preview URL (manual dispatch with `target`) | `.github/workflows/zap.yml`, rules `.github/zap/rules.tsv` | FAIL rules break the run, and the action opens an issue |
| Daily | Posture: live headers/cookies/CORS/exposed files/source maps, Atlas configuration, bucket listing, repo rules | `.github/workflows/posture.yml` | opens/updates the issue `security-posture` |
| Monthly | Review Dependabot/Renovate backlog, Security tab alerts, Atlas access list and DB users, Vercel/Cloudflare firewall logs, R2 token expiry (`tokens_expire_on`) | owner | — |
| Quarterly | **External penetration test** (black-box web + authenticated admin + game sandbox escape + upload pipeline + IaC review). Rotate the X.509 certificates (`x509_months_until_expiration`). Restore test from Atlas PITR into a scratch cluster. Tabletop of `INCIDENT-RESPONSE.md` | third party + owner | findings tracked to closure; critical/high fixed before the next release |
| Yearly | Threat-model review (`docs/SECURITY.md`), control matrix review (`CONTROLS.md`), key rotation drill (`pnpm security:rotate-keys`) | owner | — |

## Running locally

```bash
pnpm security:posture                                   # offline: env + repo + lockfile
pnpm security:posture --target production               # judge the loaded env by production rules
pnpm security:posture --url https://staging.example     # + live checks
pnpm security:lockfile && pnpm audit --prod --audit-level high
pnpm security:test                                      # posture library unit tests
pnpm exec vitest run --config tests/frontend-security/vitest.config.ts
pnpm build && pnpm check:bundle
```

## ZAP against a preview

1. Get the preview URL from the Vercel PR comment.
2. Actions → **ZAP baseline** → Run workflow → `target = https://<preview>.vercel.app`.
3. Protected previews: the run uses the `VERCEL_AUTOMATION_BYPASS_SECRET` repository secret (output of `infra/terraform/vercel`).

The baseline is passive. **Active** scans (`zap-full-scan`, authenticated) run only against an isolated environment with its own
database, never against production. Seed it with `pnpm seed` and dedicated test admin accounts.

## Pentest scope notes for vendors

- In scope: `APP_URL`, `GAME_ORIGIN`/`MEDIA_PUBLIC_URL` hosts, `/api/v1/**`, `/api/auth/**`, `/admin/**` (test accounts with each role,
  including JIT approval flows), the game upload pipeline (ZIP validation), the postMessage bridge and sandbox.
- Out of scope: Vercel, Atlas and Cloudflare platform infrastructure (governed by their own programmes), and denial-of-service.
- Provide a staging environment with production-equivalent configuration (`pnpm security:posture --target staging` must pass).
