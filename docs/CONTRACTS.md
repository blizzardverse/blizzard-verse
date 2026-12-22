# BlizzardVerse — build contracts (for parallel work)

Read this before writing code. It fixes ownership, module boundaries and the
service/API surface so independent workstreams fit together. If you need
something another workstream owns, code against the contract below; do not
edit their files. If the contract is wrong, note it in `docs/PROGRESS.md`
under "Contract issues".

## Ownership

| Workstream | Owns |
|---|---|
| Foundation (lead) | `src/config/**`, `src/server/db/**`, `src/server/models/**`, `src/server/security/**`, `src/server/http/**`, `src/server/logger.ts`, `src/types/dto.ts`, `src/proxy.ts`, `next.config.ts`, `src/app/layout.tsx`, `src/app/globals.css`, root configs, `games/_sdk`, `games/_harness`, `games/README.md` |
| Games A / B | `games/<their slugs>/**`, `src/lib/games/replay-2048.ts`, `tests/games/**` |
| Backend | `src/server/storage/**`, `src/server/services/**` EXCEPT `src/server/services/admin/**`, `src/app/api/v1/**`, `src/app/api/auth/**`, `src/app/api/cron/**`, `src/app/api/health/**`, `scripts/**`, `vitest.config.ts`, `tests/unit/**`, `tests/integration/**`, `tests/helpers/**` |
| Public UI | `src/app/(public)/**`, `src/app/not-found.tsx`, `src/app/global-error.tsx`, `src/app/sitemap.ts`, `src/app/robots.ts`, `src/app/icon.svg`, `src/app/opengraph-image.*`, `src/components/ui/**`, `src/components/public/**`, `src/lib/client/**`, `src/lib/format.ts` |
| Admin | `src/app/admin/**`, `src/app/api/admin/**`, `src/server/services/admin/**`, `src/components/admin/**` |
| QA (later) | `playwright.config.ts`, `tests/e2e/**` |

Foundation files may be imported by everyone. Small, additive fixes to
foundation files are allowed if required to compile; mention them in your report.

## Conventions

- TypeScript strict, `noUncheckedIndexedAccess`. Never `any` / `as any`.
- Server-only modules start with `import "server-only";`.
- Every external input → Zod (`readJson`, `parseQuery` from `src/server/http/handler.ts`).
  Use `z.strictObject` for bodies (unknown keys rejected) and never pass client
  objects into Mongo filters/updates — build filters from validated primitives
  only (NoSQL injection). Ids: validate with `objectIdSchema` (Backend provides
  `src/server/services/shared/ids.ts`: `objectIdSchema`, `toObjectId`, `slugSchema`).
- Every route handler uses `publicRoute` or `adminRoute` (`src/server/http/handler.ts`).
  Public mutation routes call `enforce(rule, identity)` from `rate-limit.ts`.
- Queries: always bounded (`limit` ≤ 100), `maxTimeMS(queryTimeout())`, projections for public reads.
- Public reads only return `status: "published"` games (or `scheduled` with `publishAt <= now`) — use the shared
  helper `publishedGameFilter()` from `src/server/services/games/public.ts`.
- Markdown is rendered with `react-markdown` WITHOUT `rehype-raw` (no raw HTML) and links
  restricted to http(s)/relative. Shared component: `src/components/ui/markdown.tsx` (Public UI owns; Admin may import).
- Errors: throw `ApiError(code, message, fields?)`; never return stack traces.
- Audit every admin mutation with `audit()` (`src/server/security/audit.ts`).
- Design tokens are in `src/app/globals.css` (`bg-ink`, `bg-surface`, `bg-raised`, `border-line`,
  `text-fg`, `text-muted`, `text-faint`, `text-frost`, `bg-frost`, `text-frost-ink`, `ember`, `danger`, `success`).
  Fonts: `font-display` (Bricolage Grotesque) for headings, `font-sans` (Figtree) body.

## Environment & local infra

- `.env.local` exists with generated dev secrets. `.env.example` documents every variable.
- MongoDB: `MONGODB_URI=mongodb://127.0.0.1:27017`. Redis: `redis://127.0.0.1:6379` (running).
- Local object storage = `STORAGE_LOCAL_DIR=.storage`, served by `scripts/storage-server.ts`
  on `http://127.0.0.1:3100` (`/games/...` and `/media/...`) — a different origin than the app
  (`http://localhost:3000`) so games are cross-origin even in dev.
- Scripts run with `tsx --conditions=react-server` so `server-only` imports work.
- Vitest: alias `server-only` to an empty module (Backend writes `vitest.config.ts`).

## Storage (Backend: `src/server/storage/index.ts`)

