# Security control matrix

Status legend:
- **App**: implemented in application code.
- **IaC/CI**: implemented in Terraform, Kubernetes manifests or GitHub workflows (you apply or enable it).
- **Platform**: provided by Vercel, Atlas or Cloudflare. Nothing to build, but it must be switched on as noted.
- **N/A (Vercel)**: does not apply on Vercel. The rationale and the self-hosting equivalent are given.
- **Partial**: some of the control is in place; the rest is listed.

Streams: A = identity & access, B = detection & response, C = data/secrets/transport, D = supply chain/infra/posture,
E = frontend. Paths are repository-relative. Threat model: [`docs/SECURITY.md`](../SECURITY.md).
Frontend details: [`FRONTEND.md`](FRONTEND.md) (stream E). Zero trust and segmentation: [`ZERO-TRUST.md`](ZERO-TRUST.md).
Operations: [`INCIDENT-RESPONSE.md`](INCIDENT-RESPONSE.md), [`SECURITY-TESTING.md`](SECURITY-TESTING.md).

## 1. Authentication & session security

| Control | Status | Where | Notes / self-hosting |
|---|---|---|---|
| Authentication & session security | App | `src/server/security/session.ts`, `session-rules.ts`, `src/server/services/auth/**`, `src/app/api/auth/**` | Opaque random session token, SHA-256 at rest, `__Host-bv_admin` cookie (Secure, HttpOnly, SameSite=Strict, Path=/), idle 2h / absolute 12h, rotation on login and privilege change, revoke-all on password/role change, session binding fields. |
| Strong password hashing | App | `src/server/security/password.ts` | argon2id (19 MiB, t=2) via `@node-rs/argon2`, dummy-hash timing equalization, minimum length and complexity. |
| MFA | App | `src/server/services/auth/{mfa,totp,recovery-codes}.ts`, admin MFA enrollment gate (A) | TOTP with step-replay protection, recovery codes, TOTP secret encrypted at rest (C keyring). Enforced by the enrollment gate for admins. |
| Short-lived tokens & rotation | App + IaC | sessions (A); JIT grants `src/server/security/jit/**`; score tokens `src/server/services/scores/**`; X.509 certs `infra/terraform/atlas` (1–3 months); R2 tokens `infra/terraform/cloudflare` (`token_ttl_days`); data keys `pnpm security:rotate-keys` | Sigstore signing certificates are valid for about 10 minutes (keyless). |
| Brute-force protection | App + IaC | `src/server/services/auth/attempts.ts`, `src/server/security/rate-limit.ts` (Redis, fails closed for auth); edge: `infra/terraform/vercel` (rate_limit `/api/auth/`), `infra/terraform/cloudflare/site.tf` | Per-IP and per-account throttling, temporary lockout, credential-stuffing detection in B (`detection/rules.ts`). |

## 2. Authorization & access control

| Control | Status | Where | Notes |
|---|---|---|---|
| Authorization & access control | App | `src/server/http/handler.ts` (`adminRoute(perm, fn)`), `src/server/security/admin-page.ts` (`requireAdminPage`) | Every admin route and page checks its permission on the server. |
| Ownership checks | App | `canEditGame(ctx, game)` (A), `games.write_own` | Public resources resolve by slug and only expose published data. Reviews, scores and reports are keyed to the server-side anon hash. |
| RBAC | App | `src/server/services/admin/{roles,policy,constants}.ts` | Roles → permissions. `PRIVILEGED_PERMISSIONS` are never standing. |
| Least privilege | App + IaC | JIT elevation for privileged perms; Atlas `readWrite` on one DB (`infra/terraform/atlas`); bucket-scoped R2 tokens; per-job `permissions:` in workflows; K8s no SA token, all capabilities dropped | Separate migration identity (`MONGODB_ADMIN_URI`, `scripts/lib/admin-env.ts`) for `db:init`, `seed`, `admin:bootstrap`, key rotation and audit verification. |
| JIT admin access | App | `src/server/security/jit/**`, `src/server/services/admin/jit.ts`, `src/app/api/admin/jit/**` | Privileged permissions need an active, time-boxed elevation (request → approve → expire), and the grant is audited. Lockdown denies mutations except to `security.manage`. |

## 3. Input validation & injection defense

