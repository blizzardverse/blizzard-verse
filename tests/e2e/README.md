# End-to-end tests (Playwright)

User journeys against the real app: Next.js server, MongoDB, Redis and the local storage server. The games themselves are tested in `tests/games/` (`pnpm test:games`).

## Requirements

| What | How |
|---|---|
| MongoDB | `MONGODB_URI`, for example an Atlas `mongodb+srv://…` URI with your IP allowed under Network Access. The suite uses its **own database**, `E2E_MONGODB_DB` (default `blizzardverse_e2e`). That database is **dropped and re-seeded on every run**. Setup refuses to run unless the name contains `e2e` or `test` and differs from `MONGODB_DB`. |
| Redis | `REDIS_URL` with `RATE_LIMIT_DRIVER=redis` (the default). Setup deletes the `bv:rl:*` keys. Without Redis, set `E2E_RATE_LIMIT_DRIVER=memory`. This works because the e2e server runs with `APP_ENV=test` and is a single process. |
| Secrets | `SESSION_SECRET`, `SCORE_SIGNING_SECRET`, `ANON_ID_SALT`, `CRON_SECRET`. They are already set in `.env.local`. |
| Browser | Chromium. `PLAYWRIGHT_BROWSERS_PATH` defaults to `/opt/pw-browsers`; elsewhere run `pnpm exec playwright install chromium`. |

The config loads `.env.test` and then `.env.local`. Variables already set in the shell take precedence over both. You can put e2e-only overrides in `.env.test`, for example:

```dotenv
MONGODB_URI=mongodb+srv://user:pass@cluster.example.mongodb.net/
E2E_MONGODB_DB=blizzardverse_e2e
```

The e2e server env is set by `tests/e2e/support/env.ts`, whatever the env files say:

- `APP_ENV=test`
- `MONGODB_DB=$E2E_MONGODB_DB`
- `TRUSTED_PROXY_HOPS=1`: each test sends its own `X-Forwarded-For`, so per-IP rate limits are isolated between tests.
- `EMAIL_PROVIDER=none`
- `RATE_LIMIT_DRIVER=$E2E_RATE_LIMIT_DRIVER` (default `redis`)

`APP_URL` must equal the base URL (default `http://localhost:3000`), because the Origin checks compare against it.

## Run

```bash
pnpm test:e2e                          # pnpm build && pnpm start (production mode) + pnpm storage:serve
E2E_DEV=1 pnpm test:e2e                # use `pnpm dev` instead of a production build
pnpm exec playwright test --project=desktop specs/12-authorization.spec.ts
pnpm exec playwright test --list       # no database needed; global setup does not run
```

Servers that are already running on :3000 and :3100 are reused. If you reuse them, start them with the same env, especially `MONGODB_DB=blizzardverse_e2e` and `TRUSTED_PROXY_HOPS=1`. Otherwise the tests see a different database.

Other knobs:

- `E2E_WORKERS`: number of parallel workers (default 4).
- `E2E_BASE_URL`: base URL of the app.
- `E2E_LOG_LEVEL`: log level of the server.

## What setup does (`global-setup.ts`)

1. Pings MongoDB. If it can't reach it, it stops with instructions.
2. Drops `E2E_MONGODB_DB` and clears the rate-limit keys.
3. Runs `pnpm db:init`, `pnpm games:package` and `pnpm seed --sample` against that database.
4. Runs `support/create-admins.ts` through `tsx --conditions=react-server`, using the project's own services and argon2id `hashPassword`. It creates these accounts:
   - an **owner**;
   - an **editor** with the role `e2e-editor-no-publish` (no `games.publish`, `users.manage` or `audit.read`);
   - two **probe** accounts, used for wrong-password tests;
   - two **newcomers** for the first sign-in in journey 7.
5. Asks the running site to build its pages again (through the cron endpoint): they were first built before this database had any games, so without ratings and leaderboards.
6. Writes the random credentials to `tests/e2e/.auth/creds.json` (gitignored).

The `setup` project (`auth.setup.ts`) then signs in the owner and the editor through `/api/auth/login`, sets up two-step verification for them (the admin area stays closed without it) and saves their session cookies to `.auth/owner.json` and `.auth/editor.json`.

## Projects and layout

- `desktop`: 1280×800, every spec except tests tagged `@mobile`.
- `mobile`: Pixel 7 with touch; only tests tagged `@mobile` (touch play, the phone's back button).
- `specs/NN-*.spec.ts`: one file per journey (1–15), plus 16 (keyboard + accessibility), 17 (responsive, 390 px) and 18 (games through the player, plus a verified Frost 2048 score).
- `support/`:
  - `fixtures.ts`: per-test IP, consent pre-set, SDK message recorder, `api`, `adminApi(role)`, `anonPage()`.
  - Helpers for games, admin, ZIPs (including a zip-slip archive built with yazl) and a11y.

Tests that change shared state create their own uniquely named games and categories. Each run starts from a fresh database.