```ts
export interface StorageDriver {
  put(key: string, body: Buffer | Uint8Array, opts: { contentType: string; cacheControl?: string }): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<number>;
  stats(): Promise<{ objects: number; bytes: number } | null>; // null if unknown (s3)
}
export function storage(): StorageDriver;            // local or s3 (aws4fetch) per env
export function gameAssetUrl(storagePrefix: string, path: string): string; // GAME_ORIGIN based
export function mediaUrl(key: string): string;                              // MEDIA_PUBLIC_URL based
```
Keys: `games/<packageId>/<relative path>` (immutable per package → `Cache-Control: public, max-age=31536000, immutable`),
`media/<yyyy>/<mm>/<random>.<ext>`.

## Backend services (signatures the UIs code against)

`src/server/services/settings.ts`
- `getSiteSettings(): Promise<SiteSettings>` (defaults if none stored; cached per request with React `cache`)
- `getPublicSite(): Promise<PublicSiteDTO>` (settings + menus + active announcement banner)

`src/server/services/games/public.ts`
- `publishedGameFilter(now?: Date): Filter<GameDoc>`
- `listGames(q: { q?: string; category?: string; tag?: string; sort?: GameSort; filter?: GameFilter; device?: DeviceDTO; page?: number; pageSize?: number }): Promise<Paginated<GameCardDTO>>` (pageSize ≤ 48)
- `getGameBySlug(slug: string): Promise<GameDetailDTO | null>` (published only)
- `getRelatedGames(gameId: string, limit?: number): Promise<GameCardDTO[]>` (same category/tags)
- `getGamesFromSameCollections(gameId: string, limit?: number): Promise<{ collection: { slug: string; name: string } ; games: GameCardDTO[] }[]>`
- `searchSuggestions(q: string): Promise<SearchSuggestionDTO>`
- `getGamesByIds(ids: string[]): Promise<GameCardDTO[]>` (published only, preserves order; max 60) — for favorites/recent
- `getDailyChallenge(date?: Date): Promise<DailyChallengeDTO | null>`
- `toGameCard(doc, categoryMap)` / `toGameDetail(...)` mappers

`src/server/services/taxonomy/public.ts`
- `listCategories(opts?: { withCounts?: boolean }): Promise<CategoryDTO[]>` (visible, ordered)
- `getCategoryBySlug(slug: string): Promise<CategoryDTO | null>`
- `getTagBySlug(slug: string): Promise<TagDTO | null>`
- `getCollectionBySlug(slug: string): Promise<CollectionDTO | null>`
- `listCollections(): Promise<Omit<CollectionDTO, "games">[]>`

`src/server/services/homepage/public.ts`
- `getResolvedHomepage(opts?: { previewConfigId?: string }): Promise<HomeSectionDTO[]>` — published config (or a draft when an
  authenticated admin previews), resolves auto sections (trending = flags.trending then plays; most_played = stats.plays;
  recently_added = publishedAt; editors_picks = flags.editorsPick; recommended = rating/plays mix), skips empty sections.

`src/server/services/pages/public.ts` — `getStaticPage(slug): Promise<StaticPageDTO | null>`
`src/server/services/ads/public.ts` — `getAdSlots(): Promise<Partial<Record<AdSlotKeyDTO, AdSlotDTO>>>` (empty when ads disabled)
`src/server/services/reviews/public.ts` — `listVisibleReviews(gameId: string, limit?: number): Promise<ReviewDTO[]>`
`src/server/services/scores/public.ts` — `getLeaderboard(gameId: string, opts?: { verifiedOnly?: boolean; limit?: number }): Promise<LeaderboardRowDTO[]>`

Packages / uploads (used by Admin):
`src/server/services/packages/index.ts`
- `processGameZip(zip: Buffer, opts: { uploadedBy: ObjectId; gameId: ObjectId | null }): Promise<GamePackageDoc>` —
  validates (size, file count, path traversal/zip-slip, absolute paths, symlinks, encrypted entries, decompression ratio and
  total unzipped size, allowed extensions, magic-byte sniffing for images/wasm, entry file present, optional manifest.json parse),
  optional ClamAV scan, uploads to storage under `games/<packageId>/`, stores the GamePackage doc with status `ready`/`rejected`
  and `errors[]`. Never extracts to disk.
- `validateZipBuffer(zip: Buffer, limits)` (pure, unit-tested) and `PackageValidationError`.
`src/server/services/media/index.ts`
- `uploadImage(file: { bytes: Buffer; filename: string; declaredType: string }, opts: { alt: string; uploadedBy: ObjectId }): Promise<MediaAssetDoc>` —
  magic-byte check (png/jpeg/webp/avif/gif only; SVG rejected), size limit, dimensions read.
