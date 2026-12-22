/* Glacier Dash — original endless ice runner for BlizzardVerse. */
(function () {
  "use strict";
  var S = window.Shell, C = S.C, ctx = S.ctx;
  var KEY = "glacier-dash";
  var LH = 540, GROUND = 432;           // logical units; ground line height
  var GRAV = 2900, JUMP_V = 1010, FASTFALL = 1500;
  var BASE_SPEED = 380, MAX_SPEED = 980, RAMP = 11;
  var STAND = { w: 30, h: 52 }, SLIDE = { w: 46, h: 24 };

  var ACH = [
    { id: "dash-100", name: "First Tracks", m: 100 },
    { id: "dash-500", name: "Glacier Runner", m: 500 },
    { id: "dash-1500", name: "Ice Legend", m: 1500 },
    { id: "shards-20", name: "Shard Collector", shards: 20 }
  ];
  S.defineAchievements(ACH);

  var scale = 1, LW = 960, PX = 150, offY = 0;
  S.onResize(function (W, H) {
    scale = Math.min(H / LH, W / 720);
    LW = W / scale;
    offY = H / scale - LH;                // extra sky on tall screens
    PX = S.clamp(LW * 0.2, 90, 210);
  });

  var phase = [Math.random() * 9, Math.random() * 9, Math.random() * 9, Math.random() * 9, Math.random() * 9, Math.random() * 9];
  var stars = [];
  for (var si = 0; si < 70; si++) stars.push({ x: Math.random(), y: Math.random() * 0.55, r: Math.random() * 1.2 + 0.3, tw: Math.random() * 6 });
  var flakes = [];
  for (var fi = 0; fi < 60; fi++) flakes.push({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.8, s: 20 + Math.random() * 40, d: 0.3 + Math.random() * 0.7 });

  var mode = "start";            // start | run | dead | over
  var run, P, obstacles, shards, particles, best = 0, scroll = 0;
  var pending = null;            // pointer gesture awaiting decision
  var lastScoreSent = -1, scoreSendT = 0;
  var shake = 0;

  function resetRun() {
    run = { dist: 0, speed: BASE_SPEED, time: 0, shards: 0, gap: 520, deadT: 0, score: 0, startBest: best, submitted: false };
    P = { y: 0, vy: 0, ground: true, slideHeld: false, slideT: 0, coyote: 0, buffer: 0, jumpHeld: false, phase: 0, rot: 0, sliding: false, landT: 0 };
    obstacles = []; shards = []; particles = [];
    lastScoreSent = -1;
  }
  resetRun();

  function startRun() {
    resetRun();
    mode = "run";
    S.paused = false;
    S.hideOverlay();
    if (window.BV) BV.score(0);
    S.tone(523, 0.08, { type: "triangle", vol: 0.08 });
    S.tone(784, 0.12, { type: "triangle", vol: 0.08, delay: 0.07 });
  }

  function meters() { return Math.floor(run.dist / 50); }
  function score() { return meters() + run.shards * 10; }

  /* ---------- spawning ---------- */
  function rand(a, b) { return a + Math.random() * (b - a); }
  function spawnObstacle() {
    var m = meters();
    var pool = ["spike", "spike", "block"];
    if (m > 80) pool.push("wisp", "spike");
    if (m > 160) pool.push("double");
    if (m > 220) pool.push("overhang", "wisp");
    if (m > 600) pool.push("overhang", "double");
    var type = pool[Math.floor(Math.random() * pool.length)];
    var x = LW + 80, o;
    if (type === "spike") { var h = rand(36, 60); o = { type: type, x: x, w: rand(26, 40), lo: 0, hi: h }; }
    else if (type === "double") o = { type: type, x: x, w: rand(80, 96), lo: 0, hi: rand(34, 46) };
    else if (type === "block") o = { type: type, x: x, w: rand(54, 82), lo: 0, hi: rand(38, 50) };
    else if (type === "wisp") { var lo = rand(36, 42); o = { type: type, x: x, w: 34, lo: lo, hi: lo + 34 }; }
    else o = { type: "overhang", x: x, w: rand(80, 140), lo: 34, hi: 2000 };
    o.seed = Math.random() * 100;
    obstacles.push(o);
    // shard arc in the gap after (sometimes)
    if (Math.random() < 0.45) {
      var n = 3 + Math.floor(Math.random() * 3), arcH = type === "overhang" ? 12 : rand(60, 140);
      for (var i = 0; i < n; i++) {
        var t = n === 1 ? 0.5 : i / (n - 1);
        shards.push({ x: x + o.w / 2 - 70 + t * 140, h: (type === "overhang" ? 14 : o.hi + 26) + Math.sin(t * Math.PI) * arcH * (type === "overhang" ? 0 : 0.6), taken: false, spin: Math.random() * 6 });
      }
    }
    var reaction = S.clamp(1.25 - m / 2000, 0.72, 1.25);
    run.gap = run.speed * rand(reaction * 0.85, reaction * 1.45) + o.w + 140;
  }

  /* ---------- input ---------- */
  function pressJump() { if (mode !== "run") return; P.buffer = 0.13; P.jumpHeld = true; }
  function releaseJump() { P.jumpHeld = false; if (P.vy > 0 && !P.ground) P.vy *= 0.5; }
  function slideOnce() { if (mode !== "run") return; P.slideT = 0.62; if (!P.ground) P.vy = Math.min(P.vy, -FASTFALL); }

  window.addEventListener("keydown", function (e) {
    if (S.overlayVisible) return;
    var k = e.key;
    if (k === "p" || k === "P" || k === "Escape") { if (mode === "run") { if (S.paused) S.resume(); else S.pause(); } return; }
    if (S.paused) return;
    if ((k === " " || k === "ArrowUp" || k === "w" || k === "W") && !e.repeat) { e.preventDefault(); pressJump(); }
    if (k === "ArrowDown" || k === "s" || k === "S") {
      e.preventDefault();
      if (!P.slideHeld && !P.ground) P.vy = Math.min(P.vy, -FASTFALL);
      P.slideHeld = true;
    }
  });
  window.addEventListener("keyup", function (e) {
    var k = e.key;
    if (k === " " || k === "ArrowUp" || k === "w" || k === "W") releaseJump();
    if (k === "ArrowDown" || k === "s" || k === "S") P.slideHeld = false;
  });
  S.gestures(S.canvas, {
    threshold: 20,
    down: function () { if (mode === "run" && !S.paused && !S.overlayVisible) pending = { t: 0, fired: false }; },
    swipe: function (dir) {
      if (!pending) return;
      if (!pending.fired) {
        if (dir === "D") slideOnce();
        else { pressJump(); }
      } else if (dir === "D") { releaseJump(); slideOnce(); }
      pending.fired = true;
    },
    up: function () {
      if (pending && !pending.fired) pressJump();
      pending = null;
      releaseJump();
    }
  });

  /* ---------- update ---------- */
  function playerBox() {
    var d = P.sliding ? SLIDE : STAND;
    return { x0: PX - d.w / 2 + 3, x1: PX + d.w / 2 - 3, lo: P.y + 2, hi: P.y + d.h - 3 };
  }

  function crash() {
    mode = "dead";
    run.deadT = 0;
    P.vy = 620; P.ground = false;
    shake = 0.35;
    for (var i = 0; i < 26; i++) {
      var a = Math.random() * Math.PI * 2, sp = rand(120, 420);
      particles.push({ x: PX, h: P.y + 26, vx: Math.cos(a) * sp, vh: Math.sin(a) * sp + 200, life: 0, max: rand(0.5, 1), col: Math.random() < 0.6 ? C.ice : "#e8ecf1", s: rand(2, 5), g: true });
    }
    S.noise(0.45, { freq: 3200, sweep: 300, q: 0.7, vol: 0.22 });
    S.tone(180, 0.35, { type: "sawtooth", vol: 0.06, slide: 0.4 });
    run.crashSpeed = run.speed;
    var sc = score();
    if (window.BV) BV.score(sc);
    // "Continue once": offered after the crash animation, only when the host enabled the
    // rewarded placement for this game. Until then the result is not submitted.
    run.offer = !run.continued && !!(window.BV && typeof BV.requestReward === "function" && BV.canRequestReward("continue"));
    if (!run.offer) submitRun();
  }

  function submitRun() {
    if (run.submitted) return;
    run.submitted = true;
    var sc = score();
    if (sc > best) best = sc;
    if (window.BV) {
      var stats = { distance: meters(), shards: run.shards, topSpeed: Math.round(Math.max(run.speed, run.crashSpeed || 0)) };
      if (run.continued) stats.continued = 1; // rewarded continue used: leaderboard integrity marker
      BV.gameOver(sc, { durationMs: Math.round(run.time * 1000), stats: stats });
    }
    S.persist(KEY, { v: 1, best: best, unlocked: S.unlocked });
  }

  function offerContinue() {
    var r0 = run;
    mode = "offer";
    BV.requestReward({ name: "continue", label: "Continue this run" }, function (r) {
      if (run !== r0 || mode !== "offer") return;
      if (r && r.granted) revive();
      else { submitRun(); showGameOver(); }
    });
  }

  /** Reward granted: back on the ridge where you fell, with a clear stretch ahead. */
  function revive() {
    run.continued = true;
    run.offer = false;
    obstacles = []; shards = [];
    run.speed = Math.max(BASE_SPEED, (run.crashSpeed || BASE_SPEED) * 0.85);
    run.gap = run.speed * 1.4; // ~1.4 s of clear ice before the next obstacle
    P.y = 0; P.vy = 0; P.ground = true; P.rot = 0; P.slideT = 0; P.sliding = false; P.slideHeld = false; P.jumpHeld = false; P.buffer = 0;
    pending = null;
    mode = "run";
    S.tone(523, 0.08, { type: "triangle", vol: 0.08 });
    S.tone(784, 0.12, { type: "triangle", vol: 0.08, delay: 0.07 });
  }

  function showGameOver() {
    mode = "over";
    var sc = score();
    S.showOverlay({
      kicker: "Wiped out",
      title: sc.toLocaleString("en-US"),
      badge: sc > run.startBest && sc > 0 ? "New best run" : "",
      stats: [["Distance", meters() + " m"], ["Shards", String(run.shards)], ["Best", best.toLocaleString("en-US")]],
      button: "Run again",
      hint: "Enter or Space to run again",
      onButton: startRun
    });
  }

  function update(dt) {
    if (shake > 0) shake = Math.max(0, shake - dt);
    if (mode === "start" || mode === "over") {
      scroll += 120 * dt;
      P.phase += dt * 6;
      updateParticles(dt);
      return;
    }
    if (mode === "dead") {
      run.deadT += dt;
      run.speed = Math.max(0, run.speed - 1400 * dt);
      scroll += run.speed * dt;
      P.vy -= GRAV * dt; P.y += P.vy * dt; P.rot += dt * 9;
      if (P.y < 0) { P.y = 0; P.vy = -P.vy * 0.3; P.rot *= 0.5; }
      for (var d = 0; d < obstacles.length; d++) obstacles[d].x -= run.speed * dt;
      updateParticles(dt);
      if (run.deadT > 0.9) {
        if (run.offer && !run.submitted) offerContinue();
        else showGameOver();
      }
      return;
    }
    if (mode === "offer") { updateParticles(dt); return; }
    run.time += dt;
    run.speed = Math.min(MAX_SPEED, BASE_SPEED + run.time * RAMP);
    var dx = run.speed * dt;
    run.dist += dx;
    scroll += dx;

    // pointer hold => jump after short decision window
    if (pending && !pending.fired) {
      pending.t += dt;
      if (pending.t > 0.085) { pending.fired = true; pressJump(); }
    }

    // player physics
    if (P.buffer > 0) P.buffer -= dt;
    if (P.ground) P.coyote = 0.08; else P.coyote -= dt;
    if (P.buffer > 0 && (P.ground || P.coyote > 0)) {
      P.vy = JUMP_V; P.ground = false; P.coyote = 0; P.buffer = 0; P.slideT = 0;
      if (!P.jumpHeld) P.vy *= 0.62;
      S.tone(420, 0.12, { type: "triangle", vol: 0.08, slide: 1.8 });
    }
    if (!P.ground) {
      P.vy -= GRAV * (P.vy < 0 ? 1.15 : 1) * dt;
      P.y += P.vy * dt;
      if (P.y <= 0) {
        P.y = 0; P.vy = 0; P.ground = true; P.landT = 0.12;
        puff(6);
        S.noise(0.08, { freq: 900, q: 0.5, vol: 0.06 });
      }
    }
    if (P.slideT > 0) P.slideT -= dt;
    var wasSliding = P.sliding;
    P.sliding = P.ground && (P.slideHeld || P.slideT > 0);
    if (P.sliding && !wasSliding) S.noise(0.25, { freq: 4000, sweep: 1500, q: 0.4, vol: 0.05 });
    if (P.landT > 0) P.landT -= dt;
    P.phase += dt * (run.speed / 38);
    if (P.sliding && Math.random() < 0.5) puff(1);

    // obstacles
    run.gap -= dx;
    if (run.gap <= 0) spawnObstacle();
    var box = playerBox();
    for (var i = obstacles.length - 1; i >= 0; i--) {
      var o = obstacles[i];
      o.x -= dx;
      if (o.x + o.w < -60) { obstacles.splice(i, 1); continue; }
      if (box.x1 > o.x + 3 && box.x0 < o.x + o.w - 3 && box.hi > o.lo + 2 && box.lo < o.hi - 2) { crash(); return; }
    }
    for (var j = shards.length - 1; j >= 0; j--) {
      var s = shards[j];
      s.x -= dx; s.spin += dt * 4;
      if (s.x < -40) { shards.splice(j, 1); continue; }
      if (!s.taken && Math.abs(s.x - PX) < 22 && s.h + 9 > box.lo && s.h - 9 < box.hi) {
        s.taken = true; run.shards++;
        S.tone(1046 + (run.shards % 5) * 130, 0.09, { type: "sine", vol: 0.08 });
        for (var q = 0; q < 6; q++) particles.push({ x: s.x, h: s.h, vx: rand(-120, 120), vh: rand(-120, 160), life: 0, max: 0.4, col: C.ice, s: 2, g: false });
        shards.splice(j, 1);
      }
    }
    updateParticles(dt);

    var sc = score();
    scoreSendT -= dt;
    if (sc !== lastScoreSent && scoreSendT <= 0) { lastScoreSent = sc; scoreSendT = 0.25; if (window.BV) BV.score(sc); }
    if (sc > best) best = sc;
    var m = meters();
    for (var a = 0; a < ACH.length; a++) {
      if ((ACH[a].m && m >= ACH[a].m) || (ACH[a].shards && run.shards >= ACH[a].shards)) {
        if (S.unlock(ACH[a].id)) S.persist(KEY, { v: 1, best: best, unlocked: S.unlocked });
      }
    }
  }

  function puff(n) {
    for (var i = 0; i < n; i++) particles.push({ x: PX - 10 + rand(-6, 6), h: 2, vx: rand(-220, -60), vh: rand(20, 120), life: 0, max: rand(0.25, 0.5), col: "#dfe9f0", s: rand(1.5, 3.2), g: true });
  }
  function updateParticles(dt) {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life += dt;
      p.x += p.vx * dt; p.h += p.vh * dt;
      if (p.g) p.vh -= 900 * dt;
      if (p.h < 0) { p.h = 0; p.vh *= -0.3; p.vx *= 0.6; }
      if (p.life > p.max) particles.splice(i, 1);
    }
  }

  /* ---------- render ---------- */
  // 0 = low, 1 = medium, 2 = high (S.quality from the host). Gameplay is identical at every level.
  var QL = { low: 0, medium: 1, high: 2 };
  function Q() { var q = QL[S.quality]; return q === undefined ? 2 : q; }
  function mk(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  var DOT = (function () {
    var c = mk(32, 32), x = c.getContext("2d"), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.35, "rgba(255,255,255,0.5)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = gr; x.fillRect(0, 0, 32, 32); return c;
  })();
  var WARM = (function () {
    var c = mk(64, 64), x = c.getContext("2d"), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,236,200,1)"); gr.addColorStop(0.2, "rgba(255,184,107,0.7)"); gr.addColorStop(1, "rgba(255,140,60,0)");
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return c;
  })();
  function rnd32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  function ridge(x, f, p) { return 1 - Math.abs(Math.sin(x * f + p)); }

  // Low quality keeps the original flat silhouettes.
  function drawLayer(factor, base, amp, color, capColor, freqs, ph) {
    var off = scroll * factor;
    ctx.beginPath();
    ctx.moveTo(-10, GROUND + 10);
    var pts = [];
    for (var x = -20; x <= LW + 40; x += 16) {
      var wx = x + off;
      var h = base + amp * (0.55 * ridge(wx, freqs[0], ph[0]) + 0.3 * ridge(wx, freqs[1], ph[1]) + 0.15 * Math.sin(wx * freqs[2] + ph[2]));
      pts.push(x, GROUND - h);
      ctx.lineTo(x, GROUND - h);
    }
    ctx.lineTo(LW + 40, GROUND + 10);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    if (capColor) {
      ctx.strokeStyle = capColor; ctx.lineWidth = 2;
      ctx.beginPath();
      for (var i = 0; i < pts.length; i += 2) { if (i === 0) ctx.moveTo(pts[i], pts[i + 1]); else ctx.lineTo(pts[i], pts[i + 1]); }
      ctx.stroke();
    }
  }

  /* --- pre-rendered, seamlessly tiling mountain ranges --- */
  var PER = 2400; // logical width of one tile; every harmonic below repeats exactly within it
  var RANGES = [
    { factor: 0.08, base: 110, amp: 190, h: [[3, 0.55], [7, 0.3], [17, 0.15]], rock: [44, 58, 74], far: 1, seed: 11 },
    { factor: 0.22, base: 40, amp: 135, h: [[4, 0.5], [9, 0.32], [23, 0.18]], rock: [36, 50, 64], far: 0.55, seed: 23 },
    { factor: 0.5, base: 8, amp: 58, h: [[6, 0.5], [13, 0.3], [31, 0.2]], rock: [30, 42, 54], far: 0.15, seed: 37 }
  ];
  RANGES.forEach(function (R, i) { var r = rnd32(R.seed); R.ph = R.h.map(function () { return r() * 6.283; }); R.i = i; });
  function rangeH(R, x) {
    var v = 0;
    for (var k = 0; k < R.h.length; k++) v += R.h[k][1] * (1 - Math.abs(Math.sin(Math.PI * R.h[k][0] * x / PER + R.ph[k])));
    return R.base + R.amp * v;
  }
  var rangeKey = "", rangeC = [];
  function rangeStrips() {
    // capped at 4096 px wide: older iOS Safari refuses larger canvases (the ranges are hazy, so it never shows)
    var k = Math.min(S.dpr * scale, 4096 / PER), q = Q(), key = k.toFixed(3) + ":" + q;
    if (key === rangeKey) return rangeC;
    rangeKey = key; rangeC = [];
    for (var i = 0; i < RANGES.length; i++) rangeC.push(buildRange(RANGES[i], k, q));
    return rangeC;
  }
  function buildRange(R, k, q) {
    var top = R.base + R.amp + 6, Hh = top + 12;            // logical strip height (ground line at y = top)
    var c = mk(PER * k, Hh * k), x = c.getContext("2d");
    x.scale(k, k);
    var step = 4, xs = [], ys = [];
    for (var px = 0; px <= PER; px += step) { xs.push(px); ys.push(top - rangeH(R, px)); }
    function outline() {
      x.beginPath(); x.moveTo(0, Hh);
      for (var i = 0; i < xs.length; i++) x.lineTo(xs[i], ys[i]);
      x.lineTo(PER, Hh); x.closePath();
    }
    var rc = R.rock, fog = [22, 32, 44];
    function mixc(a, b, t) { return "rgb(" + Math.round(a[0] + (b[0] - a[0]) * t) + "," + Math.round(a[1] + (b[1] - a[1]) * t) + "," + Math.round(a[2] + (b[2] - a[2]) * t) + ")"; }
    outline();
    var body = x.createLinearGradient(0, top - R.base - R.amp, 0, Hh);
    body.addColorStop(0, mixc(rc, fog, R.far * 0.5));
    body.addColorStop(0.7, mixc(rc, [12, 18, 26], 0.45));
    body.addColorStop(1, mixc(fog, [40, 58, 72], 0.5));
    x.fillStyle = body; x.fill();
    x.save(); outline(); x.clip();
    // moonlight from the upper right: slopes facing it are lit, the others fall into shadow
    var lightG = x.createLinearGradient(0, 0, 0, R.amp * 0.8);
    lightG.addColorStop(0, "rgba(190,215,235,1)"); lightG.addColorStop(1, "rgba(190,215,235,0)");
    var darkG = x.createLinearGradient(0, 0, 0, R.amp * 0.8);
    darkG.addColorStop(0, "rgba(0,0,0,1)"); darkG.addColorStop(1, "rgba(0,0,0,0)");
    for (var i = 1; i < xs.length; i++) {
      // slope averaged over ~40 units so neighbouring columns blend instead of banding
      var a0 = Math.max(0, i - 5), a1 = Math.min(xs.length - 1, i + 5);
      var slope = (ys[a1] - ys[a0]) / ((a1 - a0) * step); // > 0: descending to the right (faces the moon)
      var lit = Math.max(-1, Math.min(1, slope * 1.4));
      x.globalAlpha = Math.abs(lit) * (lit > 0 ? 0.2 * (1 - R.far * 0.5) : 0.3 * (1 - R.far * 0.4));
      x.fillStyle = lit > 0 ? lightG : darkG;
      x.translate(0, ys[i]); x.fillRect(xs[i - 1] - 0.5, 0, step + 1, R.amp * 0.8); x.translate(0, -ys[i]);
    }
    x.globalAlpha = 1;
    var r = rnd32(R.seed * 7);
    // snow caps: a ragged snow line below every ridge, thicker on the peaks
    var snow = x.createLinearGradient(0, top - R.base - R.amp, 0, top - R.base * 0.5);
    snow.addColorStop(0, "rgba(236,246,252," + (0.92 - R.far * 0.35) + ")");
    snow.addColorStop(1, "rgba(180,205,222," + (0.55 - R.far * 0.2) + ")");
    x.fillStyle = snow;
    x.beginPath();
    for (var s = 0; s < xs.length; s++) { if (s === 0) x.moveTo(xs[s], ys[s] - 1); else x.lineTo(xs[s], ys[s] - 1); }
    for (var s2 = xs.length - 1; s2 >= 0; s2--) {
      var hgt = rangeH(R, xs[s2]), peak = (hgt - R.base) / R.amp;
      var depth = (peak * peak) * R.amp * 0.42 + Math.sin(xs[s2] * 0.09 + R.seed) * 5 + Math.sin(xs[s2] * 0.31) * 3;
      x.lineTo(xs[s2], ys[s2] + Math.max(2, depth));
    }
    x.closePath(); x.fill();
    if (q > 1) {
      // rock gullies streaking down from the snow, and fine strata
      for (var g = 0; g < 70; g++) {
        var gx = r() * PER, gi = Math.round(gx / step), gy = ys[Math.min(gi, ys.length - 1)];
        var len = 10 + r() * (R.amp * 0.35);
        x.strokeStyle = r() < 0.5 ? "rgba(0,0,0,0.16)" : "rgba(220,235,245,0.10)";
        x.lineWidth = 0.8 + r() * 1.4;
        x.beginPath(); x.moveTo(gx, gy + 3);
        x.quadraticCurveTo(gx + (r() - 0.5) * 12, gy + len * 0.5, gx + (r() - 0.5) * 18, gy + len); x.stroke();
      }
    }
    // haze rising from the valley floor
    var haze = x.createLinearGradient(0, top - R.base - R.amp * 0.4, 0, Hh);
    haze.addColorStop(0, "rgba(30,44,58,0)"); haze.addColorStop(1, "rgba(38,56,72," + (0.55 + R.far * 0.3) + ")");
    x.fillStyle = haze; x.fillRect(0, 0, PER, Hh);
    x.restore();
    // a thin bright rim of moonlit snow on the crest
    x.strokeStyle = "rgba(230,245,255," + (0.35 - R.far * 0.15) + ")"; x.lineWidth = 1.2;
    x.beginPath(); for (var e = 0; e < xs.length; e++) { if (e === 0) x.moveTo(xs[e], ys[e]); else x.lineTo(xs[e], ys[e]); } x.stroke();
    return { c: c, top: top, h: Hh };
  }
  function drawRange(i) {
    var st = rangeStrips()[i], R = RANGES[i];
    var off = (scroll * R.factor) % PER;
    for (var x = -off; x < LW + 20; x += PER) ctx.drawImage(st.c, x, GROUND - st.top, PER + 0.6, st.h);
  }

  /* --- sky, moon, aurora --- */
  var skyC = null, skyKey = "";
  function skyCanvas() {
    var W = S.W, H = S.H, q = Q(), key = W + "x" + H + ":" + S.dpr + ":" + q;
    if (skyC && skyKey === key) return skyC;
    skyKey = key;
    skyC = mk(W * S.dpr, H * S.dpr);
    var x = skyC.getContext("2d");
    x.scale(S.dpr, S.dpr);
    var g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#03050a"); g.addColorStop(0.45, "#0a1220"); g.addColorStop(0.75, "#142235"); g.addColorStop(1, "#1d2d40");
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    if (q > 1) {
      // faint milky way band and dim background stars
      var r = rnd32(5);
      x.save(); x.translate(W * 0.5, H * 0.25); x.rotate(-0.35);
      var band = x.createLinearGradient(0, -H * 0.12, 0, H * 0.12);
      band.addColorStop(0, "rgba(150,170,210,0)"); band.addColorStop(0.5, "rgba(150,170,210,0.07)"); band.addColorStop(1, "rgba(150,170,210,0)");
      x.fillStyle = band; x.fillRect(-W, -H * 0.12, W * 2, H * 0.24);
      for (var i = 0; i < 700; i++) {
        var bx = (r() - 0.5) * W * 2, by = (r() + r() + r() - 1.5) * H * 0.09;
        x.fillStyle = "rgba(220,230,255," + (0.1 + r() * 0.35) + ")"; x.fillRect(bx, by, 0.8, 0.8);
      }
      x.restore();
      for (var j = 0; j < 260; j++) { x.fillStyle = "rgba(210,225,255," + (0.08 + r() * 0.25) + ")"; x.fillRect(r() * W, r() * H * 0.7, 0.7, 0.7); }
    }
    return skyC;
  }
  var moonC = null;
  function moonSprite() {
    if (moonC) return moonC;
    var R = 26, P = 70, d = Math.max(2, S.dpr * 2), c = mk(P * 2 * d, P * 2 * d), x = c.getContext("2d");
    x.scale(d, d); x.translate(P, P);
    var halo = x.createRadialGradient(0, 0, R * 0.8, 0, 0, P);
    halo.addColorStop(0, "rgba(255,236,210,0.22)"); halo.addColorStop(0.4, "rgba(255,226,190,0.06)"); halo.addColorStop(1, "rgba(255,226,190,0)");
    x.fillStyle = halo; x.fillRect(-P, -P, P * 2, P * 2);
    var body = x.createRadialGradient(-R * 0.35, -R * 0.35, R * 0.1, 0, 0, R);
    body.addColorStop(0, "#fff6e6"); body.addColorStop(0.7, "#f0dcc0"); body.addColorStop(1, "#cdb595");
    x.fillStyle = body; x.beginPath(); x.arc(0, 0, R, 0, 6.283); x.fill();
    x.save(); x.beginPath(); x.arc(0, 0, R, 0, 6.283); x.clip();
    var mare = [[-8, -6, 9, 0.12], [7, 4, 7, 0.1], [-3, 10, 6, 0.09], [10, -10, 4, 0.08], [-14, 6, 4, 0.07]];
    mare.forEach(function (m) { x.fillStyle = "rgba(120,100,80," + m[3] + ")"; x.beginPath(); x.arc(m[0], m[1], m[2], 0, 6.283); x.fill(); });
    var cr = rnd32(9);
    for (var i = 0; i < 14; i++) { var cx = (cr() - 0.5) * R * 1.7, cy = (cr() - 0.5) * R * 1.7, rr2 = 0.8 + cr() * 2.4; x.strokeStyle = "rgba(110,90,70,0.18)"; x.lineWidth = 0.7; x.beginPath(); x.arc(cx, cy, rr2, 0, 6.283); x.stroke(); }
    // terminator shadow on the lower left
    var sh = x.createRadialGradient(R * 0.5, R * 0.45, R * 0.4, R * 0.2, R * 0.2, R * 1.6);
    sh.addColorStop(0, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(20,20,40,0.35)");
    x.fillStyle = sh; x.fillRect(-R, -R, R * 2, R * 2);
    x.restore();
    moonC = { c: c, P: P };
    return moonC;
  }

  function drawSky() {
    var W = S.W, H = S.H;
    ctx.drawImage(skyCanvas(), 0, 0, W, H);
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(S.time * 1.5 + s.tw);
      ctx.fillStyle = "#dfe9f0";
      var x = ((s.x * W - scroll * 0.01 * scale) % W + W) % W;
      ctx.fillRect(x, s.y * H, s.r, s.r);
    }
    ctx.globalAlpha = 1;
  }

  function drawAurora() {
    var q = Q();
    if (q === 2) {
      // curtains: thousands of rays are approximated by thin vertical gradient strips along a wavy line
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      for (var b = 0; b < 2; b++) {
        var y0 = -offY + 40 + b * 46, hgt = 110 - b * 30;
        var gr = ctx.createLinearGradient(0, 0, 0, hgt);
        if (b === 0) { gr.addColorStop(0, "rgba(120,90,255,0)"); gr.addColorStop(0.45, "rgba(90,200,255,0.10)"); gr.addColorStop(0.85, "rgba(80,255,190,0.22)"); gr.addColorStop(1, "rgba(80,255,190,0)"); }
        else { gr.addColorStop(0, "rgba(160,90,255,0)"); gr.addColorStop(0.6, "rgba(150,110,255,0.10)"); gr.addColorStop(0.9, "rgba(90,240,210,0.14)"); gr.addColorStop(1, "rgba(90,240,210,0)"); }
        ctx.fillStyle = gr;
        var st = 4;
        for (var x = -10; x <= LW + 10; x += st) {
          var y = y0 + Math.sin(x * 0.005 + S.time * 0.22 + b * 1.7) * 26 + Math.sin(x * 0.012 - S.time * 0.35) * 9;
          ctx.globalAlpha = 0.32 + 0.3 * (0.5 + 0.5 * Math.sin(x * 0.021 + S.time * 0.7 + b)) + 0.18 * Math.max(0, Math.sin(x * 0.006 - S.time * 0.25 + b * 2));
          ctx.translate(0, y); ctx.fillRect(x, 0, st * 2, hgt); ctx.translate(0, -y);
        }
      }
      ctx.restore();
    } else {
      for (var bb = 0; bb < 3; bb++) {
        ctx.beginPath();
        var yy0 = -offY + 64 + bb * 30;
        for (var xx = -20; xx <= LW + 20; xx += 20) {
          var yy = yy0 + Math.sin(xx * 0.006 + S.time * 0.25 + bb * 1.7) * 22 + Math.sin(xx * 0.013 - S.time * 0.4) * 8;
          if (xx === -20) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
        }
        ctx.strokeStyle = "rgba(127,227,240," + ((q ? 0.08 : 0.05) - bb * 0.012) + ")";
        ctx.lineWidth = 34 - bb * 8;
        ctx.stroke();
      }
    }
    var mx = LW * 0.8, my = -offY * 0.4 + 92;
    if (q > 0) {
      var m = moonSprite();
      ctx.drawImage(m.c, mx - m.P, my - m.P, m.P * 2, m.P * 2);
      return;
    }
    // low: crescent moon (clipped, so nothing dark is painted over the sky)
    var mg = ctx.createRadialGradient(mx, my, 10, mx, my, 50);
    mg.addColorStop(0, "rgba(255,214,170,0.08)"); mg.addColorStop(1, "rgba(255,214,170,0)");
    ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, 50, 0, 6.283); ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.rect(mx - 40, my - 40, 80, 80);
    ctx.arc(mx + 10, my - 6, 21, 0, 6.283);
    ctx.clip("evenodd");
    ctx.fillStyle = "#f3dcc0";
    ctx.beginPath(); ctx.arc(mx, my, 24, 0, 6.283); ctx.fill();
    ctx.restore();
  }

  /* --- ground: a pre-rendered, tiling slab of glacier ice --- */
  var GPER = 640, groundKey = "", groundC = null;
  function groundStrip() {
    var k = S.dpr * scale, q = Q(), key = k.toFixed(3) + ":" + q;
    if (groundC && groundKey === key) return groundC;
    groundKey = key;
    var Hh = LH - GROUND + 30, c = mk(GPER * k, (Hh + 14) * k), x = c.getContext("2d");
    x.scale(k, k); x.translate(0, 14);                   // 14 units of snow drift above the ground line
    var body = x.createLinearGradient(0, 0, 0, Hh);
    body.addColorStop(0, "#5b8aa0"); body.addColorStop(0.08, "#2f5367"); body.addColorStop(0.45, "#1c3243"); body.addColorStop(1, "#0f1b26");
    x.fillStyle = body; x.fillRect(0, 0, GPER, Hh);
    var r = rnd32(77);
    // deep ice: pale veils and trapped bubbles
    for (var v = 0; v < 9; v++) {
      var vx = r() * GPER, vy = 14 + r() * (Hh - 30), vw = 60 + r() * 140;
      var vg = x.createRadialGradient(vx, vy, 0, vx, vy, vw);
      vg.addColorStop(0, "rgba(150,210,230,0.10)"); vg.addColorStop(1, "rgba(150,210,230,0)");
      x.fillStyle = vg;
      for (var w = -GPER; w <= GPER; w += GPER) { x.translate(w, 0); x.fillRect(vx - vw, vy - vw, vw * 2, vw * 2); x.translate(-w, 0); }
    }
    for (var b = 0; b < (q > 1 ? 160 : 60); b++) {
      var bx = r() * GPER, by = 8 + r() * (Hh - 12), br = 0.4 + r() * 1.6;
      x.fillStyle = "rgba(220,245,255," + (0.12 + r() * 0.25) * (1 - by / Hh) + ")";
      x.beginPath(); x.arc(bx, by, br, 0, 6.283); x.fill();
    }
    // fracture planes
    for (var f = 0; f < (q > 1 ? 16 : 8); f++) {
      var fx = 20 + r() * (GPER - 80), fy = 10 + r() * (Hh * 0.7), a = (r() - 0.5) * 0.6;
      x.strokeStyle = "rgba(200,235,250," + (0.12 + r() * 0.14) + ")"; x.lineWidth = 0.8 + r();
      x.beginPath(); x.moveTo(fx, fy);
      for (var sg = 0; sg < 4; sg++) { fx += 10 + r() * 22; fy += Math.sin(a) * 10 + (r() - 0.5) * 8; x.lineTo(fx, fy); }
      x.stroke();
    }
    // glossy surface: bright lip, then a reflective sheen
    var sheen = x.createLinearGradient(0, 0, 0, 22);
    sheen.addColorStop(0, "rgba(230,248,255,0.55)"); sheen.addColorStop(1, "rgba(230,248,255,0)");
    x.fillStyle = sheen; x.fillRect(0, 0, GPER, 22);
    x.fillStyle = "#e4f4fa"; x.fillRect(0, -2, GPER, 3);
    // drifts of snow sitting on the ice edge (wrapping across the tile seam)
    for (var d = 0; d < 14; d++) {
      var dx = r() * GPER, dw = 18 + r() * 60, dh = 3 + r() * 9;
      for (var ww = -GPER; ww <= GPER; ww += GPER) {
        var sgd = x.createLinearGradient(0, -dh, 0, 2);
        sgd.addColorStop(0, "#ffffff"); sgd.addColorStop(1, "#c4dbe6");
        x.fillStyle = sgd;
        x.beginPath(); x.ellipse(dx + ww, 0, dw / 2, dh, 0, Math.PI, 0); x.fill();
      }
    }
    // glints in the snow
    for (var gl = 0; gl < 40; gl++) { x.fillStyle = "rgba(255,255,255," + (0.4 + r() * 0.6) + ")"; x.fillRect(r() * GPER, -r() * 6, 1, 1); }
    groundC = { c: c, h: Hh + 14 };
    return groundC;
  }
  function drawGroundLow() {
    ctx.fillStyle = "#1c2631";
    ctx.fillRect(-10, GROUND, LW + 20, LH - GROUND + 20);
    var g = ctx.createLinearGradient(0, GROUND, 0, LH);
    g.addColorStop(0, "rgba(127,227,240,0.10)");
    g.addColorStop(1, "rgba(127,227,240,0)");
    ctx.fillStyle = g;
    ctx.fillRect(-10, GROUND, LW + 20, LH - GROUND);
    ctx.fillStyle = "#cfe8ee";
    ctx.fillRect(-10, GROUND - 2, LW + 20, 3);
    ctx.fillStyle = "rgba(127,227,240,0.55)";
    ctx.fillRect(-10, GROUND + 1, LW + 20, 1);
    ctx.strokeStyle = "rgba(160,200,215,0.16)"; ctx.lineWidth = 1.5;
    var step = 140, off = scroll % step;
    for (var x = -off - step; x < LW + step; x += step) {
      var k = Math.floor((x + scroll) / step);
      var y = GROUND + 18 + ((k * 37) % 50);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 30, y + 6); ctx.lineTo(x + 52, y + 2); ctx.stroke();
    }
    ctx.fillStyle = "rgba(223,233,240,0.25)";
    var step2 = 46, off2 = scroll % step2;
    for (var x2 = -off2; x2 < LW + step2; x2 += step2) ctx.fillRect(x2, GROUND + 6, 10, 2);
  }
  function drawGround() {
    if (Q() === 0) { drawGroundLow(); return; }
    var st = groundStrip(), off = scroll % GPER;
    for (var x = -off; x < LW + 20; x += GPER) ctx.drawImage(st.c, x - 0.3, GROUND - 14, GPER + 0.6, st.h);
    ctx.fillStyle = "#0f1b26"; ctx.fillRect(-10, GROUND + st.h - 14, LW + 20, 80);   // below the strip on very tall screens
  }

  /* --- obstacles --- */
  function iceSpike(cx, gy, w, h, q) {
    var L = cx - w * 0.62, Rr = cx + w * 0.62, tip = gy - h, mid = cx - w * 0.12;
    // lit left face, shaded right face, bright ridge between them
    var lf = ctx.createLinearGradient(L, gy, cx, tip);
    lf.addColorStop(0, "#5fc3d8"); lf.addColorStop(1, "#d8fbff");
    ctx.fillStyle = lf;
    ctx.beginPath(); ctx.moveTo(L, gy); ctx.lineTo(cx, tip); ctx.lineTo(mid, gy); ctx.closePath(); ctx.fill();
    var rf = ctx.createLinearGradient(cx, tip, Rr, gy);
    rf.addColorStop(0, "#6fd2e4"); rf.addColorStop(1, "#1e5f74");
    ctx.fillStyle = rf;
    ctx.beginPath(); ctx.moveTo(mid, gy); ctx.lineTo(cx, tip); ctx.lineTo(Rr, gy); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.75)"; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(cx, tip + 1); ctx.lineTo(mid, gy - 2); ctx.stroke();
    if (q > 1) {
      ctx.strokeStyle = "rgba(255,255,255,0.25)"; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(L + w * 0.25, gy - h * 0.22); ctx.lineTo(cx - w * 0.2, gy - h * 0.5); ctx.stroke();
      ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.5 + 0.3 * Math.sin(S.time * 3 + cx * 0.05);
      ctx.drawImage(DOT, cx - 5, tip - 5, 10, 10); ctx.restore();
    }
  }
  function drawObstacle(o) {
    var x = o.x, gy = GROUND, q = Q();
    if (o.type === "spike" || o.type === "double") {
      var n = o.type === "double" ? 4 : 2, w = o.w / n;
      if (q === 0) {
        for (var i0 = 0; i0 < n; i0++) {
          var h0 = o.hi * (i0 % 2 === 0 ? 1 : 0.72), cx0 = x + w * i0 + w / 2;
          ctx.fillStyle = "#3a93a8";
          ctx.beginPath(); ctx.moveTo(cx0 - w * 0.62, gy); ctx.lineTo(cx0 - w * 0.2, gy - h0 * 0.7); ctx.lineTo(cx0, gy - h0); ctx.lineTo(cx0 + w * 0.62, gy); ctx.closePath(); ctx.fill();
          ctx.fillStyle = "#8fe6f1";
          ctx.beginPath(); ctx.moveTo(cx0 - w * 0.62, gy); ctx.lineTo(cx0 - w * 0.2, gy - h0 * 0.7); ctx.lineTo(cx0, gy - h0); ctx.lineTo(cx0 + 1, gy); ctx.closePath(); ctx.fill();
        }
        return;
      }
      // draw the shorter back crystals first
      for (var pass = 0; pass < 2; pass++) for (var i = 0; i < n; i++) {
        if ((i % 2) !== (pass === 0 ? 1 : 0)) continue;
        var h = o.hi * (i % 2 === 0 ? 1 : 0.72);
        iceSpike(x + w * i + w / 2, gy, w, h, q);
      }
      var sm = ctx.createLinearGradient(0, gy - 6, 0, gy + 2);
      sm.addColorStop(0, "#ffffff"); sm.addColorStop(1, "#bcd6e2");
      ctx.fillStyle = sm; ctx.beginPath(); ctx.ellipse(x + o.w / 2, gy, o.w * 0.6, 5, 0, Math.PI, 0); ctx.fill();
    } else if (o.type === "block") {
      var bh = o.hi;
      if (q === 0) {
        ctx.fillStyle = "#2f7e92"; S.roundRect(x, gy - bh, o.w, bh, 5); ctx.fill();
        ctx.fillStyle = "#7fe3f0"; S.roundRect(x, gy - bh, o.w, 9, 4); ctx.fill();
        return;
      }
      var bg = ctx.createLinearGradient(x, gy - bh, x + o.w, gy);
      bg.addColorStop(0, "#7fd6e8"); bg.addColorStop(0.45, "#3a96ad"); bg.addColorStop(1, "#1b5468");
      ctx.fillStyle = bg; S.roundRect(x, gy - bh, o.w, bh, 5); ctx.fill();
      ctx.save(); S.roundRect(x, gy - bh, o.w, bh, 5); ctx.clip();
      // internal fracture and cloudy core
      var core = ctx.createRadialGradient(x + o.w * 0.6, gy - bh * 0.45, 0, x + o.w * 0.6, gy - bh * 0.45, o.w * 0.6);
      core.addColorStop(0, "rgba(230,250,255,0.35)"); core.addColorStop(1, "rgba(230,250,255,0)");
      ctx.fillStyle = core; ctx.fillRect(x, gy - bh, o.w, bh);
      ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x + o.w * 0.6, gy - bh + 9); ctx.lineTo(x + o.w * 0.52, gy - bh * 0.5); ctx.lineTo(x + o.w * 0.66, gy - 6); ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.22)"; ctx.fillRect(x + 5, gy - bh + 12, 3, bh * 0.55);
      ctx.fillStyle = "rgba(0,20,30,0.25)"; ctx.fillRect(x + o.w - 7, gy - bh, 7, bh);
      ctx.restore();
      // snow cap with a soft overhanging edge
      var cap = ctx.createLinearGradient(0, gy - bh - 7, 0, gy - bh + 6);
      cap.addColorStop(0, "#ffffff"); cap.addColorStop(1, "#c5dde8");
      ctx.fillStyle = cap;
      ctx.beginPath(); ctx.moveTo(x - 3, gy - bh + 5);
      ctx.quadraticCurveTo(x - 2, gy - bh - 7, x + o.w * 0.3, gy - bh - 6);
      ctx.quadraticCurveTo(x + o.w * 0.65, gy - bh - 9, x + o.w + 3, gy - bh - 2);
      ctx.lineTo(x + o.w + 2, gy - bh + 5);
      ctx.quadraticCurveTo(x + o.w * 0.5, gy - bh + 9, x - 3, gy - bh + 5); ctx.closePath(); ctx.fill();
    } else if (o.type === "wisp") {
      var cy = gy - (o.lo + o.hi) / 2 + Math.sin(S.time * 4 + o.seed) * 2, cxw = x + o.w / 2;
      if (q > 0) {
        ctx.save(); ctx.globalCompositeOperation = "lighter";
        var pulse = 1 + 0.12 * Math.sin(S.time * 9 + o.seed);
        ctx.globalAlpha = 0.85; ctx.drawImage(WARM, cxw - 40 * pulse, cy - 40 * pulse, 80 * pulse, 80 * pulse);
        // embers trailing behind
        for (var e = 0; e < (q > 1 ? 7 : 3); e++) {
          var et = (S.time * 1.6 + e * 0.37 + o.seed) % 1, ex = cxw + 8 + et * 46, ey = cy + Math.sin(e * 2.1 + S.time * 5) * 6 * et;
          ctx.globalAlpha = (1 - et) * 0.8; ctx.drawImage(WARM, ex - 6, ey - 6, 12, 12);
        }
        ctx.restore();
      } else {
        var glow = ctx.createRadialGradient(cxw, cy, 2, cxw, cy, 34);
        glow.addColorStop(0, "rgba(255,184,107,0.35)"); glow.addColorStop(1, "rgba(255,184,107,0)");
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cxw, cy, 34, 0, 6.283); ctx.fill();
      }
      ctx.save(); ctx.translate(cxw, cy); ctx.rotate(S.time * 2 + o.seed);
      ctx.fillStyle = "#ff9a4a";
      ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(12, 0); ctx.lineTo(0, 16); ctx.lineTo(-12, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#ffe8c8";
      ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(12, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(-12, 0); ctx.lineTo(0, -3); ctx.closePath(); ctx.fill();
      ctx.restore();
      for (var k = 0; k < 3; k++) {
        var a = S.time * 3 + k * 2.09 + o.seed;
        ctx.fillStyle = "rgba(255,210,160,0.8)";
        ctx.fillRect(cxw + Math.cos(a) * 21 - 1.5, cy + Math.sin(a) * 9 - 1.5, 3, 3);
      }
    } else {
      // ice overhang: low ceiling with icicles; must slide
      var top = -offY - 20, bottom = gy - 104;
      if (q > 0) {
        var rock = ctx.createLinearGradient(x, 0, x + o.w, 0);
        rock.addColorStop(0, "#263845"); rock.addColorStop(0.5, "#1d2c37"); rock.addColorStop(1, "#141f28");
        ctx.fillStyle = rock; ctx.fillRect(x - 6, top, o.w + 12, bottom - top);
        var band = ctx.createLinearGradient(0, bottom - 18, 0, bottom);
        band.addColorStop(0, "#2b6f84"); band.addColorStop(1, "#8fe6f1");
        ctx.fillStyle = band; ctx.fillRect(x - 6, bottom - 18, o.w + 12, 18);
        ctx.fillStyle = "rgba(255,255,255,0.7)"; ctx.fillRect(x - 6, bottom - 2, o.w + 12, 2);
      } else {
        ctx.fillStyle = "#1f3a47"; ctx.fillRect(x - 6, top, o.w + 12, bottom - top);
        ctx.fillStyle = "#2b6f84"; ctx.fillRect(x - 6, bottom - 14, o.w + 12, 14);
        ctx.fillStyle = "#7fe3f0"; ctx.fillRect(x - 6, bottom - 3, o.w + 12, 3);
      }
      var cnt = Math.max(3, Math.round(o.w / 16)), iw = (o.w + 8) / cnt;
      var icg = q > 0 ? ctx.createLinearGradient(0, bottom, 0, gy - o.lo) : null;
      if (icg) { icg.addColorStop(0, "#bff4fb"); icg.addColorStop(0.6, "#5cc3d6"); icg.addColorStop(1, "#e8fdff"); }
      for (var j = 0; j < cnt; j++) {
        var len = (j % 2 === 0 ? 70 : 52) + ((j * 13 + o.seed) % 7);
        var ix = x - 4 + j * iw, tipY = gy - o.lo - (70 - len);
        ctx.fillStyle = icg || (j % 2 ? "#5cc3d6" : "#9feaf3");
        ctx.beginPath(); ctx.moveTo(ix, bottom); ctx.lineTo(ix + iw, bottom); ctx.lineTo(ix + iw / 2, tipY); ctx.closePath(); ctx.fill();
        if (q > 0) {
          ctx.fillStyle = "rgba(10,40,55,0.35)";
          ctx.beginPath(); ctx.moveTo(ix + iw / 2, bottom); ctx.lineTo(ix + iw, bottom); ctx.lineTo(ix + iw / 2, tipY); ctx.closePath(); ctx.fill();
          if (q > 1) { ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.5; ctx.drawImage(DOT, ix + iw / 2 - 3, tipY - 3, 6, 6); ctx.restore(); }
        }
      }
    }
  }

  function drawShard(s) {
    var y = GROUND - s.h, q = Q();
    if (q > 0) {
      ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.55 + 0.2 * Math.sin(S.time * 5 + s.spin);
      ctx.drawImage(DOT, s.x - 16, y - 16, 32, 32); ctx.restore();
    }
    ctx.save(); ctx.translate(s.x, y);
    var w = 7 * Math.abs(Math.cos(s.spin)) + 2;
    var sg = ctx.createLinearGradient(-w, -10, w, 10);
    sg.addColorStop(0, "#e6fdff"); sg.addColorStop(0.5, "#7fe3f0"); sg.addColorStop(1, "#2b8fa6");
    ctx.fillStyle = q > 0 ? sg : "#7fe3f0";
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(w, 0); ctx.lineTo(0, 10); ctx.lineTo(-w, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(w, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  /* --- the runner --- */
  var bodyGrad = null, bodyGradQ = -1;
  function drawPlayer() {
    var feet = GROUND - P.y, q = Q();
    ctx.save();
    ctx.translate(PX, feet);
    // contact shadow
    var sw = 18 - Math.min(10, P.y / 12);
    ctx.save(); ctx.translate(0, P.y);
    if (q > 0) {
      var shg = ctx.createRadialGradient(0, 1, 1, 0, 1, sw + 4);
      shg.addColorStop(0, "rgba(0,10,20," + (0.45 - Math.min(0.3, P.y / 300)) + ")"); shg.addColorStop(1, "rgba(0,10,20,0)");
      ctx.fillStyle = shg; ctx.beginPath(); ctx.ellipse(0, 1, sw + 4, 4, 0, 0, 6.283); ctx.fill();
    } else {
      ctx.fillStyle = "rgba(0,0,0,0.3)"; ctx.beginPath(); ctx.ellipse(0, 1, sw, 3, 0, 0, 6.283); ctx.fill();
    }
    ctx.restore();
    if (mode === "dead") { ctx.translate(0, -24); ctx.rotate(-P.rot); ctx.translate(0, 24); }
    var t = P.phase;
    var shell = "#e8ecf1", shellDark = "#c3ced8";
    if (q > 0) {
      shell = ctx.createLinearGradient(-15, -52, 15, -10);
      shell.addColorStop(0, "#ffffff"); shell.addColorStop(0.55, "#dfe7ee"); shell.addColorStop(1, "#97a8b8");
      shellDark = ctx.createLinearGradient(-15, -30, 0, -10);
      shellDark.addColorStop(0, "#b7c4d0"); shellDark.addColorStop(1, "#7f90a1");
    }
    if (P.sliding) {
      scarf(-16, -16, 1.3);
      ctx.fillStyle = shell;
      S.roundRect(-22, -22, 44, 20, 10); ctx.fill();
      ctx.fillStyle = shellDark;
      S.roundRect(-22, -12, 30, 10, 5); ctx.fill();
      visor(6, -20, 15, 11, q);
      ctx.fillStyle = "#ffb86b";
      ctx.fillRect(-2, -22, 7, 20);
    } else {
      var squash = P.landT > 0 ? 1 - P.landT * 1.2 : 1;
      var legA = P.ground ? Math.sin(t) * 8 : 4, legB = P.ground ? -Math.sin(t) * 8 : -3;
      var bob = P.ground ? Math.abs(Math.sin(t)) * 2 : 0;
      ctx.lineCap = "round";
      ctx.strokeStyle = "#1a222c"; ctx.lineWidth = 6;
      var fa = [-4 + legA, -2 - (P.ground ? Math.max(0, -Math.cos(t)) * 4 : 6)], fb = [5 + legB, -2 - (P.ground ? Math.max(0, Math.cos(t)) * 4 : 8)];
      ctx.beginPath(); ctx.moveTo(-4, -14); ctx.lineTo(fa[0], fa[1]); ctx.stroke();
      ctx.strokeStyle = "#2a3542";
      ctx.beginPath(); ctx.moveTo(5, -14); ctx.lineTo(fb[0], fb[1]); ctx.stroke();
      if (q > 0) {
        // boots
        ctx.fillStyle = "#3d4a58";
        ctx.beginPath(); ctx.ellipse(fa[0] + 1.5, fa[1] + 1, 4.5, 2.6, 0, 0, 6.283); ctx.fill();
        ctx.beginPath(); ctx.ellipse(fb[0] + 1.5, fb[1] + 1, 4.5, 2.6, 0, 0, 6.283); ctx.fill();
      }
      ctx.save(); ctx.translate(0, -bob); ctx.scale(1 / squash, squash);
      scarf(-10, -40, 1);
      ctx.fillStyle = shell;
      S.roundRect(-15, -52, 30, 42, 14); ctx.fill();
      ctx.fillStyle = shellDark;
      S.roundRect(-15, -30, 12, 20, 6); ctx.fill();
      if (q > 0) {
        // moonlit rim on the right edge and a soft specular on the dome
        ctx.strokeStyle = "rgba(170,235,250,0.55)"; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(1, -38, 14, -1.2, 0.9); ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,0.6)";
        ctx.beginPath(); ctx.ellipse(-7, -46, 4, 2.2, -0.5, 0, 6.283); ctx.fill();
      }
      visor(-2, -47, 16, 15, q);
      ctx.fillStyle = "#ffb86b";
      S.roundRect(-15, -31, 30, 6, 3); ctx.fill();
      if (q > 0) { ctx.fillStyle = "rgba(255,240,220,0.45)"; ctx.fillRect(-13, -30.5, 26, 1.5); }
      ctx.restore();
    }
    ctx.restore();
  }
  function visor(x, y, w, h, q) {
    if (q > 0) {
      var vg = ctx.createLinearGradient(x, y, x + w, y + h);
      vg.addColorStop(0, "#1f2d3a"); vg.addColorStop(1, "#05080c");
      ctx.fillStyle = vg;
    } else ctx.fillStyle = "#0e1217";
    S.roundRect(x, y, w, h, Math.min(7, h / 2)); ctx.fill();
    var ex = x + w * 0.32, ey = y + h * 0.33;
    if (q > 0) {
      ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.8;
      ctx.drawImage(DOT, ex - 4, ey - 3, 9, 9); ctx.drawImage(DOT, ex + 2, ey - 3, 9, 9);
      ctx.restore();
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.beginPath(); ctx.ellipse(x + w * 0.62, y + h * 0.25, w * 0.22, h * 0.12, -0.3, 0, 6.283); ctx.fill();
    }
    ctx.fillStyle = C.ice;
    ctx.fillRect(ex, ey, 3, 3); ctx.fillRect(ex + 6, ey, 3, 3);
  }

  function scarf(x, y, k) {
    ctx.strokeStyle = Q() > 0 ? "#ff9f4d" : "#ffb86b"; ctx.lineWidth = 5 * k; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(x, y);
    for (var i = 1; i <= 4; i++) {
      ctx.lineTo(x - i * 7 * k, y + Math.sin(S.time * 14 + i * 1.3) * (2 + i * 1.2) - i * 0.5);
    }
    ctx.stroke();
    if (Q() > 0) {
      ctx.strokeStyle = "rgba(255,225,190,0.5)"; ctx.lineWidth = 1.5 * k;
      ctx.beginPath(); ctx.moveTo(x, y - 1.5 * k);
      for (var j = 1; j <= 4; j++) ctx.lineTo(x - j * 7 * k, y - 1.5 * k + Math.sin(S.time * 14 + j * 1.3) * (2 + j * 1.2) - j * 0.5);
      ctx.stroke();
    }
  }

  function drawHud() {
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    var sc = score();
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
    ctx.fillStyle = C.text; ctx.font = S.font(30, 800);
    ctx.fillText(meters() + " m", 18, 44);
    ctx.fillStyle = C.dim; ctx.font = S.font(12, 700);
    ctx.fillText("SCORE " + sc.toLocaleString("en-US") + "   BEST " + best.toLocaleString("en-US"), 19, 64);
    ctx.textAlign = "right";
    ctx.fillStyle = C.ice; ctx.font = S.font(18, 800);
    ctx.fillText(String(run.shards), S.W - 18, 40);
    ctx.save(); ctx.translate(S.W - 30 - ctx.measureText(String(run.shards)).width, 34);
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5, 0); ctx.lineTo(0, 8); ctx.lineTo(-5, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
    // speed bar
    var k = (run.speed - BASE_SPEED) / (MAX_SPEED - BASE_SPEED);
    ctx.fillStyle = C.surface2; S.roundRect(S.W - 118, 52, 100, 5, 3); ctx.fill();
    ctx.fillStyle = k > 0.75 ? C.warm : C.ice; S.roundRect(S.W - 118, 52, Math.max(5, 100 * k), 5, 3); ctx.fill();
    if (mode === "run" && run.time < 3.2) {
      ctx.globalAlpha = Math.min(1, (3.2 - run.time));
      ctx.textAlign = "center"; ctx.fillStyle = C.text; ctx.font = S.font(15, 600);
      ctx.fillText(S.touch ? "Tap to jump · swipe down to slide" : "Space / Up to jump · Down to slide", S.W / 2, S.H * 0.3);
      ctx.globalAlpha = 1;
    }
  }

  var vigC = null, vigKey = "";
  function vignette() {
    var W = S.W, H = S.H, key = W + "x" + H;
    if (vigC && vigKey === key) return vigC;
    vigKey = key; vigC = mk(Math.ceil(W / 2), Math.ceil(H / 2));    // smooth gradient: half resolution is plenty
    var x = vigC.getContext("2d"), w = vigC.width, h = vigC.height;
    var g = x.createRadialGradient(w / 2, h * 0.55, Math.min(w, h) * 0.35, w / 2, h * 0.55, Math.max(w, h) * 0.75);
    g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,4,10,0.5)");
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    return vigC;
  }

  function drawWorld(reflect) {
    for (var j = 0; j < shards.length; j++) drawShard(shards[j]);
    for (var i = 0; i < obstacles.length; i++) drawObstacle(obstacles[i]);
    drawPlayer();
  }

  function render() {
    var q = Q();
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    drawSky();
    var sx = shake > 0 ? (Math.random() - 0.5) * shake * 30 : 0;
    var sy = shake > 0 ? (Math.random() - 0.5) * shake * 20 : 0;
    ctx.setTransform(S.dpr * scale, 0, 0, S.dpr * scale, S.dpr * sx, S.dpr * (sy + offY * scale));
    drawAurora();
    if (q === 0) {
      drawLayer(0.08, 120, 170, "#131b25", "rgba(200,225,235,0.18)", [0.0042, 0.0093, 0.013], phase);
      drawLayer(0.22, 40, 120, "#17222d", "rgba(127,227,240,0.22)", [0.0052, 0.011, 0.021], [phase[3], phase[4], phase[5]]);
      drawLayer(0.5, 6, 46, "#1b2834", null, [0.009, 0.017, 0.031], [phase[1], phase[3], phase[0]]);
    } else {
      drawRange(0); drawRange(1); drawRange(2);
    }
    drawGround();
    if (q > 1) {
      // mirror image in the polished ice
      ctx.save();
      ctx.beginPath(); ctx.rect(-10, GROUND + 1, LW + 20, 90); ctx.clip();
      ctx.translate(0, GROUND * 2 + 2); ctx.scale(1, -1);
      ctx.globalAlpha = 0.16;
      drawWorld(true);
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    drawWorld(false);
    var soft = q > 0;
    for (var p = 0; p < particles.length; p++) {
      var pt = particles[p];
      ctx.globalAlpha = 1 - pt.life / pt.max;
      if (soft) ctx.drawImage(DOT, pt.x - pt.s * 2, GROUND - pt.h - pt.s * 2, pt.s * 4, pt.s * 4);
      else { ctx.fillStyle = pt.col; ctx.fillRect(pt.x - pt.s / 2, GROUND - pt.h - pt.s / 2, pt.s, pt.s); }
    }
    ctx.globalAlpha = 1;
    // falling snow (foreground); on higher settings flakes are soft and the nearest are large and blurred
    ctx.fillStyle = "rgba(230,240,246,0.55)";
    for (var f = 0; f < flakes.length; f++) {
      var fl = flakes[f];
      var near = q > 1 && f % 8 === 0;
      var fx = ((fl.x * (LW + 40) - scroll * 0.6 * fl.d * (near ? 2.2 : 1) - S.time * 20) % (LW + 40) + (LW + 40)) % (LW + 40) - 20;
      var fy = ((fl.y * (LH + offY) + S.time * fl.s * (near ? 1.8 : 1)) % (LH + offY)) - offY;
      if (q === 0) {
        ctx.globalAlpha = 0.25 + fl.d * 0.4;
        ctx.beginPath(); ctx.arc(fx, fy, fl.r * fl.d + 0.4, 0, 6.283); ctx.fill();
      } else {
        var sz = near ? fl.r * 7 : (fl.r * fl.d + 0.4) * 3.2;
        ctx.globalAlpha = near ? 0.22 : 0.3 + fl.d * 0.45;
        ctx.drawImage(DOT, fx - sz / 2, fy - sz / 2, sz, sz);
      }
    }
    ctx.globalAlpha = 1;
    if (q > 0) { ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0); ctx.drawImage(vignette(), 0, 0, S.W, S.H); }
    drawHud();
  }

  /* ---------- pause ---------- */
  S.addPauseButton();
  S.onPauseChange = function (p) {
    if (mode !== "run") return;
    if (p) {
      pending = null; P.slideHeld = false; P.jumpHeld = false;
      S.showOverlay({ kicker: "Glacier Dash", title: "Paused", text: "Catch your breath.", button: "Resume", hint: "P or Enter to resume", onButton: function () { S.resume(); }, compact: true });
    } else S.hideOverlay();
  };

  /* ---------- boot ---------- */
  S.showOverlay({
    kicker: "BlizzardVerse",
    title: "Glacier Dash",
    text: "Sprint across the frozen ridge. Jump over ice crystals, slide under overhangs and grab shards. The glacier keeps speeding up.",
    button: "Start run",
    hint: "Space / Up to jump · Down to slide · Tap or swipe on touch",
    onButton: startRun
  });
  S.connect({
    key: KEY,
    onInit: function (saved) { if (typeof saved.best === "number" && saved.best > best) best = Math.floor(saved.best); },
    onRestart: startRun
  });
  S.loop(update, render);

  window.__BV_TEST__ = {
    get state() {
      return {
        mode: mode, over: mode === "dead" || mode === "over" || mode === "offer", running: mode === "run", continued: !!run.continued,
        score: score(), meters: meters(), shards: run.shards, y: P.y, sliding: P.sliding,
        speed: run.speed, obstacles: obstacles.length, best: best
      };
    },
    start: startRun
  };
})();
