# Monetization setup: Google AdSense + H5 Games Ads

This guide covers what the code does, what you must do in your Google accounts, and how to test.
**Nothing is live yet.** Ads only run after your AdSense account and site are approved, the publisher and ad unit IDs are set, and, for in-game ads, Google has approved H5 Games Ads for your account.

## How it fits together

| # | Placement | Delivery | Where | Controlled by |
|---|---|---|---|---|
| A | Homepage, between sections | AdSense display unit, responsive | Homepage builder "Ad" sections (slots *Home — top* and *Home — middle*). If the builder has none, one *Home — middle* unit goes after the second content section. Never first, never two in a row, never last, at most 2. | CMS, env |
| B | Game catalog, between rows | AdSense display unit, responsive | `/games` and `/categories/[slug]`, after the first 12 cards, and only when more cards follow (slot *Game listings*) | CMS, env |
| C | Below game info | AdSense Multiplex (`data-ad-format="autorelaxed"`) | Game page, below the description and related-game rows, separated by a rule and labelled "Sponsored" (slot *Game page — below player*) | CMS, env |
| D | Between game levels | H5 `adBreak({type:'next'})` | Inside eligible games, at real transitions only | Admin per game, manifest, env |
| E | Extra life / reward | H5 `adBreak({type:'reward'})` | Inside eligible games, only when the player chooses it | Admin per game, manifest, env |
| F | Mobile screen edge | Auto ads **anchor** | Site-wide, wherever Google chooses | AdSense dashboard |
| G | Between page navigations | Auto ads **vignette** | Site-wide, at Google's frequency | AdSense dashboard |

Code map:
- `src/config/monetization.ts` validates `NEXT_PUBLIC_*` and defines the placements and frequency caps. `src/types/monetization.ts` holds the types.
- `src/lib/monetization/`:
  - `adsense.ts` is the single script loader and the documented `adBreak`/`adConfig` bootstrap.
  - `consent.ts` handles the ads consent purpose.
  - `h5-games-ads.ts` and `policy.ts` are the H5 controller and frequency caps.
  - `sdk-messages.ts` validates game messages.
  - `hooks.ts` contains `useH5GameAds`, used by the game player.
  - `placement.ts` holds the homepage ad density rules.
- `src/components/monetization/` contains:
  - `MonetizationProvider` (one per page) and `AdUnit` (display and multiplex units).
  - `RewardPrompt`, our own reward confirmation.
  - The admin `MonetizationPanel`.
- `src/server/services/ads/` builds the public slot DTOs (the env publisher ID always wins) and works out H5 eligibility. `src/server/services/admin/ads*.ts` and `/api/admin/ads/**` power the admin screen.
- `games/_sdk/bv-sdk.js` is SDK v2, which adds `BV.requestBreak` and `BV.requestReward` (see `games/README.md`).

Games run in sandboxed, cross-origin iframes (`allow-scripts allow-pointer-lock`, opaque origin). Google's script **never** runs inside a game. The game asks the host page through the SDK. The host checks caps, eligibility and consent, pauses and mutes the game in `beforeAd`, calls Google's `adBreak()` on the page, and resumes the game in `afterAd`/`adBreakDone`. `adBreakDone` is handled for every `breakStatus`, and timeouts guarantee that nothing deadlocks.

## 1. Create and configure an AdSense account
1. Go to https://adsense.google.com and sign in with the Google account that will receive payments. Enter your site URL, for example `https://blizzardverse.com`.
2. Fill in payment details (country, name and address) under **Payments**.
3. **Connect your site.** BlizzardVerse supports two methods:
   - **Meta tag** (recommended). Set `NEXT_PUBLIC_ADSENSE_PUBLISHER_ID` and `NEXT_PUBLIC_ADS_MODE=awaiting_approval`, then deploy. Every public page then outputs `<meta name="google-adsense-account" content="ca-pub-…">`, and no ad script or unit loads.
   - **ads.txt.** Add `google.com, pub-XXXXXXXXXXXXXXXX, DIRECT, f08c47fec0942fa0` (AdSense shows your exact line) at `https://your-domain/ads.txt`. On Vercel, put an `ads.txt` file in `public/`.
4. Click **Request review**. Approval usually takes days to weeks. The site must have real content and the policy pages (privacy policy with an advertising section: edit it in **Admin → Pages**).

