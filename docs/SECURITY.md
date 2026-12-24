# BlizzardVerse security model

## Assets
1. Admin accounts and sessions (full CMS control, publishing arbitrary game code).
2. Platform integrity: published games, homepage, legal pages, ads.
3. Visitors: their browsers (XSS, malicious games, deceptive ads) and their anonymous data.
4. Leaderboard and rating integrity.
5. Infrastructure secrets (DB URI, storage keys, signing secrets).

## Trust boundaries
| Boundary | Control |
|---|---|
| Browser → public API | Zod (`z.strictObject`), size limits, Redis rate limits per rule, same-origin check on mutations, anonymous HttpOnly id cookie |
| Browser → player account | Opaque random token in an HttpOnly `__Host-` cookie (`SameSite=Lax`), SHA-256 at rest, at most ten sign-ins; argon2id, common-password list, a wait that doubles after every wrong try, limits per address and per account that fail closed; same answer and same work for unknown names; no email or other personal data; saves are stored as text and only for games of this site |
| Browser → admin API | Server session (opaque token, SHA-256 at rest, `__Host-` cookie, `SameSite=Strict`, HttpOnly, Secure in prod), per-session CSRF token header + Origin check, permission check per route (`adminRoute`), mutation rate limit, audit log |
| Admin page render | `requireAdminPage(permission)` on the server; data loaded only through permission-checking services |
| Game code → platform | Games served from a **separate origin** (`GAME_ORIGIN`) and embedded with `sandbox="allow-scripts allow-pointer-lock"` (no `allow-same-origin`, no forms, no popups, no top navigation) ⇒ opaque origin, no cookies/storage/DOM access. Only channel is `postMessage`, validated by `event.source` and schema on the host |
| Uploaded ZIP → storage | In-memory validation (no extraction to disk): size, count, ratio, per-file/total inflated size, path traversal/absolute/symlink/encrypted entries, extension allowlist, magic bytes, entry check, optional ClamAV; stored under immutable `games/<packageId>/` keys in object storage, never in the app's public dir |
| Server → admin-supplied URLs | `safeServerFetch` (built on `egressFetch`): https only, embed allowlist, DNS resolution checked against private/loopback/link-local/metadata ranges on every redirect hop, timeout and size cap; rejections → `ssrf.blocked` |
| Server → any outbound host | `egressFetch` (`src/server/security/egress.ts`) is the only allowed `fetch` (ESLint `no-restricted-globals`): https only, host allowlist (`EGRESS_ALLOWLIST` + derived S3/Resend/Atlas/webhook/STS hosts), public-DNS check, timeout, size cap, re-validated redirects without credential forwarding across hosts; rejections → `egress.blocked`. ClamAV (plaintext clamd) must be on a private address in production |
| App → MongoDB / Redis | TLS required in production (cert + hostname verification, TLS ≥ 1.2). MongoDB auth: SCRAM, X.509 mutual TLS (in-memory cert), MONGODB-AWS (short-lived role creds via web identity) or OIDC; runtime user readWrite on the app DB only, `MONGODB_ADMIN_URI` for scripts. Redis `rediss://` + ACL user |
| Cron → jobs | `Authorization: Bearer CRON_SECRET`, constant-time compare |