`src/server/services/analytics/dashboard.ts`
- `getDashboardMetrics(range: { from: Date; to: Date }): Promise<DashboardMetrics>` (export the `DashboardMetrics` type):
  published/draft/scheduled/archived counts, launches, unique visitors (with definition), sessions avg duration, top games,
  top categories, daily series per event, recent audit entries, storage stats, search top terms.
`src/server/services/auth/*` — login/logout/MFA/reset logic used by `/api/auth/*`.
`src/server/services/games/validation.ts` — `gameInputSchema` (Zod) shared by admin create/edit. `checkGameUrl(url, allowlist)` uses `safeServerFetch` HEAD/GET.
`src/server/services/jobs/*` — `publishScheduled()`, `publishScheduledHomepage()`, `rollupAnalytics()`, `cleanupStorage()`, `pruneHistory()`.

## Public HTTP API (Backend) — base `/api/v1`, JSON

| Method & path | Purpose | Rate rule |
|---|---|---|
| GET `/games` | list/search/filter/sort/paginate (query = `listGames` params) | public.search |
| GET `/games/:slug` | detail DTO | public.read |
| GET `/search/suggest?q=` | suggestions (q 1–60 chars) | public.search |
| GET `/categories` | categories | public.read |
| GET `/collections/:slug` | collection | public.read |
| POST `/games/by-ids` `{ids: string[] ≤60}` | favorites/recent hydration | public.read |
| GET `/games/:slug/reviews` | visible reviews | public.read |
| POST `/games/:slug/reviews` `{rating 1-5, comment? ≤500, nickname? ≤24, website: ""}` (`website` = honeypot) | upsert one review per anon id; profanity/link filter → pending | public.rating |
| POST `/games/:slug/reports` `{reason, details? ≤1000, website: ""}` | report | public.report |
| POST `/games/:slug/score-session` | `ScoreSessionDTO` (HMAC token: nonce, gameId, anonHash, startedAt) | public.score.session |
| POST `/games/:slug/scores` `{token, score, durationMs, stats?, replay?, nickname? ≤24}` | validate + store → `ScoreResultDTO` | public.score.submit |
| GET `/games/:slug/leaderboard?verified=1` | rows | public.read |
| POST `/games/:slug/achievements` `{id}` | record unlock (must exist in game manifest) | public.achievement |
| POST `/events` `{events: [{eventId uuid, name, gameSlug?, categorySlug?, props?}] ≤20}` | analytics ingest; dedupe on eventId; ignored when client sends `consent: false` | public.track |
| GET `/daily-challenge` | today's challenge | public.read |

Auth (Backend) — `/api/auth/*`: `POST login {email,password}` → `{ mfaRequired: boolean }`, `POST mfa {code}`, `POST logout`,
`POST password-reset/request {email}` (always 200), `POST password-reset/confirm {token,password}`,
`GET session` → `{ user: {id,name,email,isOwner,permissions[]}, csrfToken } | 401`,
`POST mfa/setup` → `{ secret, otpauthUrl }`, `POST mfa/enable {code}`, `POST mfa/disable {password}`, `POST password/change {current,next}`.
Cron — `GET /api/cron/:job` with `Authorization: Bearer $CRON_SECRET`. Health — `GET /api/health`.

## Client-side contracts (Public UI owns `src/lib/client/**`)

- `src/lib/client/api.ts` — `apiFetch<T>(path, init)` with typed errors; admin variant adds `x-csrf-token`
  (Admin may import `apiFetch` and pass the header itself).
- Local player storage (localStorage with in-memory fallback): favorites, recently played (with configurable retention),
  preferences (sound, reduced motion), nickname, per-game saved data (≤32KB) for the SDK bridge, consent state.
- Game host component speaks the protocol in `games/_sdk/bv-sdk.js` (validate `event.source === iframe.contentWindow`
  and message shape), requests a score session on launch, submits scores via API on `gameover`.

## Admin API (Admin) — base `/api/admin`, JSON, `adminRoute(permission, ...)` + CSRF header

Resources: `games` (+ `/:id/duplicate`, `/:id/status` {action: publish|unpublish|schedule|archive|draft, publishAt?},
`/:id/package` multipart zip, `/:id/check-url`), `packages/:id`, `categories` (delete requires `reassignTo` when used),
`tags`, `collections`, `homepage` (draft/publish/schedule/rollback/versions), `banners`, `reviews` (moderate),
`reports` (resolve/dismiss), `leaderboard` (flag/approve/reject), `analytics?from&to`, `ads`, `pages`, `menus`, `seo`
(settings.defaultSeo + per-entity overrides), `media` (multipart image), `users` (create/disable/role change — owner-only for
owner changes; cannot change own role), `roles`, `audit-logs` (paginated, filters), `settings`.