## 2. Find your publisher ID
AdSense → **Account → Settings → Account information → Publisher ID**. It looks like `pub-1234567890123456`; use it as `ca-pub-1234567890123456`.

## 3. Create ad units
AdSense → **Ads → By ad unit**:
- **Display ads**, *Responsive*, for example "BV Home": copy the `data-ad-slot` number. Create a second one for "BV Catalog". Optionally create "BV Sidebar".
- **Multiplex ads**, for example "BV Game Multiplex": copy its `data-ad-slot`. Keep the default layout. Our component sets `data-ad-format="autorelaxed"`.

You only need the numeric slot IDs. Do not paste Google's HTML anywhere: our components render the documented `<ins class="adsbygoogle">` markup.

## 4. Environment variables
| Variable | Values | Notes |
|---|---|---|
| `NEXT_PUBLIC_ADSENSE_PUBLISHER_ID` | `ca-pub-` + 16 digits | Required for anything to load. Always takes priority over values stored in the CMS. |
| `NEXT_PUBLIC_ADS_MODE` | `disabled` (default) \| `awaiting_approval` \| `enabled` | Website units and Auto ads. `awaiting_approval` = verification meta tag only. |
| `NEXT_PUBLIC_H5_GAMES_ADS` | `disabled` \| `awaiting_approval` \| `enabled` | In-game ads (D, E). Use `enabled` only after Google approves H5 Games Ads. |
| `NEXT_PUBLIC_ADSENSE_SLOT_HOME` / `_CATALOG` / `_MULTIPLEX` / `_SIDEBAR` | numeric | Default ad units. A slot ID entered in the CMS overrides them. |
| `NEXT_PUBLIC_ADSENSE_AUTO_ADS` | `on` \| `off` | Loads the page-level script on pages without units so Auto ads (anchor, vignette) can run. |
| `NEXT_PUBLIC_ADS_CONSENT_SOURCE` | `site` (default) \| `google_cmp` | See §9 and the consent notes. |
| `NEXT_PUBLIC_H5_ADS_TEST` | `on` \| `off` | Adds `data-adbreak-test="on"`. On by default outside production. Startup and build **fail** if it is `on` with `NODE_ENV=production` (CI with `APP_ENV=test` excepted). |
| `NEXT_PUBLIC_H5_AD_FREQUENCY_HINT` | e.g. `120s` | `data-ad-frequency-hint`. Google's default is 120s; the minimum allowed here is 30s. |

These are `NEXT_PUBLIC_` variables: they are inlined at **build** time, so redeploy after changing them. Validation lives in `src/config/env.ts` (through `monetizationEnvIssues`). Google's hosts are added to the CSP (`src/server/security/headers.ts`) only while a mode is `enabled`.

The site-wide switch **Admin → Settings → Ads** must also be on. Each CMS slot must be enabled with the provider set to *Google AdSense*. Admins cannot enable AdSense on a slot that has no publisher ID or ad unit, and AdSense is refused on *Pre-game* and *Post-game*, which sit next to game controls (house ads only).

## 5. Enable Auto ads (anchor, vignette)
1. AdSense → **Ads → By site → (your site) → Edit** (pencil icon). Turn on **Auto ads**.
2. Under **Overlay formats**, choose **Anchor ads** and/or **Vignette ads**. In-page formats are optional: our explicit units already cover the content areas.
3. **Protect gameplay.** Under **Page exclusions**, add `/games/*` (or the URL of each game page) so that no anchor or vignette ever covers a game. If you prefer anchors on game pages, at least leave anchors off on mobile for those pages. We also reserve bottom padding with `env(safe-area-inset-bottom)` on game pages and on the consent bar. That keeps an anchor clear of the page's last content, but it cannot stop an anchor overlapping the player while you scroll. Our code cannot control anchor placement per page; only the AdSense dashboard can.
4. Set `NEXT_PUBLIC_ADSENSE_AUTO_ADS=on` and `NEXT_PUBLIC_ADS_MODE=enabled`. Google controls vignette frequency and dismissal. Our code never triggers full-screen ads on navigation.
5. Test on real phones (iOS Safari and Android Chrome) in portrait and landscape: the anchor must not cover touch controls, fullscreen mode or the header menu.

