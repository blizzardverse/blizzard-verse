# BlizzardVerse — architecture & progress

Living checklist. Update when a workstream lands. Resume from repository state, never restart.

## Architecture (summary)
- Next.js 16 App Router + React 19 + TypeScript strict + Tailwind v4. pnpm.
- MongoDB (native driver, typed collections in `src/server/db`), Zod at every boundary.
- Admin auth: server-side sessions (opaque cookie token, SHA-256 at rest), argon2id, CSRF header + Origin check, optional TOTP MFA, Redis rate limits, audit log.
- Games: HTML5 packages (ZIP) validated in memory and written to object storage (local in dev / S3-R2 in prod) under immutable per-package prefixes, served from a separate GAME_ORIGIN, embedded in `sandbox="allow-scripts allow-pointer-lock"` iframes (no allow-same-origin). Platform features via postMessage SDK (`games/_sdk/bv-sdk.js`).
- Scores: HMAC-signed single-use score sessions, bounds/rate/duration checks, deterministic server replay for Frost 2048 → verified; others are "unverified" unless flagged.
- Analytics: first-party event ingest (dedupe by eventId, TTL raw events) + daily rollups + per-day unique anon hashes.
- SEO: server-rendered public pages, generateMetadata, sitemap/robots, JSON-LD (VideoGame/Organization/WebSite/Breadcrumb).
- See docs/CONTRACTS.md for module ownership and APIs.

## Checklist
- [x] Repo audit (empty repo → initialized), deps, configs
- [x] Foundation: env validation, db client/collections/indexes, models, security core (sessions, CSRF/origin, rate limit, audit, anon id, URL safety), CSP proxy, design tokens
- [x] Games 1–5 (frost-2048, glacier-dash, ice-serpent, frost-blocks, drift-rally)
- [x] Games 6–10 (frostbite-sweeper, frostline-defense, orchard-slash, crystal-cascade, last-light)
- [x] Backend services, public API, auth API, packages/uploads, storage, analytics, scores, jobs, scripts, unit/integration tests — `src/server/{services,storage}/**` (excl. admin), `/api/v1/**`, `/api/auth/**`, `/api/cron/[job]`, `/api/health`, `scripts/**`, `vercel.json`, `vitest.config.ts`. tsc/eslint clean; 154 unit tests pass; 26 integration tests written but SKIPPED (no MongoDB yet — run `pnpm exec vitest run tests/integration` once MONGODB_URI points at a real server). All 10 game packages validate via `pnpm games:package`.
- [x] Public UI (all public routes, game player, discovery, SEO) — `src/app/(public)/**`, `src/components/{ui,public}/**`, `src/lib/client/**` (+ vitest unit tests), sitemap/robots/icon/OG image, root not-found + global-error. tsc/eslint clean for these paths; not yet run against a live DB/browser (lead QA pending).
- [x] Admin UI + admin API (all /admin routes): 27 pages, 47 `/api/admin/**` route files, services in `src/server/services/admin/**` (policy + schema unit tests: 33 passing). Homepage `?preview=<configId>` wired by lead (admin with content.write only; noindex + no-store).
- [x] E2E journeys (Playwright), security regression tests — 82 tests written in `tests/e2e` (typecheck/lint/list OK); NOT YET RUN: needs MongoDB (see tests/e2e/README.md)
- [x] README / SECURITY / deployment docs, final report

## Round 2 — security hardening, monetization, UI motion (Dec 2026)
- [x] Identity & access (A): JIT elevation for privileged permissions, mandatory TOTP + recovery codes, 10-min token rotation with 60 s grace, UA-bound sessions, 30 min idle / 8 h absolute, ownership-scoped `games.write_own`, least-privilege default roles, login backoff + credential-stuffing signal, common-password list + history.
- [x] Detection & response (B): security events, 21 rules, alerts (webhook/email), auto IP blocks, hijack session revocation, auto-lockdown, kill switch, /admin/security.
- [x] Data/secrets/transport (C): keyring encryption with rotation, hash-chained audit log with encrypted IPs, DLP log redaction, egress allowlist (`egressFetch` + lint rule), TLS-everywhere env rules, Atlas X.509/AWS IAM/OIDC auth, CORP/COOP/OAC, Trusted Types report-only, SRI, CSP reporting.
- [x] Supply chain/infra (D): CI (tests, audit, CodeQL, Semgrep, gitleaks, OSV, Trivy, Scorecard, ZAP), SBOM + cosign + SLSA provenance, distroless Dockerfile, Terraform (Atlas, Cloudflare WAF/R2, Vercel firewall), K8s admission/NetworkPolicy/Falco, posture checks, incident runbook, control matrix (docs/security/CONTROLS.md).
- [x] Frontend security (E): token storage guards, in-memory tokens, logout cleanup across tabs, DOMPurify SafeHtml, safe navigation, postMessage origin guard, prototype-pollution-safe JSON, masked inputs, ThirdPartyFrame, client-bundle secret scan, lint guardrails (docs/security/FRONTEND.md).
- [x] Monetization: AdSense 7 placements + H5 Games Ad Placement API via SDK v2 (4 games), consent-gated, disabled until approval (docs/MONETIZATION_SETUP.md). Ad-continued runs are stored but never ranked.
- [x] UI motion (replaced in round 3).

