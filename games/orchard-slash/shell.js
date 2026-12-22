/*
 * BlizzardVerse game shell (shared by this game's files; self-contained).
 * Canvas sizing (devicePixelRatio aware), rAF loop with delta time,
 * BV SDK wiring (ready/init/mute/pause/resume/restart), lazy Web Audio,
 * DOM overlay screens (menu / paused / game over), toasts and achievements.
 */
(function () {
  "use strict";

  if (!window.BV) {
    // bv-sdk.js missing (should not happen): keep the game playable.
    var noop = function () {};
    window.BV = { ready: noop, on: noop, score: noop, gameOver: noop, save: noop, achievement: noop, event: noop, isMuted: function () { return false; }, getSaved: function () { return null; }, getQuality: function () { return "high"; } };
  }

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }

  // Focusing inside a cross-origin iframe without user activation logs a
  // permissions-policy violation, so only move focus when it is allowed.
  function canFocus() {
    if (window.parent === window) return true;
    if (document.hasFocus()) return true;
    var ua = navigator.userActivation;
    return !!(ua && ua.isActive);
  }
  function safeFocus(el) { if (el && canFocus()) { try { el.focus({ preventScroll: true }); } catch (e) {} } }

  window.createShell = function (opt) {
    var S = {
      state: "menu", // menu | playing | paused | over
      muted: false,
      saved: {},
      W: 0, H: 0, dpr: 1,
      playMs: 0,
      time: 0,
      score: 0,
      lastPosted: -1
    };
    var canvas = document.getElementById("game");
    var ctx = canvas.getContext("2d");
    S.canvas = canvas;
    S.ctx = ctx;

    // ---------- layout ----------
    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 3);
      var w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
      S.W = w; S.H = h; S.dpr = dpr;
      if (opt.onResize) opt.onResize(w, h);
    }
    window.addEventListener("resize", resize);

    // ---------- audio ----------
    var ac = null, master = null;
    function audio() {
      if (!ac) {
        try {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          ac = new AC();
          master = ac.createGain();
          master.gain.value = S.muted ? 0 : 0.45;
          master.connect(ac.destination);
        } catch (e) { ac = null; return null; }
      }
      if (ac.state === "suspended") { try { ac.resume(); } catch (e) {} }
      return ac;
    }
    ["pointerdown", "keydown", "touchstart"].forEach(function (ev) {
      window.addEventListener(ev, function () { audio(); }, { passive: true, capture: true });
    });
    S.tone = function (freq, dur, o) {
      o = o || {};
      if (S.muted || !ac || ac.state !== "running") return;
      var t = ac.currentTime + (o.delay || 0);
      var osc = ac.createOscillator(), g = ac.createGain();
      osc.type = o.type || "sine";
      osc.frequency.setValueAtTime(freq, t);
      if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.slide), t + dur);
      var v = o.vol === undefined ? 0.2 : o.vol;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(v, t + Math.min(0.012, dur / 4));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); g.connect(master);
      osc.start(t); osc.stop(t + dur + 0.02);
    };
    var noiseBuf = null;
    S.noise = function (dur, o) {
      o = o || {};
      if (S.muted || !ac || ac.state !== "running") return;
      if (!noiseBuf) {
        noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
        var d = noiseBuf.getChannelData(0);
        for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      var t = ac.currentTime + (o.delay || 0);
      var src = ac.createBufferSource(); src.buffer = noiseBuf;
      var f = ac.createBiquadFilter(); f.type = o.filter || "lowpass";
      f.frequency.setValueAtTime(o.freq || 1200, t);
      if (o.sweep) f.frequency.exponentialRampToValueAtTime(o.sweep, t + dur);
      var g = ac.createGain();
      var v = o.vol === undefined ? 0.2 : o.vol;
      g.gain.setValueAtTime(v, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
    };
    S.setMuted = function (m) {
      S.muted = !!m;
      if (master) master.gain.value = S.muted ? 0 : 0.45;
      muteBtn.setAttribute("aria-pressed", S.muted ? "true" : "false");
      muteBtn.innerHTML = S.muted ? ICON_MUTED : ICON_SOUND;
      muteBtn.title = S.muted ? "Unmute" : "Mute";
    };

    // ---------- DOM: HUD buttons, overlay, toast ----------
    var ICON_SOUND = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>';
    var ICON_MUTED = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    var ICON_PAUSE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/></svg>';
    var hud = el("div", "bv-hud");
    var pauseBtn = el("button", "bv-icon", ICON_PAUSE);
    pauseBtn.title = "Pause"; pauseBtn.setAttribute("aria-label", "Pause");
    var muteBtn = el("button", "bv-icon", ICON_SOUND);
    muteBtn.setAttribute("aria-label", "Toggle sound");
    hud.appendChild(pauseBtn); hud.appendChild(muteBtn);
    document.body.appendChild(hud);
    pauseBtn.addEventListener("click", function () { if (S.state === "playing") S.pause(); safeFocus(canvas); });
    muteBtn.addEventListener("click", function () { S.setMuted(!S.muted); safeFocus(canvas); });
    [pauseBtn, muteBtn].forEach(function (b) { b.addEventListener("pointerdown", function (e) { e.stopPropagation(); }); });

    var ov = el("div", "bv-overlay");
    var card = el("div", "bv-card");
    ov.appendChild(card);
    document.body.appendChild(ov);
    var toast = el("div", "bv-toast");
    document.body.appendChild(toast);
    var toastTimer = 0;
    S.toast = function (msg) {
      toast.textContent = msg;
      toast.classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toast.classList.remove("show"); }, 2200);
    };

    /** cfg: {kicker, title, body (html), buttons:[{label, primary, id, onClick}], className} */
    S.showOverlay = function (cfg) {
      card.innerHTML = "";
      card.className = "bv-card " + (cfg.className || "");
      if (cfg.kicker) card.appendChild(el("div", "bv-kicker", cfg.kicker));
      if (cfg.title) card.appendChild(el("h1", "bv-title", cfg.title));
      if (cfg.body) card.appendChild(el("div", "bv-body", cfg.body));
      var row = el("div", "bv-btns");
      var first = null;
      (cfg.buttons || []).forEach(function (b) {
        var btn = el("button", "bv-btn" + (b.primary ? " primary" : ""), b.label);
        if (b.id) btn.id = b.id;
        btn.addEventListener("click", function (e) { e.stopPropagation(); S.unlockAudio(); b.onClick(); });
        row.appendChild(btn);
        if (b.primary && !first) first = btn;
      });
      card.appendChild(row);
      if (cfg.foot) card.appendChild(el("div", "bv-foot", cfg.foot));
      ov.classList.add("show");
      ov.scrollTop = 0;
      setTimeout(function () { safeFocus(first || row.firstChild || canvas); }, 0);
    };
    S.hideOverlay = function () {
      ov.classList.remove("show");
      safeFocus(canvas);
    };
    S.overlayVisible = function () { return ov.classList.contains("show"); };
    S.unlockAudio = audio;

    // ---------- persistence ----------
    var hasHost = window.parent && window.parent !== window;
    function loadLocal() {
      if (hasHost) return null;
      try { return JSON.parse(window.localStorage.getItem("bv:" + opt.slug) || "null"); } catch (e) { return null; }
    }
    S.persist = function () {
      try { BV.save(S.saved); } catch (e) {}
      if (!hasHost) { try { window.localStorage.setItem("bv:" + opt.slug, JSON.stringify(S.saved)); } catch (e) {} }
    };
    function applySaved(s) {
      if (s && typeof s === "object" && !Array.isArray(s)) S.saved = s;
      if (!S.saved.ach || typeof S.saved.ach !== "object") S.saved.ach = {};
    }
    applySaved(loadLocal());

    // ---------- achievements ----------
    var sentAch = {};
    S.achieve = function (id, name) {
      if (sentAch[id]) return;
      sentAch[id] = true;
      try { BV.achievement(id); } catch (e) {}
      if (!S.saved.ach[id]) {
        S.saved.ach[id] = Date.now();
        S.persist();
        S.toast("Achievement unlocked: " + (name || id));
      }
    };

    // ---------- score ----------
    var scoreTimer = 0;
    S.setScore = function (n) {
      n = Math.max(0, Math.floor(n));
      S.score = n;
      if (scoreTimer) return;
      scoreTimer = setTimeout(function () {
        scoreTimer = 0;
        if (S.score !== S.lastPosted) { S.lastPosted = S.score; try { BV.score(S.score); } catch (e) {} }
      }, 120);
    };

    // ---------- run lifecycle ----------
    S.begin = function () {
      S.playMs = 0;
      S.score = 0;
      S.lastPosted = -1;
      S.state = "playing";
      S.hideOverlay();
      pauseBtn.style.visibility = "visible";
      try { BV.score(0); } catch (e) {}
    };
    S.restart = function () {
      if (opt.onRestart) opt.onRestart();
    };
    S.pause = function () {
      if (S.state !== "playing") return;
      S.state = "paused";
      pauseBtn.style.visibility = "hidden";
      if (opt.onPause) opt.onPause();
      S.showOverlay({
        kicker: opt.title, title: "Paused",
        body: "<p>Take a breath. Your run is waiting.</p>",
        buttons: [
          { label: "Resume", primary: true, id: "bv-resume", onClick: function () { S.resume(); } },
          { label: "Restart", id: "bv-restart-paused", onClick: function () { S.restart(); } }
        ]
      });
    };
    S.resume = function () {
      if (S.state !== "paused") return;
      S.state = "playing";
      pauseBtn.style.visibility = "visible";
      S.hideOverlay();
      last = performance.now();
    };
    /**
     * End the run. o: {title, kicker, stats (object for BV), lines: [[label, value]], best (number|string),
     *                  buttons, delay}
     */
    S.gameOver = function (score, o) {
      if (S.state === "over") return;
      o = o || {};
      S.state = "over";
      pauseBtn.style.visibility = "hidden";
      score = Math.max(0, Math.floor(score));
      S.score = score;
      clearTimeout(scoreTimer); scoreTimer = 0;
      try { BV.score(score); } catch (e) {}
      try { BV.gameOver(score, { durationMs: Math.round(S.playMs), stats: o.stats || {} }); } catch (e) {}
      var newBest = false;
      if (!o.customBest) {
        var prev = typeof S.saved.best === "number" ? S.saved.best : 0;
        if (score > prev) { S.saved.best = score; newBest = score > 0; }
      }
      S.saved.plays = (S.saved.plays || 0) + 1;
      S.persist();
      var bestVal = o.best !== undefined ? o.best : (S.saved.best || 0);
      var lines = (o.lines || []).map(function (l) {
        return '<div class="bv-stat"><span>' + l[0] + "</span><b>" + l[1] + "</b></div>";
      }).join("");
      var body =
        '<div class="bv-score"><span>Score</span><strong id="bv-final-score">' + score.toLocaleString("en-US") + "</strong></div>" +
        '<div class="bv-best">' + (newBest || o.newBest ? '<em>New best!</em> ' : "Best ") + '<b id="bv-best">' + (typeof bestVal === "number" ? bestVal.toLocaleString("en-US") : bestVal) + "</b></div>" +
        (lines ? '<div class="bv-stats">' + lines + "</div>" : "");
      var show = function () {
        if (S.state !== "over") return;
        S.showOverlay({
          kicker: o.kicker || opt.title,
          title: o.title || "Game over",
          body: body,
          className: "over",
          buttons: o.buttons || [{ label: "Play again", primary: true, id: "bv-restart", onClick: function () { S.restart(); } }]
        });
      };
      if (o.delay) setTimeout(show, o.delay); else show();
    };

    // ---------- loop ----------
    var last = performance.now();
    function frame(now) {
      // Schedule first: an exception in update/render must not stop the loop for good.
      requestAnimationFrame(frame);
      var raw = (now - last) / 1000;
      last = now;
      if (raw < 0) raw = 0;
      var dt = Math.min(0.05, raw);
      S.time += dt;
      if (S.state === "playing") {
        S.playMs += Math.min(raw, 1) * 1000;
        if (opt.update) opt.update(dt);
      } else if (opt.idle) {
        opt.idle(dt);
      }
      ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
      if (opt.render) {
        // A throw mid-render can leave save()/clip state on the stack; reset it every frame.
        ctx.save();
        try { opt.render(ctx, S.W, S.H, dt); } finally { ctx.restore(); }
      }
    }

    // ---------- platform events ----------
    document.addEventListener("visibilitychange", function () { if (document.hidden) S.pause(); });
    window.addEventListener("blur", function () { /* keep running; visibility handles tab switches */ });
    // Graphics quality from the host ("low" | "medium" | "high"); games read S.quality each frame.
    S.quality = (BV.getQuality && BV.getQuality()) || "high";
    function setQuality(q) {
      if (q !== "low" && q !== "medium" && q !== "high") return;
      S.quality = q;
      if (opt.onQuality) opt.onQuality(q);
    }
    BV.on("quality", function (p) { setQuality(p && p.quality); });
    BV.on("init", function (p) {
      setQuality(p && p.quality);
      if (p && p.saved) applySaved(p.saved);
      S.setMuted(!!(p && p.muted));
      if (opt.onInit) opt.onInit();
    });
    BV.on("mute", function (p) { S.setMuted(!!(p && p.muted)); });
    BV.on("pause", function () { S.pause(); });
    BV.on("resume", function () { S.resume(); });
    BV.on("restart", function () { S.restart(); });

    window.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && opt.onEscape && S.state === "playing" && opt.onEscape()) return;
      if ((e.key === "Escape" || e.key === "p" || e.key === "P") && !opt.noPauseKey) {
        if (S.state === "playing") { S.pause(); e.preventDefault(); }
        else if (S.state === "paused" && e.key !== "Escape") { S.resume(); e.preventDefault(); }
      }
      if (e.key === "m" || e.key === "M") S.setMuted(!S.muted);
    });
    canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });

    S.start = function () {
      resize();
      pauseBtn.style.visibility = "hidden";
      S.setMuted(false);
      requestAnimationFrame(function (t) { last = t; requestAnimationFrame(frame); });
      safeFocus(canvas);
      try { BV.ready({ restart: true, mute: true, save: true }); } catch (e) {}
    };
    S.resize = resize;
    S.focus = function () { safeFocus(canvas); };
    return S;
  };

  // Small seeded RNG (mulberry32) shared helper.
  window.makeRng = function (seed) {
    var a = (seed >>> 0) || 1;
    var f = function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.int = function (n) { return Math.floor(f() * n); };
    f.range = function (a2, b2) { return a2 + f() * (b2 - a2); };
    f.pick = function (arr) { return arr[Math.floor(f() * arr.length)]; };
    return f;
  };
})();
