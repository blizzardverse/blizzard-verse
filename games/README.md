# BlizzardVerse first-party games

Each folder here is one original HTML5 game, written for BlizzardVerse.
They contain no third-party assets: all graphics are drawn in code
(canvas/DOM/SVG) and all sounds are synthesized with the Web Audio API.

The build script (`pnpm games:package`) zips each folder into a game package
(`dist-games/<slug>.zip`) that goes through the same upload validation
pipeline that admin uploads use. The seed script uploads them.

## Package layout (required)

```
games/<slug>/
  manifest.json   # metadata, see below
  index.html      # entry point; must load ./bv-sdk.js before game code
  game.js         # game code (more .js/.css files allowed)
  style.css       # optional
```

`bv-sdk.js` is copied in from `games/_sdk/` at package time. Reference it as
`<script src="bv-sdk.js"></script>`. Use relative paths only. No external
network requests (no CDNs, fonts or analytics) — the sandbox CSP blocks them.

## manifest.json

```json
{
  "slug": "frost-2048",
  "title": "Frost 2048",
  "version": "1.0.0",
  "entry": "index.html",
  "shortDescription": "max 160 chars",
  "description": "2-4 sentence description",
  "instructions": "How to play, plain text, can contain newlines",
  "controls": [{ "input": "Arrow keys / Swipe", "action": "Slide tiles" }],
  "devices": ["desktop", "mobile", "tablet"],
  "orientation": "any | portrait | landscape",
  "minViewport": { "width": 320, "height": 480 },
  "aspectRatio": "1:1 | 16:9 | 9:16 | 4:3 | 3:4",
  "category": "puzzle | action | racing | strategy | arcade | casual",
  "tags": ["lowercase-tag", "..."],
  "capabilities": { "restart": true, "mute": true, "save": true },
  "scoring": {
    "enabled": true,
    "maxScore": 1000000,
    "maxScorePerSecond": 500,
    "minDurationMs": 1000,
    "lowerIsBetter": false,
    "replay": "none | 2048-v1"
  },
  "achievements": [{ "id": "first-win", "name": "Name", "description": "..." }],
  "ads": { "interstitial": true, "rewarded": [{ "name": "extra-life", "label": "Get an extra life (once per run)" }] }
}
```

`ads` (optional, SDK v2) declares what the game can genuinely support:
`interstitial: true` only if the game has real level/wave transitions;
`rewarded` lists optional rewards (`name`: `[a-z0-9-]{1,40}`, `label` ≤ 80
chars, shown to the player by the host). Declaring is not enabling: an admin
must also enable the game in **Admin → Advertisements**, and the environment
must allow H5 Games Ads (see docs/MONETIZATION_SETUP.md).

`maxScore` and `maxScorePerSecond` are generous plausibility bounds the
server uses to flag impossible scores; they are not gameplay rules.

## SDK contract (see `_sdk/bv-sdk.js`)

- Call `BV.ready({ restart, mute, save })` once the game can be played.
- `BV.on("init", ({ muted, saved }) => ...)` — restore saved progress/mute.
- `BV.on("mute", ({ muted }) => ...)`, `BV.on("restart", ...)`,
  `BV.on("pause", ...)`, `BV.on("resume", ...)`.
- `BV.score(n)` for live score, `BV.gameOver(score, { durationMs, stats, replay })`
  at the end of a run, `BV.save(json)` for progress (≤ 32 KB),
  `BV.achievement(id)` when an achievement in the manifest is earned.
- Games must also work standalone (open `index.html` directly) when the host
  never answers.

### SDK v2: ads (backward compatible)

Google's H5 Ad Placement API never runs inside a game (games are sandboxed,
opaque-origin iframes). The game asks the host; the host enforces frequency
caps, eligibility and consent, pauses + mutes the game, calls Google's
`adBreak()` on the page and resumes the game.