## Round 3 — new site, new games (Dec 2026)
- [x] Public site redesigned from scratch ("Worlds in glass"): `src/app/(public)`, `src/components/site`. Prerendered, works without a database, installs on phones.
- [x] Shared 3D engine with real Low / Medium / High graphics; the 10 first games rebuilt on it, 25 new ones added (35 in all). They ship with the site under `/play`.
- [x] Tests: unit (454), integration (27), games (60), journeys (81) and all static checks run and pass on a real MongoDB and Redis.
- [x] Player feedback, 23 December: twelve points. Loader that never finished, F for full screen, Helix gaps, snake edges, Gale Climb jumps,
  Hoop Heat balls, cars facing backwards, the cricket game stuck after a chase; new graphics for Last Light (over the shoulder or from above),
  Idol Escape (straights of 8 to 12 seconds), Sixer Smash, Orchard Slash and Neon Descent.
- [x] Sixer Smash 2.0, 25 December: a whole cricket match with real-looking people. 16 sides, 14 grounds in 3D, 1 to 50 overs, batting and bowling
  (fast, medium, off and leg spin), fielders who run, dive and throw, two umpires, commentary, replays, weather with rain breaks, a match that waits for you.
  The rain break offers an advert; until Google approves rewarded ads for games a stand-in is shown (`ui.advert`).
- [x] Sixer Smash 2.0.1, 25 December: names and countries sit whole and straight on every shirt, in the game's own typeface; the bowler hands in his hat;
  floodlights light players from all sides; cameras look two seconds ahead, so nobody runs through the picture; the winners meet where the camera looks;
  stroke replays stay with the batter; the bowling meter goes with the ball. Two new tests in `tests/games/play.spec.ts`.
- [x] All games, 25 December: the watch over the frame rate (`games/engine/pace.ts`) used to ignore every picture slower than 250 ms, so the slowest devices
  never got help. Rewritten and tested on its own. Without a graphics chip Sixer Smash went from about 500 to 165 ms a picture, Idol Escape from 850 to 200.
- [x] Sixer Smash, Last Light and Nova Strike play sideways on phones.
- [x] Player accounts with saved games in the database (`/account`), visible as soon as the services are configured.
- [ ] NOT RUN here: Terraform plan, the Docker build in Docker itself (its steps were run by hand).

## Contract issues
- Public UI: no service lists published game slugs with `updatedAt`, so `src/app/sitemap.ts` queries `cols.games()/categories()/collections()` directly (read-only, `publishedGameFilter()`, projection, limit, `maxTimeMS`). A `listSitemapEntries()` service would be cleaner.
- Public UI: API wraps some responses (`/games/by-ids` → `{ items }`, `/daily-challenge` → `{ challenge }`, reviews GET → `{ items }`); CONTRACTS.md shows the bare service return types. The client accepts both shapes.
- Backend: list endpoints return wrappers — `GET /games/:slug/reviews` → `{ items }`, `POST /games/by-ids` → `{ items }`, `GET /categories` → `{ items }`, `GET /daily-challenge` → `{ challenge }`, `GET /games/:slug/leaderboard` → `{ enabled, verifiedOnly, items }`, reviews POST → `{ status: "visible"|"pending" }`, reports POST → `{ received: true }`, achievements POST → `{ unlocked }`, events POST → 202 `{ accepted, duplicates, ignored }`.
- Backend: `GET /api/auth/session` adds `user.mfaEnabled`; `POST /api/auth/password/change` rotates the session and returns `{ ok, csrfToken }` (client must use the new CSRF token). Reset emails link to `/admin/reset-password?token=…` (Admin UI page needed).
- Backend: game rating stats count VISIBLE reviews only. Admin moderation that changes a review's status/deletes it must call `applyReviewStatsDelta(gameId, reviewStatsDelta(before, after))` from `src/server/services/reviews/stats.ts` (or `recomputeGameRatingStats`).
- Backend: `processGameZip`/`uploadImage` accept `uploadedBy: ObjectId | null` (widened for seed/system). Storage URL mapping: GAME_ORIGIN = public base of the `games/` key prefix, MEDIA_PUBLIC_URL = public base of `media/`.
- Backend: additive foundation change — `AdminUserDoc.mfa.lastUsedStep` (TOTP replay guard) in `src/server/models/types.ts`. `sharp` moved to runtime dependencies.
- Backend: route handlers use `cookies()` (anon id, admin session); tests mock `next/headers` via `tests/helpers/next-headers-mock.ts`.
- Admin: `src/server/services/games/validation.ts` (`gameInputSchema`, `checkGameUrl`) never appeared, so admin uses its own `gameEditSchema` (`src/server/services/admin/schemas.ts`) and `checkGameUrl` (`src/server/services/admin/games.ts`, uses `safeServerFetch` with the embed allowlist on every hop).
- Admin: `ReportDoc` has no note field, so resolve/dismiss notes go into audit meta (`report.resolve|dismiss`, `meta.note`) and are read back from there in the reports list.
- Admin → Public UI/lead: the homepage builder opens `/?preview=<configId>`. The public homepage should pass `previewConfigId` to `getResolvedHomepage` ONLY when `readSession()` returns an admin with `content.write`, and should mark that response noindex/no-store. RESOLVED: wired in `src/app/(public)/page.tsx` + `src/proxy.ts`.
- Admin: the admin game preview (`/admin/games/[id]/preview`) uses a plain sandboxed iframe (`allow-scripts allow-pointer-lock`, no-referrer) without the SDK bridge, so scores and saves aren't recorded from previews.

