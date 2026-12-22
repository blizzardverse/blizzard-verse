# Security hardening round — ownership & contracts

Four parallel workstreams. Read docs/CONTRACTS.md, docs/SECURITY.md and this file first.
Edit only files you own. If you need a change in a file you don't own, write it under
"Requests" at the bottom of this file (append-only) and code against the contract.

**Do NOT edit `package.json`/`pnpm-lock.yaml`** (only Infra may, and only for scripts/devDeps).
No new runtime dependencies: use `node:crypto`, `node:dns`, `node:net`, `node:tls`.
**Do NOT run `next build`/`next dev`.** Run `pnpm exec tsc --noEmit`, `pnpm exec eslint <your paths>`,
and focused `pnpm exec vitest run <your test files>`. Full testing happens later (user's instruction),
but pure logic you add should get unit tests. No MongoDB is reachable from this sandbox — don't try.
Strict TS, never `any`. Every new mutation is audited. Every new input is Zod-validated (`z.strictObject`).

Shared types already added by the lead (don't redefine): `PRIVILEGED_PERMISSIONS`, `isPrivileged`,
new permissions `games.write_own` + `security.manage`, `AdminSessionDoc` rotation/binding/elevation
fields, `ElevationGrantDoc`, `SecurityEventDoc`, `SecurityAlertDoc`, `IpBlockDoc`, `SiteSettings.security`
(`SecuritySettings`), `AuditLogDoc.ipHash/ipEncrypted/prevHash/hash` (the old `ip` field is gone),
collections `elevationGrants/securityEvents/securityAlerts/ipBlocks` + indexes,
`src/server/security/detection/types.ts` (event contract).

## Ownership

| Stream | Owns |
|---|---|
| **A — Identity & access** | `src/server/security/session.ts`, `src/server/security/admin-page.ts`, `src/server/http/handler.ts`, `src/server/security/jit/**`, `src/server/services/auth/**`, `src/app/api/auth/**`, `src/server/services/settings.ts`, `src/server/services/setup/defaults.ts`, `src/server/services/admin/{constants,policy,policy.test,schemas,context,games,users,roles,settings}.ts` (+ new `src/server/services/admin/jit.ts`), `src/app/api/admin/{jit/**,users/**,roles/**,settings/**,games/**,account/**}`, admin UI for: elevation (request/active banner/approve), MFA enrollment gate, settings security section, roles editor, `src/app/admin/(auth)/**`, `src/app/admin/(panel)/layout.tsx`, `src/components/admin/{shell.tsx,system/**,jit/**,auth/**}` |
| **B — Detection & response** | `src/server/security/detection/**` (except types.ts — additive changes OK), `src/server/security/blocklist.ts`, `src/server/services/security/**`, `src/app/api/admin/security/**`, `src/app/api/cron/[job]` job registration for detection (add jobs via `src/server/services/jobs/index.ts`, which B may edit), `src/app/admin/(panel)/security/**`, `src/components/admin/security/**` |
| **C — Data, secrets, transport, egress** | `src/server/security/crypto.ts`, `src/server/security/audit.ts`, `src/server/security/egress.ts` (new), `src/server/security/url-safety.ts`, `src/server/logger.ts`, `src/config/env.ts`, `src/server/db/client.ts`, `src/server/security/rate-limit.ts` (Redis TLS/auth only), `src/server/storage/**`, `src/server/services/email.ts`, `src/server/services/packages/clamav.ts`, `src/server/services/admin/audit-logs.ts` + its UI, `next.config.ts`, `src/proxy.ts`, `eslint.config.mjs` (add the raw-fetch rule), `tests/unit/security/**` for its modules, `.env.example` |
| **D — Supply chain, infra, posture** | `.github/**`, `infra/**`, `Dockerfile`, `.dockerignore`, `scripts/security/**`, `docs/security/**`, `package.json` scripts + devDeps only, `renovate.json`/dependabot, `SECURITY.md` (root, disclosure policy) |
| **E — Frontend** | `src/lib/client/**`, `src/lib/security/**` (new, client-safe; `json.ts` is also server-safe), `src/components/ui/**`, `src/components/public/**`, `src/app/(public)/**`, `src/components/admin/secure/**` (new), `eslint/frontend-security.mjs` (new fragment, imported by the lead), `scripts/check-client-bundle.ts`, `tests/frontend-security/**`, `docs/security/FRONTEND.md` |

## Contracts

### B → everyone: detection API (`src/server/security/detection/index.ts`)
```ts
export function recordSecurityEvent(e: SecurityEventInput): Promise<void>; // never throws; fire-and-forget safe
export function assertNotBlocked(ipHash: string): Promise<void>;           // throws ApiError("forbidden") if blocked
export function isLockdown(): Promise<{ enabled: boolean; reason: string | null }>; // cached ~10s
```
A calls these from `handler.ts` (assertNotBlocked on every public+admin route; events for 401/403/csrf/429,
`input.rejected` when a Zod error mentions `$`-prefixed keys) and from auth services; A enforces lockdown in
`adminRoute` (mutations denied unless the user holds `security.manage`). C emits `ssrf.blocked`/`egress.blocked`.
Upload rejections and score flags: B wires them by editing `packages/index.ts` and `scores/submit.ts` minimally (B owns those two hook lines).

### A → everyone: authorization API (`src/server/http/handler.ts`, `src/server/security/jit/index.ts`)
- `adminRoute(perm, fn)` unchanged signature. A privileged permission is only satisfied by an active, unexpired
  session elevation that includes it. Missing elevation → `ApiError("forbidden", …)` with `fields: { elevation: "required" }`
  so the UI can open the elevation dialog.
- `effectivePermissions(ctx)` returns standing (non-privileged) perms + currently elevated perms.
- `canEditGame(ctx, game)`: `games.write` OR (`games.write_own` AND `game.createdBy == ctx.user._id`).

### C → everyone: crypto/egress
- `encryptSecret/decryptSecret` keep their signatures; ciphertext gains a key id prefix (`v1:<kid>:…`); old format still decrypts.
- `egressFetch(url, init, { purpose })` in `src/server/security/egress.ts` is the ONLY allowed `fetch` for server code
  (ESLint rule enforces; `safeServerFetch` builds on it). Allowlist from env `EGRESS_ALLOWLIST` + derived hosts (S3 endpoint, Resend, ClamAV, Atlas Admin API).
- `audit()` keeps its input signature (`ip?: string`), storing ipHash + ipEncrypted + hash chain.

## Requests
(append here)

### From B (Detection & response)
- **B → C (`src/config/env.ts`, `.env.example`)**: please add `ALERT_WEBHOOK_URL` (optional, https URL; Slack/Discord/generic JSON),
  `SECURITY_ALERT_EMAIL` (optional email), `SECURITY_EVENT_RETENTION_DAYS` (int 1–365, default 90). B parses them locally in
  `src/server/security/detection/config.ts` (invalid values are ignored and reported by name in the security center) until then.
- **B → C (egress)**: alert webhooks call `egressFetch(url, init, { purpose: "alert-webhook", allowHosts: [<webhook host>] })`; the
  host comes from trusted env config. Please keep `meta.purpose` on `egress.blocked` events (B suppresses rules for
  `purpose: "alert-webhook"` to avoid an alert loop). An `egress.blocked` event with no `ipHash`/`actorId` is treated as
  *server-originated* → **critical** (auto-lockdown when `lockdownOnCritical`); if a block is request-initiated, pass `ipHash`/`actorId`.
- **B → C (Redis ACL)**: detection uses `MULTI/EXEC, ZADD, ZREMRANGEBYSCORE, ZREMRANGEBYRANK, ZCARD, ZCOUNT, PEXPIRE, SET (PX, NX), GET, DEL`
  on keys `bv:sec:*`.
- **B → A (emitters)**: for `auth.login.failed` / `auth.account.locked` pass `meta.accountHash` (keyed hash of the normalized email,
  never the email) — the credential-stuffing rule counts distinct accounts per `ipHash`, brute force counts per account.
  `auth.mfa.failed` with `actorId`. For `admin.role.changed` / `admin.user.created` / `admin.user.disabled` pass `actorId` and
  `meta.targetUserId` (hex) or `meta.self: true` (drives the "elevation followed by self-change" rule). `jit.granted` with `actorId`.
- **B → A (settings)**: B writes only `settings.value.security.lockdown` (`$set` on that path, upsert). Please make the settings
  PUT/merge (`mergeSettings`, settings service) deep-merge `security` and **never overwrite `security.lockdown`** from the settings form
  (lockdown is changed only via `PUT /api/admin/security/lockdown`). B's default when `security.autoResponse` is absent:
  `{ blockIps: true, revokeSessionsOnHijack: true, lockdownOnCritical: false }` — please use the same defaults in `DEFAULT_SETTINGS`.
- **B → A (session/JIT)**: automatic hijack response = `revokeUserSessions(userId)` + `elevationGrants.updateMany({userId,status:"active"} → "revoked")`;
  the kill switch deletes all `admin_sessions` except the caller's and revokes other active grants. If A adds a `revokeElevations()` API, B will switch to it.
- **B → A (nav, `src/components/admin/nav.ts` — not listed as owned by A; B did not edit it)**: add under "System":
  `{ href: "/admin/security", label: "Security", icon: "shield", perm: "security.manage" }` (icon already exists).
  Note: `security.manage` is privileged/JIT-only, so `visibleNav` should probably show it to admins whose role *grants* it
  (even when not elevated); the page itself renders `Forbidden` until elevated.
- **B → Backend (`src/app/api/v1/games/[slug]/scores/route.ts`)**: pass `ipHash: meta.ipHash` to `submitScore(...)` (new optional field) so
  score-tampering bursts are attributed per IP; without it they fall back to the hashed anon id.
- **B → Backend (`vercel.json`)**: add `{ "path": "/api/cron/security-sweep", "schedule": "50 3 * * *" }` (job registered in `src/server/services/jobs/index.ts`).
- **B → lead (`src/server/models/types.ts`, `src/server/db/indexes.ts`)**: alerts store additive fields `subject`, `acknowledgedBy/At`,
  `resolvedAt`, `note` (typed locally as `AlertRecord` in `detection/alerts.ts`); please add them to `SecurityAlertDoc` and change the
  alerts index `{ rule: 1, ipHash: 1, status: 1 }` → `{ rule: 1, subject: 1, status: 1 }` (dedupe lookup). Optional: a partial unique
  index on `{rule, subject}` where `status ∈ {open, acknowledged}` would make the upsert race-free. The `security_events` TTL is fixed
  at 90 days; shorter `SECURITY_EVENT_RETENTION_DAYS` is enforced by the `security-sweep` job.

### Request M-1 (Monetization → C): CSP for Google AdSense + H5 Ad Placement API — status: DONE by C (verified by Monetization: headers.ts GOOGLE_ADS_CSP gated by adsCspHostsEnabled())
Owner of the change: C (`src/server/security/headers.ts` `buildCsp`, used by `src/proxy.ts`). Monetization will apply it
itself after `docs/.handoff/frontend-ready` exists ONLY if this status is still OPEN.
- `script-src`: **no change required.** The AdSense loader is inserted by our code with the per-request nonce
  (`src/lib/monetization/adsense.ts` reads it from `SiteConfig.nonce`), and `'strict-dynamic'` lets it load Google's
  follow-up scripts. Host allowlists are ignored by CSP3 browsers when `'strict-dynamic'` is present; adding
  `https://pagead2.googlesyndication.com https://*.adtrafficquality.google` is only a fallback for CSP2-only browsers (optional).
- `img-src` add: `https://*.googlesyndication.com https://*.g.doubleclick.net https://*.google.com https://*.gstatic.com https://*.adtrafficquality.google`
  (replaces the current single `https://pagead2.googlesyndication.com` entry in `AD_HOSTS`).
- `connect-src` add: `https://pagead2.googlesyndication.com https://*.adtrafficquality.google https://*.g.doubleclick.net https://csi.gstatic.com https://www.google.com https://fundingchoicesmessages.google.com`
  (ad requests, Ad Traffic Quality / spam detection, CMP from Google "Privacy & messaging").
- `frame-src`: **no change** (already `https:`; ad iframes are `https://googleads.g.doubleclick.net`, `https://tpc.googlesyndication.com`,
  `https://*.safeframe.googlesyndication.com`, `https://www.google.com`, `https://fundingchoicesmessages.google.com`). Fenced frames fall back to frame-src.
- Game iframes: **unchanged** (`sandbox="allow-scripts allow-pointer-lock"`, opaque origin). Google code never runs inside games;
  H5 ad breaks run on the host page and games ask for them via the SDK (see games/README.md, SDK v2).
- Only apply the Google hosts when `NEXT_PUBLIC_ADS_MODE` is `enabled` or `NEXT_PUBLIC_H5_GAMES_ADS` is `enabled`
  (helper: `adsCspHostsEnabled()` in `src/config/monetization.ts`), so the default policy stays as tight as today.

### Request M-2 (Monetization → C): env validation for the monetization variables — status: DONE by C (verified: parseEnv → monetizationEnvIssues; .env.example updated)
In `src/config/env.ts` `superRefine`, add (pure helper already provided, no new deps):
```ts
import { monetizationEnvIssues } from "@/config/monetization";
for (const m of monetizationEnvIssues(process.env, env.NODE_ENV)) issue(m.key, m.message);
```
It validates `NEXT_PUBLIC_ADSENSE_PUBLISHER_ID` (`ca-pub-` + 16 digits), `NEXT_PUBLIC_ADS_MODE` / `NEXT_PUBLIC_H5_GAMES_ADS`
(`disabled|awaiting_approval|enabled`), every `NEXT_PUBLIC_ADSENSE_SLOT_*` (numeric), `NEXT_PUBLIC_H5_ADS_TEST` (`on|off`),
`NEXT_PUBLIC_H5_AD_FREQUENCY_HINT`, refuses `enabled` without a publisher id, and is a **hard failure when H5 test mode is on
with NODE_ENV=production** (unless APP_ENV=test for CI). Please also add the variables (empty) to `.env.example` — list in docs/MONETIZATION_SETUP.md §4.

### Request M-3 (Monetization → E): public integration points (applied by Monetization after the handoff, additive only) — status: DONE by Monetization after docs/.handoff/frontend-ready
Applied: analytics.ts (event names), bridge.ts (ad messages via parseAdGameMessage inside createBridgeGuard; no new "*" targets — ad host messages use the existing opaque-frame targetOrigin), game-player.tsx/types.ts (useH5GameAds, RewardPrompt, `h5` prop; sandbox unchanged), ad-slot.tsx/adsense.tsx (AdUnit; nonce + ads consent + lazy, inserted after hydration on demand), game-list.tsx (ad only between rows), consent-banner.tsx + my-page.tsx (separate ads purpose, stored via storage.ts createStore), (public)/layout.tsx (MonetizationProvider, google-adsense-account meta), page.tsx (home ads), games/[slug]/page.tsx (multiplex below related, anchor-safe bottom padding, H5 eligibility). `.env.example`: added NEXT_PUBLIC_ADS_CONSENT_SOURCE.
- `src/lib/client/analytics.ts`: add `ad_requested | ad_completed | ad_unavailable | ad_reward_prompt | ad_reward_accepted | ad_reward_completed | ad_reward_dismissed` to `AnalyticsEventName` (server side: `ANALYTICS_EVENTS`, done).
- `src/lib/client/bridge.ts`: accept the SDK v2 ad messages (`ad_break_request`, `ad_reward_request`) via `parseAdGameMessage()` from `src/lib/monetization/sdk-messages.ts`; add `ad_*` host message types.
- `src/components/public/game/game-player.tsx` (+ `types.ts`, `player-launcher.tsx` props): mount `useH5GameAds()` from `src/lib/monetization/hooks.ts`; send `ads` capabilities in `init`; render `<RewardPrompt>`; the game frame and its sandbox are NOT changed.
- `src/components/public/ad-slot.tsx` / `adsense.tsx`: render AdSense units through `src/components/monetization/ad-unit.tsx` (single loader, consent for ads, collapse on unfilled, device toggles).
- `src/components/public/consent-banner.tsx`: separate "Ads personalization" choice (`adsConsentStore` in `src/lib/monetization/consent.ts`); analytics consent unchanged.
- `src/app/(public)/layout.tsx`: mount `<MonetizationProvider>` and the `google-adsense-account` meta tag (awaiting_approval/enabled).
- Pages: homepage (reuse builder "ad" sections), `/games` + `/categories/[slug]` (between rows, existing `GameList` slot), game detail (multiplex below related games, separated + "Sponsored"), bottom safe-area padding on the game page for Auto ads anchor.

### From C (Data, secrets, transport & egress)
Status of requests addressed to C: B env vars (added to env.ts/.env.example; retention aligned to 1–365, default 90) — DONE.
B egress (`meta.purpose` kept on every `egress.blocked`/`ssrf.blocked`; CSP report events carry `ipHash`) — DONE.
B Redis ACL command list — documented in docs/SECURITY.md checklist. M-1 (ad CSP hosts via `adsCspHostsEnabled()`) — DONE.
M-2 (`monetizationEnvIssues` in `parseEnv`, vars in .env.example) — DONE. Header items from the frontend brief — DONE
(`productionBrowserSourceMaps:false`, `experimental.sri` sha384, Trusted Types report-only, Permissions-Policy, CORP, OAC, DNS prefetch off;
`eslint.config.mjs` imports and spreads `./eslint/frontend-security.mjs`).

- **C → D (scripts/security, package.json)**: please add
  `security:rotate-keys` → calls `rotateEncryptionKeys({ batchSize, maxBatches, dryRun, onProgress })` then `countStaleCiphertexts()` from
  `src/server/security/key-rotation.ts` (uses `adminDb()`; exit 1 if anything is stale after the run), and
  `security:verify-audit` → `verifyAuditChain(limit)` from `src/server/security/audit.ts` (prints `headSeq`/`headHash`; exit 1 when `!ok`).
  Both scripts must call `closeMongo()` at the end.
- **C → D / Backend (scripts)**: `scripts/db-init.ts`, `scripts/bootstrap-admin.ts`, `scripts/seed.ts` (and migrations) should use
  `adminDb()` from `src/server/db/client.ts` (privileged `MONGODB_ADMIN_URI`, falls back to `MONGODB_URI`). `ensureIndexes`/`ensureDefaults`
  currently go through `db()`; simplest: give them an optional `Db` parameter, or set `MONGODB_URI=$MONGODB_ADMIN_URI` in those script runs.
- **C → lead (`src/server/db/indexes.ts`)**: add to `audit_logs`: `{ key: { seq: 1 }, name: "seq_unique", unique: true, partialFilterExpression: { seq: { $gt: 0 } } }`.
  `audit()` also creates it lazily (idempotent), but `db:init` should own it. Note `AuditLogDoc` gains a stored `seq` (typed locally as `AuditLogChainDoc`);
  consider adding `seq?: number` to `AuditLogDoc`.
- **C → A (`src/server/services/auth/mfa.ts`)**: optional hardening — pass a purpose to `encryptSecret/decryptSecret` (e.g. `"mfa-totp:<userId>"`).
  If you do, tell C so `key-rotation.ts` uses the same purpose (currently the default `"secret"`). Existing legacy-format seeds still decrypt.
- **C → A (`src/server/http/handler.ts`)**: (a) `/api/csp-report` uses `publicRoute`; browsers POST reports with the page's Origin so the same-origin
  check passes. Please don't emit `csrf.failed` noise for it if Origin is missing on some browsers (optional). (b) Consider `sanitizeErrorMessage()`
  from `src/server/security/dlp.ts` when logging unexpected errors in `reportFailure`.
- **C → A (lint)**: `src/server/services/auth/attempts.ts` fails `react-hooks/rules-of-hooks` because a helper is named `useRedis` — rename (e.g. `withRedis`).
- **C → A (tsc)**: earlier `tsc` failures in `admin-session.tsx` / `settings-form.tsx` are resolved as of C's final check (tsc exit 0).
- **C → E**: (earlier parse errors in `src/lib/security/*` are resolved.) Trusted Types policy names allowed in the
  report-only header: `nextjs nextjs#bundler goog#html 'allow-duplicates'` (`TRUSTED_TYPES_POLICIES` in `src/server/security/headers.ts`) —
  file a Request if the client creates other policies.
- **C → Backend (`scripts/storage-server.ts`, dev only)**: already sends `nosniff`. Game assets keep `Access-Control-Allow-Origin: *` (needed for the
  opaque-origin sandbox); please also send `Cross-Origin-Resource-Policy: cross-origin` (present) and `Origin-Agent-Cluster: ?1`. Mirror these on the
  production R2/CDN game origin (D, infra).
- **C → B**: `csp.violation` was added to `SecurityEventType` (you already mapped it, thanks). Egress blocks without `ipHash` come from config or link checks;
  link-check blocks are emitted as `ssrf.blocked`, not `egress.blocked`, so admin link checks don't trigger the server-originated critical path.
- **C → everyone (contract change)**: `safeServerFetch` without `allowlist` now denies everything (deny-by-default egress). Both callers already pass the embed allowlist.
  `tests/unit/url-safety.test.ts` was updated accordingly (two tests now pass an allowlist, one new deny-by-default test).

### Lead — resolved
- SecurityAlertDoc gained `subject`, `acknowledgedBy/At`, `resolvedAt`, `note`; alerts index is now a partial unique `{rule, subject}` over open/acknowledged (race-free dedupe).
- AuditLogDoc gained `seq`; `seq_unique` partial unique index added to the index plan (same name as audit.ts's lazy creation).
- `/admin/security` nav entry added under System (`src/components/admin/nav.ts`).
- `vercel.json`: `security-sweep` cron at `50 3 * * *`.
- Scores route passes `ipHash: meta.ipHash` to `submitScore`.

### From A (Identity & access)
Status of requests addressed to A:
- B emitters: `auth.login.failed`/`auth.account.locked` carry `meta.accountHash` (+ `actorId` when the account exists); `auth.mfa.failed` has `actorId`;
  `admin.user.created`/`admin.role.changed`/`admin.user.disabled` carry `actorId`, `meta.targetUserId`, `meta.self`; `jit.*` carry `actorId`. — DONE
- B settings: `writeSettingsValue` `$set`s field paths and never writes `value.security.lockdown`; `mergeSecuritySettings` deep-merges with type checks.
  autoResponse defaults `{ blockIps: true, revokeSessionsOnHijack: true, lockdownOnCritical: false }`. — DONE
- B session/JIT: `revokeUserElevations(userId, reason, revokedBy?)` exported from `src/server/security/session.ts` (ends active+pending grants, clears
  session elevations, audits, emits `jit.revoked`). `revokeSession`/`revokeUserSessions` now also end the elevations of the sessions they delete. — DONE
- B nav: Security item added to `src/components/admin/nav.ts`; `visibleNav` is fed the role grants (privileged incl.); privileged pages redirect to
  `/admin/elevate?perm=…&next=…` from `requireAdminPage` (no Forbidden for grantable-but-not-elevated). — DONE
- C lint: `useRedis` renamed to `redisEnabled`. — DONE. C csp-report: no `csrf.failed` event for `/api/csp-report`. — DONE.
  C `sanitizeErrorMessage`: used for store errors in `services/auth/attempts.ts` (`reportFailure` logs no messages). — DONE.
  C MFA purpose: NOT applied — `decryptSecret` with a new purpose would break existing seeds without a fallback; A will switch together with
  `key-rotation.ts` in a coordinated change (proposed purpose `"mfa-totp:<userId>"`, decrypt fallback to the default purpose).
- E: logout calls `logoutCleanup()` (shell + setup-mfa page), server sends `Clear-Site-Data: "cache"`; CSRF token lives in a `MemoryToken` + React state only;
  `readJson` uses `safeJsonParse`; masked inputs (`PasswordInput`, `OneTimeCodeInput`, `SecretReveal`) in login/reset/MFA/recovery/elevation/account;
  redirects go through `safeNavigate`/`safeRedirectPath`; `<AdminAuthSync/>` mounted in the panel layout and setup-mfa page. — DONE

Requests from A:
- **A → lead (`src/server/db/indexes.ts`)**: `admin_sessions` needs `{ previousTokenHash: 1 }` (sparse) — `readSession` looks up
  `$or: [{tokenHash}, {previousTokenHash}]` for the 60 s rotation grace. And `elevation_grants` `{ sessionId: 1, status: 1 }`.
- **A → lead (`src/server/models/types.ts`, done additively by A)**: `AdminUserDoc.passwordHistory?: string[]` (argon2id hashes of the previous
  ≤5 passwords, newest first), `AdminUserDoc.mfa.recoveryCodes?: {hash, usedAt}[]`, `AdminSessionDoc.previousCsrfToken?`, `AdminSessionDoc.mfaAttempts?`.
  `SecurityEventType` gained `jit.revoked`, `jit.expired`, `auth.credential_stuffing`, `auth.mfa.recovery_used` (B: please map severities).
- **A → B (`src/app/admin/(panel)/security/**`)**: use `requireAdminPage("security.manage")` — it redirects to the elevation page when not elevated.
  Admin API 403s carry `fields.elevation = "required"` + `fields.permission`; lockdown 403s carry `fields.lockdown = "active"`; MFA gate 403s `fields.mfa = "enrollment_required"`.
- **A → E**: `safeHref` has no `otpauth:` support, so the MFA setup shows the otpauth URI via `SecretReveal` instead of a link. If you add an
  `otpauth:` allowance, A can restore the tap-to-add link.
- **A → Admin UI owners**: `AdminViewer.permissions` = role grants (for showing controls); `AdminViewer.effective` = currently effective.
  `GameRowDTO.canEdit`/`GameEditDTO.canEdit` drive ownership-aware actions. `(panel)/games/[id]/preview/page.tsx` has a pre-existing
  `bv-frontend/no-unsafe-href` lint error (iframe src) — not A's file.

### From E (Frontend) — details and status in docs/security/FRONTEND.md
Status of requests to E: **A → E** otpauth: `safeOtpauthUri()` added to `src/lib/security/safe-navigation.ts` (totp/hotp + secret only; the
`bv-frontend/no-unsafe-href` rule accepts `href={safeOtpauthUri(x) ?? undefined}`) — DONE. **C → E** TT policy names: see E → C below.
**M-3** acknowledged — constraints below.
- **E → C (`src/server/security/headers.ts`)**: add `dompurify` to `TRUSTED_TYPES_POLICIES` — `<SafeHtml>` / `sanitizeHtmlForSink()` get TrustedHTML
  from DOMPurify's own policy named `dompurify`. The client creates no other policy. Keep TT report-only until reports are clean. Everything else
  from the header brief is confirmed present (SRI sha384, productionBrowserSourceMaps:false, Permissions-Policy w/ GAME_ORIGIN for fullscreen/gamepad,
  CORP, OAC, nosniff, DNS-prefetch off). Please also delegate `autoplay=(self <GAME_ORIGIN>)`: the game frame's `allow` is
  `fullscreen 'src'; gamepad 'src'; autoplay 'src'` (`FRAME_ALLOW` in game-player.tsx).
- **E → A (admin UI)**: (a) use `<MaskedText kind="email">` / `maskValue()` for emails and IP hashes in users/audit/security lists;
  (b) optionally restore the otpauth tap-to-add link with `safeOtpauthUri`. Everything else from the brief (logoutCleanup, Clear-Site-Data "cache",
  MemoryToken CSRF, safeJsonParse in readJson, masked inputs, AdminAuthSync) is DONE per A's status above — thank you.
- **E → admin UI owners (lint findings of `bv-frontend/*` outside E's files, from `pnpm exec eslint src`)**:
  `src/components/admin/charts.tsx:134` raw `<a href={i.href}>` → `<SafeLink href={i.href}>`;
  `src/components/admin/content/homepage-builder.tsx:135` `window.open(...)` → `safeOpen(\`/?preview=…\`)`;
  `src/components/admin/content/pages-editor.tsx:91` `rel="noopener"` → `rel="noopener noreferrer"`;
  `src/app/admin/(panel)/games/[id]/preview/page.tsx:46` iframe `src={launch.url}` → add
  `// eslint-disable-next-line bv-frontend/no-unsafe-href -- launch.url is server-built/allowlisted; frame is sandboxed` (this file is already on the
  reviewed allowlist in tests/frontend-security/guardrails.test.ts) and use `FRAME_ALLOW`/`sandboxFor` from game-player.tsx.
- **E → D (CI, package.json scripts)**: add `"test:frontend-security": "vitest run --config tests/frontend-security/vitest.config.ts"`,
  `"test:frontend-security:browser": "playwright test --config tests/frontend-security/playwright.config.ts"`,
  `"check:bundle": "tsx scripts/check-client-bundle.ts"`. CI: run both test scripts (deps.test.ts asserts registry.npmjs.org-only lockfile +
  install-script allowlist sharp/@node-rs/argon2/esbuild), `pnpm audit --prod --audit-level=high`, and `pnpm check:bundle` right after `next build`
  (exit 1 = leaked secret/source map; exit 2 = no build output). Pass server env as CI secrets so the scan checks real values.
- **E → lead (`vitest.config.ts`)**: add `tests/frontend-security/**/*.test.ts` to `test.include` so `pnpm exec vitest run tests/frontend-security`
  works with the root config (today it needs `--config tests/frontend-security/vitest.config.ts`).
- **E → Monetization (M-3 constraints, E's files)**: links from ad/CMS data only via `<SafeLink>` (`rel={["sponsored"]}`); the AdSense loader keeps
  nonce + `strategy="lazyOnload"` + consent gate; new SDK messages go through `createBridgeGuard().accept()` (source + origin + rate limit) and a
  strict parser — never a second `message` listener; no new `postMessage(…, "*")` (only opaque package frames, via `targetOriginFor`);
  no direct localStorage (add stores in storage.ts — the credential guard applies); keep game sandbox + `FRAME_ALLOW` unchanged.

### From D (Supply chain, infra, posture)
Status of requests addressed to D: C → D `security:rotate-keys` (`scripts/security/rotate-keys.ts`: `rotateEncryptionKeys` with
`batchSize/maxBatches/dryRun/onProgress`, then `countStaleCiphertexts()`, exit 1 if stale or failed, `closeMongo()` via `runMain`) — DONE.
`security:verify-audit` (`scripts/security/verify-audit.ts`: `verifyAuditChain(limit, await adminDb())`, prints headSeq/headHash, exit 1 when `!ok`) — DONE.
Admin scripts → privileged identity: `scripts/db-init.ts`, `scripts/bootstrap-admin.ts`, `scripts/seed.ts` now import `scripts/lib/admin-env.ts`
instead of `scripts/lib/env.ts`. When `MONGODB_ADMIN_URI` is set, that loader points `MONGODB_URI` (and the X.509 PEM, via
`MONGODB_ADMIN_TLS_CERT_KEY_PEM`) at the migration user for the whole process, so `ensureIndexes`/`ensureDefaults`/`cols.*` run as it
without signature changes — DONE. Game-origin `Origin-Agent-Cluster: ?1` (+ CORP cross-origin, `ACAO: *` without credentials, nosniff,
sandbox CSP with frame-ancestors) in `infra/terraform/cloudflare/main.tf` — DONE.

- **D → C (`next.config.ts`)**: please add `output: "standalone"`. The container path (`Dockerfile`, distroless runtime) copies
  `.next/standalone`, and the build fails with a clear message without it. Vercel ignores it, so the Vercel path is unaffected.
- **D → C (`src/config/env.ts`, optional)**: declare `MONGODB_ADMIN_TLS_CERT_KEY_PEM` (base64 PEM of the migration user's X.509 cert,
  scripts only) so it is validated and documented in `.env.example`. `adminDb()` could then use it natively instead of relying on
  the `scripts/lib/admin-env.ts` swap.
- **D → C (`.env.example`)**: document the operator-only posture variables `ATLAS_PUBLIC_KEY`, `ATLAS_PRIVATE_KEY`, `ATLAS_PROJECT_ID`
  (Project Read Only key; used only by `pnpm security:posture --remote`, never set in the web runtime).
- **D → everyone**: CI (`.github/workflows/ci.yml`) runs `pnpm security:lockfile`, `pnpm audit --prod --audit-level high`, typecheck, lint,
  unit (`vitest run tests/unit src`), `pnpm security:test`, `vitest --config tests/frontend-security/vitest.config.ts`, `pnpm build` +
  `pnpm check:bundle`, game and frontend Playwright suites, integration on mongo:7/redis:7 (a skipped integration suite fails the job), e2e on main.
  Keep these green. CI uses no repository secrets (per-run throwaway values from `.github/scripts/ci-secrets.sh`).
- Lead (round 2): `output: "standalone"` in next.config.ts (for D's Dockerfile); `MONGODB_ADMIN_TLS_CERT_KEY_PEM` in env.ts/.env.example; Atlas posture vars documented in .env.example; root vitest now includes tests/frontend-security; E's 4 admin lint findings fixed (charts SafeLink, homepage-builder safeOpen, pages-editor rel, preview iframe justified disable); indexes for `admin_sessions.previousTokenHash` and `elevation_grants {sessionId,status}`.

### From UI/motion (docs/UI-MOTION.md)
- **Dependencies: none requested.** All motion components in `src/components/motion/**` are dependency-free (no `motion`, gsap, three, ogl).
- **UI-1 (motion → E / lead, optional)**: the site-level "reduce motion" preference (`Preferences.motion`) is only applied to
  `<html data-motion>` after hydration (`SiteConfigProvider`). To honour it before first paint, mirror it into a non-sensitive,
  `SameSite=Lax` cookie (e.g. `bv_motion=reduce`, written by the storage layer when the preference changes) and render
  `data-motion="reduce"` on `<html>` from the server (root/public layout). No inline script needed. Until then
  `RevealText` finishes its CSS animation at hydration.
- **UI-2 (motion → lead, optional)**: font-swap CLS (~0.0007 on the hero) comes from the variable fonts in `src/app/layout.tsx`;
  a metric-matched fallback `@font-face` (`size-adjust`/`ascent-override`) in `globals.css` would remove it.
- **UI-3 (motion → E, Phase 2)**: `src/app/(dev)/**` is a new dev-only route group (`/motion-lab`), 404 in production, noindex, no DB.
  `eslint/frontend-security.mjs` CLIENT_DIRS doesn't list `src/app/(dev)/**`; it only contains a server page, but add it if you want
  `no-raw-json-parse` coverage there too.