- `BV.ads()` → `{ interstitial, rewarded: [names] }` enabled by the host (from `init.ads`).
- `BV.canRequestBreak()` / `BV.canRequestReward(name)` — false standalone, with old hosts, or while a request is pending.
- `BV.requestBreak({ type: "next", name }, cb?)` — ONLY at a genuine transition
  (level/wave cleared, moving on). Resolves `{ outcome: "shown"|"skipped"|"unavailable"|"timeout" }`;
  when ads are unsupported `cb` runs synchronously with `{ outcome: "skipped" }`.
- `BV.requestReward({ name, label }, cb?)` — optional reward offered by the
  player's situation (e.g. extra life at game over). Resolves `{ granted, outcome }`
  with `outcome` `"granted"|"dismissed"|"unavailable"`. Grant the reward ONLY when
  `granted === true`; it is delivered at most once per request.
- During an ad the host sends `ad_pause` / `ad_resume`. By default the SDK calls
  the game's own `pause` + `mute` handlers and restores them afterwards; override
  with `BV.onAdPause(cb)` / `BV.onAdResume(cb)`.
- Time limits: no host acknowledgement within 10 s → skipped/unavailable; any
  request is settled after 150 s at most. Normal play must never depend on an ad.
- Never request a break on a timer, after every action, mid-level, or before the first level.
- Continues: mark the run with `stats.continued = 1` in `BV.gameOver` (the host
  also forces it when it granted a reward in that run).

Messages (all `{ bv: 1, type, payload }`): game → host `ad_break_request {id, breakType:"next", name}`,
`ad_reward_request {id, name, label}`; host → game `ad_pause`, `ad_resume`,
`ad_break_done {id, outcome}`, `reward_prompt`, `reward_granted`, `reward_dismissed`, `reward_unavailable` (all `{id}`).

Integrated games: **frostline-defense** (interstitial before starting the next
wave after a cleared one), **last-light** (interstitial in the break after a
survived wave; extra life once per run), **glacier-dash** (continue once after a
crash), **orchard-slash** (extra life once per run when the last fruit is missed;
never after a bomb). The other games have no levels or natural reward point
(see docs/MONETIZATION_SETUP.md §14) and declare nothing.

## Game requirements

- Real logic, scoring, game-over state, restart, responsive canvas that
  fills the viewport (resize handler, devicePixelRatio aware).
- Keyboard controls must only act while the game iframe has focus (it does
  by default — don't add listeners to `window.parent`).
- Touch controls on mobile where the manifest lists `mobile`.
- Pause on `visibilitychange` / `BV pause`.
- Sound via Web Audio, created lazily on first user gesture, respecting mute.
- Visual style: dark charcoal background (#0b0d10 / #14171c surfaces),
  restrained glacial accent `#7fe3f0`, warm secondary `#ffb86b`, crisp
  flat shapes, no neon glow overload. Text in system-ui.
- Expose `window.__BV_TEST__` with a small read-only state snapshot
  (e.g. `{ score, over, ... }`) and any deterministic hooks the Playwright
  gameplay tests need (e.g. `seed(n)`). Never used by the platform.

## Local testing

`games/_harness/host.html?game=<slug>` embeds a game exactly like the
platform does (sandboxed iframe, postMessage) and logs SDK messages.
Serve the repo root with any static server, e.g.
`python3 -m http.server 8090` then open
`http://localhost:8090/games/_harness/host.html?game=frost-2048`.

The harness also has a **fake host ad simulator (testing only)**:
`host.html?game=last-light&ads=interstitial,reward:extra-life&adsim=viewed`
(`adsim` = `shown|skip|unavailable` for breaks, `viewed|dismissed|unavailable|double|silent`
for rewards). Tests: `tests/games/playwright.games-ads.config.ts`.

`bv-sdk.js` copies inside game folders are gitignored; refresh them with
`for g in games/*/; do case $g in games/_*) ;; *) cp games/_sdk/bv-sdk.js $g;; esac; done`.
