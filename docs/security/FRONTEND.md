# Frontend security (stream E)

Status legend: **Done** = implemented + tested here · **Done (other stream)** = implemented by the file owner on E's request · **Open** = Request filed, see docs/SECURITY-CONTRACTS.md "From E".

Verification: `pnpm exec vitest run --config tests/frontend-security/vitest.config.ts` (unit, 12 files) ·
`PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers pnpm exec playwright test --config tests/frontend-security/playwright.config.ts` (DOM sanitizer in Chromium) ·
`pnpm exec eslint src` (rules in `eslint/frontend-security.mjs`, spread into `eslint.config.mjs`) · after `next build`: `pnpm exec tsx scripts/check-client-bundle.ts`.

## 1. Session & token storage — Done
- Audit: no token, secret or session id is stored in localStorage/sessionStorage/IndexedDB or a JS-readable cookie. Admin auth is the `__Host-` HttpOnly
  SameSite=Strict cookie. The CSRF token reaches the page as a server-rendered prop and lives only in React state + a `MemoryToken`
  (`src/components/admin/admin-session.tsx`, A). Score-session tokens live in a module-level `MemoryToken` (`src/components/public/game/game-player.tsx`).
  Note: anything rendered by the server (including the CSRF token in the RSC payload) is readable by an XSS on that page; memory-only storage stops
  persistence/theft from storage, CSP + Trusted Types stop the XSS.
- `src/lib/client/storage.ts` is the only module allowed to touch web storage; it refuses keys matching
  `/token|secret|session|password|passwd|csrf|auth|bearer|api[-_]?key|jwt|cookie|credential/i` and JWT-/bearer-/PEM-like values (dev `console.warn`,
  returns false). Per-tab admin state: `adminSessionSet/Get` under `bv:admin:` (same guard), wiped by `clearSessionKeys()`.
- `src/lib/security/memory-token.ts`: `MemoryToken` (ES private field, expiry, `take()` for single use, `toJSON/toString/inspect` → "[redacted]",
  cleared on `pagehide` and by `clearAllMemoryTokens()`). Use it for any future OAuth/API access token.
- Guardrails: `bv-frontend/no-direct-web-storage` (localStorage, sessionStorage, indexedDB, document.cookie, cookieStore outside storage.ts);
  guardrails.test.ts greps for `setItem(...token|csrf|secret...)` and `document.cookie =`.

## 2. CSRF on the client — Done
- `apiFetch` (`src/lib/client/api.ts`) only accepts site-relative paths (`assertSameOriginPath`), always `credentials: "same-origin"`, `mode: "same-origin"`.
  The admin helper `useAdminApi` adds `x-csrf-token` from memory; `xhrUpload` sends it too (same-origin path only).
- Analytics beacon/fetch: same-origin JSON, `credentials`/`mode: "same-origin"`. No raw `fetch` with `credentials: "include"` exists in client code.
- Forms: the only GET form is the search box (`/search`); `bv-frontend/no-get-mutation` flags GET forms to any other action. All mutations are JSON POSTs.

## 3. Clear state on logout — Done (wiring by A)
- `logoutCleanup()` (`src/lib/security/logout.ts`): clears all MemoryTokens, registered admin caches (`registerAdminCacheClearer`), `bv:admin:*`
  sessionStorage, and broadcasts `{type:"logout"}` on `BroadcastChannel("bv-auth")`. It does not touch player localStorage (favorites/history/saves).