## 6. Apply for H5 Games Ads
H5 Games Ads (the Ad Placement API) needs an approved AdSense account **and** a separate approval:
1. Make sure the site is approved in AdSense (§1).
2. Apply through the H5 Games Ads sign-up linked from Google's Ad Placement API documentation (https://developers.google.com/ad-placement), or through your Google account contact. Google decides eligibility. Check the current form and requirements there, because the process can change.
3. Until you are approved, keep `NEXT_PUBLIC_H5_GAMES_ADS=awaiting_approval`. Every game then reports "Waiting for Google H5 Games Ads approval" in the admin screen.

## 7. How the Ad Placement API is configured
- One script for the whole site: `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=<pub>` with `data-ad-client`, `data-ad-frequency-hint`, a CSP nonce and `crossorigin="anonymous"`. Outside production it also carries `data-adbreak-test="on"`. It is inserted once, after hydration and consent, by `loadAdSense()`.
- The bootstrap is Google's documented `window.adsbygoogle = window.adsbygoogle || []; adBreak = adConfig = function(o){adsbygoogle.push(o);}`, written as code so no inline script is needed.
- When the player opens an eligible game, `adConfig({preloadAdBreaks:'on', sound})` runs. `sound` follows the player's mute button.

## 8. Enable interstitials (D)
1. The game declares `"ads": {"interstitial": true}` in `manifest.json` and calls `BV.requestBreak({type:"next", name})` at a genuine transition (`games/README.md`).
2. **Admin → Advertisements → H5 Games Ads:** turn on *Interstitials between levels* and tick *Interstitial* for the game. The checkbox is disabled unless the manifest declares it.
3. Set `NEXT_PUBLIC_H5_GAMES_ADS=enabled`.

Our caps come on top of Google's:

| Cap | Value |
|---|---|
| Grace period at the start of a session | no interstitial in the first 60 s |
| Spacing | at least 120 s apart |
| Per session | at most 6 interstitials, at most 3 rewards |
| Conditions | none while the tab is hidden or unfocused, and only one ad at a time |
| Timeouts | 8 s for Google to respond, 90 s maximum ad hold, 30 s for the reward prompt |

Change the caps in `DEFAULT_FREQUENCY` (`src/config/monetization.ts`).

## 9. Enable rewarded ads (E)
1. The game declares `"rewarded": [{"name":"extra-life","label":"…"}]` and calls `BV.requestReward(...)`. It grants the reward only when `granted === true`.
2. In the admin screen, turn on *Rewarded ads* and tick *Rewarded* for the game.

The flow:
1. The game asks for the reward and the host calls `adBreak({type:'reward'})`.
2. Google calls `beforeReward` only if an ad is available. We then show **our** prompt, "Get an extra life? Watch ad / No thanks", using the label from the manifest.
3. `showAdFn()` is called only after the player presses *Watch ad*.
4. The reward is granted only from `adViewed`, exactly once per request ID. `adDismissed`, *No thanks*, a prompt that times out, and every non-viewed `breakStatus` grant nothing.
5. A continued run is submitted with `stats.continued = 1`. The game sets it, and the host forces it if it granted a reward in that run.
6. Durations exclude ad time, and the server's plausibility bounds still apply.

**Limitation:** the score backend currently accepts `stats` but does not store them, so continued runs are not yet visibly separated on leaderboards. Follow-up for the backend owner: persist `continued` and show or flag those runs.

**Consent (EEA/UK/CH):** Google requires a **Google-certified CMP** for these visitors. Our banner is not certified. In AdSense → **Privacy & messaging → European regulations**, create and publish a message, then set `NEXT_PUBLIC_ADS_CONSENT_SOURCE=google_cmp`. The script then loads with `adsbygoogle.pauseAdRequests=1` until the visitor has made a choice. With `site` (outside regulated regions only), the opt-in consent mode loads nothing until the visitor picks *Personalized ads* or *Non-personalized ads*. Notice mode serves non-personalized ads (`requestNonPersonalizedAds=1`) until a choice is made. Visitors can change the choice later on the "My games" page. Analytics consent is a separate purpose. We do not use the Google Consent Mode v2 `gtag` API, because the site has no gtag.