| Control | Status | Where | Notes |
|---|---|---|---|
| Server-side validation | App | `z.strictObject` on every body (`readJson`/`parseQuery` in `handler.ts`) | Unknown keys and `$`-prefixed keys are rejected (and reported as `input.rejected` to B). |
| Parameterized queries | App | MongoDB native driver: filters are built server-side from validated primitives only | Regex search is escaped and length-bounded. Atlas `javascript_enabled = false` removes `$where`/`$function` (IaC). |
| Command & SSRF guards | App | `src/server/security/url-safety.ts`, `src/server/security/egress.ts` (deny-by-default `egressFetch`), ESLint raw-`fetch` ban; ZIPs validated in memory, never extracted; no `child_process` in server code | DNS is checked against private, loopback, link-local and metadata ranges on every redirect hop. The posture CLI (`scripts/security/lib/http.ts`) is operator-side, not server code. |
| XSS / output encoding (frontend) | App (E, C) | React escaping, markdown without raw HTML, `src/lib/security/{sanitize-html,safe-navigation,json-ld,json}.ts`, nonce CSP + `strict-dynamic`, Trusted Types (report-only) | See [`FRONTEND.md`](FRONTEND.md). Covered by `tests/frontend-security/**` in CI. |

## 4. API & network protections

| Control | Status | Where | Notes |
|---|---|---|---|
| HTTPS/TLS everywhere | Platform + App + IaC | Vercel edge (automatic TLS, HSTS from `next.config.ts`); env validation enforces https/rediss/TLS Mongo in production (`src/config/env.ts`); Atlas TLS ≥ 1.2; Cloudflare min TLS 1.2, TLS 1.3, Always HTTPS, HSTS preload; R2 custom domains `min_tls = 1.2` | `pnpm security:posture` checks env TLS and the live HSTS / http→https redirect. |
| Rate limiting & throttling | App + IaC | `src/server/security/rate-limit.ts` (`RULES`, Redis, shared across instances); Vercel Firewall rate limits; Cloudflare `http_ratelimit` (if proxied) | App limits are authoritative. Edge limits shed load before it reaches functions. |
| CORS & security headers | App + IaC | `src/server/security/headers.ts` + `src/proxy.ts` (nonce CSP, frame-ancestors), `next.config.ts` (XFO DENY, nosniff, Referrer-Policy, Permissions-Policy, COOP, CORP, OAC, HSTS, no `x-powered-by`); CDN headers in `infra/terraform/cloudflare/main.tf` | No CORS on the app API (same-origin only). The game host sends `ACAO: *` without credentials. Verified live by `posture.ts --url` (CORS reflection probe included) and by ZAP. |
| WAF & firewall rules | IaC | `infra/terraform/vercel/main.tf` (`vercel_firewall_config`: OWASP managed, bot protection, admin allowlist, rate limits, probe blocks, IP blocks); `infra/terraform/cloudflare` (managed + OWASP Core, CDN method/prefix rules) | App-level IP blocks: `src/server/security/blocklist.ts` (B). |

## 5. Secrets, data & dependency hygiene

| Control | Status | Where | Notes |
|---|---|---|---|
| Secrets management | App + IaC + CI | Validation and entropy checks (`src/config/env.ts`); Vercel `sensitive` + write-only env vars (`infra/terraform/vercel`); no secrets in CI (throwaway per-run values, `.github/scripts/ci-secrets.sh`); gitleaks over the full history; `.gitignore` / `.dockerignore`; posture checks distinct secrets per env | Production and staging use separate projects, buckets, tokens and secrets. Nothing is shared. |
| Encryption at rest | Platform + App + IaC | Atlas volume encryption (always on) plus an optional customer AWS KMS key (`kms_enabled`); field-level AES-GCM keyring for MFA secrets and audit IPs (`src/server/security/crypto.ts`, `DATA_ENCRYPTION_KEYS`) with rotation (`pnpm security:rotate-keys`); R2 encrypts at rest | Terraform state is encrypted with SSE-KMS (see `infra/terraform/README.md`). |
| Encryption in transit | Platform + App + IaC | TLS on every hop: browser→edge, function→Atlas (TLS ≥ 1.2), →Redis (`rediss://`), →R2 (https) | — |
| Generic error messages | App | `ApiError` typed bodies, no stack traces; `src/server/security/dlp.ts` (`sanitizeErrorMessage`); generic auth failures | ZAP rule 90022 fails CI on error disclosure. |
| Dependency scanning | CI | `security.yml`: `pnpm audit` (high), OSV-Scanner, dependency review on PRs (high + license deny), Trivy fs, OpenSSF Scorecard; `ci.yml`: `pnpm audit --prod`, lockfile hygiene (`pnpm security:lockfile`: registry.npmjs.org only + sha512 integrity); Renovate/Dependabot weekly, with a 3-day release cooldown | Install-script / lockfile policy tests in `tests/frontend-security/deps.test.ts` (E). |
| Container scanning | CI | `supply-chain.yml`: Trivy image gate (HIGH/CRITICAL fail) before signing | Unsigned (failed) images can never run on K8s (admission policy). |

