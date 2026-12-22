/*
 * BlizzardVerse game shell: canvas sizing, Web Audio synth, overlays,
 * toasts, pause handling, gestures and SDK wiring shared by first-party
 * games. Each game folder carries its own copy so packages stay standalone.
 */
(function () {
  "use strict";

  var C = {
    bg: "#0b0d10",
    surface: "#14171c",
    surface2: "#1b2028",
    line: "#272d36",
    text: "#e8ecf1",
    dim: "#8b95a5",
    ice: "#7fe3f0",
    iceDeep: "#2b6f84",
    warm: "#ffb86b",
    danger: "#ff7a7a"
  };

  var canvas = document.getElementById("game");
  var ctx = canvas.getContext("2d");
  var S = {
    C: C,
    canvas: canvas,
    ctx: ctx,
    W: 1,
    H: 1,
    dpr: 1,
    muted: false,
    paused: false,
    touch: false,
    standalone: window.parent === window,
    overlayVisible: false,
    time: 0
  };

  /* ---------- canvas sizing ---------- */
  var resizeCbs = [];
  S.onResize = function (cb) { resizeCbs.push(cb); cb(S.W, S.H); };
  function resize() {
    S.dpr = Math.min(window.devicePixelRatio || 1, 3);
    S.W = Math.max(1, window.innerWidth);
    S.H = Math.max(1, window.innerHeight);
    canvas.width = Math.round(S.W * S.dpr);
    canvas.height = Math.round(S.H * S.dpr);
    canvas.style.width = S.W + "px";
    canvas.style.height = S.H + "px";
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    for (var i = 0; i < resizeCbs.length; i++) resizeCbs[i](S.W, S.H);
  }
  window.addEventListener("resize", resize);
  resize();

  /* ---------- helpers ---------- */
  S.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  S.lerp = function (a, b, t) { return a + (b - a) * t; };
  S.easeOut = function (t) { return 1 - Math.pow(1 - t, 3); };
  S.roundRect = function (x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  S.font = function (size, weight) {
    return (weight || 600) + " " + Math.round(size) + "px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  };
  S.mulberry32 = function (a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  };
  S.randomSeed = function () {
    var a = new Uint32Array(1);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(a);
    else a[0] = Math.floor(Math.random() * 4294967296);
    return a[0] >>> 0;
  };

  /* ---------- audio (lazy, after first gesture) ---------- */
  var actx = null, master = null, noiseBuf = null;
  var VOL = 0.45;
  function unlockAudio() {
    if (!actx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        actx = new AC();
        master = actx.createGain();
        master.gain.value = S.muted ? 0 : VOL;
        master.connect(actx.destination);
      } catch (e) { actx = null; return; }
    }
    if (actx.state === "suspended" && actx.resume) actx.resume().catch(function () {});
  }
  ["pointerdown", "keydown", "touchend"].forEach(function (t) {
    window.addEventListener(t, unlockAudio, { capture: true, passive: true });
  });
  S.tone = function (freq, dur, o) {
    o = o || {};
    if (!actx || S.muted || actx.state !== "running") return;
    var t0 = actx.currentTime + (o.delay || 0);
    var osc = actx.createOscillator();
    var g = actx.createGain();
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(freq, t0);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq * o.slide), t0 + dur);
    var v = o.vol == null ? 0.18 : o.vol;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(v, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(master);
    osc.start(t0); osc.stop(t0 + dur + 0.03);
  };
  S.noise = function (dur, o) {
    o = o || {};
    if (!actx || S.muted || actx.state !== "running") return;
    if (!noiseBuf) {
      noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    var t0 = actx.currentTime + (o.delay || 0);
    var src = actx.createBufferSource();
    src.buffer = noiseBuf;
    var f = actx.createBiquadFilter();
    f.type = o.filter || "bandpass";
    f.frequency.setValueAtTime(o.freq || 1200, t0);
    if (o.sweep) f.frequency.exponentialRampToValueAtTime(o.sweep, t0 + dur);
    f.Q.value = o.q || 0.8;
    var g = actx.createGain();
    var v = o.vol == null ? 0.2 : o.vol;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(v, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t0); src.stop(t0 + dur + 0.03);
  };

  /* ---------- DOM chrome: overlay, toasts, icon buttons ---------- */
  var overlay = document.createElement("div");
  overlay.className = "bv-overlay";
  overlay.innerHTML =
    '<div class="bv-card" role="dialog" aria-modal="false">' +
    '<div class="bv-kicker"></div><h1 class="bv-title"></h1><div class="bv-badge" hidden></div>' +
    '<p class="bv-text"></p><div class="bv-stats"></div>' +
    '<button type="button" class="bv-btn"></button><p class="bv-hint"></p></div>';
  document.body.appendChild(overlay);
  var ovBtn = overlay.querySelector(".bv-btn");
  var ovAction = null;
  ovBtn.addEventListener("click", function () { runOverlayAction(); });
  function runOverlayAction() {
    var a = ovAction;
    if (a) a();
    canvas.focus();
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch];
    });
  }
  S.showOverlay = function (o) {
    overlay.querySelector(".bv-kicker").textContent = o.kicker || "";
    overlay.querySelector(".bv-title").textContent = o.title || "";
    var badge = overlay.querySelector(".bv-badge");
    badge.hidden = !o.badge;
    badge.textContent = o.badge || "";
    var text = overlay.querySelector(".bv-text");
    text.textContent = o.text || "";
    text.hidden = !o.text;
    var stats = overlay.querySelector(".bv-stats");
    stats.innerHTML = (o.stats || []).map(function (s) {
      return '<div class="bv-stat"><b>' + esc(s[1]) + "</b><span>" + esc(s[0]) + "</span></div>";
    }).join("");
    stats.hidden = !(o.stats && o.stats.length);
    ovBtn.textContent = o.button || "Play";
    overlay.querySelector(".bv-hint").textContent = o.hint || "";
    ovAction = o.onButton || null;
    overlay.classList.add("show");
    overlay.classList.toggle("compact", !!o.compact);
    S.overlayVisible = true;
  };
  S.hideOverlay = function () {
    overlay.classList.remove("show");
    S.overlayVisible = false;
    ovAction = null;
  };

  var toasts = document.createElement("div");
  toasts.className = "bv-toasts";
  toasts.setAttribute("aria-live", "polite");
  document.body.appendChild(toasts);
  S.toast = function (text) {
    var t = document.createElement("div");
    t.className = "bv-toast";
    t.textContent = text;
    toasts.appendChild(t);
    setTimeout(function () { t.remove(); }, 3300);
  };

  var icons = document.createElement("div");
  icons.className = "bv-icons";
  document.body.appendChild(icons);
  var SVG_ON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>';
  var SVG_OFF = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>';
  var SVG_PAUSE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/></svg>';
  S.iconButton = function (svg, label, onClick) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "bv-icon";
    b.innerHTML = svg;
    b.setAttribute("aria-label", label);
    b.title = label;
    b.addEventListener("click", function (e) { e.stopPropagation(); onClick(); canvas.focus(); });
    b.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    icons.appendChild(b);
    return b;
  };
  var muteBtn = S.iconButton(SVG_ON, "Mute sound (M)", function () { S.setMuted(!S.muted); });
  S.setMuted = function (m) {
    S.muted = !!m;
    if (master) master.gain.value = S.muted ? 0 : VOL;
    muteBtn.innerHTML = S.muted ? SVG_OFF : SVG_ON;
    muteBtn.setAttribute("aria-label", S.muted ? "Unmute sound (M)" : "Mute sound (M)");
  };
  S.addPauseButton = function () {
    return S.iconButton(SVG_PAUSE, "Pause (P)", function () { if (S.paused) S.resume(); else S.pause(); });
  };

  /* ---------- pause ---------- */
  S.onPauseChange = null;
  S.pause = function () {
    if (S.paused) return;
    S.paused = true;
    if (S.onPauseChange) S.onPauseChange(true);
  };
  S.resume = function () {
    if (!S.paused || document.hidden) return;
    S.paused = false;
    if (S.onPauseChange) S.onPauseChange(false);
  };
  S.autoResume = false; // turn-based games resume by themselves when visible again
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) S.pause();
    else if (S.autoResume) S.resume();
  });

  /* ---------- keyboard: overlay + mute shortcuts ---------- */
  // Game code listens on window (inside this frame only); this capture
  // listener runs first so overlays swallow Enter/Space.
  window.addEventListener("keydown", function (e) {
    var onButton = e.target && e.target.tagName === "BUTTON";
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " ", "Tab"].indexOf(e.key) >= 0 && !onButton) {
      e.preventDefault();
    }
    if ((e.key === "m" || e.key === "M") && !e.repeat) { S.setMuted(!S.muted); e.stopPropagation(); return; }
    if (S.overlayVisible && (e.key === "Enter" || e.key === " ")) {
      e.stopPropagation();
      if (onButton) return; // native click handles it
      e.preventDefault();
      if (!e.repeat) runOverlayAction();
    }
  }, true);

  /* ---------- gestures ---------- */
  if (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) S.touch = true;
  var touchCbs = [];
  S.onTouchMode = function (cb) { touchCbs.push(cb); if (S.touch) cb(); };
  function markTouch() {
    if (S.touch) return;
    S.touch = true;
    for (var i = 0; i < touchCbs.length; i++) touchCbs[i]();
  }
  window.addEventListener("pointerdown", function (e) { if (e.pointerType === "touch") markTouch(); }, true);
  /* h: { down(e), move(e), up(e), swipe(dir, e), tap(x, y, e), threshold } */
  S.gestures = function (el, h) {
    var g = null;
    var th = h.threshold || 24;
    el.addEventListener("pointerdown", function (e) {
      canvas.focus();
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, swiped: false };
      if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } }
      if (h.down) h.down(e);
    });
    el.addEventListener("pointermove", function (e) {
      if (h.move) h.move(e);
      if (!g || g.id !== e.pointerId || g.swiped) return;
      var dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (Math.abs(dx) > th || Math.abs(dy) > th) {
        g.swiped = true;
        if (h.swipe) h.swipe(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "R" : "L") : (dy > 0 ? "D" : "U"), e);
      }
    });
    function end(e) {
      if (h.up) h.up(e);
      if (!g || g.id !== e.pointerId) return;
      if (!g.swiped && e.type === "pointerup" && h.tap) h.tap(e.clientX, e.clientY, e);
      g = null;
    }
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };

  /* ---------- main loop ---------- */
  S.loop = function (update, render) {
    var last = performance.now();
    function frame(t) {
      // Schedule first: an exception in update/render must not stop the loop for good.
      requestAnimationFrame(frame);
      var dt = Math.min(0.05, Math.max(0, (t - last) / 1000));
      last = t;
      S.time += dt;
      if (!S.paused) update(dt);
      render(dt);
    }
    requestAnimationFrame(frame);
  };

  /* ---------- achievements + persistence ---------- */
  var achDefs = {};
  S.unlocked = {};
  S.defineAchievements = function (list) {
    list.forEach(function (a) { achDefs[a.id] = a.name; });
  };
  S.unlock = function (id) {
    if (S.unlocked[id]) return false;
    S.unlocked[id] = true;
    if (window.BV) BV.achievement(id);
    S.toast("Achievement unlocked: " + (achDefs[id] || id));
    S.tone(880, 0.12, { type: "triangle", vol: 0.12 });
    S.tone(1320, 0.2, { type: "triangle", vol: 0.1, delay: 0.09 });
    return true;
  };
  S.persist = function (key, data) {
    if (window.BV) BV.save(data);
    if (S.standalone) {
      try { window.localStorage.setItem("bv:" + key, JSON.stringify(data)); } catch (e) { /* ignore */ }
    }
  };
  function loadLocal(key) {
    if (!S.standalone) return null;
    try { return JSON.parse(window.localStorage.getItem("bv:" + key) || "null"); } catch (e) { return null; }
  }

  /* o: { key, onInit(saved), onRestart() } */
  S.connect = function (o) {
    function applySaved(saved) {
      if (saved && typeof saved === "object") {
        if (saved.unlocked && typeof saved.unlocked === "object") {
          Object.keys(saved.unlocked).forEach(function (k) { if (saved.unlocked[k]) S.unlocked[k] = true; });
        }
        if (o.onInit) o.onInit(saved);
      }
    }
    var BVx = window.BV;
    // Graphics quality from the host ("low" | "medium" | "high"); games read S.quality each frame.
    function setQuality(q) { if (q === "low" || q === "medium" || q === "high") { S.quality = q; if (o.onQuality) o.onQuality(q); } }
    S.quality = (BVx && BVx.getQuality && BVx.getQuality()) || "high";
    if (BVx) {
      BVx.on("quality", function (p) { setQuality(p && p.quality); });
      BVx.on("init", function (p) { setQuality(p.quality); S.setMuted(!!p.muted); applySaved(p.saved); });
      BVx.on("mute", function (p) { S.setMuted(!!p.muted); });
      BVx.on("restart", function () { S.paused = false; o.onRestart(); });
      BVx.on("pause", function () { S.pause(); });
      BVx.on("resume", function () { S.resume(); });
    }
    if (S.standalone) applySaved(loadLocal(o.key));
    if (BVx) BVx.ready({ restart: true, mute: true, save: true });
    // Focus the canvas on load. Inside the platform iframe, browsers forbid
    // programmatic focus before a user gesture, so there we wait until the
    // frame itself receives focus (click or host frame.focus()).
    if (S.standalone || document.hasFocus()) canvas.focus();
    window.addEventListener("focus", function () {
      if (!document.activeElement || document.activeElement === document.body) canvas.focus();
    });
  };

  window.Shell = S;
})();