## 10. Register a new game for H5 monetization
1. Make sure the game has a **real** level, wave or round transition, or a natural "continue" moment. Never add artificial transitions or timers.
2. Add `ads` to its `manifest.json` and call `BV.requestBreak` / `BV.requestReward` (SDK v2). Keep the game playable when they resolve as skipped or unavailable.
3. Test with the harness: `games/_harness/host.html?game=<slug>&ads=interstitial,reward:<name>&adsim=viewed`.
4. Package and upload (`pnpm games:package`, or **Admin → Games → Upload package**). Then enable the game in **Admin → Advertisements**.

Third-party embed or hosted games cannot be integrated. See §14.

## 11. Disable a placement
- **One website slot:** Admin → Advertisements → slot → *Enabled* off. Alternatively, untick *Desktop*/*Mobile* in **Devices per ad slot**.
- **H5:** untick the game, or turn off the global *Interstitials* / *Rewarded* switch.
- **Everything:** Admin → Settings → Ads off, or `NEXT_PUBLIC_ADS_MODE=disabled` / `NEXT_PUBLIC_H5_GAMES_ADS=disabled` and redeploy.
- **Auto ads:** in the AdSense dashboard, or set `NEXT_PUBLIC_ADSENSE_AUTO_ADS=off`.

A disabled or unavailable placement renders nothing: no empty boxes, and no script when nothing needs it.

## 12. Testing
- **Unit tests:** `pnpm exec vitest run src/lib/monetization src/server/services/ads`. They cover config validation, frequency caps, every `breakStatus`, reward idempotency, timeouts, the script singleton, consent gating, message validation, eligibility, slot DTOs and homepage density.
- **SDK v2 in the harness:** `pnpm exec playwright test -c tests/games/playwright.games-ads.config.ts`.
- **Host flow in a browser:** `pnpm exec playwright test -c tests/monetization/playwright.monetization.config.ts`. Google's script is route-intercepted and replaced by a local stub in tests only. The tests cover pause → ad → resume, reward grant, decline and dismiss, no-fill, and no requests when ads are disabled, the ID is missing, consent is missing, approval is pending, or the script is blocked.
- **Gameplay regressions:** `tests/games/playwright.games.config.ts` and `playwright.games-b.config.ts`.
- **Live test ads:** in development (`NEXT_PUBLIC_H5_ADS_TEST` unset or `on`), with `NEXT_PUBLIC_H5_GAMES_ADS=enabled` and a real publisher ID, Google serves **test** H5 ads. Never click real ads, never reload pages to generate impressions, and do not test with real ads in production. To check display units before approval, use the AdSense preview tools, not your live site.
- **Ad blockers:** with uBlock Origin on, pages and games must work normally. Units collapse and games get "unavailable" or "skipped".

## 13. Monitor revenue
Revenue, impressions, RPM and CTR are available **only in AdSense → Reports**. Use the report breakdowns by ad unit, by site and by ad format; H5 ad breaks are reported by Google under its own format names. Admin → Advertisements shows first-party engagement counts (`ad_requested`, `ad_completed`, `ad_unavailable`, `ad_reward_prompt`, `ad_reward_accepted`, `ad_reward_completed`, `ad_reward_dismissed`) from consenting visitors. They are not impressions or earnings.

## 14. Known limitations
- **Third-party iframe games (embed or hosted)** are cross-origin. We do not inject scripts, bypass the sandbox or control their gameplay, so they never get H5 ads from us. If a provider confirms its own approved ad integration, an admin can tick *Provider-approved integration* to record that. The provider then serves its own ads inside its frame, and BlizzardVerse still shows only website-level placements (A–C, F, G) around it.
- **First-party games without H5:**
  - frost-2048, frost-blocks, drift-rally, frostbite-sweeper and crystal-cascade have no levels or waves. A continue would break 2048's replay verification and has no natural place in the others.
  - ice-serpent: a continue after a collision would need an invented rewind rule.
  - frostline-defense has interstitials only. Its loss already allows 20 leaks, so no reward is added.
- Auto ads cannot be controlled per page from code. Use AdSense page exclusions (§5).
- Display units appear only after hydration and consent. The space is reserved only while the ad loads and collapses if the ad is unfilled or blocked. The first appearance can shift content below the unit once.
- Google's own frequency caps and fill decisions apply. "Shown" in our analytics means Google reported a viewed or dismissed break; it is not a billable impression.
- No membership system exists, so there is no ad-free tier. It can be added in `MonetizationProvider` when memberships exist.