## Threats and mitigations (STRIDE summary)
- **Spoofing admin**: argon2id (19 MiB, t=2), login throttling per IP and per account, temporary lockout, dummy-hash timing equalization, generic errors, optional TOTP MFA with step replay protection, session rotation on login, revoke-all on password/role change, idle (2h) and absolute (12h) expiry. Bootstrap via one-time CLI; no default password anywhere.
- **Tampering (NoSQL injection)**: request bodies are strict Zod objects of primitives; filters/updates are constructed server-side from validated values only; `$`-prefixed keys are rejected; regex search escapes user input and is length-bounded.
- **XSS**: React escaping; markdown rendered without raw HTML; link protocols restricted; JSON-LD escapes `<`; CSP on every page, `frame-ancestors 'none'`; no `dangerouslySetInnerHTML` except escaped JSON-LD and one constant script. The admin area has a per-request nonce with `strict-dynamic`. The public pages are prerendered and served from the CDN, so they cannot carry a nonce: they allow inline scripts and otherwise only scripts of this site (`buildPublicCsp()`), show user text only through React, and hold no session worth stealing (admin cookies are HttpOnly and the admin API needs a CSRF token).
- **CSRF**: `SameSite=Strict` admin cookie + CSRF token header + Origin/Referer check on every mutating route; public mutations same-origin only.
- **Clickjacking**: `X-Frame-Options: DENY`, `frame-ancestors 'none'`.
- **SSRF**: see boundary table; IP-literal hosts rejected for embeds.
- **Open redirect**: only validated relative paths for post-login redirects; stored links validated by `isSafeHref`.
- **IDOR**: admin resources require permissions, ids are validated ObjectIds; public endpoints resolve by slug and only expose published games; reviews/reports/scores are keyed to the server-side anon hash, never a client-supplied id.
- **Malicious games**: sandbox + separate origin + CSP on game origin; admin preview uses the same sandbox; embeds restricted to an allowlist.
- **Upload abuse**: zip-slip, bombs, polyglots (magic bytes), oversize; images restricted to raster formats (SVG rejected for media because media is served from the CDN origin that also hosts site imagery).
- **Leaderboard cheating**: HMAC-signed single-use score sessions bound to game + anon id, server-measured elapsed time vs claimed duration, max score and score-rate bounds, per-anon rate limits, unique nonce per submission, deterministic replay verification for Frost 2048 (verified badge). Everything else is shown as *unverified*. **Limitation:** any client-side game can be automated or modified; only replay-verified scores are trustworthy, and even those can be produced by a bot playing legitimately.
- **Rating/report spam**: one review per anon id per game (upsert), honeypot field, rate limits, link/profanity heuristics → moderation queue. **Limitation:** clearing cookies creates a new anon id; IP-hash rate limits bound the damage.
- **DoS**: rate limits (Redis, shared across instances), body size limits, pagination caps, `maxTimeMS` on queries, bounded aggregations over daily rollups instead of raw events.
- **Information disclosure**: typed error bodies without stack traces; logs redact secret-like keys; public DTOs are allow-lists; admin responses `no-store`; `/admin` is `noindex`.
- **Repudiation**: append-only audit log for logins (success/failure), permission/role changes, user management, publishing, deletion, uploads, settings and content changes. Entries are hash-chained (`seq`, `prevHash`, `hash = sha256(prevHash + canonical entry)`, unique `seq` index serializes concurrent writers); `verifyAuditChain()` detects edits, deletions, insertions and reordering. Truncation of the newest entries is only detectable against an externally anchored head hash (ship the verify output to the log drain).
- **Data at rest**: MFA secrets and audit-log IPs are AES-256-GCM encrypted with a keyring (`DATA_ENCRYPTION_KEYS`, `v1:<kid>:…`, AAD = purpose; audit IPs bound to their entry id). Rotation: prepend a key, run `rotateEncryptionKeys()` (`pnpm security:rotate-keys`), remove the old key. Audit IPs are shown as a short keyed hash; the clear IP is revealed only on an explicit, audited action requiring `audit.read` under elevation, and is checked against the chained `ipHash`.
- **DLP**: logs mask secret-like keys and sensitive values (emails, IPs, bearer/JWT tokens, connection-string credentials, AWS key ids, long hex/base64 secrets); driver errors lose connection strings. Public DTO mappers are covered by `assertNoSensitiveFields` tests. The admin analytics CSV export contains only daily rollups (day, event, game slug/title, count, duration) — no visitor ids, IPs or emails.
- **Built-in games** (`/play`) are our own code on our own origin with a policy that allows nothing from outside (`PLAY_CSP`).
- **Browser hardening**: nonce CSP (admin) + SRI (sha384), img/connect limited to configured hosts (Google ad hosts only when monetization is enabled), violations reported to `/api/csp-report` (`csp.violation` events); Trusted Types in report-only; CORP same-origin, COOP same-origin, Origin-Agent-Cluster, X-DNS-Prefetch-Control off, X-Permitted-Cross-Domain-Policies none; Permissions-Policy delegates fullscreen/gamepad only to self + `GAME_ORIGIN`. COEP is deliberately not set (it would block third-party embed and ad iframes). API CORS is same-origin only (cross-origin preflights → 403, no wildcard ACAO). The game asset origin keeps `Access-Control-Allow-Origin: *` because sandboxed games have an opaque (`null`) origin; those assets are public, immutable and credential-less.

## Rate-limit rules
Defined in `src/server/security/rate-limit.ts` (`RULES`). Exceeding returns HTTP 429 with `Retry-After`. Auth/admin limits fail closed if Redis is unreachable; public read limits fail open (logged).

## Proxy / IP trust
`TRUSTED_PROXY_HOPS` controls how many `X-Forwarded-For` hops are trusted (Vercel: 1). With 0, forwarded headers are ignored entirely.

## Operational checklist
- [ ] Unique secrets per environment (`SESSION_SECRET`, `SCORE_SIGNING_SECRET`, `ANON_ID_SALT`, `CRON_SECRET`), rotated on suspicion (production validation refuses reuse, placeholders and low entropy). Store them as Vercel "Sensitive" env vars, Doppler, or AWS Secrets Manager.
- [ ] `DATA_ENCRYPTION_KEYS` set (random 32-byte key); old keys removed after rotation.
- [ ] Atlas: X.509 or AWS IAM database user for the runtime (no static password); separate admin user only in `MONGODB_ADMIN_URI` for scripts.
- [ ] Redis over `rediss://` with an ACL user limited to rate-limit/detection commands on `bv:rl:*` and `bv:sec:*`.
- [ ] `EGRESS_ALLOWLIST` reviewed; `pnpm security:verify-audit` scheduled and its head hash shipped to the log drain.
- [ ] `GAME_ORIGIN` on a different registrable domain from `APP_URL` (e.g. `*.blizzardverse-cdn.com`).
- [ ] Redis configured (`RATE_LIMIT_DRIVER=redis`), `TRUSTED_PROXY_HOPS=1` on Vercel.
- [ ] Atlas: network access restricted, least-privilege DB user, backups enabled.
- [ ] R2/S3 keys scoped to the one bucket; bucket not listable publicly.
- [ ] MFA enabled for every owner account.
- [ ] `pnpm audit` in CI; Dependabot/Renovate enabled.
- [ ] Error monitoring (`SENTRY_DSN`) and log drain configured.
