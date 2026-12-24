# BlizzardVerse

A free browser game portal: play instantly with no account, make one to carry saved games from device to device, and manage everything from a secure admin CMS.
It is built with Next.js 16 (App Router) and React 19, written in strict TypeScript and styled with Tailwind v4. Data lives in MongoDB, rate limiting runs on Redis, and game files and images are kept in S3‑compatible storage served from a CDN.

It ships with **35 original HTML5 games** (`games/src`), all built on one shared 3D engine (`games/engine`) with real Low, Medium and High graphics. The site build bundles them into `public/play`, so they are served by the site itself and work without a database. Games uploaded in the CMS run next to them, sandboxed on their own origin.

**The public site needs no services.** Without a database (or with values left over from `.env.example`) it shows the built-in catalogue, every game can be played, and progress is kept in the player's browser. Leaderboards, ratings, uploaded games and the admin area switch on once MongoDB, Redis and the secrets are set.

Further docs: [`docs/PROGRESS.md`](docs/PROGRESS.md) (architecture and checklist), [`docs/CONTRACTS.md`](docs/CONTRACTS.md) (module ownership and APIs), [`docs/SECURITY.md`](docs/SECURITY.md) (threat model), [`games/README.md`](games/README.md) (how the games are built, the package format and the SDK).

---

## 1. Requirements

- Node.js ≥ 20.9 (developed on 22) and pnpm 10 (`corepack enable`)
- MongoDB 7+ (MongoDB Atlas in production)
- Redis 6+ (Upstash, Redis Cloud, Valkey or self‑hosted)
- For production: an S3‑compatible bucket (Cloudflare R2 recommended) and an email provider (Resend) for password resets

## 2. Local setup

```bash
pnpm install
cp .env.example .env.local        # then fill in the secrets (see below)
```

Generate each secret separately:

```bash
openssl rand -base64 48   # SESSION_SECRET, SCORE_SIGNING_SECRET, ANON_ID_SALT, CRON_SECRET
```

Point `MONGODB_URI` at your database. For Atlas, use the `mongodb+srv://…` string from **Connect → Drivers**, and allow your IP under **Network Access**. `MONGODB_DB` picks the database name.

Start Redis locally (`redis-server`), or set `REDIS_URL` to a hosted instance.

```bash
pnpm db:init                 # creates collections and indexes, plus default roles, settings, menus, pages and ad slots
pnpm admin:bootstrap you@example.com --name "Your Name"   # one-time owner account (see §3)
pnpm games:package           # zips the sample package (games/snow-tap) into dist-games/
pnpm storage:serve           # dev storage server on http://127.0.0.1:3100, a separate origin for games and media
pnpm seed                    # adds a CMS record for each built-in game; --sample also uploads the sample package through the real pipeline
pnpm dev                     # builds the games, then http://localhost:3000
```

To look at the public site only, `pnpm install && pnpm dev` is enough.

For uploaded games, keep `pnpm storage:serve` running alongside `pnpm dev`. In development they load from `127.0.0.1:3100`, which is a different site from `localhost:3000`, so they are isolated exactly as in production.

## 3. Admin bootstrap

There is no default admin and no default password.

```bash
pnpm admin:bootstrap owner@your-domain.com --name "Owner"
```

- It refuses to run if an owner already exists.
- In a terminal it asks for the password without echoing it. With `--generate`, or when stdin isn't a terminal, it prints a strong one-time password once.
- Passwords need 12+ characters, mixed case and a digit. They are hashed with argon2id.
- The first sign-in at `/admin/login` sets up two‑step verification with an authenticator app; nothing else in the admin area opens before that. Then create other admins under **Admin users** with least‑privilege roles.

Password reset emails are sent through `EMAIL_PROVIDER`. With `console` (dev), the reset link is printed to the server log.

## 4. Storage

| Env | Purpose |
|---|---|
| `STORAGE_DRIVER=local` | Dev only: files go under `STORAGE_LOCAL_DIR` and are served by `pnpm storage:serve`. It is refused in production. |
| `STORAGE_DRIVER=none` | No uploads. The admin, player accounts, ratings and leaderboards work; `GAME_ORIGIN` and `MEDIA_PUBLIC_URL` are not needed. |
| `STORAGE_DRIVER=s3` | Any S3 API: `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` |
| `GAME_ORIGIN` | Public URL that maps to the bucket's `games/` prefix |
| `MEDIA_PUBLIC_URL` | Public URL that maps to the bucket's `media/` prefix |

**Cloudflare R2 recipe**

1. Create the bucket and an API token scoped to that bucket with Object Read & Write.
2. Connect two custom domains on a **separate registrable domain** from the site, for example `play.blizzardverse-cdn.com` for games and `media.blizzardverse-cdn.com` for media. Use Transform Rules or a Worker to map each one to its prefix. Alternatively, use one domain with `GAME_ORIGIN=https://cdn.example/games` and `MEDIA_PUBLIC_URL=https://cdn.example/media`.
3. Package keys are immutable (`games/<packageId>/…`) and uploaded with `Cache-Control: public, max-age=31536000, immutable`, so CDN caching is safe.
4. Add a response header rule on the game hostname: `Content-Security-Policy: default-src 'self' 'unsafe-inline' data: blob:; connect-src 'self'; frame-ancestors https://your-site` and `X-Content-Type-Options: nosniff`.

Uploaded ZIPs are validated in memory and never extracted to disk. Set `CLAMAV_ADDRESS=host:3310` to scan uploads with a ClamAV daemon. Without it, scans are recorded as `skipped`.