## 6. Logging, monitoring & testing

| Control | Status | Where | Notes |
|---|---|---|---|
| Logging | App + Platform | `src/server/logger.ts` (structured JSON, secret redaction); Vercel log drain (configure) | Atlas database audit log (`mongodbatlas_auditing`). |
| Monitoring | App + Platform + CI | `/api/health`; `SENTRY_DSN`; Atlas alerts (`infra/terraform/atlas/alerts.tf`); daily `posture.yml` | — |
| Audit & security logs | App | `src/server/security/audit.ts` + `audit-chain.ts` (append-only, hash-chained, IP hashed and encrypted); `pnpm security:verify-audit` | Security events: `src/server/security/detection/**` (B). |
| Alerts & anomaly detection | App + IaC | B: rules engine (`detection/rules.ts`, `engine.ts`, `alerts.ts`), webhook/email (`ALERT_WEBHOOK_URL`, `SECURITY_ALERT_EMAIL`); Atlas alerts (connections, scan storms, membership/role changes); posture issues | Atlas has no failed-login metric; failed logins are detected in-app by B. |
| Testing | CI | `ci.yml`: unit, integration (MongoDB 7 + Redis 7 services, skip treated as failure), game suites, frontend-security (vitest + Playwright), e2e (main/on demand), bundle leak check (`pnpm check:bundle`), security-script tests | — |
| Regular security testing | CI + process | Per PR: CodeQL, Semgrep, gitleaks, Trivy, dependency review. Weekly: scheduled scans and ZAP baseline. Daily: posture. Quarterly: external pentest | [`SECURITY-TESTING.md`](SECURITY-TESTING.md). |

## 7. Zero trust & infrastructure

| Control | Status | Where | Notes |
|---|---|---|---|
| Zero trust & service-to-service security | Partial (App + IaC) | Every request is authenticated and authorized per call (no "internal" trust); cron uses a bearer secret with constant-time compare; Atlas and R2 access is IP-restricted (Static IPs) and identity-bound | Remaining static credentials: Redis ACL password, R2 S3 key, cron secret, Resend key. All are scoped, per-environment and rotatable. |
| Mutual TLS | Partial | **App→Atlas:** X.509 client certificates (`runtime_auth = "x509"`), so the client certificate authenticates and the TLS channel is mutual. **Client→Vercel edge→function:** not configurable on Vercel (Vercel terminates TLS; there are no customer-managed client certs for function invocation). | Self-hosting: a service mesh (Istio/Linkerd) gives mTLS pod-to-pod; Cloudflare Authenticated Origin Pulls give mTLS CDN→origin. Redis and R2 have no client-certificate auth (TLS + credentials only). |
| Eliminate static API keys and DB passwords | Partial (IaC) | Atlas: X.509 or AWS IAM users and no SCRAM users (`infra/terraform/atlas`); posture warns on SCRAM. CI: GitHub OIDC for signing/attestation (no signing keys); Terraform via OIDC roles | Still static: R2 S3 keys (R2 has no workload identity), the Redis password and the Resend key. These are mitigated by scope, IP conditions, expiry and rotation. |
| Micro-segmentation | IaC | Atlas IP list / PrivateLink; Redis ACL user limited to `bv:*` keys and the listed commands; bucket-scoped R2 tokens (read/write for the app, read-only for backups); per-environment projects; K8s default-deny NetworkPolicy with DNS/Atlas/Redis/R2 egress only (`infra/k8s/networkpolicy.yaml`, optional FQDN `cilium-egress.yaml`) | [`ZERO-TRUST.md`](ZERO-TRUST.md). |
| Binary authorization & signed builds | IaC/CI (K8s path); N/A (Vercel) | `supply-chain.yml`: cosign keyless signature + SLSA provenance + SBOM attestations; `infra/k8s/policy/*` enforce them at admission | **Vercel** builds from git in its own builders, so image admission doesn't apply. The equivalent there is protected `main`, required checks, signed commits and Vercel deploying only from `main`/PRs (git fork protection). |
| Immutable infrastructure | IaC | Terraform for Atlas, Cloudflare and Vercel (PR → plan → apply, `prevent_destroy`); digest-pinned images; read-only root FS; immutable `games/<packageId>/` keys | Vercel deployments are immutable per commit. Drift is detected by daily posture. |
| Minimal/distroless images & SBOMs | IaC/CI | `Dockerfile` (distroless `nodejs22-debian12:nonroot`, no shell, UID 65532, root-owned read-only app files); CycloneDX source SBOM (cdxgen) + image SBOM (Trivy) uploaded, attested and attached to releases | Base images are tag-pinned until Renovate's digest-pin PR is merged (posture warns). |
| DLP & egress filtering | Partial (App + IaC) | `egressFetch` deny-by-default allowlist (C), `dlp.ts` log/error sanitization (C), logger redaction, Atlas Data Explorer disabled; K8s egress NetworkPolicy; CI runners in harden-runner audit mode | Vercel functions have no outbound firewall. App-level `egressFetch` is the control there. Switch harden-runner to `egress-policy: block` once the endpoint list is known. |
| CSPM | CI | `pnpm security:posture` (`scripts/security/**`): env rules, repo/lockfile rules, live headers/cookies/CORS/exposed files/source maps, Atlas Admin API (access list, backups, PITR, KMS, TLS, JS, auditing, users), anonymous bucket listing; daily `posture.yml` opens an issue | Light-weight. A commercial CSPM adds broader cloud coverage. |
| Runtime threat detection & auto-isolation | App (Vercel) + IaC (K8s) | App: B's detection → IP block, session revoke, auto-lockdown (`detection/responses.ts`, `lockdown.ts`). K8s: Falco rules + quarantine NetworkPolicy (`infra/k8s/falco/**`) | No host/kernel telemetry is available on Vercel. Detection there is application-level only. |