- `<AdminAuthSync/>` (`src/components/admin/secure/auth-sync.tsx` → `installAdminAuthSync()`): other tabs validate the broadcast strictly, clean up and
  `replace` to /admin/login; `pageshow` with `persisted` → reload (bfcache can't resurrect a signed-out admin page).
- Server sends `Clear-Site-Data: "cache"` on logout (A). **Not `"storage"`**: it would wipe localStorage for the whole origin, i.e. every visitor's
  favorites, history, achievements and game saves that share the origin with /admin. `"cookies"` is unnecessary (the session cookie is cleared explicitly).

## 4. XSS / DOM — Done
- (a) `sanitizeHtml()` / `sanitizeHtmlForSink()` (`src/lib/security/sanitize-html.ts`) + `<SafeHtml>` (`src/components/ui/safe-html.tsx`): dedicated DOMPurify
  instance, HTML namespace only; tag/attr allowlist; no style/class/id/name/data-/aria-/on*; no forms, iframes, objects, svg, math, template, media;
  href = internal/#/https/mailto; img src = https or raster `data:image/(png|jpeg|gif|webp|avif);base64`; links get `rel="noopener noreferrer nofollow ugc"`,
  `target=_blank` only for external; images lazy + no-referrer; TrustedHTML via DOMPurify's `dompurify` policy when TT exists. Throws on the server.
  Not used by any page yet (rich text is Markdown); it is the only sanctioned HTML sink for future rich text.
- (b) `markdown.tsx`: `skipHtml`, images disallowed, `urlTransform` and links via the shared policy (`safeHref`: plain `http:` is now dropped too) and
  `<SafeLink rel=nofollow ugc>`. JSON-LD (`src/lib/security/json-ld.ts`): escapes `< > & U+2028 U+2029` as `\uXXXX`.
- (c) `src/lib/security/safe-navigation.ts`: `classifyHref/safeHref` (internal paths, #, `https://` without credentials, optional mailto and host allowlist;
  rejects javascript:/data:/vbscript:/file:/blob:/http:, `//`, backslashes, whitespace/control/bidi/line-separator chars, >2048 chars),
  `safeNavigate` (internal via router; external only with an allowlist), `safeOpen` (noopener,noreferrer), `safeReload`, `safeRedirectPath`,
  `safeOtpauthUri`. `<SafeLink>` (`src/components/ui/safe-link.tsx`) renders data-driven links. Fixed call sites: nav-links, site-footer,
  announcement-banner, home-sections promo, section-header CTA, hero CTA, ad-slot house ads (`rel="sponsored noopener noreferrer"`), breadcrumbs,
  markdown, search-box `router.push` → `safeNavigate`. Admin call sites: Requests (charts, homepage-builder, pages-editor, preview page).
- (d) `eslint/frontend-security.mjs` (local plugin `bv-frontend`, so it never overrides other streams' core-rule options):
  `no-unsafe-html-sinks` (dangerouslySetInnerHTML on any element incl. dynamic tags, innerHTML/outerHTML/srcdoc, insertAdjacentHTML, document.write,
  DOMParser/parseFromString, createContextualFragment, setHTMLUnsafe), `no-unsafe-navigation` (location assignment, location.assign/replace with
  non-literals, window.open, router.push/replace with non-path values), `no-direct-web-storage`, `no-wildcard-postmessage`, `no-server-env-in-client`
  (only NEXT_PUBLIC_* / NODE_ENV in "use client" files), `no-server-imports-in-client` (value imports of `@/server/**`, `@/config/env`, `server-only`,
  `node:*`, db drivers from client files and src/lib/{client,security}; `import type` allowed; reviewed client-safe allowlist
  `@/server/services/admin/constants`, `@/server/models/types` — guardrails.test.ts asserts they stay type-only), `no-unsafe-merge` (Object.assign
  from non-literals, lodash merges), `no-raw-json-parse` (client dirs), `no-unsafe-href` (raw `<a>/<area>/<iframe>/<form>` URLs must be literals, safe
  templates or `safeHref()`), `no-get-mutation`; plus core `no-eval`, `no-implied-eval` (string timers), `no-new-func`, `no-script-url`,
  `react/jsx-no-script-url` (incl. Link/SafeLink), `react/jsx-no-target-blank` (strict), `react/iframe-missing-sandbox`.
  Exceptions only via `eslint-disable-next-line <rule> -- <justification>` in reviewed files (enforced by guardrails.test.ts): SafeHtml + JsonLd
  (HTML sink), game player (`postMessage "*"`, iframe src), SafeLink/ThirdPartyFrame (validated hrefs).

## 5. postMessage — Done
`src/lib/client/bridge.ts` `createBridgeGuard`: `event.source === iframe.contentWindow` (current frame), `event.origin === expectedOriginFor()` —
`"null"` when the sandbox lacks allow-same-origin (packages: opaque origin) else `new URL(launch.url).origin`; ≤60 msgs/s (excess dropped, counted);
≤272 KB per message; nothing accepted after `dispose()` (unmount / reload attempt). Payloads: strict per-type schema, save ≤32 KB, stats ≤8 KB,
replay ≤256 KB, ids/event names ≤64, `__proto__/constructor/prototype` stripped. Outbound: `targetOriginFor()` — exact origin for embeds; `"*"` only for
opaque sandboxed frames (no origin string can address an opaque origin; host messages carry no secrets); invalid URL → nothing is sent.
Tests: tests/frontend-security/bridge.test.ts + src/lib/client/bridge.test.ts.

## 6. Prototype pollution — Done
`src/lib/security/json.ts` (server-safe, no DOM): `safeJsonParse` (reviver drops forbidden keys; byte cap; depth pre-scan before parsing),
`tryJsonParse`, `stripDangerousKeys`, `safeMerge` (new object, defineProperty, arrays copied), `createDict` (null prototype). Used by all storage reads,
game saves, `apiFetch` responses (8 MB / depth 64), track-view; A's server `readJson` uses it. Tests prove `{"__proto__":{"polluted":1}}` can't pollute.

## 7. Sensitive UI fields — Done (adopted by A)
`src/components/ui/sensitive.tsx` (re-exported from `src/components/admin/secure`): `PasswordInput` (uncontrolled — React never mirrors the value into
the DOM `value` attribute; show/hide with `aria-pressed`; `autocomplete` current-/new-password required; spellcheck/autocorrect/autocapitalize off),
`OneTimeCodeInput` (`one-time-code`, `inputMode=numeric`, digits only), `SecretReveal` (masked, click to reveal, auto-hide 30 s and on pagehide, copy
without rendering + "clear your clipboard" hint), `MaskedText`/`maskValue`. Adopted in login/reset/MFA/elevation/account by A; MaskedText in admin
lists: Open (Request to A).

## 8. Third-party scripts & supply chain — Done / Open (CI)
- AdSense (`src/components/public/adsense.tsx`): rendered only when ads are enabled AND consent allows, via `next/script` with the CSP nonce,
  `strategy="lazyOnload"`, `crossOrigin="anonymous"`, validated `ca-pub-` client id. **No SRI**: Google serves a dynamic, frequently-changing loader
  that is not version-pinned, so a hash would break; it's contained by nonce + strict-dynamic CSP, consent gating and host allowlists (C).
- `ThirdPartyFrame` (`src/components/ui/third-party-frame.tsx`): https + host allowlist, sandbox default `allow-scripts`; allow-same-origin dropped
  unless the frame is verifiably cross-origin; `referrerPolicy=no-referrer`, `loading=lazy`, features delegated as `<feature> 'src'`, title required.
- SRI for our scripts: Next.js 16 supports `experimental.sri` with Turbopack (since v16.2, see node_modules/next/dist/docs/app/guides/content-security-policy.md)
  → enabled with `sha384` in next.config.ts (C). Nonces stay for dynamic rendering.
- `tests/frontend-security/deps.test.ts`: every lockfile resolution is an sha512 integrity from the default registry (no tarball/git/file/link, no
  foreign URLs, .npmrc registry pinned); only sharp, @node-rs/argon2, esbuild may have install scripts (today: esbuild only). CI + `pnpm audit --prod`: Open (D).

## 9. Build hygiene — Done (script) / Open (CI)
`scripts/check-client-bundle.ts`: scans `.next/static/**` for values of server-only env vars (named list + any non-NEXT_PUBLIC_ name matching
SECRET/PASSWORD/TOKEN/PRIVATE/SALT/_KEY(S)/API_KEY/_URI; comma-separated key lists split), `.map` files / `sourceMappingURL`, MongoDB URIs, PEM keys,
AWS key ids, Redis URLs with passwords. Never prints values. Exit 1 on findings, 2 if no build. `productionBrowserSourceMaps:false` set by C.
`pnpm check:bundle` + CI step after build: Open (D).

## 10. Browser headers & feature lockdown — Done (C) / client half Done
C implemented: CSP (nonce + strict-dynamic, frame-ancestors 'none'), Trusted Types in **Report-Only** (`require-trusted-types-for 'script'`),
COOP same-origin, CORP same-origin, Origin-Agent-Cluster, X-Content-Type-Options nosniff (incl. storage server), X-DNS-Prefetch-Control off,
Permissions-Policy denying sensors/camera/mic/geolocation/payment/usb/serial/hid/bluetooth/midi/topics etc., with fullscreen/gamepad = (self GAME_ORIGIN).
Open (C): add `dompurify` to the TT policy list; `autoplay=(self GAME_ORIGIN)`. Client half: game iframe `allow="fullscreen 'src'; gamepad 'src'; autoplay 'src'"`
(`FRAME_ALLOW`), package sandbox `allow-scripts allow-pointer-lock`, embeds get allow-same-origin only when cross-origin, `referrerPolicy=no-referrer`.

## 11. Tests
`tests/frontend-security/`: json, safe-navigation, storage-guard, memory-token, logout (real BroadcastChannel), bridge, sanitize-policy (DOM-free
allowlist + URL policy), misc (JSON-LD, masking, frames, api path guard), eslint-rules (every rule, positive + negative), guardrails, deps,
bundle-check; `browser.spec.ts` bundles the real sanitize-html.ts with esbuild and runs a 31-payload XSS corpus, formatting checks and an enforced
Trusted Types CSP in Chromium.

## Guardrails for future development
- New data-driven link → `<SafeLink>`; programmatic navigation → `safeNavigate/safeOpen`; rich text → `<SafeHtml>` (never dangerouslySetInnerHTML).
- New persisted client data → a typed store in storage.ts (credential guard applies); credentials → `MemoryToken`; JSON → `safeJsonParse`.
- New third-party widget → `<ThirdPartyFrame>` + C adds the host to frame-src; new script → nonce + consent + documented SRI decision.
- New game/SDK message → extend `parseGameMessage` behind `createBridgeGuard`; never a second `message` listener or a new `"*"` target.
- Security-rule exceptions need a `-- justification` and an entry in guardrails.test.ts `ALLOWED_DISABLES` (review gate).
