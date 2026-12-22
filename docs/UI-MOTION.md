# UI motion

Owner: UI/motion stream (`src/components/motion/**`, this file, `THIRD_PARTY_NOTICES.md`, `tests/ui-motion/**`,
`src/app/(dev)/**`).

## Direction

BlizzardVerse is a dark charcoal arcade with one frost accent and a little ember. Motion follows the same
rule as colour: **one orchestrated moment, everything else answers the visitor**.

- The only motion that plays on its own is on the homepage hero: the title settles out of a frost blur,
  and sparse pixel snow drifts behind it. Nothing else on the site moves without input.
- Everything else is either a reply to an action (spotlight under the mouse, magnetic Play, spark on
  "Favorite") or happens off screen (counts and list items that settle in only when they scroll into view).
- No gradients as decoration, no neon glow, no glass, no looping text effects, no parallax, no video or WebGL
  backgrounds. If an effect would look the same on any SaaS landing page, it's not here.

Durations 480–760 ms for entrances, 260 ms for hover feedback, ease `--ease-out-soft`
(`cubic-bezier(0.22, 1, 0.36, 1)`). Only `transform`, `opacity` and `filter` are animated.

## Hard rules (all enforced by tests/ui-motion)

| Rule | How |
|---|---|
| OS reduced motion | CSS `@media (prefers-reduced-motion: reduce)` + `useMotionAllowed()` |
| Site reduced-motion preference (`Preferences.motion`, `src/lib/client/storage.ts`) | `motionAllowedNow()` reads the store **and** `html[data-motion="reduce"]`; CSS gates on the attribute too |
| SSR / no JS | Server snapshot = "no motion"; SSR output is the final, static state (except the CSS-only hero reveal, which ends in the same state) |
| No layout shift | transforms/opacity only; CountUp reserves its final width; canvas is absolutely positioned; tests assert CLS = 0 after fonts load and stable `offsetTop/Left/Width/Height` |
| Never blocks interaction | all overlays `pointer-events: none`; nothing is hidden that is on screen at load; focused items in a RevealGroup are shown immediately |
| Touch / coarse pointers | spotlight and magnet attach no listeners (`(hover: hover) and (pointer: fine)`) and are `display: none` in CSS |
| Core Web Vitals | hero reveal is CSS (runs before hydration, never fully transparent so LCP is not delayed); snow is a 2D canvas at 1/3 resolution, 24 fps, starts in idle time, pauses off screen / hidden tab, not created under 768 px or with Data Saver; spotlight is one delegated listener per page, not per card |
| Security | no inline `<script>`, no `eval`, no HTML sinks, only CSSOM style writes and React `style` props (allowed by `style-src 'self' 'unsafe-inline'`), no new Trusted Types policies; `eslint` incl. `eslint/frontend-security.mjs` clean |
| Dependencies | none added. All components are dependency-free rewrites; `motion`/gsap/three/ogl are not used |

## Components (curated: 7)

| # | BlizzardVerse | From React Bits | Why it fits | Integrated in |
|---|---|---|---|---|
| 1 | `reveal-text.tsx` `RevealText` | TextAnimations/BlurText | The single "page-load moment": the featured game's name settles out of a blur like frost clearing off glass. CSS keyframes, words stay real text in the `<h1>`. | `hero.tsx` (only when the hero is the page's `<h1>`) |
| 2 | `pixel-snow.tsx` `PixelSnow` | Backgrounds/PixelSnow | Snow is the brand's world; pixel sprites say "games" without neon. Sparse (≈0.6 flakes/10 000 px²), dim, slow. | `hero.tsx` (page-opening hero only), ≥ 768 px |
| 3 | `spotlight-layer.tsx` + `spotlight-field.tsx` | Components/SpotlightCard | A 1 px frost rim catches the light where the mouse is, with a 9 % fill: an edge of ice, not a glow. Makes a dense grid feel tactile without moving the art. Zero JS per card. | `GameThumb`/`GameCard` (`game-card.tsx`, scope on the card for its stretched link), `category-tiles.tsx`; `<SpotlightField/>` once in `(public)/layout.tsx` |
| 4 | `magnetic.tsx` `Magnetic` | Animations/Magnet | The one primary action on a screen leans ≤ 6 px toward the mouse. Playful, invites the click, never on secondary buttons. | Hero "Play now" (`hero.tsx`), `game/player-launcher.tsx` Play button (off when disabled) |
| 5 | `spark-burst.ts` `sparkBurst()` | Animations/ClickSpark | Confirms "added to favorites" with eight ember splinters (WAAPI, removed after 520 ms). Ember is the sparing warm accent; nothing on remove. | `game/favorite-button.tsx` (toast, analytics, aria-pressed unchanged) |
| 6 | `count-up.tsx` `CountUp` | TextAnimations/CountUp | Real play counts only. Counts once when it scrolls into view; a number already on screen never animates. | Game detail header plays (`games/[slug]/page.tsx`); hero plays left static (always on screen) |
| 7 | `reveal-group.tsx` `RevealGroup` | Components/AnimatedList + Animations/AnimatedContent | Grids below the fold settle in (fade + 10 px, 45 ms stagger, capped at 7 steps) the first time they enter. Items visible at load are untouched. | `GameGrid` (/games, categories, collections, search); ad slots between grids untouched |

