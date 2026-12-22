/* Orchard Slash — original fruit slicing arcade game for BlizzardVerse. */
(function () {
  "use strict";

  var KINDS = {
    apple: { skin: "#d94a4f", skin2: "#a8333a", flesh: "#fff1cf", juice: "#ffe7a3", r: 1.0 },
    orange: { skin: "#ff9f43", skin2: "#d9782a", flesh: "#ffc56e", juice: "#ffb23f", r: 1.0 },
    lime: { skin: "#7cc35a", skin2: "#4f9638", flesh: "#d8f5a6", juice: "#b9ec7b", r: 0.9 },
    plum: { skin: "#8a5bd0", skin2: "#5f3a9c", flesh: "#ffd29a", juice: "#c792f0", r: 0.85 },
    melon: { skin: "#3f9d5a", skin2: "#24703b", flesh: "#ff6b6b", juice: "#ff7b7b", r: 1.35 },
    peach: { skin: "#ffb38a", skin2: "#f08a6b", flesh: "#ffe0a8", juice: "#ffcf8f", r: 0.95 },
    lemon: { skin: "#f6d55c", skin2: "#d6b03c", flesh: "#fff6b8", juice: "#fff09a", r: 0.95 }
  };
  var KIND_LIST = Object.keys(KINDS);

  var rng = makeRng(Date.now() & 0xffffffff);
  var G = null;
  var trail = [];
  var stroke = null; // { id, hits, lastHit, last:{x,y} }
  var autoSpawn = true;

  var S = createShell({
    slug: "orchard-slash",
    title: "Orchard Slash",
    onResize: function () {},
    onRestart: function () { newGame(); },
    onInit: function () { if (S.state === "menu") showMenu(); },
    update: update,
    idle: function (dt) { updateParticles(dt); },
    render: render
  });

  function baseR() { return Math.max(24, Math.min(50, Math.min(S.W, S.H) * 0.058)); }
  function grav() { return Math.max(500, S.H * 1.05); }

  function newGame() {
    G = {
      score: 0, lives: 3, over: false, items: [], halves: [], drops: [], stains: [], texts: [],
      spawnT: 0.8, level: 0, time: 0, sliced: 0, bestCombo: 0, missed: 0, flash: 0, nextId: 1, bombHit: null
    };
    trail = []; stroke = null;
    S.begin();
  }

  function spawnItem(o) {
    var it = {
      id: G.nextId++, bomb: !!o.bomb, kind: o.kind || "apple",
      x: o.x, y: o.y, vx: o.vx || 0, vy: o.vy || 0,
      rot: rng() * 6.28, vr: (rng() - 0.5) * 3, frozen: !!o.frozen, rising: true, sliced: false
    };
    it.r = baseR() * (it.bomb ? 0.92 : KINDS[it.kind].r);
    G.items.push(it);
    return it;
  }
  function launch(bomb) {
    var W = S.W, H = S.H, g = grav();
    var x = W * (0.15 + rng() * 0.7);
    var h = H * (0.45 + rng() * 0.38);
    var vy = -Math.sqrt(2 * g * h);
    var flight = 2 * -vy / g;
    var tx = W * (0.25 + rng() * 0.5);
    var vx = (tx - x) / flight * (0.6 + rng() * 0.6);
    spawnItem({ bomb: bomb, kind: rng.pick(KIND_LIST), x: x, y: H + 60, vx: vx, vy: vy });
    S.tone(180 + rng() * 60, 0.12, { type: "sine", vol: 0.05, slide: 320 });
  }
  function volley() {
    var lvl = G.level;
    var n = 1 + rng.int(Math.min(5, 2 + Math.floor(lvl / 2)));
    var bombChance = Math.min(0.28, 0.06 + lvl * 0.025);
    for (var i = 0; i < n; i++) {
      (function (delay, bomb) {
        G.pending = G.pending || [];
        G.pending.push({ t: delay, bomb: bomb });
      })(i * 0.16, i > 0 || lvl > 1 ? rng() < bombChance : false);
    }
  }

  function update(dt) {
    if (!G) return;
    if (G.awaiting) { updateParticles(dt); return; }
    G.time += dt;
    if (G.flash > 0) G.flash -= dt;
    if (G.bombHit) {
      G.bombHit.t -= dt;
      updateParticles(dt);
      if (G.bombHit.t <= 0 && !G.over) finish("bomb");
      return;
    }
    G.level = Math.floor(G.time / 20);
    if (autoSpawn) {
      G.spawnT -= dt;
      if (G.spawnT <= 0) {
        volley();
        G.spawnT = Math.max(0.75, 1.7 - G.level * 0.12) + rng() * 0.5;
      }
    }
    if (G.pending) {
      for (var p = G.pending.length - 1; p >= 0; p--) {
        G.pending[p].t -= dt;
        if (G.pending[p].t <= 0) { launch(G.pending[p].bomb); G.pending.splice(p, 1); }
      }
    }
    var g = grav();
    for (var i = G.items.length - 1; i >= 0; i--) {
      var it = G.items[i];
      if (it.frozen) { it.rot += it.vr * dt * 0.3; continue; }
      it.vy += g * dt;
      it.x += it.vx * dt; it.y += it.vy * dt; it.rot += it.vr * dt;
      if (it.vy > 0) it.rising = false;
      if (!it.rising && it.y - it.r > S.H + 10) {
        G.items.splice(i, 1);
        if (!it.bomb) miss(it);
        if (G.over) return;
      }
    }
    updateParticles(dt);
    if (stroke && stroke.hits > 0 && G.time - stroke.lastHit > 0.6) closeCombo();
    if (G.time > 60) S.achieve("survivor", "Steady Hands");
  }
  function updateParticles(dt) {
    if (!G) return;
    var g = grav();
    for (var h = G.halves.length - 1; h >= 0; h--) {
      var hv = G.halves[h];
      hv.vy += g * dt; hv.x += hv.vx * dt; hv.y += hv.vy * dt; hv.rot += hv.vr * dt;
      if (hv.y - hv.r > S.H + 40) G.halves.splice(h, 1);
    }
    for (var d = G.drops.length - 1; d >= 0; d--) {
      var dr = G.drops[d];
      dr.vy += g * 0.6 * dt; dr.x += dr.vx * dt; dr.y += dr.vy * dt; dr.t -= dt;
      if (dr.t <= 0) G.drops.splice(d, 1);
    }
    for (var s = G.stains.length - 1; s >= 0; s--) { G.stains[s].t -= dt; if (G.stains[s].t <= 0) G.stains.splice(s, 1); }
    for (var k = G.texts.length - 1; k >= 0; k--) { var tx = G.texts[k]; tx.t -= dt; tx.y -= 30 * dt; if (tx.t <= 0) G.texts.splice(k, 1); }
    var now = performance.now();
    while (trail.length && now - trail[0].t > 160) trail.shift();
  }

  function miss(it) {
    G.lives--;
    G.missed++;
    G.flash = 0.3;
    G.texts.push({ x: Math.max(30, Math.min(S.W - 30, it.x)), y: S.H - 40, text: "✕", t: 1, color: "#ff8a8a", big: true });
    S.tone(200, 0.3, { type: "triangle", vol: 0.12, slide: 120 });
    if (G.lives <= 0) finish("lives");
  }

  function sliceItem(it, ang) {
    if (it.sliced) return;
    it.sliced = true;
    G.items.splice(G.items.indexOf(it), 1);
    if (it.bomb) {
      G.bombHit = { x: it.x, y: it.y, t: 0.9 };
      for (var b = 0; b < 40; b++) {
        var a2 = rng() * 6.28, sp = 150 + rng() * 520;
        G.drops.push({ x: it.x, y: it.y, vx: Math.cos(a2) * sp, vy: Math.sin(a2) * sp, r: 2 + rng() * 4, t: 0.7 + rng() * 0.5, color: rng() < 0.5 ? "#ffb86b" : "#e8ecf1" });
      }
      S.noise(0.9, { freq: 1600, sweep: 80, vol: 0.45 });
      S.tone(90, 0.7, { type: "sawtooth", vol: 0.15, slide: 35 });
      trail = [];
      return;
    }
    var K = KINDS[it.kind];
    var nx = Math.cos(ang + Math.PI / 2), ny = Math.sin(ang + Math.PI / 2);
    for (var side = -1; side <= 1; side += 2) {
      G.halves.push({
        kind: it.kind, x: it.x + nx * side * 4, y: it.y + ny * side * 4, r: it.r,
        vx: (it.frozen ? 0 : it.vx * 0.6) + nx * side * 90, vy: (it.frozen ? -120 : Math.min(it.vy, 0) * 0.4) + ny * side * 90,
        rot: ang, vr: side * (1.5 + rng() * 2), side: side
      });
    }
    for (var i = 0; i < 16; i++) {
      var a = rng() * 6.28, s = 80 + rng() * 260;
      G.drops.push({ x: it.x, y: it.y, vx: Math.cos(a) * s + Math.cos(ang) * 120, vy: Math.sin(a) * s - 60, r: 2 + rng() * 3.5, t: 0.5 + rng() * 0.5, color: K.juice });
    }
    if (G.stains.length > 24) G.stains.shift();
    G.stains.push({ x: it.x, y: it.y, r: it.r * (1.1 + rng() * 0.5), t: 3.5, color: K.juice, seed: rng() * 1000 });
    G.sliced++;
    G.score += 10;
    S.setScore(G.score);
    S.noise(0.12, { freq: 4200, filter: "highpass", vol: 0.12 });
    S.tone(520 + (stroke ? stroke.hits : 0) * 90, 0.09, { type: "triangle", vol: 0.08 });
    S.achieve("first-slice", "First Slice");
    if (stroke) { stroke.hits++; stroke.lastHit = G.time; stroke.pts.push({ x: it.x, y: it.y }); }
    if (G.score >= 500) S.achieve("score-500", "Fruit Stand");
    if (G.score >= 1500) S.achieve("score-1500", "Orchard Keeper");
  }
  function closeCombo() {
    var n = stroke.hits;
    if (n >= 3) {
      var bonus = n * 10;
      G.score += bonus;
      S.setScore(G.score);
      var c = stroke.pts[stroke.pts.length - 1];
      G.texts.push({ x: c.x, y: c.y - 30, text: n + " fruit combo +" + bonus, t: 1.2, color: "#ffb86b" });
      S.tone(660, 0.12, { type: "triangle", vol: 0.1 }); S.tone(990, 0.16, { type: "triangle", vol: 0.1, delay: 0.08 });
      S.achieve("combo-3", "Triple Cut");
      if (n >= 5) S.achieve("combo-5", "Orchard Storm");
    }
    G.bestCombo = Math.max(G.bestCombo, n);
    stroke.hits = 0;
    stroke.pts = [];
  }

  function finish(reason) {
    if (G.over) return;
    G.over = true;
    if (stroke && stroke.hits) closeCombo();
    // Optional extra life when the last life is lost to a missed fruit (never after a bomb),
    // at most once per run and only if the host enabled the rewarded placement.
    if (reason === "lives" && !G.continued && window.BV && typeof BV.requestReward === "function" && BV.canRequestReward("extra-life")) {
      var run = G;
      run.awaiting = true;
      BV.requestReward({ name: "extra-life", label: "Get one extra life" }, function (r) {
        if (G !== run) return;
        run.awaiting = false;
        if (r && r.granted) {
          run.over = false;
          run.continued = true;
          run.lives = 1;
          run.items = []; run.pending = [];
          run.spawnT = 1.2;
          run.texts.push({ x: S.W / 2, y: S.H / 2, text: "Extra life", t: 1.2, color: "#7fe3f0", big: true });
        } else endRun(reason);
      });
      return;
    }
    endRun(reason);
  }
  function endRun(reason) {
    var stats = { reason: reason, sliced: G.sliced, bestCombo: G.bestCombo, missed: G.missed, seconds: Math.round(G.time) };
    if (G.continued) stats.continued = 1; // rewarded continue used: leaderboard integrity marker
    S.gameOver(G.score, {
      title: reason === "bomb" ? "Ka-boom!" : "Out of fruit",
      stats: stats,
      lines: [["Fruit sliced", G.sliced], ["Best combo", G.bestCombo], ["Missed", G.missed], ["Time", Math.round(G.time) + "s"]],
      delay: reason === "bomb" ? 150 : 500
    });
  }

  // ---------- input: swipe ----------
  function segHit(ax, ay, bx, by, cx, cy, r) {
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    var t = l2 ? ((cx - ax) * dx + (cy - ay) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    var px = ax + dx * t - cx, py = ay + dy * t - cy;
    return px * px + py * py <= r * r;
  }
  function moveTo(x, y) {
    if (!stroke) return;
    var a = stroke.last;
    trail.push({ x: x, y: y, t: performance.now() });
    if (trail.length > 40) trail.shift();
    var len = Math.hypot(x - a.x, y - a.y);
    if (len >= 2 && G && !G.over && !G.bombHit && S.state === "playing") {
      var ang = Math.atan2(y - a.y, x - a.x);
      var hits = G.items.filter(function (it) { return segHit(a.x, a.y, x, y, it.x, it.y, it.r * 0.95); });
      // fruit before bombs in the same segment, so a combo is counted even when it ends on a bomb
      hits.sort(function (p, q) { return (p.bomb ? 1 : 0) - (q.bomb ? 1 : 0); });
      hits.forEach(function (it) { if (!(G.bombHit)) sliceItem(it, ang); });
      if (len > 30) S.noise(0.06, { freq: 2600, filter: "bandpass", vol: 0.025 });
    }
    stroke.last = { x: x, y: y };
  }
  S.canvas.addEventListener("pointerdown", function (e) {
    S.focus();
    if (stroke && stroke.id !== e.pointerId) return;
    try { S.canvas.setPointerCapture(e.pointerId); } catch (err) {}
    stroke = { id: e.pointerId, hits: 0, lastHit: 0, last: { x: e.clientX, y: e.clientY }, pts: [] };
    trail = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
    e.preventDefault();
  });
  S.canvas.addEventListener("pointermove", function (e) {
    if (!stroke || stroke.id !== e.pointerId) return;
    var evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    if (evs.length > 1) evs.forEach(function (ce) { moveTo(ce.clientX, ce.clientY); });
    else moveTo(e.clientX, e.clientY);
  });
  function up(e) {
    if (!stroke || stroke.id !== e.pointerId) return;
    if (stroke.hits && G && !G.over) closeCombo();
    stroke = null;
  }
  S.canvas.addEventListener("pointerup", up);
  S.canvas.addEventListener("pointercancel", up);

  // ---------- drawing ----------
  // Every fruit kind is painted once per size into two offscreen layers: its skin texture (which
  // spins with the fruit) and a fixed light layer (shading + specular, so the shine stays put).
  // Each frame a fruit costs three drawImage calls, cheap in every browser.
  function mk(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  function dprNow() { return Math.min(3, S.dpr || window.devicePixelRatio || 1); }
  var TAU = Math.PI * 2;

  function fruitPath(c, kind, r) {
    c.beginPath();
    if (kind === "apple") {
      c.moveTo(0, -r * 0.7);
      c.bezierCurveTo(r * 0.55, -r * 1.1, r * 1.08, -r * 0.55, r * 0.96, r * 0.12);
      c.bezierCurveTo(r * 0.86, r * 0.78, r * 0.36, r * 1.02, 0, r * 0.9);
      c.bezierCurveTo(-r * 0.36, r * 1.02, -r * 0.86, r * 0.78, -r * 0.96, r * 0.12);
      c.bezierCurveTo(-r * 1.08, -r * 0.55, -r * 0.55, -r * 1.1, 0, -r * 0.7);
    } else if (kind === "peach") {
      c.moveTo(0, -r * 0.84);
      c.bezierCurveTo(r * 0.62, -r * 1.06, r * 1.04, -r * 0.5, r * 0.98, r * 0.1);
      c.bezierCurveTo(r * 0.92, r * 0.74, r * 0.45, r * 1.0, 0, r * 0.98);
      c.bezierCurveTo(-r * 0.45, r * 1.0, -r * 0.92, r * 0.74, -r * 0.98, r * 0.1);
      c.bezierCurveTo(-r * 1.04, -r * 0.5, -r * 0.62, -r * 1.06, 0, -r * 0.84);
    } else if (kind === "lemon") {
      c.moveTo(-r * 1.2, 0);
      c.quadraticCurveTo(-r * 1.08, -r * 0.2, -r * 0.94, -r * 0.42);
      c.bezierCurveTo(-r * 0.7, -r * 0.95, r * 0.7, -r * 0.95, r * 0.94, -r * 0.42);
      c.quadraticCurveTo(r * 1.08, -r * 0.2, r * 1.2, 0);
      c.quadraticCurveTo(r * 1.08, r * 0.2, r * 0.94, r * 0.42);
      c.bezierCurveTo(r * 0.7, r * 0.95, -r * 0.7, r * 0.95, -r * 0.94, r * 0.42);
      c.quadraticCurveTo(-r * 1.08, r * 0.2, -r * 1.2, 0);
    } else if (kind === "melon") {
      c.ellipse(0, 0, r * 1.06, r * 0.92, 0, 0, TAU);
    } else {
      c.arc(0, 0, r, 0, TAU);
    }
    c.closePath();
  }
  function rgba(c, a) { return "rgba(" + c + "," + a + ")"; }
  function radial(c, x, y, r0, r1, stops) {
    var g = c.createRadialGradient(x, y, r0, x, y, r1);
    for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
    return g;
  }
  // pores, lenticels, fuzz: many tiny dots spread over a disc
  function speckle(c, rnd, n, R, colorFn, s0, s1) {
    for (var i = 0; i < n; i++) {
      var a = rnd() * TAU, d = Math.sqrt(rnd()) * R;
      c.fillStyle = colorFn(rnd);
      c.beginPath(); c.arc(Math.cos(a) * d, Math.sin(a) * d, s0 + rnd() * (s1 - s0), 0, TAU); c.fill();
    }
  }

  function stem(c, r, len, lean) {
    var x0 = 0, y0 = -r * 0.66, x1 = r * lean, y1 = -r * (0.66 + len);
    c.lineCap = "round";
    c.strokeStyle = "#4a2e17"; c.lineWidth = Math.max(2, r * 0.085);
    c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(x0 + r * 0.02, (y0 + y1) / 2, x1, y1); c.stroke();
    c.strokeStyle = "rgba(190,140,90,0.55)"; c.lineWidth = Math.max(0.8, r * 0.025);
    c.beginPath(); c.moveTo(x0 - r * 0.015, y0 - r * 0.04); c.quadraticCurveTo(x0, (y0 + y1) / 2, x1 - r * 0.02, y1 + r * 0.03); c.stroke();
    c.fillStyle = "#3a2210"; c.beginPath(); c.ellipse(x1, y1, r * 0.05, r * 0.035, 0, 0, TAU); c.fill();
  }
  function leaf(c, r, x, y, ang, size) {
    c.save(); c.translate(x, y); c.rotate(ang);
    var L = r * size, W = L * 0.42;
    c.beginPath(); c.moveTo(0, 0);
    c.quadraticCurveTo(L * 0.35, -W, L, 0);
    c.quadraticCurveTo(L * 0.4, W * 0.9, 0, 0); c.closePath();
    var g = c.createLinearGradient(0, -W, 0, W);
    g.addColorStop(0, "#7cc25a"); g.addColorStop(0.5, "#4f9a37"); g.addColorStop(1, "#2c6420");
    c.fillStyle = g; c.fill();
    c.strokeStyle = "rgba(20,60,15,0.5)"; c.lineWidth = Math.max(0.6, r * 0.012); c.stroke();
    c.strokeStyle = "rgba(220,250,190,0.6)"; c.lineWidth = Math.max(0.7, r * 0.018);
    c.beginPath(); c.moveTo(L * 0.04, 0); c.quadraticCurveTo(L * 0.5, -W * 0.08, L * 0.96, 0); c.stroke();
    c.lineWidth = Math.max(0.5, r * 0.01); c.strokeStyle = "rgba(220,250,190,0.35)";
    for (var i = 1; i <= 4; i++) {
      var t = i / 5, px = L * t;
      c.beginPath(); c.moveTo(px, -W * 0.05 * t); c.lineTo(px + L * 0.12, -W * 0.55 * (1 - Math.abs(t - 0.45))); c.stroke();
      c.beginPath(); c.moveTo(px, 0); c.lineTo(px + L * 0.1, W * 0.45 * (1 - Math.abs(t - 0.45))); c.stroke();
    }
    var sh = c.createLinearGradient(0, -W, L, W);
    sh.addColorStop(0, "rgba(255,255,255,0.25)"); sh.addColorStop(0.5, "rgba(255,255,255,0)");
    c.fillStyle = sh;
    c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(L * 0.35, -W, L, 0); c.quadraticCurveTo(L * 0.4, W * 0.9, 0, 0); c.fill();
    c.restore();
  }

  /* --- skin textures (unlit colour + surface detail) --- */
  function paintSkin(c, kind, r, rnd) {
    var big = r * 1.3;
    fruitPath(c, kind, r);
    if (kind === "apple") {
      var g = c.createLinearGradient(-r * 0.4, -r, r * 0.3, r);
      g.addColorStop(0, "#d23a33"); g.addColorStop(0.55, "#a8141e"); g.addColorStop(1, "#740a14");
      c.fillStyle = g; c.fill();
      c.save(); fruitPath(c, kind, r); c.clip();
      c.fillStyle = radial(c, -r * 0.5, -r * 0.3, 0, r * 0.8, [[0, "rgba(242,196,80,0.55)"], [0.6, "rgba(230,150,60,0.18)"], [1, "rgba(230,150,60,0)"]]);
      c.fillRect(-big, -big, big * 2, big * 2);
      for (var i = 0; i < 90; i++) {
        var k = rnd() * 2 - 1;
        c.strokeStyle = rnd() < 0.42 ? rgba("255,196,96", 0.05 + rnd() * 0.12) : rgba("70,0,12", 0.1 + rnd() * 0.2);
        c.lineWidth = r * (0.012 + rnd() * 0.05);
        c.beginPath(); c.moveTo(k * r * 0.18, -r * 0.66);
        c.quadraticCurveTo(k * r * 1.4, (rnd() - 0.5) * r * 0.4, k * r * 0.35, r * 0.92); c.stroke();
      }
      speckle(c, rnd, 110, r * 0.95, function (q) { return rgba("255,232,180", 0.2 + q() * 0.4); }, r * 0.007, r * 0.018);
      c.fillStyle = radial(c, 0, -r * 0.66, 0, r * 0.34, [[0, "rgba(70,40,10,0.8)"], [0.45, "rgba(140,90,30,0.35)"], [1, "rgba(140,90,30,0)"]]);
      c.fillRect(-r, -r * 1.1, r * 2, r);
      c.fillStyle = radial(c, 0, r * 0.86, 0, r * 0.22, [[0, "rgba(60,30,10,0.55)"], [1, "rgba(60,30,10,0)"]]);
      c.fillRect(-r, r * 0.5, r * 2, r * 0.6);
      c.restore();
      stem(c, r, 0.4, 0.1);
      leaf(c, r, r * 0.07, -r * 0.95, -0.45, 0.62);
    } else if (kind === "orange" || kind === "lime" || kind === "lemon") {
      var P = kind === "orange" ? ["#ffb347", "#f27b0c", "#c85a06", "255,214,140", "120,45,0", "#5d7a2a"]
        : kind === "lime" ? ["#9fd255", "#5a9e2a", "#336d16", "215,245,160", "25,60,10", "#4a6a20"]
        : ["#fff07a", "#f4cf2a", "#c89a10", "255,250,200", "140,100,0", "#7a8a2a"];
      var gc = c.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.05, 0, 0, r * 1.15);
      gc.addColorStop(0, P[0]); gc.addColorStop(0.6, P[1]); gc.addColorStop(1, P[2]);
      c.fillStyle = gc; c.fill();
      c.save(); fruitPath(c, kind, r); c.clip();
      // dimpled peel: oil glands catch light on one side, shadow on the other
      var n = Math.min(2600, Math.round(r * r * 1.1));
      for (var j = 0; j < n; j++) {
        var a = rnd() * TAU, d = Math.sqrt(rnd()) * r * 1.2, px = Math.cos(a) * d, py = Math.sin(a) * d, s = r * (0.012 + rnd() * 0.018);
        c.fillStyle = rgba(P[4], 0.1 + rnd() * 0.12); c.beginPath(); c.arc(px + s * 0.4, py + s * 0.4, s, 0, TAU); c.fill();
        c.fillStyle = rgba(P[3], 0.12 + rnd() * 0.16); c.beginPath(); c.arc(px - s * 0.3, py - s * 0.3, s * 0.7, 0, TAU); c.fill();
      }
      c.restore();
      if (kind === "lemon") {
        c.fillStyle = rgba("150,130,20", 0.5);
        c.beginPath(); c.ellipse(r * 1.16, 0, r * 0.06, r * 0.05, 0, 0, TAU); c.fill();
        c.beginPath(); c.ellipse(-r * 1.16, 0, r * 0.05, r * 0.045, 0, 0, TAU); c.fill();
      } else {
        // calyx button where the stem was
        c.save(); c.translate(0, -r * 0.86);
        c.fillStyle = P[5];
        for (var p = 0; p < 5; p++) { c.rotate(TAU / 5); c.beginPath(); c.ellipse(0, -r * 0.05, r * 0.035, r * 0.065, 0, 0, TAU); c.fill(); }
        c.fillStyle = "#3d2a12"; c.beginPath(); c.arc(0, 0, r * 0.035, 0, TAU); c.fill();
        c.restore();
        if (kind === "lime") leaf(c, r, r * 0.02, -r * 0.92, -0.9, 0.55);
      }
    } else if (kind === "plum") {
      c.fillStyle = radial(c, -r * 0.25, -r * 0.3, r * 0.05, r * 1.1, [[0, "#7d3aa0"], [0.55, "#4b1868"], [1, "#22072f"]]);
      c.fill();
      c.save(); fruitPath(c, kind, r); c.clip();
      c.fillStyle = radial(c, r * 0.3, r * 0.25, 0, r * 0.8, [[0, "rgba(170,30,80,0.4)"], [1, "rgba(170,30,80,0)"]]);
      c.fillRect(-big, -big, big * 2, big * 2);
      // dusty natural bloom
      for (var b = 0; b < 22; b++) {
        var bx = (rnd() - 0.5) * r * 1.8, by = (rnd() - 0.5) * r * 1.8, br = r * (0.15 + rnd() * 0.35);
        c.fillStyle = radial(c, bx, by, 0, br, [[0, "rgba(205,210,240,0.16)"], [1, "rgba(205,210,240,0)"]]);
        c.fillRect(bx - br, by - br, br * 2, br * 2);
      }
      speckle(c, rnd, 70, r * 0.95, function (q) { return rgba("230,210,255", 0.2 + q() * 0.25); }, r * 0.006, r * 0.014);
      c.strokeStyle = "rgba(20,0,30,0.45)"; c.lineWidth = r * 0.05;
      c.beginPath(); c.moveTo(0, -r * 0.95); c.bezierCurveTo(r * 0.32, -r * 0.4, r * 0.3, r * 0.4, r * 0.05, r * 0.96); c.stroke();
      c.strokeStyle = "rgba(255,230,255,0.1)"; c.lineWidth = r * 0.03;
      c.beginPath(); c.moveTo(-r * 0.05, -r * 0.95); c.bezierCurveTo(r * 0.24, -r * 0.4, r * 0.22, r * 0.4, -r * 0.02, r * 0.96); c.stroke();
      c.restore();
      stem(c, r * 1.25, 0.18, 0.05);
    } else if (kind === "melon") {
      c.fillStyle = radial(c, -r * 0.3, -r * 0.3, r * 0.05, r * 1.15, [[0, "#6fb24e"], [0.6, "#3f8a33"], [1, "#22561d"]]);
      c.fill();
      c.save(); fruitPath(c, kind, r); c.clip();
      // jagged dark stripes running pole to pole
      for (var sI = 0; sI < 11; sI++) {
        var u = -1 + sI * 0.2, cxs = Math.sin(u * Math.PI / 2) * r * 1.06, wdt = r * 0.085 * Math.cos(u * Math.PI / 2.4);
        c.beginPath();
        var t, ysx, sc;
        for (t = -1; t <= 1.001; t += 0.05) { sc = Math.sqrt(Math.max(0, 1 - t * t)); ysx = t * r * 0.92; c.lineTo(cxs * sc - wdt * sc - rnd() * r * 0.05 * sc, ysx); }
        for (t = 1; t >= -1.001; t -= 0.05) { sc = Math.sqrt(Math.max(0, 1 - t * t)); ysx = t * r * 0.92; c.lineTo(cxs * sc + wdt * sc + rnd() * r * 0.05 * sc, ysx); }
        c.closePath();
        c.fillStyle = "rgba(18,58,20,0.88)"; c.fill();
      }
      c.fillStyle = radial(c, r * 0.25, r * 0.7, 0, r * 0.45, [[0, "rgba(230,222,140,0.5)"], [1, "rgba(230,222,140,0)"]]);
      c.fillRect(-big, -big, big * 2, big * 2);
      speckle(c, rnd, 500, r * 1.05, function (q) { return q() < 0.5 ? rgba("190,230,150", 0.12) : rgba("10,40,10", 0.15); }, r * 0.006, r * 0.016);
      c.restore();
      c.fillStyle = "#6b5a2a"; c.beginPath(); c.ellipse(0, -r * 0.9, r * 0.07, r * 0.045, 0, 0, TAU); c.fill();
    } else { // peach
      c.fillStyle = radial(c, -r * 0.35, r * 0.15, r * 0.05, r * 1.15, [[0, "#ffd685"], [0.6, "#f7ad55"], [1, "#e48a3c"]]);
      c.fill();
      c.save(); fruitPath(c, kind, r); c.clip();
      c.fillStyle = radial(c, r * 0.35, -r * 0.25, 0, r * 1.0, [[0, "rgba(205,30,45,0.85)"], [0.6, "rgba(220,60,50,0.4)"], [1, "rgba(220,60,50,0)"]]);
      c.fillRect(-big, -big, big * 2, big * 2);
      c.fillStyle = radial(c, -r * 0.1, -r * 0.45, 0, r * 0.6, [[0, "rgba(225,60,55,0.45)"], [1, "rgba(225,60,55,0)"]]);
      c.fillRect(-big, -big, big * 2, big * 2);
      // freckles and velvet fuzz
      speckle(c, rnd, 60, r * 0.9, function (q) { return rgba("150,20,30", 0.25 + q() * 0.25); }, r * 0.006, r * 0.016);
      speckle(c, rnd, Math.min(2500, Math.round(r * r)), r * 1.0, function (q) { return rgba("255,236,215", 0.06 + q() * 0.08); }, r * 0.004, r * 0.01);
      // suture crease
      c.strokeStyle = "rgba(110,15,20,0.4)"; c.lineWidth = r * 0.06;
      c.beginPath(); c.moveTo(0, -r * 0.82); c.bezierCurveTo(r * 0.3, -r * 0.35, r * 0.28, r * 0.4, r * 0.06, r * 0.96); c.stroke();
      c.strokeStyle = "rgba(255,215,180,0.28)"; c.lineWidth = r * 0.035;
      c.beginPath(); c.moveTo(-r * 0.05, -r * 0.8); c.bezierCurveTo(r * 0.22, -r * 0.35, r * 0.2, r * 0.4, -r * 0.01, r * 0.95); c.stroke();
      c.fillStyle = radial(c, 0, -r * 0.8, 0, r * 0.25, [[0, "rgba(90,40,10,0.6)"], [1, "rgba(90,40,10,0)"]]);
      c.fillRect(-r * 0.4, -r * 1.1, r * 0.8, r * 0.6);
      c.restore();
      stem(c, r * 1.15, 0.16, 0.03);
      leaf(c, r, r * 0.04, -r * 0.88, -0.25, 0.6);
    }
  }

  /* --- fixed lighting: key light from the upper left, warm bounce from the table --- */
  var GLOSS = { apple: 1, orange: 0.55, lime: 0.7, lemon: 0.65, plum: 0.85, melon: 0.8, peach: 0.25 };
  function paintLight(c, kind, r) {
    var big = r * 1.6, gl = GLOSS[kind];
    c.fillStyle = radial(c, -r * 0.35, -r * 0.4, r * 0.1, r * 1.55, [[0, "rgba(0,0,0,0)"], [0.5, "rgba(0,0,0,0.08)"], [0.8, "rgba(0,0,0,0.38)"], [1, "rgba(0,0,0,0.62)"]]);
    c.fillRect(-big, -big, big * 2, big * 2);
    // reflected warm light from the table along the lower right rim
    c.fillStyle = radial(c, r * 0.75, r * 0.8, 0, r * 0.75, [[0, kind === "peach" ? "rgba(255,190,150,0.3)" : "rgba(255,170,110,0.16)"], [1, "rgba(255,170,110,0)"]]);
    c.fillRect(-big, -big, big * 2, big * 2);
    if (kind === "peach") {
      // velvet: a soft sheen at the silhouette rather than a sharp highlight
      c.fillStyle = radial(c, 0, 0, r * 0.7, r * 1.05, [[0, "rgba(255,230,210,0)"], [0.8, "rgba(255,230,210,0.16)"], [1, "rgba(255,230,210,0)"]]);
      c.fillRect(-big, -big, big * 2, big * 2);
    }
    // broad sheen then the sharp specular of a window light
    c.fillStyle = radial(c, -r * 0.35, -r * 0.42, 0, r * 0.75, [[0, rgba("255,255,255", 0.22 * gl + 0.05)], [1, "rgba(255,255,255,0)"]]);
    c.fillRect(-big, -big, big * 2, big * 2);
    c.save(); c.translate(-r * 0.4, -r * 0.45); c.rotate(-0.65); c.scale(1, 0.55);
    c.fillStyle = radial(c, 0, 0, 0, r * 0.28, [[0, rgba("255,255,255", 0.85 * gl)], [0.35, rgba("255,255,255", 0.45 * gl)], [1, "rgba(255,255,255,0)"]]);
    c.fillRect(-r * 0.3, -r * 0.3, r * 0.6, r * 0.6);
    c.restore();
    if (gl > 0.5) {
      c.fillStyle = radial(c, r * 0.42, r * 0.5, 0, r * 0.12, [[0, rgba("255,255,255", 0.3 * gl)], [1, "rgba(255,255,255,0)"]]);
      c.fillRect(0, 0, r, r);
    }
  }

  var fruitCache = {}, fruitCount = 0;
  function fruitSprite(kind, r) {
    var d = dprNow(), key = kind + ":" + Math.round(r * d);
    if (fruitCache[key]) return fruitCache[key];
    if (++fruitCount > 60) { fruitCache = {}; fruitCount = 1; }
    var half = Math.ceil(r * 1.6), size = half * 2, px = Math.ceil(size * d);
    var tex = mk(px, px), t = tex.getContext("2d");
    t.setTransform(d, 0, 0, d, half * d, half * d);
    paintSkin(t, kind, r, makeRng(kind.length * 977 + 13));
    var light = mk(px, px), l = light.getContext("2d");
    l.setTransform(d, 0, 0, d, half * d, half * d);
    paintLight(l, kind, r);
    fruitCache[key] = { tex: tex, light: light, half: half, size: size, px: px };
    return fruitCache[key];
  }
  var scratch = mk(8, 8), sctx = scratch.getContext("2d");
  var SHADOW = (function () {
    var c = mk(64, 64), x = c.getContext("2d");
    x.fillStyle = radial(x, 32, 32, 0, 32, [[0, "rgba(0,0,0,0.55)"], [0.6, "rgba(0,0,0,0.25)"], [1, "rgba(0,0,0,0)"]]);
    x.fillRect(0, 0, 64, 64); return c;
  })();

  function drawFruit(ctx, kind, x, y, r, rot) {
    var sp = fruitSprite(kind, r), px = sp.px;
    if (scratch.width < px || scratch.height < px) { scratch.width = Math.max(scratch.width, px); scratch.height = Math.max(scratch.height, px); }
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.globalCompositeOperation = "source-over";
    sctx.clearRect(0, 0, px, px);
    sctx.translate(px / 2, px / 2); sctx.rotate(rot); sctx.drawImage(sp.tex, -px / 2, -px / 2);
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.globalCompositeOperation = "source-atop";
    sctx.drawImage(sp.light, 0, 0);
    sctx.globalCompositeOperation = "source-over";
    // soft shadow cast on the table behind
    var a = ctx.globalAlpha;
    ctx.globalAlpha = a * 0.5;
    ctx.drawImage(SHADOW, x - r * 0.95 + r * 0.35, y - r * 0.8 + r * 0.55, r * 1.9, r * 1.6);
    ctx.globalAlpha = a;
    ctx.drawImage(scratch, 0, 0, px, px, x - sp.half, y - sp.half, sp.size, sp.size);
  }

  /* --- cut faces --- */
  function paintCut(c, kind, r, rnd) {
    var i, a, d;
    if (kind === "orange" || kind === "lime" || kind === "lemon") {
      var P = kind === "orange" ? ["#f07a10", "#fff1d6", "#ffb23f", "#f08a14", "255,220,150"]
        : kind === "lime" ? ["#4f8f26", "#eef6d2", "#c7ea7a", "#93c93e", "235,255,190"]
        : ["#f2c81e", "#fffbe0", "#fff08a", "#f6d940", "255,255,215"];
      c.fillStyle = P[0]; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
      c.fillStyle = P[1]; c.beginPath(); c.arc(0, 0, r * 0.9, 0, TAU); c.fill();
      var segs = kind === "orange" ? 11 : 10, R = r * 0.8;
      for (i = 0; i < segs; i++) {
        var a0 = i * TAU / segs + 0.025, a1 = (i + 1) * TAU / segs - 0.025, am = (a0 + a1) / 2;
        var ox = Math.cos(am) * r * 0.08, oy = Math.sin(am) * r * 0.08;
        c.beginPath(); c.moveTo(ox, oy); c.arc(0, 0, R, a0, a1); c.closePath();
        c.fillStyle = radial(c, 0, 0, r * 0.08, R, [[0, P[2]], [0.7, P[3]], [1, P[2]]]);
        c.fill();
        c.save(); c.clip();
        // juice vesicles: small teardrops aimed at the centre
        for (var v = 0; v < 26; v++) {
          var va = a0 + rnd() * (a1 - a0), vd = r * 0.15 + rnd() * (R - r * 0.18);
          c.save(); c.translate(Math.cos(va) * vd, Math.sin(va) * vd); c.rotate(va);
          c.fillStyle = rgba(P[4], 0.25 + rnd() * 0.3);
          c.beginPath(); c.ellipse(0, 0, r * 0.07, r * 0.018, 0, 0, TAU); c.fill();
          c.restore();
        }
        c.restore();
      }
      c.strokeStyle = rgba("255,255,240", 0.75); c.lineWidth = Math.max(1, r * 0.025);
      for (i = 0; i < segs; i++) { a = i * TAU / segs; c.beginPath(); c.moveTo(Math.cos(a) * r * 0.07, Math.sin(a) * r * 0.07); c.lineTo(Math.cos(a) * R, Math.sin(a) * R); c.stroke(); }
      c.fillStyle = P[1]; c.beginPath(); c.arc(0, 0, r * 0.08, 0, TAU); c.fill();
      if (kind !== "lime") for (i = 0; i < 3; i++) { a = rnd() * TAU; d = r * (0.35 + rnd() * 0.25); c.fillStyle = "#f6ead0"; c.beginPath(); c.ellipse(Math.cos(a) * d, Math.sin(a) * d, r * 0.06, r * 0.035, a, 0, TAU); c.fill(); }
    } else if (kind === "apple") {
      c.fillStyle = "#a8141e"; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
      c.fillStyle = radial(c, 0, 0, r * 0.1, r * 0.96, [[0, "#fff9e4"], [0.75, "#fbeec0"], [1, "#f1dca0"]]);
      c.beginPath(); c.arc(0, 0, r * 0.955, 0, TAU); c.fill();
      for (i = 0; i < 10; i++) { a = i * TAU / 10 + 0.3; c.fillStyle = "rgba(190,200,110,0.35)"; c.beginPath(); c.arc(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52, r * 0.025, 0, TAU); c.fill(); }
      // core: five carpels with seeds
      c.strokeStyle = "rgba(200,185,110,0.55)"; c.lineWidth = Math.max(1, r * 0.02);
      c.beginPath();
      for (i = 0; i <= 10; i++) { a = -Math.PI / 2 + i * Math.PI / 5; d = i % 2 ? r * 0.14 : r * 0.34; c.lineTo(Math.cos(a) * d, Math.sin(a) * d); }
      c.stroke();
      for (i = 0; i < 5; i++) {
        a = -Math.PI / 2 + i * TAU / 5;
        c.save(); c.translate(Math.cos(a) * r * 0.22, Math.sin(a) * r * 0.22); c.rotate(a + Math.PI / 2);
        c.fillStyle = "rgba(230,225,180,0.8)"; c.beginPath(); c.ellipse(0, 0, r * 0.075, r * 0.12, 0, 0, TAU); c.fill();
        c.fillStyle = radial(c, -r * 0.01, -r * 0.03, 0, r * 0.08, [[0, "#8a4a22"], [1, "#3a1a08"]]);
        c.beginPath(); c.moveTo(0, -r * 0.1); c.quadraticCurveTo(r * 0.06, r * 0.02, 0, r * 0.06); c.quadraticCurveTo(-r * 0.06, r * 0.02, 0, -r * 0.1); c.fill();
        c.fillStyle = "rgba(255,255,255,0.4)"; c.beginPath(); c.ellipse(-r * 0.012, -r * 0.03, r * 0.01, r * 0.025, 0, 0, TAU); c.fill();
        c.restore();
      }
    } else if (kind === "melon") {
      c.fillStyle = "#245a20"; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
      c.fillStyle = radial(c, 0, 0, r * 0.8, r * 0.95, [[0, "#f3f7d0"], [1, "#a9d47a"]]);
      c.beginPath(); c.arc(0, 0, r * 0.94, 0, TAU); c.fill();
      c.fillStyle = radial(c, 0, 0, 0, r * 0.82, [[0, "#ff6a70"], [0.75, "#f0414e"], [0.93, "#ff7d84"], [1, "#ffc2b8"]]);
      c.beginPath(); c.arc(0, 0, r * 0.82, 0, TAU); c.fill();
      // sugary crystalline grain
      for (i = 0; i < 420; i++) { a = rnd() * TAU; d = Math.sqrt(rnd()) * r * 0.78; c.fillStyle = rgba("255,215,215", 0.12 + rnd() * 0.22); c.fillRect(Math.cos(a) * d, Math.sin(a) * d, r * 0.02, r * 0.02); }
      for (i = 0; i < 14; i++) {
        a = i * TAU / 14 + (rnd() - 0.5) * 0.25; d = r * (0.42 + rnd() * 0.16);
        c.save(); c.translate(Math.cos(a) * d, Math.sin(a) * d); c.rotate(a + Math.PI / 2);
        c.fillStyle = radial(c, 0, -r * 0.02, 0, r * 0.08, [[0, "#3a2418"], [1, "#0d0705"]]);
        c.beginPath(); c.moveTo(0, -r * 0.085); c.quadraticCurveTo(r * 0.05, r * 0.01, 0, r * 0.05); c.quadraticCurveTo(-r * 0.05, r * 0.01, 0, -r * 0.085); c.fill();
        c.fillStyle = "rgba(255,255,255,0.45)"; c.beginPath(); c.ellipse(-r * 0.012, -r * 0.03, r * 0.008, r * 0.02, 0, 0, TAU); c.fill();
        c.restore();
      }
    } else { // peach and plum: flesh around a stone
      var peach = kind === "peach";
      c.fillStyle = peach ? "#d8403a" : "#3d1452"; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
      c.fillStyle = peach
        ? radial(c, 0, 0, r * 0.2, r * 0.97, [[0, "#d9472f"], [0.3, "#f6873a"], [0.55, "#ffbb4e"], [0.95, "#ffcd70"], [1, "#e86a45"]])
        : radial(c, 0, 0, r * 0.15, r * 0.97, [[0, "#f6c04a"], [0.5, "#ffd96a"], [0.9, "#f2a83a"], [1, "#b23a3a"]]);
      c.beginPath(); c.arc(0, 0, r * 0.96, 0, TAU); c.fill();
      c.strokeStyle = peach ? "rgba(255,240,200,0.12)" : "rgba(255,250,210,0.12)"; c.lineWidth = Math.max(0.6, r * 0.012);
      for (i = 0; i < 60; i++) { a = rnd() * TAU; c.beginPath(); c.moveTo(Math.cos(a) * r * 0.32, Math.sin(a) * r * 0.32); c.lineTo(Math.cos(a) * r * (0.6 + rnd() * 0.3), Math.sin(a) * r * (0.6 + rnd() * 0.3)); c.stroke(); }
      var pw = peach ? r * 0.28 : r * 0.2, ph = peach ? r * 0.36 : r * 0.28;
      c.fillStyle = radial(c, -pw * 0.3, -ph * 0.3, 0, ph * 1.1, peach ? [[0, "#9a5530"], [1, "#4a200c"]] : [[0, "#c89050"], [1, "#7a4a1e"]]);
      c.beginPath(); c.ellipse(0, 0, pw, ph, 0, 0, TAU); c.fill();
      c.strokeStyle = "rgba(30,10,0,0.45)"; c.lineWidth = Math.max(0.8, r * 0.018);
      for (i = 0; i < (peach ? 16 : 6); i++) {
        var gx = (rnd() - 0.5) * pw * 1.4, gy = (rnd() - 0.5) * ph * 1.4;
        c.beginPath(); c.moveTo(gx, gy); c.quadraticCurveTo(gx + (rnd() - 0.5) * pw * 0.6, gy + (rnd() - 0.5) * ph * 0.4, gx + (rnd() - 0.5) * pw * 0.8, gy + (rnd() - 0.5) * ph * 0.6); c.stroke();
      }
    }
    // wet sheen over the fresh cut
    c.fillStyle = radial(c, -r * 0.35, -r * 0.35, 0, r * 0.9, [[0, "rgba(255,255,255,0.22)"], [1, "rgba(255,255,255,0)"]]);
    c.beginPath(); c.arc(0, 0, r * 0.95, 0, TAU); c.fill();
    for (i = 0; i < 6; i++) { a = rnd() * TAU; d = rnd() * r * 0.75; c.fillStyle = "rgba(255,255,255,0.55)"; c.beginPath(); c.arc(Math.cos(a) * d, Math.sin(a) * d, r * 0.018, 0, TAU); c.fill(); }
  }
  var cutCache = {}, cutCount = 0;
  function cutSprite(kind, r) {
    var d = dprNow(), key = kind + ":" + Math.round(r * d);
    if (cutCache[key]) return cutCache[key];
    if (++cutCount > 40) { cutCache = {}; cutCount = 1; }
    var half = Math.ceil(r * 1.05), size = half * 2, c = mk(size * d, size * d), x = c.getContext("2d");
    x.setTransform(d, 0, 0, d, half * d, half * d);
    paintCut(x, kind, r, makeRng(kind.length * 31 + 7));
    cutCache[key] = { c: c, half: half, size: size };
    return cutCache[key];
  }
  function drawHalf(ctx, h) {
    var sp = cutSprite(h.kind, h.r), r = h.r;
    ctx.save();
    ctx.translate(h.x, h.y);
    ctx.rotate(h.rot);
    ctx.beginPath();
    if (h.side > 0) ctx.arc(0, 0, r, 0, Math.PI); else ctx.arc(0, 0, r, Math.PI, TAU);
    ctx.closePath();
    ctx.save(); ctx.clip();
    ctx.drawImage(sp.c, -sp.half, -sp.half, sp.size, sp.size);
    // the face tips away from the light as it tumbles
    var shade = 0.09 + 0.08 * Math.sin(h.rot * 1.3);
    ctx.fillStyle = "rgba(0,0,0," + Math.max(0, shade) + ")";
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.lineWidth = Math.max(1, r * 0.03);
    ctx.beginPath(); ctx.moveTo(-r * 0.96, 0); ctx.lineTo(r * 0.96, 0); ctx.stroke();
    ctx.restore();
  }

  /* --- juice --- */
  var dropCache = {}, splatCache = {};
  function dropSprite(color) {
    if (dropCache[color]) return dropCache[color];
    var c = mk(32, 32), x = c.getContext("2d");
    x.fillStyle = color; x.globalAlpha = 0.92; x.beginPath(); x.arc(16, 16, 14, 0, TAU); x.fill();
    x.globalAlpha = 1;
    x.fillStyle = radial(x, 16, 16, 6, 15, [[0, "rgba(0,0,0,0)"], [1, "rgba(0,0,0,0.3)"]]);
    x.beginPath(); x.arc(16, 16, 14, 0, TAU); x.fill();
    x.fillStyle = "rgba(255,255,255,0.75)"; x.beginPath(); x.ellipse(11, 10, 4, 2.6, -0.6, 0, TAU); x.fill();
    return (dropCache[color] = c);
  }
  function splatSprite(color) {
    if (splatCache[color]) return splatCache[color];
    var c = mk(160, 160), x = c.getContext("2d"), rnd = makeRng(color.length * 113 + 5);
    x.translate(80, 80);
    x.fillStyle = color;
    x.beginPath();
    for (var i = 0; i <= 28; i++) { var a = i * TAU / 28, rr = 34 + rnd() * 14; if (i === 0) x.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    x.closePath(); x.fill();
    for (var k = 0; k < 18; k++) {
      var aa = rnd() * TAU, dd = 40 + rnd() * 34, sr = 2 + rnd() * 7;
      x.beginPath(); x.arc(Math.cos(aa) * dd, Math.sin(aa) * dd, sr, 0, TAU); x.fill();
      x.lineWidth = sr * 0.8; x.strokeStyle = color;
      x.beginPath(); x.moveTo(Math.cos(aa) * 34, Math.sin(aa) * 34); x.lineTo(Math.cos(aa) * (dd - sr), Math.sin(aa) * (dd - sr)); x.stroke();
    }
    x.globalCompositeOperation = "source-atop";
    x.fillStyle = radial(x, -10, -12, 0, 70, [[0, "rgba(255,255,255,0.25)"], [1, "rgba(0,0,0,0.2)"]]);
    x.fillRect(-80, -80, 160, 160);
    return (splatCache[color] = c);
  }

  /* --- bomb --- */
  var EMBER = (function () {
    var c = mk(32, 32), x = c.getContext("2d");
    x.fillStyle = radial(x, 16, 16, 0, 16, [[0, "rgba(255,250,220,1)"], [0.25, "rgba(255,190,90,0.8)"], [1, "rgba(255,120,30,0)"]]);
    x.fillRect(0, 0, 32, 32); return c;
  })();
  function drawBomb(ctx, it) {
    var r = it.r;
    ctx.drawImage(SHADOW, it.x - r * 0.6, it.y - r * 0.25, r * 1.9, r * 1.6);
    ctx.save();
    ctx.translate(it.x, it.y);
    ctx.rotate(it.rot * 0.3);
    ctx.fillStyle = radial(ctx, -r * 0.35, -r * 0.4, r * 0.05, r * 1.05, [[0, "#6a7482"], [0.35, "#2c323b"], [1, "#07090c"]]);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    // red hazard band with rivets
    ctx.save(); ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.clip();
    ctx.fillStyle = "#b3262b"; ctx.fillRect(-r, -r * 0.16, r * 2, r * 0.32);
    ctx.fillStyle = radial(ctx, 0, 0, r * 0.4, r, [[0, "rgba(0,0,0,0)"], [1, "rgba(0,0,0,0.55)"]]);
    ctx.fillRect(-r, -r * 0.16, r * 2, r * 0.32);
    ctx.fillStyle = "rgba(255,255,255,0.25)"; ctx.fillRect(-r, -r * 0.16, r * 2, r * 0.04);
    for (var i = -3; i <= 3; i++) { ctx.fillStyle = "#c9ced6"; ctx.beginPath(); ctx.arc(i * r * 0.28, 0, r * 0.045, 0, TAU); ctx.fill(); }
    ctx.restore();
    ctx.fillStyle = radial(ctx, -r * 0.42, -r * 0.48, 0, r * 0.3, [[0, "rgba(255,255,255,0.8)"], [1, "rgba(255,255,255,0)"]]);
    ctx.fillRect(-r, -r, r, r);
    // fuse cap and braided fuse
    ctx.fillStyle = radial(ctx, r * 0.45, -r * 0.8, 0, r * 0.25, [[0, "#9aa3ad"], [1, "#3a4048"]]);
    ctx.beginPath(); ctx.ellipse(r * 0.48, -r * 0.82, r * 0.2, r * 0.12, 0.55, 0, TAU); ctx.fill();
    ctx.strokeStyle = "#8a7356"; ctx.lineWidth = Math.max(2, r * 0.09); ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(r * 0.52, -r * 0.86); ctx.quadraticCurveTo(r * 0.95, -r * 1.3, r * 0.62, -r * 1.45); ctx.stroke();
    ctx.strokeStyle = "rgba(40,25,10,0.5)"; ctx.lineWidth = Math.max(1, r * 0.03);
    ctx.setLineDash([r * 0.06, r * 0.06]);
    ctx.beginPath(); ctx.moveTo(r * 0.52, -r * 0.86); ctx.quadraticCurveTo(r * 0.95, -r * 1.3, r * 0.62, -r * 1.45); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    // sputtering spark, drawn unrotated so it glows the same from every angle
    var fx = it.x + Math.cos(it.rot * 0.3) * r * 0.62 - Math.sin(it.rot * 0.3) * -r * 1.45;
    var fy = it.y + Math.sin(it.rot * 0.3) * r * 0.62 + Math.cos(it.rot * 0.3) * -r * 1.45;
    var fl = 0.75 + 0.25 * Math.sin(S.time * 40);
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    ctx.drawImage(EMBER, fx - r * 0.5 * fl, fy - r * 0.5 * fl, r * fl, r * fl);
    for (var s = 0; s < 5; s++) {
      var sa = S.time * 13 + s * 1.3, sl = r * (0.2 + ((S.time * 7 + s * 0.37) % 1) * 0.35);
      ctx.strokeStyle = "rgba(255,220,150," + (0.8 - ((S.time * 7 + s * 0.37) % 1) * 0.7) + ")"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx + Math.cos(sa) * sl, fy + Math.sin(sa) * sl); ctx.stroke();
    }
    ctx.restore();
  }

  function drawTrail(ctx) {
    if (trail.length < 2) return;
    var now = performance.now();
    ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.lineCap = "round";
    for (var i = 1; i < trail.length; i++) {
      var a = trail[i - 1], b = trail[i];
      var life = 1 - (now - b.t) / 160;
      if (life <= 0) continue;
      var w = 2 + 9 * life * (i / trail.length);
      ctx.strokeStyle = "rgba(127,227,240," + (0.22 * life) + ")";
      ctx.lineWidth = w + 12;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = "rgba(240,252,255," + (0.95 * life) + ")";
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.restore();
  }

  /* --- a dark walnut table under a warm lamp, cached per screen size --- */
  var bgC = null, bgKey = "";
  function backdrop(W, H) {
    var d = dprNow(), key = W + "x" + H + ":" + d;
    if (bgC && bgKey === key) return bgC;
    bgKey = key;
    bgC = mk(W * d, H * d);
    var x = bgC.getContext("2d"), rnd = makeRng(4321);
    x.scale(d, d);
    var pw = Math.max(110, Math.min(220, W / 6)), n = Math.ceil(W / pw) + 1;
    for (var p = 0; p < n; p++) {
      var x0 = p * pw, tone = 0.85 + rnd() * 0.3;
      var base = x.createLinearGradient(x0, 0, x0 + pw, 0);
      base.addColorStop(0, "rgb(" + Math.round(64 * tone) + "," + Math.round(40 * tone) + "," + Math.round(24 * tone) + ")");
      base.addColorStop(0.5, "rgb(" + Math.round(78 * tone) + "," + Math.round(50 * tone) + "," + Math.round(30 * tone) + ")");
      base.addColorStop(1, "rgb(" + Math.round(58 * tone) + "," + Math.round(36 * tone) + "," + Math.round(21 * tone) + ")");
      x.fillStyle = base; x.fillRect(x0, 0, pw, H);
      x.save(); x.beginPath(); x.rect(x0, 0, pw, H); x.clip();
      // flowing grain lines
      for (var g = 0; g < 46; g++) {
        var gx = x0 + rnd() * pw, amp = 2 + rnd() * 7, fr = 0.004 + rnd() * 0.012, ph = rnd() * 6;
        x.strokeStyle = rnd() < 0.6 ? "rgba(30,16,6," + (0.12 + rnd() * 0.2) + ")" : "rgba(160,110,60," + (0.05 + rnd() * 0.08) + ")";
        x.lineWidth = 0.6 + rnd() * 1.8;
        x.beginPath();
        for (var y = -10; y <= H + 10; y += 12) { var xx = gx + Math.sin(y * fr + ph) * amp + Math.sin(y * fr * 3.1) * amp * 0.3; if (y === -10) x.moveTo(xx, y); else x.lineTo(xx, y); }
        x.stroke();
      }
      // a knot or two with grain swirling around it
      if (rnd() < 0.7) {
        var kx = x0 + pw * (0.3 + rnd() * 0.4), ky = rnd() * H, kr = 6 + rnd() * 10;
        for (var ring = 5; ring >= 1; ring--) {
          x.strokeStyle = "rgba(30,15,5," + (0.15 + ring * 0.03) + ")"; x.lineWidth = 1.2;
          x.beginPath(); x.ellipse(kx, ky, kr * ring * 0.55, kr * ring * 1.5, 0, 0, TAU); x.stroke();
        }
        x.fillStyle = "rgba(25,12,4,0.7)"; x.beginPath(); x.ellipse(kx, ky, kr * 0.5, kr * 0.9, 0, 0, TAU); x.fill();
      }
      x.restore();
      // plank gap: dark groove with a lit edge
      x.fillStyle = "rgba(10,5,2,0.85)"; x.fillRect(x0 - 1.5, 0, 3, H);
      x.fillStyle = "rgba(200,150,100,0.12)"; x.fillRect(x0 + 1.5, 0, 1, H);
    }
    // warm lamp from above, falling off into darkness
    x.fillStyle = radial(x, W * 0.5, -H * 0.1, 0, Math.max(W, H) * 0.95, [[0, "rgba(255,200,140,0.20)"], [0.5, "rgba(255,170,100,0.05)"], [1, "rgba(0,0,0,0)"]]);
    x.fillRect(0, 0, W, H);
    x.fillStyle = radial(x, W * 0.5, H * 0.45, Math.min(W, H) * 0.3, Math.max(W, H) * 0.8, [[0, "rgba(0,0,0,0)"], [1, "rgba(0,0,0,0.68)"]]);
    x.fillRect(0, 0, W, H);
    // varnish sheen streak
    var sh = x.createLinearGradient(0, 0, W, H);
    sh.addColorStop(0, "rgba(255,230,200,0)"); sh.addColorStop(0.45, "rgba(255,230,200,0.04)"); sh.addColorStop(0.55, "rgba(255,230,200,0)");
    x.fillStyle = sh; x.fillRect(0, 0, W, H);
    return bgC;
  }
  function drawBackdrop(ctx, W, H) { ctx.drawImage(backdrop(W, H), 0, 0, W, H); }

  function render(ctx, W, H) {
    drawBackdrop(ctx, W, H);
    if (G) {
      G.stains.forEach(function (s) {
        ctx.globalAlpha = Math.min(0.55, s.t / 3.5 * 0.55);
        var sp = splatSprite(s.color), sz = s.r * 2.6;
        ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.seed % TAU);
        ctx.drawImage(sp, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      });
      ctx.globalAlpha = 1;
      G.halves.forEach(function (h) { drawHalf(ctx, h); });
      G.items.forEach(function (it) { if (it.bomb) drawBomb(ctx, it); else drawFruit(ctx, it.kind, it.x, it.y, it.r, it.rot); });
      G.drops.forEach(function (dr) {
        ctx.globalAlpha = Math.min(1, dr.t * 2);
        var s2 = dr.r * 2.4;
        ctx.drawImage(dropSprite(dr.color), dr.x - s2 / 2, dr.y - s2 / 2, s2, s2);
      });
      ctx.globalAlpha = 1;
      G.texts.forEach(function (t) {
        ctx.globalAlpha = Math.min(1, t.t * 2);
        ctx.font = "800 " + (t.big ? 30 : 20) + "px system-ui, sans-serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = "rgba(0,0,0,0.55)"; ctx.fillText(t.text, t.x + 1.5, t.y + 2);
        ctx.fillStyle = t.color; ctx.fillText(t.text, t.x, t.y);
      });
      ctx.globalAlpha = 1;
      if (G.bombHit) {
        var k = 1 - G.bombHit.t / 0.9;
        ctx.fillStyle = "rgba(255,240,220," + Math.max(0, 0.75 - k) + ")";
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = "rgba(255,184,107," + (1 - k) + ")"; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(G.bombHit.x, G.bombHit.y, 40 + k * Math.max(W, H) * 0.6, 0, 7); ctx.stroke();
      }
      if (G.flash > 0) { ctx.fillStyle = "rgba(255,90,90," + G.flash * 0.4 + ")"; ctx.fillRect(0, 0, W, H); }
      drawHud(ctx, W);
    } else {
      // menu: a few drifting fruit for flavor
      for (var m = 0; m < 6; m++) {
        var kx = W * (0.12 + m * 0.155), ky = H * 0.5 + Math.sin(S.time * 1.2 + m) * H * 0.18;
        drawFruit(ctx, KIND_LIST[m], kx, ky, baseR() * 0.9, S.time * 0.5 + m);
      }
    }
    drawTrail(ctx);
  }
  function drawHud(ctx, W) {
    ctx.textAlign = "left"; ctx.textBaseline = "top";
    ctx.fillStyle = "#e8ecf1"; ctx.font = "800 32px system-ui, sans-serif";
    ctx.fillText(String(G.score), 18, 12);
    ctx.fillStyle = "#8a93a0"; ctx.font = "600 13px system-ui, sans-serif";
    ctx.fillText("BEST " + Math.max(S.saved.best || 0, G.score), 20, 50);
    // lives as three fruit marks
    for (var i = 0; i < 3; i++) {
      var x = 26 + i * 28, y = 84;
      if (i < G.lives) drawFruit(ctx, "apple", x, y, 10, 0);
      else {
        ctx.strokeStyle = "#ff8a8a"; ctx.lineWidth = 3; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(x - 7, y - 7); ctx.lineTo(x + 7, y + 7); ctx.moveTo(x + 7, y - 7); ctx.lineTo(x - 7, y + 7); ctx.stroke();
      }
    }
  }

  function showMenu() {
    S.state = "menu";
    G = null;
    S.showOverlay({
      kicker: "BlizzardVerse · Arcade",
      title: "Orchard Slash",
      body:
        "<p>Fruit is flying! <b>Drag</b> the mouse or <b>swipe</b> to slice it mid-air.</p>" +
        "<ul><li>Each fruit is worth 10. Cut <b>3 or more</b> in one swipe for a combo bonus.</li>" +
        "<li>Let a fruit fall and you lose one of <b>3 lives</b>.</li>" +
        "<li>Never slice a <b>bomb</b> (dark, red-ringed) — it ends the run instantly.</li></ul>" +
        (S.saved.best ? "<p>Best score: <b>" + S.saved.best + "</b></p>" : ""),
      buttons: [{ label: "Start slicing", primary: true, id: "os-play", onClick: newGame }]
    });
  }

  // ---------- test hooks ----------
  window.__BV_TEST__ = {
    get state() {
      return G ? {
        mode: S.state, score: G.score, lives: G.lives, over: G.over, sliced: G.sliced, bestCombo: G.bestCombo, continued: !!G.continued,
        items: G.items.map(function (it) { return { id: it.id, x: it.x, y: it.y, r: it.r, bomb: it.bomb, kind: it.kind }; })
      } : { mode: S.state };
    },
    seed: function (n) { rng = makeRng(n); },
    start: function () { newGame(); },
    setAutoSpawn: function (on) { autoSpawn = !!on; if (G && !on) { G.pending = []; } },
    clear: function () { if (G) G.items = []; },
    spawnFruitAt: function (x, y, o) { o = o || {}; return spawnItem({ x: x, y: y, kind: o.kind || "orange", frozen: o.frozen !== false, vx: o.vx, vy: o.vy }).id; },
    spawnBombAt: function (x, y, o) { o = o || {}; return spawnItem({ x: x, y: y, bomb: true, frozen: o.frozen !== false, vx: o.vx, vy: o.vy }).id; },
    /** Drop a live fruit below the screen edge so it counts as missed. */
    dropFruit: function () { var it = spawnItem({ x: S.W / 2, y: S.H + 5, kind: "lime", vy: 50 }); it.rising = false; return it.id; }
  };

  S.start();
  showMenu();
})();
