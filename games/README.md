# BlizzardVerse games

There are two kinds of games on the site:

- **Built-in games** (`games/src`): the 35 games made for BlizzardVerse. They share one engine, are bundled
  by the site build and are served by the site itself. They work without a database.
- **Packages**: ZIP files uploaded in **Admin → Games**. They run sandboxed on their own origin. `games/snow-tap`
  is a small sample that shows the format; the browser tests upload it too.

## Built-in games

```
games/
  engine/          # shared by every game: rendering, input, sound, menus, particles, SDK bridge
  assets/          # characters, scenery, people and sounds (see THIRD_PARTY_NOTICES.md)
  src/<slug>/
    game.ts        # the game: run({ slug, title, controls…, build(g) { … } })
    manifest.json  # title, texts, controls, scoring, achievements, colours, ads
```

`node scripts/build-games.mjs` bundles them into `public/play/<slug>/` (not in git; `pnpm dev` and `pnpm build`
run it first). three.js and the engine land in shared files, so the second game a visitor opens starts fast.
`--only a,b` builds just those games, `--dev` keeps the output readable.

### The engine in short

A game passes a `build(g)` function that sets up its scene and returns the hooks the engine calls:
`reset()`, `update(dt)`, `idle(dt)` behind the menus, `auto(dt)` (an autopilot for tests and previews),
and optionally `revive()`, `tier(t)`, `resize()` and `state()`.

- **Graphics** (`gfx.ts`, `post.ts`): Low, Medium and High are different pictures, not just resolutions.
  Low has simple materials, blob shadows and fewer props. Medium adds real shadows, physically based materials and
  reflections of the surroundings. High adds ambient occlusion, bloom, colour grading, sharper shadows, surface detail, the full
  scenery and all particles. *Auto* starts from what the device reports, watches the frame rate and lowers first the
  resolution and then the level when a game can't keep up.
- **Pace** (`pace.ts`): that watch on its own, without any graphics, tested with pretend devices in `tests/unit/pace.test.ts`. It judges after about
  a second, goes straight to a cheaper level when a device is far too slow, down to 40 % resolution in an emergency, and leaves single hiccups alone.
  A screen that itself runs at thirty pictures a second (battery saver) gets its good graphics back.
- **Plants and crowds**: `flora.ts` grows plants from one small leaf texture, `crowd.ts` draws dozens of moving characters in a single draw call.
- **People** (`people.ts`, `body.ts`): real-looking people for sports. `body.ts` turns goals ("hands here, bat there, eyes on the ball") or recorded
  movements into the turns of 39 bones; `people.ts` paints their kits and draws all of them, each in the detail its size on the screen needs.
  Names and numbers are placed by where the cloth lies on the resting body (`BACK`, `CHEST`), never by the picture: its seams would cut them.
  Only `sixer-smash` loads them. That game is also split into files with one job each: `match.ts` knows the laws, `ball.ts` the flight, `live.ts` one ball
  from hand to hand, `cast.ts` who moves how, `tv.ts` the cameras, `venues.ts` and `stadium.ts` the grounds, `fans.ts` the crowd, `game.ts` directs.
- **Input** (`input.ts`): keyboard, mouse, touch and gamepad through one set of events.
- **Sound** (`audio.ts`): music is composed in code and gets busier with the action; effects come from one small file.
- **Menus** (`shell.ts`): start, pause, settings, game over, the 3-2-1 countdown and the upgrade cards.
- **SDK** (`sdk.ts`): the same messages as `bv-sdk.js` below.

### Adding a game

1. Create `games/src/<slug>/game.ts` and `manifest.json` (copy a small game such as `sky-stack`).
2. Add it to `src/content/catalog.ts` (shelf order, collections, search words).
3. Add its pictures in `public/art/<slug>/`: `globe.avif` and `globe-s.avif` (the character on a transparent background),
   `wide.avif` (16:9), `clip.mp4` (short, silent) and `og.jpg` (1200×630).
4. `pnpm games:catalog` writes `src/content/games.json` from the manifests and pictures.
5. `pnpm test:games` plays the new game along with the others.

### Test hooks

`window.__BV_TEST__` offers `start()`, `auto(true)`, `seed(n)`, `step(frames, dt, draw)`, `tier(name)` and a read-only `state`.
`/play/<slug>/?manual` stops the clock so that only `step` moves the game; `?q=low|medium|high` picks the graphics.
The site never uses these.

`node scripts/build-games.mjs --only <slug>` after a change, then `pnpm test:games -g <slug>`. The laws, the flight of the ball and the
sides of the cricket game have quick tests of their own in `tests/unit/cricket.test.ts`.

`tests/games/play.spec.ts` compares what a player sees with what the rules do: the ball falls where a hole is drawn, stones
stop the hero where they stand, every skeleton finds its way. Add such a test when a game's rules and its picture are
two pieces of code.

# Packages

The rest of this guide is about uploaded games. `pnpm games:package` zips every folder in `games/` that has a
`manifest.json` into `dist-games/<slug>.zip`, and `pnpm seed --sample` uploads the result through the same
validation that admin uploads go through.

## Package layout (required)

```
games/<slug>/        # for example games/snow-tap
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
  "slug": "my-game",
  "title": "My Game",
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

All built-in games use the same messages: a break may be shown between two runs or levels, and most of them offer one
continue per run.

## Game requirements

- Real logic, scoring, game-over state, restart, responsive canvas that
  fills the viewport (resize handler, devicePixelRatio aware).
- Keyboard controls must only act while the game iframe has focus (it does
  by default — don't add listeners to `window.parent`).
- Touch controls on mobile where the manifest lists `mobile`.
- Pause on `visibilitychange` / `BV pause`.
- Sound via Web Audio, created lazily on first user gesture, respecting mute.
- Expose `window.__BV_TEST__` with a small read-only state snapshot
  (e.g. `{ score, over, ... }`) and any deterministic hooks the Playwright
  gameplay tests need (e.g. `seed(n)`). Never used by the platform.

## Local testing

`games/_harness/host.html` embeds a game exactly like the platform does (sandboxed iframe, postMessage) and logs the messages:
`?game=snow-tap` for a package, `?play=<slug>` for a built-in game (add `&autostart=1` to start right away). It needs a server
that also serves `/play`; `tests/games/server.ts` is one:

```bash
pnpm games:build && pnpm exec tsx tests/games/server.ts   # prints its address
```

The harness also has a **stand-in for the ad host (testing only)**:
`&ads=interstitial,reward:extra-life&adsim=viewed`
(`adsim` = `shown|skip|unavailable` for breaks, `viewed|dismissed|unavailable|double|silent` for rewards).
`pnpm test:games` runs all of this.

`bv-sdk.js` copies inside game folders are gitignored; refresh one with `cp games/_sdk/bv-sdk.js games/<slug>/`.