Shared: `use-motion.ts` (gates), `lib.ts` (pure maths, unit-tested), `motion.module.css`.

### Considered and rejected

- **LogoLoop / marquee for categories**: moving links are hard to hit and need a pause control (WCAG 2.2.2);
  the existing category grid already scans better. Rejected.
- **TiltedCard**: tilting 16:9 screenshots in a dense grid distorts the art and fights horizontal scroll rows;
  the spotlight gives the same tactility with no geometry change.
- **ShinyText / GradientText / GlitchText / DecryptedText**: gradient sweeps and glitches are exactly the
  "generic AI/SaaS" and "neon" looks the spec forbids.
- **Dither, DotGrid, Galaxy, Aurora, LiquidEther, Hyperspeed …**: WebGL2 backgrounds; too heavy for mobile,
  and visually louder than the hero art they'd sit behind.
- **SplitText / FadeContent / AnimatedContent as-is**: depend on gsap (+ ScrollTrigger); the reveal behaviour was
  rewritten with IntersectionObserver + Web Animations API instead.
- **Admin login**: no motion. It's a security surface; nothing should distract or delay it.
- **Empty states**: no ambient animation; an empty screen is an invitation to act, and the copy + action carry it.

## Usage

```tsx
// Server component (hero.tsx)
<RevealText as="h1" id="hero-title" text={lead.title} className="…same classes as before…" />
<div aria-hidden className="absolute inset-0 -z-10"><PixelSnow /></div>
<Magnetic><Link href={…} className={buttonClasses("primary", "lg")}>Play now</Link></Magnetic>

// Card (server): one SpotlightField per page (public layout)
<article {...spotlightScopeAttrs} className="group relative …">
  <div {...spotlightAttrs} className="relative … rounded-md">…<SpotlightLayer /></div>
</article>

// Client: favorite
onClick={(e) => { const added = toggleFavorite(…); if (added) sparkBurst(e.currentTarget); }}

// Stats / grids
<CountUp value={game.plays} suffix=" plays" />
<RevealGroup as="ul" className="grid …">{games.map(…)}</RevealGroup>
```

## Motion lab

- `/motion-lab`: each component on its own, mock data.
- `/motion-lab/public`: the **real** public components (Hero, GameGrid/GameCard, CategoryTiles, PlayerLauncher,
  FavoriteButton) with motion integrated, on mock DTOs — public routes need MongoDB, so this is where the
  integration is verified (tests/ui-motion/public-components.spec.ts).

Not integrated on purpose: ad units/slots (placement, labels, collapse untouched), the game frame, admin pages,
empty states, the daily challenge and "My games" shelves.

`/motion-lab` (route group `src/app/(dev)`, own minimal layout, no DB, `notFound()` in production) shows every
component on mock data with a toggle for the site preference.

```
pgrep -f "next (dev|build)"      # don't overlap someone else's build
pnpm exec next dev -p 3210        # then open http://localhost:3210/motion-lab
pnpm exec vitest run --config tests/ui-motion/vitest.config.ts
PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers pnpm exec playwright test --config tests/ui-motion/playwright.config.ts
```

Screenshots (desktop 1280×800, mobile 390×844, normal + reduced motion, spotlight close-up) are written to
`test-results/ui-motion/screens/`. The lab imports four images from `docs/screens/`; a production build emits
them as hashed static files (~700 KB) that nothing links to.

## Known limitations / requests

- **Site preference before first paint**: the preference lives in localStorage and `html[data-motion]` is set by
  `SiteConfigProvider` after hydration. The CSS hero reveal therefore starts for a visitor who chose "reduce" on
  the site (but not in the OS); `RevealText` finishes it at hydration. A cookie (or a nonce'd bootstrap) that
  renders `data-motion` on the server would remove that. Request filed in docs/SECURITY-CONTRACTS.md (Requests).
- **Font swap CLS**: the root layout's variable fonts swap in after first paint (≈0.0007 CLS on the lab hero,
  measured in Chromium). Not motion-related; the tests count CLS from `document.fonts.ready` on. A `size-adjust`ed
  fallback `@font-face` in globals.css (lead) would remove it.
- **21st.dev**: blocked by this sandbox's network, so nothing was taken from it. Allow `21st.dev` (and
  `cdn.21st.dev`) in the sandbox's network settings if you want components sourced from there.
- **MotionSites** (motionsites.ai) is a paid prompt/template library. Only its public landing page was read
  (headline, categories); no prompts or paid content were viewed or used. Its emphasis on one cinematic hero
  moment matches the direction above; its video/3D backgrounds were deliberately not adopted (CWV).

## Licence

All seven components are adapted from React Bits (MIT + Commons Clause). Each file has a header with the
source component, copyright and a pointer to `THIRD_PARTY_NOTICES.md`, which holds the full licence text.
The Commons Clause forbids selling/redistributing the components themselves; using them inside BlizzardVerse
is allowed. Don't publish `src/components/motion` as a standalone package or kit.
