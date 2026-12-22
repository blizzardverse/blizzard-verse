/*
 * BlizzardVerse Game SDK v2 (backward compatible with v1)
 *
 * Games run inside a sandboxed iframe on an isolated origin WITHOUT
 * allow-same-origin, so they have an opaque origin: no cookies, no
 * localStorage, no access to the host page. Everything a game needs from
 * the platform (mute state, saved progress, score submission, achievements,
 * ad breaks) goes through this postMessage bridge. The host validates every
 * message.
 *
 * Messages are { bv: 1, type: string, payload?: object }.
 * Game -> host: ready, score, gameover, save, achievement, event,
 *               ad_break_request, ad_reward_request            (v2)
 * Host -> game: init, mute, quality, restart, pause, resume,
 *               ad_pause, ad_resume, ad_break_done,
 *               reward_prompt, reward_granted, reward_unavailable, reward_dismissed (v2)
 *
 * Ads (v2): Google's H5 Ad Placement API never runs inside the game. The
 * game asks the host for a break at a genuine transition
 * (BV.requestBreak) or offers an optional reward (BV.requestReward); the
 * host decides (frequency caps, eligibility, consent), pauses + mutes the
 * game through ad_pause, shows Google's ad on the host page and resumes.
 * When the host never answers (standalone, old host, ads off) requests
 * resolve immediately: requestBreak -> "skipped", requestReward -> not
 * granted. A game must never depend on an ad to continue normal play.
 */