## 5. Rate limiting / Redis

Set `RATE_LIMIT_DRIVER=redis` and `REDIS_URL`. The in‑memory driver is rejected in production because each serverless instance would have its own counters. The rules are listed in `src/server/security/rate-limit.ts`. Requests over a limit get `429` with `Retry-After`.

Set `TRUSTED_PROXY_HOPS=1` on Vercel so the client IP is read from `X-Forwarded-For`. With `0`, forwarded headers are ignored.

## 6. Indexes and migrations

`pnpm db:init` is idempotent: run it on every deploy, for example as a release step. Indexes are defined in `src/server/db/indexes.ts`, including TTL indexes that enforce retention for sessions, reset tokens, score sessions and raw analytics events (`ANALYTICS_RETENTION_DAYS`).

## 7. Background jobs

`GET /api/cron/<job>` requires `Authorization: Bearer $CRON_SECRET`. The same jobs can be run locally with `pnpm jobs:run <job>`.

| Job | What it does |
|---|---|
| `publish-scheduled` / `publish-homepage` / `publish-all` | Publishes scheduled games and homepage configs. Public reads already treat due `scheduled` games as published, so a late job never hides content. |
| `rollup-analytics` | Re-checks daily rollups |
| `prune-history` | Applies the retention policy |
| `forget-players` | Deletes player accounts nobody has opened for two years, with their saved games |
| `cleanup-storage` | Removes orphaned package files |
| `sync-games` | Adds and updates the CMS records of the built-in games after a deploy |
| `daily` | All of the above, one after another |

`vercel.json` runs `daily` once a day, which every Vercel plan allows. To publish scheduled games to the minute, let an external scheduler call `publish-all` every few minutes.

## 8. Deploying to Vercel + Atlas + R2

The site itself needs no settings at all: without them it shows the games and keeps progress in the browser.

**The short way to player accounts, ratings and leaderboards** (no file storage):

1. Copy the connection string of a MongoDB Atlas cluster (`mongodb+srv://…`) and the `rediss://…` address of a Redis database (Upstash has a free one).
2. Run `pnpm env:new https://your-site`. It prints a complete list of settings with fresh secrets. Fill in the two addresses.
3. Paste the list into **Vercel → Project → Settings → Environment Variables** (Production) and redeploy. `GET /api/health` then says that both are reached.
4. Once, on your own computer with the same settings in `.env.local`: `pnpm db:init`, and `pnpm admin:bootstrap …` if you want the admin.

**Everything, with uploads:**

1. Create an Atlas cluster with a dedicated DB user (readWrite on one database), turn on backups, and restrict network access. For Vercel, use the Atlas Vercel integration or allow `0.0.0.0/0` with a strong password.
2. Create the Redis database (Upstash works well with Vercel).
3. Create the R2 bucket and its domains (§4).
4. Import the repo into Vercel and set every variable from `.env.example`, using **different secrets per environment** (Preview/staging vs Production). Set `APP_ENV=production`, `STORAGE_DRIVER=s3`, `RATE_LIMIT_DRIVER=redis`, `TRUSTED_PROXY_HOPS=1` and `EMAIL_PROVIDER=resend`.
5. From a trusted machine with the production env loaded, run once: `pnpm db:init`, `pnpm admin:bootstrap …`. Then `pnpm seed` (the daily job repeats it).
6. Deploy. Check `GET /api/health`, which reports db and redis status without exposing secrets.
7. **Search Console:** add the property and choose the HTML tag method. Put the `content` value in `GOOGLE_SITE_VERIFICATION` or in **Admin → SEO**, then redeploy and verify. Submit `https://your-domain/sitemap.xml`.

Environment validation (`src/config/env.ts`) refuses to start the app if production would use memory rate limiting or local storage, if `GAME_ORIGIN` shares the app's origin, or if required credentials are missing.

**Monitoring:** logs are structured JSON (`src/server/logger.ts`, with secrets redacted), so attach a Vercel log drain. `SENTRY_DSN` is the hook for error monitoring.

**Backups and recovery:** use Atlas continuous backups with point‑in‑time restore. Enable R2 object versioning, or periodically copy the bucket with `rclone`. To restore, bring back the database and then the bucket. Package keys are content‑addressed by package id, so the two stay consistent.

## 9. Tests

```bash
pnpm typecheck && pnpm lint
pnpm test          # unit + integration (integration needs MONGODB_URI and Redis; it skips if MongoDB is unreachable)
pnpm test:games    # every built-in game at every graphics setting, the game SDK and the ad host
pnpm test:e2e      # full user journeys (needs MongoDB, Redis and the storage server; see tests/e2e/README.md)
```

## 10. Troubleshooting

| Symptom | Fix |
|---|---|
| `Invalid environment configuration` at startup | The message names the variable; compare with `.env.example`. |
| `MongoServerSelectionError` | Wrong URI, or the IP isn't allowed in Atlas Network Access. |
| Every request returns 429, or login fails closed | Redis is unreachable. Check `REDIS_URL`; auth deliberately fails closed. |
| An uploaded game stays blank | Run `pnpm storage:serve` (dev) or check the `GAME_ORIGIN` mapping and CSP `frame-ancestors` on the CDN. |
| Images don't load | `MEDIA_PUBLIC_URL` must match the host allowed in `next.config.ts` (it is derived from the env). |
| Can't sign in after a password change | Expected: all sessions are revoked when a password changes. Sign in again. |