## 8. Frontend controls (stream E; details in [`FRONTEND.md`](FRONTEND.md))

| Control | Status | Where | Verified by |
|---|---|---|---|
| Strict CSP with nonce + `strict-dynamic` in the admin area; own-origin CSP on the prerendered public pages and on `/play`; `frame-ancestors 'none'`, `object-src 'none'`, `base-uri` everywhere | App (C) | `src/server/security/headers.ts`, `src/proxy.ts` | `posture.ts --url`, ZAP 10038/10055 |
| Trusted Types (report-only) + CSP violation reporting | App (C) | `headers.ts`, `src/server/security/csp-report.ts` → B `csp.violation` | B alerts |
| Subresource Integrity on chunks (`experimental.sri` sha384) | App (C) | `next.config.ts` | build |
| No production source maps, no secrets in client bundles | App + CI | `productionBrowserSourceMaps: false`; `scripts/check-client-bundle.ts` (E) after `next build` in `ci.yml` | `pnpm check:bundle`, `posture.ts --url` (source map probe) |
| HTML sanitization / safe navigation / safe JSON-LD | App (E) | `src/lib/security/*.ts` | `tests/frontend-security/*.test.ts`, `browser.spec.ts` |
| No tokens in web storage; in-memory CSRF token; storage guard; logout clears client state | App (E) | `src/lib/security/{memory-token,logout}.ts` | `tests/frontend-security/{memory-token,storage-guard,logout}.test.ts` |
| Game sandbox + postMessage validation | App | `sandbox="allow-scripts allow-pointer-lock"`, separate site `GAME_ORIGIN`, bridge schema checks | `tests/frontend-security/bridge.test.ts`; `posture` `env.isolation.game_origin` |
| Game/media origin headers (CSP, nosniff, OAC, CORP) | IaC | `infra/terraform/cloudflare/main.tf` | `posture.ts --game-url` |
| Clickjacking (XFO DENY + frame-ancestors) | App | `next.config.ts`, CSP | `posture`, ZAP 10020 |
| Cookie flags (`__Host-`, Secure, HttpOnly, SameSite=Strict) | App (A) | `session.ts` | `posture` `headers.cookies`, ZAP 10010/10011/10054 |
| Frontend lint guardrails (no `dangerouslySetInnerHTML` except escaped JSON-LD, no raw `fetch` on the server, …) | App (C, E) | `eslint.config.mjs`, `eslint/frontend-security.mjs` | `pnpm lint` in CI, `tests/frontend-security/eslint-rules.test.ts` |
| Dependency/lockfile integrity (registry allowlist, install scripts) | CI | `pnpm install --frozen-lockfile`, `pnpm security:lockfile`, `pnpm audit --prod`, `tests/frontend-security/deps.test.ts` | `ci.yml` static job |