(function () {
  "use strict";
  var listeners = { init: [], mute: [], quality: [], restart: [], pause: [], resume: [], adpause: [], adresume: [] };
  var state = { muted: false, saved: null, quality: "high", initialized: false, ads: { interstitial: false, rewarded: [] } };
  /** Graphics quality chosen by the player on the host: "low" | "medium" | "high". */
  function readQuality(q, fallback) { return q === "low" || q === "medium" || q === "high" ? q : fallback; }
  var hasHost = window.parent && window.parent !== window;

  function post(type, payload) {
    try {
      window.parent.postMessage({ bv: 1, type: type, payload: payload || {} }, "*");
    } catch (e) {
      /* host unavailable: game still playable standalone */
    }
  }

  function emit(type, p) {
    var list = listeners[type];
    if (!list) return;
    for (var i = 0; i < list.length; i++) {
      try { list[i](p); } catch (e) { console.error(e); }
    }
  }

  function readAds(a) {
    var out = { interstitial: false, rewarded: [] };
    if (!a || typeof a !== "object") return out;
    out.interstitial = a.interstitial === true;
    if (Array.isArray(a.rewarded)) {
      for (var i = 0; i < a.rewarded.length && i < 8; i++) {
        if (typeof a.rewarded[i] === "string" && /^[a-z0-9-]{1,40}$/.test(a.rewarded[i])) out.rewarded.push(a.rewarded[i]);
      }
    }
    return out;
  }

  /* ------------------------------ ad requests ------------------------------ */

  var pending = null; // { id, kind, resolve, timer, paused, mutedBefore }
  var seq = 0;
  var FIRST_REPLY_MS = 10000;  // host must acknowledge (pause / prompt / done) within this time
  var MAX_HOLD_MS = 150000;    // absolute cap for one break (prompt + ad); never deadlock

  function newId() {
    seq = (seq + 1) % 1e9;
    return "a" + Date.now().toString(36) + "-" + seq.toString(36) + "-" + Math.floor(Math.random() * 1e6).toString(36);
  }

  function adPauseDefault() {
    // Default: reuse the game's own pause + mute handlers. Games can override with BV.onAdPause.
    if (listeners.adpause.length) { emit("adpause", {}); return; }
    emit("pause", { reason: "ad" });
    emit("mute", { muted: true, reason: "ad" });
  }
  function adResumeDefault(mutedBefore) {
    if (listeners.adresume.length) { emit("adresume", {}); return; }
    state.muted = mutedBefore;
    emit("mute", { muted: mutedBefore, reason: "ad" });
    emit("resume", { reason: "ad" });
  }

  function settle(result) {
    var p = pending;
    if (!p) return;
    pending = null;
    clearTimeout(p.timer);
    if (p.paused) adResumeDefault(p.mutedBefore);
    try { p.resolve(result); } catch (e) { console.error(e); }
  }

  function arm(ms) {
    var p = pending;
    if (!p) return;
    clearTimeout(p.timer);
    p.timer = setTimeout(function () {
      if (pending !== p) return;
      settle(p.kind === "reward" ? { granted: false, outcome: "unavailable" } : { outcome: "timeout" });
    }, ms);
  }

  function start(kind, type, payload, cb) {
    var immediate = kind === "reward" ? { granted: false, outcome: "unavailable" } : { outcome: "skipped" };
    var supported = hasHost && state.initialized && (kind === "reward" ? state.ads.rewarded.indexOf(payload.name) >= 0 : state.ads.interstitial);
    if (!supported || pending) {
      // Synchronous fallback so game flow continues in the same tick.
      if (cb) { try { cb(immediate); } catch (e) { console.error(e); } }
      return Promise.resolve(immediate);
    }
    return new Promise(function (resolve) {
      var id = newId();
      pending = {
        id: id,
        kind: kind,
        paused: false,
        mutedBefore: state.muted,
        timer: 0,
        resolve: function (r) { if (cb) { try { cb(r); } catch (e) { console.error(e); } } resolve(r); }
      };
      payload.id = id;
      arm(FIRST_REPLY_MS);
      post(type, payload);
    });
  }

  function onAdMessage(type, p) {
    var cur = pending;
    if (!cur || p.id !== cur.id) return; // stale / foreign id: ignore (idempotent)
    switch (type) {
      case "ad_pause":
        if (!cur.paused) {
          cur.paused = true;
          cur.mutedBefore = state.muted;
          adPauseDefault();
        }
        arm(MAX_HOLD_MS);
        break;
      case "ad_resume":
        if (cur.paused) {
          cur.paused = false;
          adResumeDefault(cur.mutedBefore);
        }
        break;
      case "reward_prompt":
        arm(MAX_HOLD_MS);
        break;
      case "ad_break_done":
        if (cur.kind !== "break") return;
        settle({ outcome: p.outcome === "shown" || p.outcome === "unavailable" || p.outcome === "timeout" ? p.outcome : "skipped" });
        break;
      case "reward_granted":
        if (cur.kind !== "reward") return;
        settle({ granted: true, outcome: "granted" });
        break;
      case "reward_dismissed":
        if (cur.kind !== "reward") return;
        settle({ granted: false, outcome: "dismissed" });
        break;
      case "reward_unavailable":
        if (cur.kind !== "reward") return;
        settle({ granted: false, outcome: "unavailable" });
        break;
    }
  }

  /* ------------------------------- inbound -------------------------------- */

  window.addEventListener("message", function (event) {
    // Only the embedding page may talk to us.
    if (event.source !== window.parent) return;
    var msg = event.data;
    if (!msg || msg.bv !== 1 || typeof msg.type !== "string") return;
    var p = msg.payload && typeof msg.payload === "object" ? msg.payload : {};
    if (msg.type.indexOf("ad_") === 0 || msg.type.indexOf("reward_") === 0) {
      if (typeof p.id === "string") onAdMessage(msg.type, p);
      return;
    }
    if (msg.type === "init") {
      state.muted = !!p.muted;
      state.saved = p.saved === undefined ? null : p.saved;
      state.ads = readAds(p.ads);
      state.quality = readQuality(p.quality, state.quality);
      p = { muted: state.muted, saved: state.saved, ads: p.ads, quality: state.quality };
      state.initialized = true;
    }
    if (msg.type === "mute") state.muted = !!p.muted;
    if (msg.type === "quality") {
      state.quality = readQuality(p.quality, state.quality);
      p = { quality: state.quality };
    }
    emit(msg.type, p);
  });

  function clampNum(n) {
    n = Number(n);
    return isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  }
  function cleanName(s, max) {
    return String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, max || 40) || "transition";
  }

  window.BV = {
    version: 2,
    /** Called once by the game when assets are loaded. caps: {restart, mute, save} */
    ready: function (caps) {
      post("ready", {
        restart: !!(caps && caps.restart),
        mute: !!(caps && caps.mute),
        save: !!(caps && caps.save)
      });
    },
    on: function (type, cb) {
      if (listeners[type]) listeners[type].push(cb);
      if (type === "init" && state.initialized) cb({ muted: state.muted, saved: state.saved, ads: state.ads, quality: state.quality });
    },
    isMuted: function () { return state.muted; },
    getQuality: function () { return state.quality; },
    getSaved: function () { return state.saved; },
    /** Persist small JSON progress (<= 32KB) via host storage. */
    save: function (data) { post("save", { data: data }); },
    /** Live score update (not submitted to leaderboards). */
    score: function (score) { post("score", { score: clampNum(score) }); },
    /**
     * Final result. details: { durationMs, stats?: object, replay?: object }
     * The host attaches the signed session token and submits server-side.
     */
    gameOver: function (score, details) {
      details = details || {};
      post("gameover", {
        score: clampNum(score),
        durationMs: clampNum(details.durationMs),
        stats: details.stats || {},
        replay: details.replay || null
      });
    },
    achievement: function (id) { post("achievement", { id: String(id).slice(0, 64) }); },
    event: function (name, data) { post("event", { name: String(name).slice(0, 64), data: data || {} }); },

    /* ----------------------------- v2: ads ----------------------------- */

    /** What the host enabled for this game: { interstitial: bool, rewarded: [names] }. */
    ads: function () { return { interstitial: state.ads.interstitial, rewarded: state.ads.rewarded.slice() }; },
    canRequestBreak: function () { return hasHost && state.initialized && state.ads.interstitial && !pending; },
    canRequestReward: function (name) { return hasHost && state.initialized && state.ads.rewarded.indexOf(cleanName(name)) >= 0 && !pending; },
    /**
     * Ask for an interstitial at a GENUINE transition (level/wave complete).
     * opts: { type: "next", name }. Resolves { outcome: "shown"|"skipped"|"unavailable"|"timeout" }.
     * `cb` (optional) is called with the same result — synchronously when ads are unsupported.
     */
    requestBreak: function (opts, cb) {
      opts = opts || {};
      return start("break", "ad_break_request", { breakType: "next", name: cleanName(opts.name, 64) }, cb);
    },
    /**
     * Offer an optional reward. The host shows a clear prompt; the reward is granted only
     * after the ad was fully viewed. opts: { name, label }. Resolves { granted, outcome }.
     */
    requestReward: function (opts, cb) {
      opts = opts || {};
      return start("reward", "ad_reward_request", { name: cleanName(opts.name), label: String(opts.label || "").slice(0, 80) }, cb);
    },
    /** Optional custom ad pause/resume. Without them the game's pause/resume + mute handlers are used. */
    onAdPause: function (cb) { listeners.adpause.push(cb); },
    onAdResume: function (cb) { listeners.adresume.push(cb); }
  };
})();
