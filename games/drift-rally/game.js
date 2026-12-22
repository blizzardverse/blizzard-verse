/* Drift Rally — original top-down winter road racer for BlizzardVerse. */
(function () {
  "use strict";
  var S = window.Shell, C = S.C, ctx = S.ctx;
  var KEY = "drift-rally";
  var LH = 900;
  var LANES = 4, LANE_W = 76, RW = LANES * LANE_W;
  var SHOULDER = 26;
  var CAR_W = 34, CAR_H = 62;

  var ACH = [
    { id: "first-km", name: "Cold Start" },
    { id: "near-miss-5", name: "Whisker Close" },
    { id: "boost-5", name: "Nitro Frost" },
    { id: "score-3000", name: "Rally Legend" }
  ];
  S.defineAchievements(ACH);

  var scale = 1, LW = 600, VH = 900, CAR_Y = 680;
  S.onResize(function (W, H) {
    scale = Math.min(H / LH, W / (RW + 2 * SHOULDER + 90));
    LW = W / scale;
    VH = H / scale;
    CAR_Y = VH * 0.76;
  });

  var phi = [Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28];
  function ampMax() { return Math.max(0, Math.min(170, (LW - RW) / 2 - SHOULDER - 40)); }
  function roadCx(d) {
    var amp = ampMax() * Math.min(1, 0.3 + Math.max(0, d) / 14000);
    return LW / 2 + amp * (0.5 * Math.sin(d * 0.0009 + phi[0]) + 0.32 * Math.sin(d * 0.0021 + phi[1]) + 0.18 * Math.sin(d * 0.0043 + phi[2]));
  }
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  var mode = "start"; // start | run | dead | over
  var p, traffic, pickups, skids, particles, floaters, best = 0, shake = 0;
  var keys = { left: false, right: false, up: false, down: false };
  var touches = {};
  var TRAFFIC_COLORS = ["#5b6b7c", "#3f7f8f", "#8a94a3", "#6c78b8", "#c9d2dd", "#7f6a8f", "#4f8a76"];

  function reset() {
    p = { d: 0, off: LANE_W * 0.5, v: 0, lat: 0, angle: 0, time: 0, bonus: 0, near: 0, boosts: 0, boostT: 0, spin: 0, deadT: 0, offroad: false, startBest: best, nextSpawn: 700, nextPickup: 1600, lastSent: -1, sendT: 0 };
    traffic = []; pickups = []; skids = []; particles = []; floaters = [];
  }
  reset();
  p.v = 300;

  function start() {
    reset();
    p.v = 260;
    mode = "run";
    S.paused = false;
    S.hideOverlay();
    if (window.BV) BV.score(0);
    S.tone(330, 0.1, { type: "square", vol: 0.04 });
    S.tone(495, 0.16, { type: "square", vol: 0.04, delay: 0.1 });
  }

  function score() { return p.final != null ? p.final : Math.floor(p.d / 20) + p.bonus; }
  function cruise() { return 430 + Math.min(240, p.d / 140); }

  /* ---------- input ---------- */
  var KMAP = { ArrowLeft: "left", a: "left", A: "left", ArrowRight: "right", d: "right", D: "right", ArrowUp: "up", w: "up", W: "up", ArrowDown: "down", s: "down", S: "down" };
  window.addEventListener("keydown", function (e) {
    if (S.overlayVisible) return;
    if (e.key === "p" || e.key === "P" || e.key === "Escape") { if (mode === "run") { if (S.paused) S.resume(); else S.pause(); } return; }
    var k = KMAP[e.key];
    if (k) { e.preventDefault(); keys[k] = true; }
  });
  window.addEventListener("keyup", function (e) { var k = KMAP[e.key]; if (k) keys[k] = false; });
  window.addEventListener("blur", function () { keys.left = keys.right = keys.up = keys.down = false; touches = {}; });
  S.canvas.addEventListener("pointerdown", function (e) {
    S.canvas.focus();
    if (S.overlayVisible || mode !== "run") return;
    touches[e.pointerId] = e.clientX < S.W / 2 ? -1 : 1;
    try { S.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  S.canvas.addEventListener("pointermove", function (e) {
    if (touches[e.pointerId] !== undefined) touches[e.pointerId] = e.clientX < S.W / 2 ? -1 : 1;
  });
  function lift(e) { delete touches[e.pointerId]; }
  S.canvas.addEventListener("pointerup", lift);
  S.canvas.addEventListener("pointercancel", lift);

  function steerInput() {
    var s = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    var tl = false, tr = false;
    for (var id in touches) { if (touches[id] < 0) tl = true; else tr = true; }
    if (tl && tr) return { s: s, brake: true };
    return { s: S.clamp(s + (tr ? 1 : 0) - (tl ? 1 : 0), -1, 1), brake: false };
  }

  /* ---------- spawning ---------- */
  function spawnTraffic() {
    var d = p.nextSpawn;
    var busy = {};
    traffic.forEach(function (t) { if (Math.abs(t.d - d) < 300) busy[t.lane] = 1; });
    var free = [];
    for (var l = 0; l < LANES; l++) if (!busy[l]) free.push(l);
    if (free.length >= 2) {
      var lane = free[Math.floor(Math.random() * free.length)];
      var truck = Math.random() < 0.18;
      traffic.push({
        lane: lane, off: (lane - (LANES - 1) / 2) * LANE_W, d: d, v: truck ? 210 + Math.random() * 60 : 240 + Math.random() * 150,
        w: truck ? 40 : 32, h: truck ? 96 : 58, color: TRAFFIC_COLORS[Math.floor(Math.random() * TRAFFIC_COLORS.length)],
        truck: truck, minGap: 999, counted: false, blink: Math.random() * 6
      });
    }
    var gap = Math.max(150, 430 - p.d / 70);
    p.nextSpawn += gap * (0.7 + Math.random() * 0.6);
  }
  function spawnPickup() {
    var lane = Math.floor(Math.random() * LANES);
    var d = p.nextPickup;
    var clash = traffic.some(function (t) { return t.lane === lane && Math.abs(t.d - d) < 140; });
    if (!clash) pickups.push({ d: d, off: (lane - (LANES - 1) / 2) * LANE_W, spin: 0 });
    p.nextPickup += 1400 + Math.random() * 1600;
  }

  /* ---------- update ---------- */
  function crash(why) {
    mode = "dead";
    p.deadT = 0;
    p.spin = (p.lat >= 0 ? 1 : -1) * (5 + Math.random() * 3);
    shake = 0.45;
    var cx = roadCx(p.d) + p.off;
    for (var i = 0; i < 34; i++) {
      var a = Math.random() * 6.283, sp = 80 + Math.random() * 380;
      particles.push({ x: cx, d: p.d, vx: Math.cos(a) * sp, vd: Math.sin(a) * sp, life: 0, max: 0.4 + Math.random() * 0.7, col: Math.random() < 0.5 ? C.warm : (Math.random() < 0.5 ? "#e8ecf1" : C.ice), s: 2 + Math.random() * 3 });
    }
    S.noise(0.6, { freq: 900, sweep: 120, q: 0.6, vol: 0.3 });
    S.noise(0.2, { freq: 4000, q: 0.8, vol: 0.12, delay: 0.03 });
    var sc = score();
    p.final = sc; // the wreck keeps sliding, but the score is locked
    if (sc > best) best = sc;
    if (window.BV) {
      BV.score(sc);
      BV.gameOver(sc, { durationMs: Math.round(p.time * 1000), stats: { distance: Math.floor(p.d / 20), nearMisses: p.near, boosts: p.boosts, cause: why } });
    }
    save();
  }

  function save() { S.persist(KEY, { v: 1, best: best, unlocked: S.unlocked }); }

  function showGameOver() {
    mode = "over";
    var sc = score();
    S.showOverlay({
      kicker: "Wrecked",
      title: sc.toLocaleString("en-US"),
      badge: sc > p.startBest && sc > 0 ? "New best score" : "",
      stats: [["Distance", (p.d / 2000).toFixed(2) + " km"], ["Near misses", String(p.near)], ["Best", best.toLocaleString("en-US")]],
      button: "Drive again",
      hint: "Enter to drive again",
      onButton: start
    });
  }

  function addFloater(text, warm) { floaters.push({ text: text, t: 0, warm: warm }); }

  function update(dt) {
    if (shake > 0) shake = Math.max(0, shake - dt);
    for (var i = particles.length - 1; i >= 0; i--) {
      var q = particles[i];
      q.life += dt; q.x += q.vx * dt; q.d += q.vd * dt; q.vx *= 0.94; q.vd *= 0.94;
      if (q.life > q.max) particles.splice(i, 1);
    }
    for (var f = floaters.length - 1; f >= 0; f--) { floaters[f].t += dt; if (floaters[f].t > 1.1) floaters.splice(f, 1); }
    if (mode === "start" || mode === "over") {
      p.d += 300 * dt;
      p.off = S.lerp(p.off, LANE_W * 0.5, dt * 2);
      return;
    }
    if (mode === "dead") {
      p.deadT += dt;
      p.v = Math.max(0, p.v - 900 * dt);
      p.d += p.v * dt;
      p.angle += p.spin * dt; p.spin *= 0.94;
      traffic.forEach(function (t) { t.d += t.v * dt * Math.max(0, 1 - p.deadT); });
      if (p.deadT > 1.05) showGameOver();
      return;
    }
    p.time += dt;
    var inp = steerInput();
    // speed
    var target = cruise(), accel = 170;
    if (keys.up) { target = cruise() + 300; accel = 360; }
    if (keys.down || inp.brake) { target = 170; accel = 720; }
    if (p.boostT > 0) { p.boostT -= dt; target = Math.max(target, 1150); accel = 1300; }
    if (p.offroad) target = Math.min(target, 250);
    if (p.v < target) p.v = Math.min(target, p.v + accel * dt);
    else p.v = Math.max(target, p.v - (p.offroad ? 900 : accel) * dt);
    // steering (world-space, so the road curves under the car)
    var latTarget = inp.s * (250 + p.v * 0.32);
    p.lat += (latTarget - p.lat) * Math.min(1, dt * 6.5);
    var oldAbs = roadCx(p.d) + p.off;
    var newAbs = oldAbs + p.lat * dt;
    p.d += p.v * dt;
    p.off = newAbs - roadCx(p.d);
    p.angle = S.lerp(p.angle, Math.atan2(p.lat, Math.max(120, p.v)) * 0.9, Math.min(1, dt * 10));
    var edge = RW / 2 - CAR_W / 2;
    p.offroad = Math.abs(p.off) > edge;
    if (Math.abs(p.off) + CAR_W / 2 > RW / 2 + SHOULDER) { crash("barrier"); return; }
    if (p.offroad && Math.random() < 0.6) {
      particles.push({ x: newAbs + (Math.random() - 0.5) * 20, d: p.d - CAR_H / 2, vx: (Math.random() - 0.5) * 120, vd: -p.v * 0.3, life: 0, max: 0.5, col: "#dfe9f0", s: 2 + Math.random() * 3 });
    }
    // skid marks when sliding hard
    if (Math.abs(p.lat) > 260 || p.offroad) {
      var ca = Math.cos(p.angle), sa = Math.sin(p.angle);
      [-1, 1].forEach(function (side) {
        var lx = side * (CAR_W / 2 - 5), ly = CAR_H / 2 - 10;
        skids.push({ x: newAbs + lx * ca - ly * sa, d: p.d - (lx * sa + ly * ca), t: p.time });
      });
      if (skids.length > 600) skids.splice(0, skids.length - 600);
      if (Math.random() < 0.25) S.noise(0.08, { freq: 2400, q: 3, vol: 0.025 });
    }
    // spawn
    while (p.nextSpawn < p.d + VH) spawnTraffic();
    while (p.nextPickup < p.d + VH) spawnPickup();
    // traffic
    traffic.sort(function (a, b) { return a.d - b.d; });
    for (var t = 0; t < traffic.length; t++) {
      var car = traffic[t];
      for (var u = t + 1; u < traffic.length; u++) {
        var ahead = traffic[u];
        if (ahead.lane === car.lane && ahead.d - car.d < (ahead.h + car.h) / 2 + 40) { car.v = Math.min(car.v, ahead.v); break; }
      }
      car.d += car.v * dt;
    }
    for (var k = traffic.length - 1; k >= 0; k--) {
      var c2 = traffic[k];
      var dy = c2.d - p.d;
      var dx = c2.off - p.off;
      var overlapY = Math.abs(dy) < (c2.h + CAR_H) / 2 + 4;
      var gap = Math.abs(dx) - (c2.w + CAR_W) / 2;
      if (overlapY) {
        if (gap < -5 && Math.abs(dy) < (c2.h + CAR_H) / 2 - 5) { crash("traffic"); return; }
        c2.minGap = Math.min(c2.minGap, gap);
      }
      if (!c2.counted && dy < -(c2.h + CAR_H) / 2 - 2) {
        c2.counted = true;
        if (c2.minGap < 18) {
          p.near++; p.bonus += 50;
          addFloater("Near miss +50", true);
          S.tone(880, 0.07, { type: "triangle", vol: 0.08 });
          S.tone(1175, 0.1, { type: "triangle", vol: 0.08, delay: 0.06 });
          if (p.near >= 5) S.unlock("near-miss-5");
        }
      }
      if (dy < -VH || dy > VH * 1.5) traffic.splice(k, 1);
    }
    for (var m = pickups.length - 1; m >= 0; m--) {
      var pk = pickups[m];
      pk.spin += dt * 3;
      if (Math.abs(pk.d - p.d) < 40 && Math.abs(pk.off - p.off) < 34) {
        pickups.splice(m, 1);
        p.boostT = 2.4; p.boosts++; p.bonus += 25;
        addFloater("Boost +25", false);
        S.tone(523, 0.08, { type: "sawtooth", vol: 0.04 });
        S.tone(784, 0.08, { type: "sawtooth", vol: 0.04, delay: 0.06 });
        S.tone(1046, 0.16, { type: "sawtooth", vol: 0.04, delay: 0.12 });
        if (p.boosts >= 5) S.unlock("boost-5");
        continue;
      }
      if (pk.d < p.d - VH) pickups.splice(m, 1);
    }
    var sc = score();
    if (sc > best) best = sc;
    p.sendT -= dt;
    if (sc !== p.lastSent && p.sendT <= 0) { p.lastSent = sc; p.sendT = 0.25; if (window.BV) BV.score(sc); }
    if (p.d >= 2000) S.unlock("first-km");
    if (sc >= 3000) S.unlock("score-3000");
  }

  /* ---------- graphics helpers (quality-aware, cached) ---------- */
  var QL = { low: 0, medium: 1, high: 2 };
  function Q() { var q = QL[S.quality]; return q === undefined ? 2 : q; }
  function mk(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  function rnd32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  var GLOWS = null;
  function glowOf(k) {
    if (!GLOWS) {
      var mkGlow = function (rgb) {
        var c = mk(64, 64), x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
        g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.2, "rgba(" + rgb + ",0.75)"); g.addColorStop(1, "rgba(" + rgb + ",0)");
        x.fillStyle = g; x.fillRect(0, 0, 64, 64); return c;
      };
      GLOWS = { warm: mkGlow("255,225,170"), red: mkGlow("255,60,40"), ice: mkGlow("127,227,240"), fire: mkGlow("255,150,60"), snow: mkGlow("230,242,250") };
    }
    return GLOWS[k];
  }
  // seamless textures for the snowfield and the road, drawn once
  var TEX = 256, texC = null;
  function textures() {
    if (texC) return texC;
    var snow = mk(TEX, TEX), sx = snow.getContext("2d"), r = rnd32(17);
    sx.fillStyle = "#1c2631"; sx.fillRect(0, 0, TEX, TEX);
    function wrapBlob(ctx, x, y, rad, col) {
      for (var ox = -TEX; ox <= TEX; ox += TEX) for (var oy = -TEX; oy <= TEX; oy += TEX) {
        var g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
        g.addColorStop(0, col); g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g; ctx.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
      }
    }
    for (var i = 0; i < 18; i++) wrapBlob(sx, r() * TEX, r() * TEX, 30 + r() * 70, r() < 0.6 ? "rgba(190,215,232,0.09)" : "rgba(0,0,0,0.14)");
    for (var j = 0; j < 900; j++) { sx.fillStyle = "rgba(225,240,250," + (r() * 0.16) + ")"; sx.fillRect(r() * TEX, r() * TEX, 1, 1); }
    for (var k = 0; k < 40; k++) { sx.fillStyle = "rgba(255,255,255," + (0.35 + r() * 0.5) + ")"; sx.fillRect(r() * TEX, r() * TEX, 1, 1); }
    var road = mk(TEX, TEX), rx = road.getContext("2d");
    rx.fillStyle = "#1b2027"; rx.fillRect(0, 0, TEX, TEX);
    for (var a = 0; a < 2600; a++) { rx.fillStyle = r() < 0.5 ? "rgba(255,255,255," + (r() * 0.05) + ")" : "rgba(0,0,0," + (r() * 0.2) + ")"; rx.fillRect(r() * TEX, r() * TEX, 1 + r(), 1 + r()); }
    // packed snow and black ice streaked along the direction of travel
    for (var b = 0; b < 16; b++) {
      var bx = r() * TEX, by = r() * TEX, bw = 6 + r() * 26, bh = 40 + r() * 120, light = r() < 0.65;
      for (var oy2 = -TEX; oy2 <= TEX; oy2 += TEX) for (var ox2 = -TEX; ox2 <= TEX; ox2 += TEX) {
        var gg = rx.createLinearGradient(bx + ox2 - bw, 0, bx + ox2 + bw, 0);
        var c0 = light ? "rgba(200,220,232,0.10)" : "rgba(120,170,200,0.07)";
        gg.addColorStop(0, "rgba(0,0,0,0)"); gg.addColorStop(0.5, c0); gg.addColorStop(1, "rgba(0,0,0,0)");
        rx.fillStyle = gg; rx.fillRect(bx + ox2 - bw, by + oy2, bw * 2, bh);
      }
    }
    for (var c = 0; c < 10; c++) {
      var cx = r() * TEX, cy = r() * TEX;
      rx.strokeStyle = "rgba(0,0,0,0.35)"; rx.lineWidth = 0.8;
      rx.beginPath(); rx.moveTo(cx, cy);
      for (var sgm = 0; sgm < 4; sgm++) { cx += (r() - 0.5) * 20; cy += 6 + r() * 12; rx.lineTo(cx, cy); }
      rx.stroke();
    }
    texC = { snow: snow, road: road, snowPat: null, roadPat: null };
    return texC;
  }
  function scrollFill(pat, x0, x1) {
    var off = ((p.d % TEX) + TEX) % TEX;
    ctx.save(); ctx.translate(0, off - TEX);
    ctx.fillStyle = pat; ctx.fillRect(x0, -TEX, x1 - x0, VH + TEX * 3);
    ctx.restore();
  }

  // top-down pines and boulders with snow, cached per size
  var treeC = {};
  function treeSprite(r, rock, seed) {
    var key = (rock ? "r" : "t") + Math.round(r) + ":" + (seed % 4) + ":" + Q();
    if (treeC[key]) return treeC[key];
    var d = Math.min(2, S.dpr * Math.max(1, scale)), half = Math.ceil(r * 1.8), c = mk(half * 2 * d, half * 2 * d), x = c.getContext("2d"), rr = rnd32(seed % 4 + (rock ? 50 : 0));
    x.scale(d, d); x.translate(half, half);
    if (rock) {
      x.fillStyle = "rgba(0,0,0,0.35)"; x.beginPath(); x.ellipse(r * 0.3, r * 0.35, r * 1.0, r * 0.7, 0.3, 0, 6.283); x.fill();
      var g = x.createRadialGradient(-r * 0.3, -r * 0.3, 0, 0, 0, r);
      g.addColorStop(0, "#6c7783"); g.addColorStop(1, "#222930");
      x.fillStyle = g; x.beginPath();
      for (var v = 0; v < 10; v++) { var a = v / 10 * 6.283, rad = r * (0.75 + rr() * 0.25); x.lineTo(Math.cos(a) * rad, Math.sin(a) * rad * 0.75); }
      x.closePath(); x.fill();
      var sg = x.createLinearGradient(0, -r * 0.7, 0, r * 0.1);
      sg.addColorStop(0, "#f4fbff"); sg.addColorStop(1, "#a9bfcc");
      x.fillStyle = sg; x.beginPath(); x.ellipse(-r * 0.12, -r * 0.2, r * 0.6, r * 0.33, -0.2, 0, 6.283); x.fill();
    } else {
      x.fillStyle = "rgba(0,0,0,0.38)"; x.beginPath(); x.ellipse(r * 0.4, r * 0.5, r * 1.05, r * 0.95, 0, 0, 6.283); x.fill();
      // whorls of branches seen from above: star-shaped layers, darker underneath
      for (var l = 0; l < 4; l++) {
        var lr = r * (1 - l * 0.22), spikes = 9 - l;
        var tg = x.createRadialGradient(-lr * 0.3, -lr * 0.3, 0, 0, 0, lr);
        tg.addColorStop(0, l === 3 ? "#3d6e57" : "#2a5644"); tg.addColorStop(1, "#0f2a20");
        x.fillStyle = tg;
        x.beginPath();
        for (var s = 0; s <= spikes * 2; s++) { var aa = s / (spikes * 2) * 6.283 + l * 0.4, rad2 = s % 2 ? lr * 0.72 : lr; x.lineTo(Math.cos(aa) * rad2, Math.sin(aa) * rad2); }
        x.closePath(); x.fill();
        // snow lying on the upper side of each layer
        x.fillStyle = "rgba(232,244,252," + (0.55 + l * 0.1) + ")";
        for (var sn = 0; sn < spikes; sn++) {
          var a2 = sn / spikes * 6.283 + l * 0.4 + rr() * 0.3;
          if (Math.cos(a2 + 2.4) < -0.2) continue;
          x.beginPath(); x.ellipse(Math.cos(a2) * lr * 0.62, Math.sin(a2) * lr * 0.62, lr * 0.2, lr * 0.09, a2, 0, 6.283); x.fill();
        }
      }
      x.fillStyle = "#f4fbff"; x.beginPath(); x.arc(-r * 0.05, -r * 0.05, r * 0.12, 0, 6.283); x.fill();
    }
    treeC[key] = { c: c, half: half };
    return treeC[key];
  }

  function shadeHex(hex, k) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, t = k < 0 ? 0 : 255, a = Math.abs(k);
    return "rgb(" + Math.round(r + (t - r) * a) + "," + Math.round(g + (t - g) * a) + "," + Math.round(b + (t - b) * a) + ")";
  }

  /* ---------- render ---------- */
  function sy(d) { return CAR_Y - (d - p.d); }

  function drawCar(x, y, w, h, color, angle, player, truck, blinkPhase) {
    var q = Q();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    if (q > 0) {
      // headlight beams on the road ahead (all cars drive the same way)
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      var bl = player ? 230 : 120, beam = ctx.createLinearGradient(0, -h / 2, 0, -h / 2 - bl);
      beam.addColorStop(0, player ? "rgba(255,236,200,0.28)" : "rgba(255,236,200,0.12)"); beam.addColorStop(1, "rgba(255,236,200,0)");
      ctx.fillStyle = beam;
      ctx.beginPath(); ctx.moveTo(-w / 2 + 4, -h / 2); ctx.lineTo(w / 2 - 4, -h / 2); ctx.lineTo(w / 2 + (player ? 60 : 30), -h / 2 - bl); ctx.lineTo(-w / 2 - (player ? 60 : 30), -h / 2 - bl); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      S.roundRect(-w / 2 + 4, -h / 2 + 7, w + 2, h, 9); ctx.fill();
    } else {
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      S.roundRect(-w / 2 + 3, -h / 2 + 5, w, h, 8); ctx.fill();
      if (player) {
        var beam0 = ctx.createLinearGradient(0, -h / 2, 0, -h / 2 - 170);
        beam0.addColorStop(0, "rgba(255,236,200,0.16)"); beam0.addColorStop(1, "rgba(255,236,200,0)");
        ctx.fillStyle = beam0;
        ctx.beginPath(); ctx.moveTo(-w / 2 + 4, -h / 2); ctx.lineTo(w / 2 - 4, -h / 2); ctx.lineTo(w / 2 + 40, -h / 2 - 170); ctx.lineTo(-w / 2 - 40, -h / 2 - 170); ctx.closePath(); ctx.fill();
      }
    }
    // wheels
    ctx.fillStyle = "#07090b";
    var wy = truck ? [-h / 2 + 12, h / 2 - 26, h / 2 - 14] : [-h / 2 + 10, h / 2 - 20];
    wy.forEach(function (yy) { ctx.fillRect(-w / 2 - 2, yy, 4, 11); ctx.fillRect(w / 2 - 2, yy, 4, 11); });
    // body: lit from the upper left, darker at the sides, glossy clear-coat
    if (q > 0) {
      var bg = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
      bg.addColorStop(0, shadeHex(color, -0.35)); bg.addColorStop(0.3, shadeHex(color, 0.15)); bg.addColorStop(0.6, color); bg.addColorStop(1, shadeHex(color, -0.5));
      ctx.fillStyle = bg;
    } else ctx.fillStyle = color;
    S.roundRect(-w / 2, -h / 2, w, h, truck ? 5 : 9); ctx.fill();
    if (q > 0) { ctx.strokeStyle = "rgba(0,0,0,0.5)"; ctx.lineWidth = 1; ctx.stroke(); }
    if (truck) {
      ctx.fillStyle = q > 0 ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.08)";
      S.roundRect(-w / 2 + 3, -h / 2 + 26, w - 6, h - 30, 3); ctx.fill();
      if (q > 0) {
        ctx.strokeStyle = "rgba(0,0,0,0.25)"; ctx.lineWidth = 1;
        for (var rib = -h / 2 + 34; rib < h / 2 - 6; rib += 8) { ctx.beginPath(); ctx.moveTo(-w / 2 + 4, rib); ctx.lineTo(w / 2 - 4, rib); ctx.stroke(); }
        ctx.fillStyle = "rgba(235,245,252,0.7)"; S.roundRect(-w / 2 + 4, -h / 2 + 28, w - 8, 10, 3); ctx.fill();   // snow on the roof
      }
      ctx.fillStyle = "#0e1318";
      S.roundRect(-w / 2 + 4, -h / 2 + 5, w - 8, 12, 3); ctx.fill();
    } else {
      var glass = "#0e1318";
      if (q > 0) { glass = ctx.createLinearGradient(-w / 2, -h / 2 + 12, w / 2, -h / 2 + 24); glass.addColorStop(0, "#2b3a48"); glass.addColorStop(0.5, "#0b1016"); glass.addColorStop(1, "#1a2530"); }
      ctx.fillStyle = glass;
      S.roundRect(-w / 2 + 4, -h / 2 + 12, w - 8, 12, 4); ctx.fill();   // windshield
      S.roundRect(-w / 2 + 5, h / 2 - 17, w - 10, 7, 3); ctx.fill();     // rear window
      ctx.fillStyle = q > 0 ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.10)";
      S.roundRect(-w / 2 + 5, -h / 2 + 26, w - 10, h - 46, 5); ctx.fill(); // roof
      if (q > 0) {
        ctx.fillStyle = "rgba(255,255,255,0.35)";                        // reflection on the glass
        ctx.beginPath(); ctx.moveTo(-w / 2 + 7, -h / 2 + 22); ctx.lineTo(-w / 2 + 12, -h / 2 + 14); ctx.lineTo(-w / 2 + 16, -h / 2 + 14); ctx.lineTo(-w / 2 + 11, -h / 2 + 22); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.18)"; ctx.fillRect(-w / 2 + 3, -h / 2 + 4, 2, h - 8);     // body-line highlight
      }
      if (player) {
        ctx.fillStyle = "#0b0d10";
        ctx.fillRect(-3, -h / 2 + 1, 6, h - 2);
        ctx.fillStyle = C.ice;
        ctx.fillRect(-1.5, -h / 2 + 1, 3, 10);
      }
    }
    ctx.fillStyle = "#fff4dc";
    ctx.fillRect(-w / 2 + 3, -h / 2, 7, 3); ctx.fillRect(w / 2 - 10, -h / 2, 7, 3);
    var braking = player && (keys.down || (mode === "run" && steerInput().brake));
    ctx.fillStyle = braking ? "#ff8a6b" : "#c4553f";
    ctx.fillRect(-w / 2 + 3, h / 2 - 3, 7, 3); ctx.fillRect(w / 2 - 10, h / 2 - 3, 7, 3);
    if (q > 0) {
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      var hg = glowOf("warm"), rg = glowOf("red"), tl = braking ? 22 : 14;
      ctx.globalAlpha = 0.8; ctx.drawImage(hg, -w / 2 - 4, -h / 2 - 11, 20, 20); ctx.drawImage(hg, w / 2 - 16, -h / 2 - 11, 20, 20);
      ctx.globalAlpha = braking ? 0.9 : 0.55; ctx.drawImage(rg, -w / 2 + 6.5 - tl / 2, h / 2 - 1.5 - tl / 2, tl, tl); ctx.drawImage(rg, w / 2 - 6.5 - tl / 2, h / 2 - 1.5 - tl / 2, tl, tl);
      ctx.restore();
    }
    ctx.restore();
  }

  var snowfall = [];
  for (var sfi = 0; sfi < 70; sfi++) snowfall.push({ x: Math.random(), y: Math.random(), z: 0.3 + Math.random() * 0.7, p: Math.random() * 6.28 });
  var vigC = null, vigKey = "";

  function render() {
    var q = Q();
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    ctx.fillStyle = "#141a21";
    ctx.fillRect(0, 0, S.W, S.H);
    var sx = shake > 0 ? (Math.random() - 0.5) * shake * 26 : 0;
    var shy = shake > 0 ? (Math.random() - 0.5) * shake * 26 : 0;
    ctx.setTransform(S.dpr * scale, 0, 0, S.dpr * scale, S.dpr * sx, S.dpr * shy);

    var dTop = p.d + CAR_Y + 40, dBot = p.d - (VH - CAR_Y) - 40;
    var T = q > 0 ? textures() : null;
    if (T) {
      if (!T.snowPat) { T.snowPat = ctx.createPattern(T.snow, "repeat"); T.roadPat = ctx.createPattern(T.road, "repeat"); }
      scrollFill(T.snowPat, -20, LW + 20);
    } else {
      // snowfield speckles
      ctx.fillStyle = "rgba(200,220,230,0.08)";
      var cs = 60, c0 = Math.floor(dBot / cs), c1 = Math.ceil(dTop / cs);
      for (var ci = c0; ci <= c1; ci++) {
        for (var j = 0; j < 3; j++) {
          var hx = hash(ci * 7 + j), hy = hash(ci * 13 + j * 3);
          ctx.fillRect(hx * LW, sy(ci * cs + hy * cs), 2 + j, 2);
        }
      }
    }
    // road + shoulders
    var step = 14;
    var leftEdge = [], rightEdge = [];
    for (var y = -step * 2; y <= VH + step * 2; y += step) {
      var d = p.d + (CAR_Y - y), cx = roadCx(d);
      leftEdge.push([cx - RW / 2, y, d]); rightEdge.push([cx + RW / 2, y, d]);
    }
    function bandPath(o0, o1) {
      ctx.beginPath();
      for (var i = 0; i < leftEdge.length; i++) { var e = leftEdge[i]; var xx = roadCx(e[2]) + o0; if (i === 0) ctx.moveTo(xx, e[1]); else ctx.lineTo(xx, e[1]); }
      for (var i2 = leftEdge.length - 1; i2 >= 0; i2--) { var e2 = leftEdge[i2]; ctx.lineTo(roadCx(e2[2]) + o1, e2[1]); }
      ctx.closePath();
    }
    function band(o0, o1, color) { ctx.fillStyle = color; bandPath(o0, o1); ctx.fill(); }
    if (q > 0) {
      // ploughed snow banks rising beside the barriers
      band(-RW / 2 - SHOULDER - 30, -RW / 2 - SHOULDER - 6, "rgba(215,232,242,0.22)");
      band(RW / 2 + SHOULDER + 6, RW / 2 + SHOULDER + 30, "rgba(215,232,242,0.22)");
      band(-RW / 2 - SHOULDER - 16, -RW / 2 - SHOULDER - 6, "rgba(235,246,252,0.25)");
      band(RW / 2 + SHOULDER + 6, RW / 2 + SHOULDER + 16, "rgba(235,246,252,0.25)");
    }
    band(-RW / 2 - SHOULDER - 6, RW / 2 + SHOULDER + 6, q > 0 ? "#2c3743" : "#26303b");
    band(-RW / 2 - SHOULDER - 6, -RW / 2 - SHOULDER, "rgba(127,227,240,0.55)");
    band(RW / 2 + SHOULDER, RW / 2 + SHOULDER + 6, "rgba(127,227,240,0.55)");
    if (T) {
      ctx.save(); bandPath(-RW / 2, RW / 2); ctx.clip();
      scrollFill(T.roadPat, LW / 2 - RW - ampMax() - 40, LW / 2 + RW + ampMax() + 40);
      ctx.restore();
    } else band(-RW / 2, RW / 2, "#1a1f26");
    if (q > 1) {
      // compacted wheel ruts in each lane
      ctx.lineWidth = 9; ctx.strokeStyle = "rgba(0,0,0,0.16)";
      for (var lane = 0; lane < LANES; lane++) {
        for (var side2 = -1; side2 <= 1; side2 += 2) {
          var ro = -RW / 2 + (lane + 0.5) * LANE_W + side2 * 13;
          ctx.beginPath();
          for (var ei = 0; ei < leftEdge.length; ei++) { var ee = leftEdge[ei]; var rxp = roadCx(ee[2]) + ro; if (ei === 0) ctx.moveTo(rxp, ee[1]); else ctx.lineTo(rxp, ee[1]); }
          ctx.stroke();
        }
      }
    }
    // curbs
    for (var i3 = 0; i3 < leftEdge.length - 1; i3++) {
      var a = leftEdge[i3], b = leftEdge[i3 + 1];
      var stripe = Math.floor(a[2] / 36) % 2 === 0;
      ctx.fillStyle = stripe ? "#c9dde3" : "#3a4552";
      var ra = rightEdge[i3], rb = rightEdge[i3 + 1];
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(a[0] + 7, a[1]); ctx.lineTo(b[0] + 7, b[1]); ctx.lineTo(b[0], b[1]); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(ra[0], ra[1]); ctx.lineTo(ra[0] - 7, ra[1]); ctx.lineTo(rb[0] - 7, rb[1]); ctx.lineTo(rb[0], rb[1]); ctx.closePath(); ctx.fill();
    }
    // lane dashes
    ctx.strokeStyle = q > 0 ? "rgba(232,236,241,0.42)" : "rgba(232,236,241,0.32)"; ctx.lineWidth = 3;
    for (var ln = 1; ln < LANES; ln++) {
      var off = -RW / 2 + ln * LANE_W;
      var dStart = Math.floor(dBot / 80) * 80;
      for (var dd = dStart; dd < dTop; dd += 80) {
        ctx.beginPath(); ctx.moveTo(roadCx(dd) + off, sy(dd)); ctx.lineTo(roadCx(dd + 38) + off, sy(dd + 38)); ctx.stroke();
      }
    }
    // skids
    ctx.fillStyle = "#0d1014";
    for (var s = 0; s < skids.length; s++) {
      var sk = skids[s], age = p.time - sk.t;
      if (age > 6) continue;
      ctx.globalAlpha = 0.5 * (1 - age / 6);
      ctx.fillRect(sk.x - 2, sy(sk.d) - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
    // scenery (trees and rocks beyond the barriers)
    var chunk = 110, k0 = Math.floor(dBot / chunk) - 1, k1 = Math.ceil(dTop / chunk) + 1;
    for (var k = k0; k <= k1; k++) {
      for (var side = -1; side <= 1; side += 2) {
        var h1 = hash(k * 3.1 + side * 17), h2 = hash(k * 5.7 + side * 29), h3 = hash(k * 9.3 + side * 41);
        if (h1 < 0.25) continue;
        var tdd = k * chunk + h2 * chunk;
        var tx = roadCx(tdd) + side * (RW / 2 + SHOULDER + 40 + h3 * Math.max(60, LW / 2 - RW / 2 - 60));
        var ty = sy(tdd);
        if (q > 0) {
          var rock = h1 > 0.82, rad3 = rock ? 14 + h2 * 8 : 16 + h3 * 14;
          var spr = treeSprite(Math.round(rad3 / 4) * 4, rock, Math.floor(h2 * 100));
          ctx.drawImage(spr.c, tx - spr.half, ty - spr.half, spr.half * 2, spr.half * 2);
          continue;
        }
        if (h1 > 0.82) {
          ctx.fillStyle = "#2a333d"; ctx.beginPath(); ctx.ellipse(tx, ty, 16 + h2 * 10, 11 + h3 * 6, h1 * 3, 0, 6.283); ctx.fill();
          ctx.fillStyle = "#d4e2e9"; ctx.beginPath(); ctx.ellipse(tx - 3, ty - 3, 9 + h2 * 6, 5 + h3 * 3, h1 * 3, 0, 6.283); ctx.fill();
        } else {
          var r = 16 + h3 * 14;
          ctx.fillStyle = "rgba(0,0,0,0.28)"; ctx.beginPath(); ctx.arc(tx + 6, ty + 7, r, 0, 6.283); ctx.fill();
          ctx.fillStyle = "#17302f"; ctx.beginPath(); ctx.arc(tx, ty, r, 0, 6.283); ctx.fill();
          ctx.fillStyle = "#1f4442"; ctx.beginPath(); ctx.arc(tx - r * 0.12, ty - r * 0.12, r * 0.68, 0, 6.283); ctx.fill();
          ctx.fillStyle = "#cfe0e7"; ctx.beginPath(); ctx.arc(tx - r * 0.25, ty - r * 0.25, r * 0.3, 0, 6.283); ctx.fill();
        }
      }
    }
    // pickups
    pickups.forEach(function (pk) {
      var px = roadCx(pk.d) + pk.off, py = sy(pk.d);
      if (q > 0) {
        ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.6 + 0.2 * Math.sin(S.time * 6 + pk.d);
        ctx.drawImage(glowOf("ice"), px - 40, py - 40, 80, 80); ctx.restore();
      } else {
        var gl = ctx.createRadialGradient(px, py, 2, px, py, 36);
        gl.addColorStop(0, "rgba(127,227,240,0.35)"); gl.addColorStop(1, "rgba(127,227,240,0)");
        ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(px, py, 36, 0, 6.283); ctx.fill();
      }
      ctx.save(); ctx.translate(px, py);
      var wv = Math.abs(Math.cos(pk.spin)) * 14 + 3;
      if (q > 0) { var pg = ctx.createLinearGradient(-wv, -17, wv, 17); pg.addColorStop(0, "#f0fdff"); pg.addColorStop(0.5, "#7fe3f0"); pg.addColorStop(1, "#2b8fa6"); ctx.fillStyle = pg; }
      else ctx.fillStyle = C.ice;
      ctx.beginPath(); ctx.moveTo(0, -17); ctx.lineTo(wv, 0); ctx.lineTo(0, 17); ctx.lineTo(-wv, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#0b0d10"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(-5, 2); ctx.lineTo(0, -4); ctx.lineTo(5, 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-5, 8); ctx.lineTo(0, 2); ctx.lineTo(5, 8); ctx.stroke();
      ctx.restore();
    });
    // traffic
    traffic.forEach(function (t) {
      var ty2 = sy(t.d);
      if (ty2 < -120 || ty2 > VH + 120) return;
      var tcx = roadCx(t.d) + t.off;
      var ang = Math.atan((roadCx(t.d + 30) - roadCx(t.d - 30)) / 60);
      drawCar(tcx, ty2, t.w, t.h, t.color, ang, false, t.truck);
    });
    // boost flame
    var pcx = roadCx(p.d) + p.off;
    if (p.boostT > 0 && mode === "run") {
      ctx.save(); ctx.translate(pcx, CAR_Y); ctx.rotate(p.angle);
      if (q > 0) { ctx.globalCompositeOperation = "lighter"; ctx.drawImage(glowOf("fire"), -26, CAR_H / 2 - 6, 52, 70); }
      for (var fl = 0; fl < 3; fl++) {
        var len = 30 + Math.random() * 30 - fl * 8;
        ctx.fillStyle = fl === 0 ? "rgba(255,184,107,0.55)" : fl === 1 ? "rgba(255,220,170,0.7)" : "rgba(127,227,240,0.8)";
        ctx.beginPath(); ctx.moveTo(-9 + fl * 3, CAR_H / 2); ctx.lineTo(9 - fl * 3, CAR_H / 2); ctx.lineTo(0, CAR_H / 2 + len); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    drawCar(pcx, CAR_Y, CAR_W, CAR_H, "#ffb86b", p.angle, true, false);
    // particles
    particles.forEach(function (pt) {
      ctx.globalAlpha = 1 - pt.life / pt.max;
      if (q > 0) ctx.drawImage(glowOf("snow"), pt.x - pt.s * 1.6, sy(pt.d) - pt.s * 1.6, pt.s * 3.2, pt.s * 3.2);
      else { ctx.fillStyle = pt.col; ctx.fillRect(pt.x - pt.s / 2, sy(pt.d) - pt.s / 2, pt.s, pt.s); }
    });
    ctx.globalAlpha = 1;
    // speed streaks
    var sp = S.clamp((p.v - 500) / 600, 0, 1);
    if (sp > 0 && mode === "run") {
      ctx.strokeStyle = "rgba(220,235,242," + (0.08 + sp * 0.12) + ")"; ctx.lineWidth = 1.5;
      for (var st = 0; st < 14; st++) {
        var h4 = hash(st * 31.7), yy = ((h4 * VH + p.d * (1.4 + h4)) % (VH + 80)) - 40;
        var xx = hash(st * 9.1) * LW;
        ctx.beginPath(); ctx.moveTo(xx, yy); ctx.lineTo(xx, yy - 30 - sp * 60); ctx.stroke();
      }
    }
    // falling snow, streaking as the car speeds up
    if (q > 0) {
      var n = q > 1 ? snowfall.length : 30, vk = Math.min(1, p.v / 900);
      ctx.strokeStyle = "rgba(235,245,252,0.7)"; ctx.lineCap = "round";
      for (var f = 0; f < n; f++) {
        var fl2 = snowfall[f], fy = ((fl2.y * VH + p.d * fl2.z * 0.9 + S.time * 40 * fl2.z) % VH + VH) % VH;
        var fx = fl2.x * LW + Math.sin(S.time + fl2.p) * 8;
        ctx.globalAlpha = 0.25 + fl2.z * 0.5; ctx.lineWidth = 1 + fl2.z * 1.8;
        ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy - 1 - vk * 22 * fl2.z); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // floaters
    floaters.forEach(function (fo) {
      ctx.globalAlpha = Math.min(1, 1.6 - fo.t * 1.4);
      ctx.fillStyle = fo.warm ? C.warm : C.ice;
      ctx.font = S.font(18, 800); ctx.textAlign = "center";
      ctx.fillText(fo.text, pcx, CAR_Y - 60 - fo.t * 50);
    });
    ctx.globalAlpha = 1;

    if (q > 0) {
      // night falloff toward the screen edges
      ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
      var W = S.W, H = S.H, key = W + "x" + H;
      if (!vigC || vigKey !== key) {
        vigKey = key; vigC = mk(Math.ceil(W / 2), Math.ceil(H / 2));
        var vx = vigC.getContext("2d"), vw = vigC.width, vh = vigC.height;
        var vg = vx.createRadialGradient(vw / 2, vh * 0.7, Math.min(vw, vh) * 0.3, vw / 2, vh * 0.6, Math.max(vw, vh) * 0.8);
        vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,4,12,0.55)");
        vx.fillStyle = vg; vx.fillRect(0, 0, vw, vh);
      }
      ctx.drawImage(vigC, 0, 0, W, H);
    }
    // HUD (screen space)
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    var hudBg = ctx.createLinearGradient(0, 0, 0, 90);
    hudBg.addColorStop(0, "rgba(11,13,16,0.75)"); hudBg.addColorStop(1, "rgba(11,13,16,0)");
    ctx.fillStyle = hudBg; ctx.fillRect(0, 0, S.W, 90);
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
    ctx.fillStyle = C.text; ctx.font = S.font(30, 800);
    ctx.fillText(score().toLocaleString("en-US"), 18, 44);
    ctx.fillStyle = C.dim; ctx.font = S.font(12, 700);
    ctx.fillText((p.d / 2000).toFixed(2) + " KM   BEST " + best.toLocaleString("en-US"), 19, 64);
    ctx.textAlign = "right";
    ctx.fillStyle = p.boostT > 0 ? C.ice : C.text; ctx.font = S.font(26, 800);
    ctx.fillText(String(Math.round(p.v * 0.22)), S.W - 58, 42);
    ctx.fillStyle = C.dim; ctx.font = S.font(11, 700);
    ctx.fillText("KM/H", S.W - 18, 42);
    ctx.fillStyle = C.surface2; S.roundRect(S.W - 118, 54, 100, 6, 3); ctx.fill();
    ctx.fillStyle = p.boostT > 0 ? C.ice : C.warm;
    S.roundRect(S.W - 118, 54, Math.max(6, 100 * S.clamp(p.boostT > 0 ? p.boostT / 2.4 : p.v / 1150, 0, 1)), 6, 3); ctx.fill();
    if (mode === "run" && p.time < 3.5) {
      ctx.globalAlpha = Math.min(1, 3.5 - p.time);
      ctx.textAlign = "center"; ctx.fillStyle = C.text; ctx.font = S.font(15, 600);
      ctx.fillText(S.touch ? "Hold left / right side to steer · both to brake" : "Left / Right to steer · Up to accelerate · Down to brake", S.W / 2, S.H * 0.28);
      ctx.globalAlpha = 1;
    }
  }

  /* ---------- pause + boot ---------- */
  S.addPauseButton();
  S.onPauseChange = function (paused) {
    keys.left = keys.right = keys.up = keys.down = false; touches = {};
    if (mode !== "run") return;
    if (paused) S.showOverlay({ kicker: "Drift Rally", title: "Paused", button: "Resume", hint: "P or Enter to resume", onButton: function () { S.resume(); }, compact: true });
    else S.hideOverlay();
  };
  S.showOverlay({
    kicker: "BlizzardVerse",
    title: "Drift Rally",
    text: "Night run on a frozen mountain road. Weave through traffic, skim past cars for near-miss bonuses and grab ice boosts. Touch a barrier or another car and it's over.",
    button: "Start engine",
    hint: "Arrows / WASD · hold screen sides on touch",
    onButton: start
  });
  S.connect({
    key: KEY,
    onInit: function (saved) { if (typeof saved.best === "number" && saved.best > best) best = Math.floor(saved.best); },
    onRestart: start
  });
  S.loop(update, render);

  window.__BV_TEST__ = {
    get state() {
      return {
        mode: mode, running: mode === "run", over: mode === "dead" || mode === "over",
        score: score(), distance: Math.floor(p.d), speed: p.v, off: p.off, x: roadCx(p.d) + p.off,
        nearMisses: p.near, boosts: p.boosts, traffic: traffic.length, best: best
      };
    },
    start: start,
    clearTraffic: function () { traffic = []; p.nextSpawn = p.d + 1e9; }
  };
})();
