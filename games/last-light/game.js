/* Last Light — original top-down night survival shooter for BlizzardVerse. */
(function () {
  "use strict";

  var WW = 2400, WH = 1600;
  var ZT = {
    shambler: { hp: 40, spd: 62, r: 16, dmg: 12, pts: 10, body: "#5f7a5c", head: "#7f9a77" },
    runner: { hp: 22, spd: 138, r: 13, dmg: 8, pts: 15, body: "#8a8456", head: "#aaa26c" },
    brute: { hp: 190, spd: 46, r: 25, dmg: 25, pts: 40, body: "#6e5450", head: "#8d6b66" },
    spitter: { hp: 45, spd: 72, r: 15, dmg: 10, pts: 25, body: "#4f7a74", head: "#6fa39b" }
  };
  var MAG = 15, RELOAD = 1.25, FIRE = 0.115, BULLET_SPD = 1100, BULLET_DMG = 20;

  var rng = makeRng(Date.now() & 0xffffffff);
  var G = null;
  var obstacles = [], lamps = [], patches = [];
  var keys = {};
  var mouse = { x: 0, y: 0, down: false, seen: false };
  var touch = { move: null, aim: null, used: false };
  var autoWaves = true;
  var dark = document.createElement("canvas"), dctx = dark.getContext("2d");
  var lightC = document.createElement("canvas"), lctx = lightC.getContext("2d");
  var cam = { x: 0, y: 0, s: 1 };
  var R3 = null, view = "iso"; // 3D renderer (null = 2D fallback) and camera view: "iso" | "tps"

  var S = createShell({
    slug: "last-light",
    title: "Last Light",
    onResize: function (w, h) { sizeLight(); cam.s = Math.max(0.7, Math.min(1.35, Math.min(w, h) / 540)); if (R3) R3.resize(); },
    onQuality: function () { sizeLight(); },
    onRestart: function () { newGame(); },
    onInit: function () { if (R3 && (S.saved.view === "tps" || S.saved.view === "iso") && S.saved.view !== view) setView(S.saved.view, true); if (S.state === "menu") showMenu(); },
    onPause: function () { keys = {}; mouse.down = false; touch.move = touch.aim = null; unlockPointer(); },
    update: update,
    render: render
  });

  // ---------- world ----------
  (function buildWorld() {
    var wr = makeRng(4242);
    var tries = 0;
    while (obstacles.length < 22 && tries++ < 400) {
      var w = wr.range(50, 190), h = wr.range(50, 150);
      if (wr() < 0.3) { w = wr.range(160, 260); h = wr.range(36, 50); }
      var o = { x: wr.range(60, WW - 60 - w), y: wr.range(60, WH - 60 - h), w: w, h: h, kind: wr.int(3) };
      if (Math.hypot(o.x + w / 2 - WW / 2, o.y + h / 2 - WH / 2) < 260) continue;
      var clash = obstacles.some(function (b) { return o.x < b.x + b.w + 90 && o.x + o.w + 90 > b.x && o.y < b.y + b.h + 90 && o.y + o.h + 90 > b.y; });
      if (!clash) obstacles.push(o);
    }
    for (var i = 0; i < 7; i++) lamps.push({ x: wr.range(150, WW - 150), y: wr.range(150, WH - 150), r: wr.range(110, 160), ph: wr() * 10 });
    for (var j = 0; j < 140; j++) patches.push({ x: wr() * WW, y: wr() * WH, r: wr.range(20, 90), k: wr.int(3) });
  })();

  function newGame() {
    G = {
      p: { x: WW / 2, y: WH / 2, r: 15, hp: 100, angle: 0, vx: 0, vy: 0, hurt: 0 },
      mag: MAG, reserve: 75, reloadT: 0, fireT: 0, flash: 0,
      zombies: [], bullets: [], spits: [], pickups: [], splats: [], texts: [], fx: [],
      parts: [], decals: [], drops: [], corpses: [], shake: 0, flashSeed: 1,
      wave: 0, queue: 0, spawnT: 0, breakT: 2.2, score: 0, kills: 0, over: false, time: 0, shots: 0, hits: 0, nextId: 1,
      banner: { text: "Survive the night", t: 2.2 }
    };
    keys = {}; mouse.down = false; touch.move = touch.aim = null;
    S.begin();
  }

  // ---------- helpers ----------
  function circleRect(x, y, r, o) {
    var cx = Math.max(o.x, Math.min(x, o.x + o.w)), cy = Math.max(o.y, Math.min(y, o.y + o.h));
    var dx = x - cx, dy = y - cy;
    return dx * dx + dy * dy < r * r ? { dx: dx, dy: dy, cx: cx, cy: cy } : null;
  }
  function resolve(ent) {
    for (var i = 0; i < obstacles.length; i++) {
      var o = obstacles[i], h = circleRect(ent.x, ent.y, ent.r, o);
      if (!h) continue;
      var d = Math.hypot(h.dx, h.dy);
      if (d > 0.001) { var push = ent.r - d; ent.x += h.dx / d * push; ent.y += h.dy / d * push; }
      else {
        // centre inside the rect: push out along the shortest axis
        var l = ent.x - o.x, rgt = o.x + o.w - ent.x, t = ent.y - o.y, b = o.y + o.h - ent.y, m = Math.min(l, rgt, t, b);
        if (m === l) ent.x = o.x - ent.r; else if (m === rgt) ent.x = o.x + o.w + ent.r; else if (m === t) ent.y = o.y - ent.r; else ent.y = o.y + o.h + ent.r;
      }
    }
    ent.x = Math.max(ent.r, Math.min(WW - ent.r, ent.x));
    ent.y = Math.max(ent.r, Math.min(WH - ent.r, ent.y));
  }
  function pointInObstacle(x, y, pad) {
    pad = pad || 0;
    return obstacles.some(function (o) { return x > o.x - pad && x < o.x + o.w + pad && y > o.y - pad && y < o.y + o.h + pad; });
  }
  function toScreen(x, y) { return { x: (x - cam.x) * cam.s, y: (y - cam.y) * cam.s }; }
  function toWorld(sx, sy) { return { x: sx / cam.s + cam.x, y: sy / cam.s + cam.y }; }

  // ---------- spawning ----------
  function waveCount(w) { return 6 + 3 * w; }
  function pickType(w, i) {
    if (w >= 3 && i % 7 === 3) return "brute";
    if (w >= 4 && i % 6 === 5) return "spitter";
    if (w >= 2 && i % 4 === 1) return "runner";
    if (w >= 6 && i % 5 === 2) return "runner";
    return "shambler";
  }
  function spawnZombie(type, x, y, frozen) {
    var Z = ZT[type], hp = Math.round(Z.hp * (1 + 0.08 * Math.max(0, G.wave - 1)));
    var z = { id: G.nextId++, type: type, x: x, y: y, r: Z.r, hp: hp, maxHp: hp, hitT: 0, atkT: 0, spitT: 1.5 + rng() * 1.5, wob: rng() * 6.28, frozen: !!frozen, angle: 0 };
    G.zombies.push(z);
    return z;
  }
  function spawnFromEdge(type) {
    for (var tries = 0; tries < 30; tries++) {
      var a = rng() * Math.PI * 2, d = rng.range(620, 820);
      var x = G.p.x + Math.cos(a) * d, y = G.p.y + Math.sin(a) * d;
      if (x < 30 || y < 30 || x > WW - 30 || y > WH - 30) continue;
      if (pointInObstacle(x, y, 30)) continue;
      return spawnZombie(type, x, y);
    }
    // fallback: a world corner far from the player
    var cx = G.p.x < WW / 2 ? WW - 60 : 60, cy = G.p.y < WH / 2 ? WH - 60 : 60;
    return spawnZombie(type, cx, cy);
  }
  function dropPickup(kind, x, y) {
    G.pickups.push({ kind: kind, x: x, y: y, t: 22, bob: rng() * 6 });
  }
  function nearbyFreeSpot(cx, cy, minD, maxD) {
    for (var i = 0; i < 30; i++) {
      var a = rng() * 6.28, d = rng.range(minD, maxD), x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
      if (x > 60 && y > 60 && x < WW - 60 && y < WH - 60 && !pointInObstacle(x, y, 24)) return { x: x, y: y };
    }
    return { x: cx, y: cy };
  }

  // ---------- update ----------
  function update(dt) {
    if (!G || G.over) return;
    G.time += dt;
    var p = G.p;
    // waves
    if (autoWaves) {
      if (G.queue <= 0 && G.zombies.length === 0) {
        if (G.breakT > 0) {
          G.breakT -= dt;
          if (G.breakT <= 0) {
            G.wave++;
            G.queue = waveCount(G.wave);
            G.spawnIdx = 0;
            G.spawnT = 0.5;
            G.banner = { text: "Wave " + G.wave, t: 1.8 };
            S.tone(110, 0.8, { type: "sawtooth", vol: 0.06, slide: 70 });
          }
        }
      }
      if (G.queue > 0) {
        G.spawnT -= dt;
        if (G.spawnT <= 0) {
          spawnFromEdge(pickType(G.wave, G.spawnIdx++));
          G.queue--;
          G.spawnT = Math.max(0.22, 0.75 - G.wave * 0.04) * (0.6 + rng() * 0.8);
        }
      }
    }
    // movement
    var mx = 0, my = 0;
    if (keys.a || keys.arrowleft) mx -= 1;
    if (keys.d || keys.arrowright) mx += 1;
    if (keys.w || keys.arrowup) my -= 1;
    if (keys.s || keys.arrowdown) my += 1;
    if (touch.move) {
      var tdx = touch.move.x - touch.move.ox, tdy = touch.move.y - touch.move.oy, tl = Math.hypot(tdx, tdy);
      if (tl > 6) { var k = Math.min(1, tl / 55); mx = tdx / tl * k; my = tdy / tl * k; }
    }
    var ml = Math.hypot(mx, my);
    if (ml > 1) { mx /= ml; my /= ml; }
    var tps = R3 && view === "tps";
    if (tps) { // third person: W walks where the camera looks
      var yw = R3.yaw, fx = Math.cos(yw), fy = Math.sin(yw), fwd = -my, side = mx;
      mx = fx * fwd - fy * side; my = fy * fwd + fx * side;
    }
    var speed = 235;
    p.x += mx * speed * dt; p.y += my * speed * dt;
    resolve(p);
    if (p.hurt > 0) p.hurt -= dt;
    // camera (needed before aim conversion)
    updateCamera();
    // aim
    var firing = false;
    if (touch.aim) {
      var adx = touch.aim.x - touch.aim.ox, ady = touch.aim.y - touch.aim.oy, al = Math.hypot(adx, ady);
      if (tps) { R3.turn(adx / 56 * 2.4 * dt, 0); p.angle = R3.aimAngle(p); }
      else if (al > 10) { p.angle = Math.atan2(ady, adx); }
      firing = al > 22;
    } else if (tps) {
      if (!R3.locked && mouse.seen) R3.steer(mouse.x, dt);
      p.angle = R3.aimAngle(p);
      firing = mouse.down;
    } else if (mouse.seen) {
      var mw = R3 ? R3.pick(mouse.x, mouse.y) : toWorld(mouse.x, mouse.y);
      p.angle = Math.atan2(mw.y - p.y, mw.x - p.x);
      firing = mouse.down;
    }
    // weapon
    G.fireT -= dt;
    if (G.hitMark > 0) G.hitMark -= dt;
    if (G.flash > 0) G.flash -= dt;
    if (G.reloadT > 0) {
      G.reloadT -= dt;
      if (G.reloadT <= 0) finishReload();
    } else if (firing && G.fireT <= 0) {
      if (G.mag > 0) shoot();
      else startReload();
    }
    // bullets
    for (var b = G.bullets.length - 1; b >= 0; b--) {
      var bu = G.bullets[b];
      var nx = bu.x + bu.vx * dt, ny = bu.y + bu.vy * dt;
      var hit = null, hitD = Infinity;
      for (var zi = 0; zi < G.zombies.length; zi++) {
        var z = G.zombies[zi];
        var d = segCircle(bu.x, bu.y, nx, ny, z.x, z.y, z.r + 2);
        if (d !== null && d < hitD) { hitD = d; hit = z; }
      }
      bu.life -= dt;
      if (hit) {
        G.hits++;
        hurtZombie(hit, BULLET_DMG, bu.vx, bu.vy);
        G.bullets.splice(b, 1);
        continue;
      }
      if (pointInObstacle(nx, ny, 0) || bu.life <= 0 || nx < 0 || ny < 0 || nx > WW || ny > WH) {
        if (pointInObstacle(nx, ny, 0)) {
          G.fx.push({ kind: "spark", x: nx, y: ny, t: 0.15 });
          for (var ch = 0; ch < 4; ch++) G.parts.push({ k: "d", x: nx, y: ny, vx: (rng() - 0.5) * 160 - bu.vx * 0.08, vy: (rng() - 0.5) * 160 - bu.vy * 0.08, z: 2, vz: 30 + rng() * 50, sz: 1 + rng() * 1.5, t: 0.7 });
        }
        G.bullets.splice(b, 1);
        continue;
      }
      bu.px = bu.x; bu.py = bu.y; bu.x = nx; bu.y = ny;
    }
    // zombies
    G.zombies.forEach(function (z) {
      var Z = ZT[z.type];
      if (z.hitT > 0) z.hitT -= dt;
      if (z.atkT > 0) z.atkT -= dt;
      var dx = p.x - z.x, dy = p.y - z.y, dist = Math.hypot(dx, dy) || 1;
      z.angle = Math.atan2(dy, dx);
      if (z.frozen) return;
      var want = 1;
      if (z.type === "spitter") {
        if (dist < 220) want = -0.6; else if (dist < 300) want = 0;
        z.spitT -= dt;
        if (z.spitT <= 0 && dist < 520) {
          z.spitT = 2.4;
          G.spits.push({ x: z.x, y: z.y, vx: dx / dist * 270, vy: dy / dist * 270, life: 2.5 });
          S.tone(240, 0.15, { type: "sine", vol: 0.04, slide: 120 });
        }
      }
      var sp = Z.spd * (z.knock > 0 ? 0.3 : 1);
      if (z.knock > 0) z.knock -= dt;
      var sx = 0, sy = 0;
      // separation
      G.zombies.forEach(function (o) {
        if (o === z) return;
        var ox = z.x - o.x, oy = z.y - o.y, od = Math.hypot(ox, oy), min = z.r + o.r;
        if (od < min && od > 0.01) { sx += ox / od * (min - od); sy += oy / od * (min - od); }
      });
      var wobble = Math.sin(G.time * 2 + z.wob) * 0.35;
      var ca = Math.cos(wobble), sa = Math.sin(wobble);
      var ux = dx / dist, uy = dy / dist;
      var wx = ux * ca - uy * sa, wy = ux * sa + uy * ca;
      z.x += wx * sp * want * dt + sx * 0.5;
      z.y += wy * sp * want * dt + sy * 0.5;
      resolve(z);
      if (dist < z.r + p.r + 2 && z.atkT <= 0) {
        z.atkT = 0.85;
        damagePlayer(Z.dmg, z.x, z.y);
      }
    });
    // spit
    for (var s = G.spits.length - 1; s >= 0; s--) {
      var sp2 = G.spits[s];
      sp2.x += sp2.vx * dt; sp2.y += sp2.vy * dt; sp2.life -= dt;
      if (Math.hypot(sp2.x - p.x, sp2.y - p.y) < p.r + 6) { G.spits.splice(s, 1); damagePlayer(ZT.spitter.dmg, sp2.x, sp2.y); continue; }
      if (sp2.life <= 0 || pointInObstacle(sp2.x, sp2.y)) G.spits.splice(s, 1);
    }
    if (G.over) return;
    // pickups
    for (var q = G.pickups.length - 1; q >= 0; q--) {
      var pk = G.pickups[q];
      pk.t -= dt;
      if (Math.hypot(pk.x - p.x, pk.y - p.y) < p.r + 16) {
        if (pk.kind === "health") { p.hp = Math.min(100, p.hp + 35); G.texts.push({ x: pk.x, y: pk.y, text: "+35 HP", t: 1, color: "#8fd694" }); S.tone(660, 0.15, { type: "triangle", vol: 0.1 }); S.tone(990, 0.2, { type: "triangle", vol: 0.08, delay: 0.08 }); }
        else { G.reserve += 30; G.texts.push({ x: pk.x, y: pk.y, text: "+30 AMMO", t: 1, color: "#ffb86b" }); S.tone(440, 0.08, { type: "square", vol: 0.05 }); S.tone(560, 0.08, { type: "square", vol: 0.05, delay: 0.07 }); }
        G.pickups.splice(q, 1);
        continue;
      }
      if (pk.t <= 0) G.pickups.splice(q, 1);
    }
    // wave end bonus
    if (autoWaves && G.wave > 0 && G.queue <= 0 && G.zombies.length === 0 && G.breakT <= 0) {
      var bonus = 100 * G.wave;
      G.score += bonus;
      S.setScore(G.score);
      G.banner = { text: "Wave " + G.wave + " survived  +" + bonus, t: 2.4 };
      G.breakT = 4;
      var a1 = nearbyFreeSpot(p.x, p.y, 120, 300); dropPickup("ammo", a1.x, a1.y);
      if (p.hp < 80) { var a2 = nearbyFreeSpot(p.x, p.y, 120, 300); dropPickup("health", a2.x, a2.y); }
      if (G.wave >= 5) S.achieve("wave-5", "Long Night");
      if (G.wave >= 10) S.achieve("wave-10", "Until Dawn");
      [0, 3, 7].forEach(function (st, i) { S.tone(330 * Math.pow(2, st / 12), 0.3, { type: "triangle", vol: 0.07, delay: i * 0.12 }); });
      // Genuine transition: the wave is cleared and the next one has not started (4 s break).
      // The host may run an H5 interstitial here (it pauses + mutes us); otherwise nothing happens.
      if (window.BV && typeof BV.requestBreak === "function" && BV.canRequestBreak()) {
        BV.requestBreak({ type: "next", name: "wave-" + (G.wave + 1) });
      }
    }
    // fx
    for (var f = G.fx.length - 1; f >= 0; f--) { G.fx[f].t -= dt; if (G.fx[f].t <= 0) G.fx.splice(f, 1); }
    for (var t = G.texts.length - 1; t >= 0; t--) { G.texts[t].t -= dt; G.texts[t].y -= 30 * dt; if (G.texts[t].t <= 0) G.texts.splice(t, 1); }
    for (var sp3 = G.splats.length - 1; sp3 >= 0; sp3--) { G.splats[sp3].t -= dt; if (G.splats[sp3].t <= 0) G.splats.splice(sp3, 1); }
    if (G.banner) { G.banner.t -= dt; if (G.banner.t <= 0) G.banner = null; }
  }
  function updateCamera() {
    var vw = S.W / cam.s, vh = S.H / cam.s;
    cam.x = vw >= WW ? (WW - vw) / 2 : Math.max(0, Math.min(WW - vw, G.p.x - vw / 2));
    cam.y = vh >= WH ? (WH - vh) / 2 : Math.max(0, Math.min(WH - vh, G.p.y - vh / 2));
  }
  function segCircle(ax, ay, bx, by, cx, cy, r) {
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    var t = l2 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / l2)) : 0;
    var px = ax + dx * t - cx, py = ay + dy * t - cy;
    return px * px + py * py <= r * r ? t : null;
  }
  function shoot() {
    var p = G.p;
    G.mag--;
    G.shots++;
    G.fireT = FIRE;
    G.flash = 0.06;
    G.flashSeed = 1 + rng.int(1e6);
    G.shake = Math.max(G.shake, 1.3);
    var a = p.angle + (rng() - 0.5) * 0.05;
    var mx = p.x + Math.cos(p.angle) * (p.r + 14), my = p.y + Math.sin(p.angle) * (p.r + 14);
    var q = Q();
    if (q.casings) { // brass ejected to the right
      var ea = p.angle + Math.PI / 2 + (rng() - 0.5) * 0.6, es = 90 + rng() * 60;
      G.parts.push({ k: "c", x: p.x + Math.cos(p.angle) * p.r * 0.9, y: p.y + Math.sin(p.angle) * p.r * 0.9, vx: Math.cos(ea) * es - Math.cos(p.angle) * 20, vy: Math.sin(ea) * es - Math.sin(p.angle) * 20, z: 12, vz: 70 + rng() * 40, rot: rng() * 6, vr: (rng() - 0.5) * 40, t: 5 });
    }
    if (q.smoke) G.parts.push({ k: "s", x: p.x + Math.cos(p.angle) * (p.r * 2.5), y: p.y + Math.sin(p.angle) * (p.r * 2.5), vx: Math.cos(p.angle) * 40, vy: Math.sin(p.angle) * 40, t: 0.7, m: 0.7, rad: 5 });
    capParts();
    G.bullets.push({ x: mx, y: my, px: mx, py: my, vx: Math.cos(a) * BULLET_SPD, vy: Math.sin(a) * BULLET_SPD, life: 0.8 });
    S.noise(0.08, { freq: 1800, vol: 0.18 });
    S.tone(160, 0.07, { type: "square", vol: 0.06, slide: 60 });
    if (G.mag === 0) startReload();
  }
  function startReload() {
    if (G.reloadT > 0 || G.mag >= MAG) return;
    if (G.reserve <= 0) {
      G.reloadT = 2.2; G.scavenge = true;
      G.texts.push({ x: G.p.x, y: G.p.y - 30, text: "Scavenging...", t: 1.2, color: "#ffb86b" });
    } else { G.reloadT = RELOAD; G.scavenge = false; }
    S.tone(300, 0.05, { type: "square", vol: 0.05 });
  }
  function finishReload() {
    G.reloadT = 0;
    if (G.scavenge) { G.mag = Math.max(G.mag, 6); G.scavenge = false; }
    else { var need = MAG - G.mag, take = Math.min(need, G.reserve); G.mag += take; G.reserve -= take; }
    S.tone(520, 0.05, { type: "square", vol: 0.05 });
    S.tone(760, 0.05, { type: "square", vol: 0.05, delay: 0.06 });
  }
  function hurtZombie(z, dmg, vx, vy) {
    z.hp -= dmg; z.hitT = 0.08;
    G.hitMark = 0.16; G.hitKill = z.hp <= 0;
    var l = Math.hypot(vx, vy) || 1;
    bloodBurst(z.x, z.y, vx, vy, Q().blood, 0.9, 260);
    if (z.type !== "brute") { z.x += vx / l * 6; z.y += vy / l * 6; z.knock = 0.08; }
    G.fx.push({ kind: "hit", x: z.x, y: z.y, t: 0.12 });
    if (z.hp <= 0) {
      var Z = ZT[z.type];
      G.zombies.splice(G.zombies.indexOf(z), 1);
      G.kills++;
      G.score += Z.pts;
      S.setScore(G.score);
      bloodBurst(z.x, z.y, vx, vy, Q().blood * 2, 1.7, 220);
      addDecal(G.decals, Q().pools, z.x + vx / l * 6, z.y + vy / l * 6, z.r * 3.4, art.blood.length);
      G.corpses.push({ x: z.x, y: z.y, a: Math.atan2(vy, vx), r: z.r, type: z.type, look: lookOf(z), t: 14 });
      if (G.corpses.length > 40) G.corpses.shift();
      capParts();
      G.texts.push({ x: z.x, y: z.y - 20, text: "+" + Z.pts, t: 0.8, color: "#e8ecf1" });
      S.noise(0.18, { freq: 400, vol: 0.12 });
      var roll = rng();
      if (roll < 0.13) dropPickup("ammo", z.x, z.y);
      else if (roll < 0.19) dropPickup("health", z.x, z.y);
      S.achieve("first-blood", "First Light");
      if (z.type === "brute") S.achieve("brute-down", "Big One Down");
      if (G.kills >= 100) S.achieve("kills-100", "Hundred Nights");
      if (G.score >= 5000) S.achieve("score-5000", "Beacon");
    } else S.tone(120, 0.04, { type: "sine", vol: 0.05 });
  }
  function damagePlayer(dmg, fx, fy) {
    var p = G.p;
    p.hp = Math.max(0, p.hp - dmg);
    p.hurt = 0.3;
    G.shake = 7;
    var dx = p.x - fx, dy = p.y - fy, d = Math.hypot(dx, dy) || 1;
    bloodBurst(p.x, p.y, dx, dy, Math.max(2, Q().blood - 1), 1.2, 150);
    p.x += dx / d * 10; p.y += dy / d * 10;
    resolve(p);
    S.tone(90, 0.2, { type: "sawtooth", vol: 0.12, slide: 60 });
    if (p.hp <= 0) die();
  }
  function die() {
    if (G.over) return;
    G.over = true;
    S.noise(1.2, { freq: 300, sweep: 60, vol: 0.25 });
    keys = {}; mouse.down = false; touch.move = touch.aim = null;
    // Optional "extra life": offered at most once per run, only when the host enabled the
    // rewarded placement for this game. The player decides in the host's prompt; the run
    // continues only if the ad was fully viewed. Otherwise the run ends exactly as before.
    if (!G.continued && window.BV && typeof BV.requestReward === "function" && BV.canRequestReward("extra-life")) {
      var run = G;
      run.awaitingReward = true;
      BV.requestReward({ name: "extra-life", label: "Get an extra life" }, function (r) {
        if (G !== run) return;
        run.awaitingReward = false;
        if (r && r.granted) revive(); else endRun();
      });
      return;
    }
    endRun();
  }
  /** Reward granted: back on your feet with 60 HP, nearby zombies pushed back. Marked as continued. */
  function revive() {
    var p = G.p;
    G.over = false;
    G.continued = true;
    p.hp = 60; p.hurt = 0;
    G.spits = [];
    G.zombies.forEach(function (z) {
      var dx = z.x - p.x, dy = z.y - p.y, d = Math.hypot(dx, dy) || 1;
      if (d < 220) { z.x = p.x + dx / d * 220; z.y = p.y + dy / d * 220; z.knock = 0.3; }
    });
    G.banner = { text: "Extra life", t: 1.8 };
    S.tone(523, 0.18, { type: "triangle", vol: 0.08 }); S.tone(784, 0.25, { type: "triangle", vol: 0.08, delay: 0.12 });
  }
  function endRun() {
    var acc = G.shots ? Math.round(G.hits / G.shots * 100) : 0;
    var stats = { wave: G.wave, kills: G.kills, accuracy: acc, seconds: Math.round(G.time) };
    if (G.continued) stats.continued = 1; // rewarded continue used: leaderboard integrity marker
    S.gameOver(G.score, {
      title: "The light went out",
      stats: stats,
      lines: [["Wave reached", G.wave], ["Zombies dropped", G.kills], ["Accuracy", acc + "%"], ["Survived", Math.floor(G.time / 60) + "m " + Math.round(G.time % 60) + "s"]],
      delay: 900
    });
  }

  // ---------- input ----------
  window.addEventListener("keydown", function (e) {
    var k = e.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowleft", "arrowright", "arrowup", "arrowdown", " "].indexOf(k) >= 0) e.preventDefault();
    keys[k] = true;
    if (k === "r" && G && S.state === "playing") startReload();
    if (k === "v" && R3 && !e.repeat) setView(view === "tps" ? "iso" : "tps");
    if (k === " " && G && S.state === "playing") mouse.down = true;
  });
  window.addEventListener("keyup", function (e) {
    var k = e.key.toLowerCase();
    keys[k] = false;
    if (k === " ") mouse.down = false;
  });
  window.addEventListener("blur", function () { keys = {}; mouse.down = false; });
  function reloadBtnRect() { return { x: S.W - 96, y: S.H - 190, w: 80, h: 44 }; }
  S.canvas.addEventListener("pointerdown", function (e) {
    S.focus();
    if (e.pointerType === "mouse") {
      mouse.seen = true; mouse.x = e.clientX; mouse.y = e.clientY;
      if (R3 && view === "tps" && S.state === "playing" && !R3.locked) lockPointer();
      if (e.button === 0) mouse.down = true;
      if (e.button === 2 && G && S.state === "playing") startReload();
      return;
    }
    touch.used = true;
    var rb = reloadBtnRect();
    if (e.clientX > rb.x && e.clientX < rb.x + rb.w && e.clientY > rb.y && e.clientY < rb.y + rb.h) { if (G) startReload(); return; }
    var st = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY };
    if (e.clientX < S.W / 2) { if (!touch.move) touch.move = st; }
    else if (!touch.aim) touch.aim = st;
    e.preventDefault();
  });
  S.canvas.addEventListener("pointermove", function (e) {
    if (e.pointerType === "mouse") {
      if (R3 && R3.locked) { if (S.state === "playing") R3.turn(e.movementX * 0.0024, e.movementY * 0.0016); return; }
      mouse.seen = true; mouse.x = e.clientX; mouse.y = e.clientY; return;
    }
    var st = touch.move && touch.move.id === e.pointerId ? touch.move : touch.aim && touch.aim.id === e.pointerId ? touch.aim : null;
    if (!st) return;
    st.x = e.clientX; st.y = e.clientY;
    // drag the stick base along so it never runs away
    var dx = st.x - st.ox, dy = st.y - st.oy, d = Math.hypot(dx, dy), max = 70;
    if (d > max) { st.ox = st.x - dx / d * max; st.oy = st.y - dy / d * max; }
  });
  function endTouch(e) {
    if (e.pointerType === "mouse") { if (e.button === 0) mouse.down = false; return; }
    if (touch.move && touch.move.id === e.pointerId) touch.move = null;
    if (touch.aim && touch.aim.id === e.pointerId) touch.aim = null;
  }
  function lockPointer() {
    try { var r = S.canvas.requestPointerLock && S.canvas.requestPointerLock(); if (r && r.catch) r.catch(function () {}); } catch (err) { /* not allowed here: the cursor steers instead */ }
  }
  function unlockPointer() { if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock(); }
  document.addEventListener("pointerlockchange", function () {
    var on = document.pointerLockElement === S.canvas;
    if (R3) R3.locked = on;
    if (!on && R3 && view === "tps" && S.state === "playing") S.pause(); // Esc released the mouse: pause like the menu key
  });
  S.canvas.addEventListener("pointerup", endTouch);
  S.canvas.addEventListener("pointercancel", endTouch);

  // ---------- quality ----------
  // "low" | "medium" | "high" from the host (S.quality). Gameplay is identical at every level.
  var QUALITY = {
    low: { lq: 0.3, shadows: false, fog: false, grain: false, vignette: false, grade: false, smoke: false, casings: false, blood: 2, drops: 50, pools: 24 },
    medium: { lq: 0.4, shadows: true, fog: false, grain: false, vignette: true, grade: true, smoke: false, casings: true, blood: 3, drops: 100, pools: 40 },
    high: { lq: 0.5, shadows: true, fog: true, grain: true, vignette: true, grade: true, smoke: true, casings: true, blood: 4, drops: 140, pools: 55 }
  };
  function Q() { return QUALITY[S.quality] || QUALITY.high; }
  function sizeLight() {
    var q = Q().lq;
    dark.width = lightC.width = Math.max(1, Math.round(S.W * S.dpr * q));
    dark.height = lightC.height = Math.max(1, Math.round(S.H * S.dpr * q));
  }

  // ---------- art (pre-rendered once) ----------
  function mk(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  function noiseCanvas(w, h, r, lo, hi) {
    var c = mk(w, h), x = c.getContext("2d"), id = x.createImageData(c.width, c.height), d = id.data;
    for (var i = 0; i < d.length; i += 4) { var v = lo + r() * (hi - lo); d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
    x.putImageData(id, 0, 0);
    return c;
  }
  var shadeCache = {};
  /** Mix a #rrggbb colour toward white (amt > 0) or black (amt < 0). */
  function shade(hex, amt) {
    var k = hex + amt, v = shadeCache[k];
    if (v) return v;
    var n = parseInt(hex.slice(1), 16), R = n >> 16, Gc = (n >> 8) & 255, B = n & 255, t = amt < 0 ? 0 : 255, p = Math.abs(amt);
    v = "rgb(" + Math.round(R + (t - R) * p) + "," + Math.round(Gc + (t - Gc) * p) + "," + Math.round(B + (t - B) * p) + ")";
    return (shadeCache[k] = v);
  }
  var art = {}, fogs = [];
  function buildArt() {
    var r = makeRng(9001);
    art.grain = noiseCanvas(256, 256, r, 0, 255);
    art.shadow = (function () {
      var c = mk(64, 64), g = c.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, "rgba(0,0,0,0.6)"); gr.addColorStop(0.6, "rgba(0,0,0,0.3)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return c;
    })();
    art.ground = buildGround();
    art.blood = []; for (var i = 0; i < 6; i++) art.blood.push(bloodSprite(makeRng(500 + i), 96, false));
    art.drops = []; for (var j = 0; j < 5; j++) art.drops.push(bloodSprite(makeRng(700 + j), 28, true));
    art.fog = fogSprite(makeRng(31));
    for (var f = 0; f < 9; f++) fogs.push({ x: r() * WW, y: r() * WH, s: 500 + r() * 600, vx: 5 + r() * 9 });
    obstacles.forEach(function (o) { o.spr = obstacleSprite(o); });
  }

  function buildGround(noLamps) {
    var c = mk(WW, WH), g = c.getContext("2d"), r = makeRng(1234);
    g.fillStyle = "#2a2c2e"; g.fillRect(0, 0, WW, WH);
    g.imageSmoothingEnabled = true;
    // large-scale mottling: small random fields scaled up smoothly (value noise)
    [[12, 8, 0.6], [48, 32, 0.45], [200, 134, 0.3]].forEach(function (o) {
      g.save(); g.globalAlpha = o[2]; g.globalCompositeOperation = "overlay";
      g.drawImage(noiseCanvas(o[0], o[1], r, 70, 200), 0, 0, WW, WH); g.restore();
    });
    // asphalt grain + aggregate
    g.save(); g.globalCompositeOperation = "overlay"; g.globalAlpha = 0.55;
    g.fillStyle = g.createPattern(art.grain, "repeat"); g.fillRect(0, 0, WW, WH); g.restore();
    for (var i = 0; i < 34000; i++) {
      g.fillStyle = r() < 0.55 ? "rgba(205,203,195," + (0.04 + r() * 0.1).toFixed(3) + ")" : "rgba(0,0,0," + (0.12 + r() * 0.2).toFixed(3) + ")";
      var sz = r() < 0.85 ? 1 : 2;
      g.fillRect(r() * WW, r() * WH, sz, sz);
    }
    var mid = WH / 2, roadH = 300, top = mid - roadH / 2, bot = mid + roadH / 2;
    // road: darker, smoother asphalt with polished tyre lanes
    g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(0, top, WW, roadH);
    [-100, -50, 50, 100].forEach(function (off) {
      var gr = g.createLinearGradient(0, mid + off - 16, 0, mid + off + 16);
      gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(0.5, "rgba(255,255,255,0.03)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, mid + off - 16, WW, 32);
    });
    // worn paint: short segments with random opacity and gaps
    function worn(x1, y1, x2, y2, w, rgb) {
      var len = Math.hypot(x2 - x1, y2 - y1), n = Math.max(1, Math.ceil(len / 6));
      g.lineWidth = w; g.lineCap = "butt";
      for (var k = 0; k < n; k++) {
        if (r() < 0.14) continue;
        var t0 = k / n, t1 = (k + 1) / n;
        g.strokeStyle = "rgba(" + rgb + "," + (0.1 + r() * 0.24).toFixed(3) + ")";
        g.beginPath(); g.moveTo(x1 + (x2 - x1) * t0, y1 + (y2 - y1) * t0); g.lineTo(x1 + (x2 - x1) * t1, y1 + (y2 - y1) * t1); g.stroke();
      }
    }
    var YEL = "214,168,58", WHT = "222,222,212";
    worn(0, mid - 5, WW, mid - 5, 4, YEL); worn(0, mid + 5, WW, mid + 5, 4, YEL);
    for (var x = 20; x < WW; x += 130) { worn(x, mid - 75, x + 64, mid - 75, 4, WHT); worn(x + 50, mid + 75, x + 114, mid + 75, 4, WHT); }
    worn(0, top + 10, WW, top + 10, 4, WHT); worn(0, bot - 10, WW, bot - 10, 4, WHT);
    // crosswalk
    for (var cw = 0; cw < 9; cw++) worn(1180 + cw * 22, top + 22, 1180 + cw * 22, bot - 22, 12, WHT);
    // parking stalls above and below the road
    for (var px = 70; px < WW - 60; px += 108) {
      worn(px, top - 40, px, top - 220, 3, WHT);
      worn(px, bot + 40, px, bot + 220, 3, WHT);
    }
    // sidewalks: concrete slabs, joints and a curb with a shadow
    function sidewalk(y0, h, curbY, shadowY) {
      g.fillStyle = "rgba(128,126,118,0.17)"; g.fillRect(0, y0, WW, h);
      g.strokeStyle = "rgba(0,0,0,0.38)"; g.lineWidth = 2;
      for (var sx = 0; sx < WW; sx += 96) { g.beginPath(); g.moveTo(sx, y0); g.lineTo(sx, y0 + h); g.stroke(); }
      g.beginPath(); g.moveTo(0, y0 + h / 2); g.lineTo(WW, y0 + h / 2); g.stroke();
      g.fillStyle = "rgba(160,158,150,0.24)"; g.fillRect(0, curbY, WW, 8);
      g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(0, shadowY, WW, 4);
      for (var d = 140; d < WW; d += 520) { // storm drains
        g.fillStyle = "#111315"; g.fillRect(d, curbY - 2, 46, 12);
        g.fillStyle = "rgba(90,90,88,0.5)"; for (var sl = 0; sl < 7; sl++) g.fillRect(d + 3 + sl * 6.2, curbY, 2, 8);
      }
    }
    sidewalk(0, 92, 84, 92);
    sidewalk(WH - 92, 92, WH - 92, WH - 96);
    // cracks: random walks with occasional branches
    for (var c2 = 0; c2 < 190; c2++) {
      var cx = r() * WW, cy = r() * WH, a = r() * 6.28, n2 = 6 + r() * 20;
      g.strokeStyle = "rgba(0,0,0," + (0.35 + r() * 0.35).toFixed(3) + ")"; g.lineWidth = 0.8 + r() * 1.5; g.lineJoin = "round";
      g.beginPath(); g.moveTo(cx, cy);
      for (var s2 = 0; s2 < n2; s2++) {
        a += (r() - 0.5) * 1.1; cx += Math.cos(a) * (6 + r() * 10); cy += Math.sin(a) * (6 + r() * 10); g.lineTo(cx, cy);
        if (r() < 0.12) {
          var ba = a + (r() < 0.5 ? 1 : -1) * (0.6 + r()), bx = cx, by = cy;
          for (var b2 = 0; b2 < 4; b2++) { bx += Math.cos(ba) * 7; by += Math.sin(ba) * 7; ba += r() - 0.5; g.lineTo(bx, by); }
          g.moveTo(cx, cy);
        }
      }
      g.stroke();
    }
    // oil stains
    for (var o2 = 0; o2 < 80; o2++) {
      var ox = r() * WW, oy = r() * WH, orr = 10 + r() * 46;
      g.save(); g.translate(ox, oy); g.rotate(r() * 3); g.scale(1, 0.45 + r() * 0.5);
      var og = g.createRadialGradient(0, 0, 0, 0, 0, orr);
      og.addColorStop(0, "rgba(4,4,5," + (0.3 + r() * 0.3).toFixed(3) + ")"); og.addColorStop(1, "rgba(4,4,5,0)");
      g.fillStyle = og; g.beginPath(); g.arc(0, 0, orr, 0, 7); g.fill(); g.restore();
    }
    // skid marks
    for (var t2 = 0; t2 < 16; t2++) {
      var tx = r() * WW, ty = r() * WH, ta = r() * 6.28, tl = 150 + r() * 320, bend = (r() - 0.5) * 0.005;
      for (var side = -1; side <= 1; side += 2) {
        var x0 = tx - Math.sin(ta) * side * 10, y0 = ty + Math.cos(ta) * side * 10, aa = ta;
        g.strokeStyle = "rgba(0,0,0,0.2)"; g.lineWidth = 7; g.beginPath(); g.moveTo(x0, y0);
        for (var q = 0; q < tl; q += 10) { aa += bend * 10; x0 += Math.cos(aa) * 10; y0 += Math.sin(aa) * 10; g.lineTo(x0, y0); }
        g.stroke();
      }
    }
    // puddles: dark, slightly reflective water
    for (var p2 = 0; p2 < 18; p2++) {
      var px2 = r() * WW, py2 = r() * WH;
      g.save(); g.translate(px2, py2); g.rotate(r() * 3);
      g.beginPath();
      for (var e = 0; e < 4; e++) { var ex = (r() - 0.5) * 50, ey = (r() - 0.5) * 24; g.moveTo(ex + 60, ey); g.ellipse(ex, ey, 20 + r() * 40, 10 + r() * 18, 0, 0, 7); }
      g.fillStyle = "rgba(6,10,16,0.6)"; g.fill();
      g.strokeStyle = "rgba(150,170,200,0.07)"; g.lineWidth = 1.5; g.stroke();
      g.restore();
    }
    // manholes
    for (var m = 0; m < 6; m++) {
      var mx = 220 + m * (WW - 440) / 5 + (r() - 0.5) * 120, my = mid + (r() - 0.5) * 210;
      g.save(); g.translate(mx, my);
      g.fillStyle = "#1a1b1c"; g.beginPath(); g.arc(0, 0, 25, 0, 7); g.fill();
      g.strokeStyle = "rgba(150,148,140,0.28)"; g.lineWidth = 3; g.stroke();
      g.beginPath(); g.arc(0, 0, 22, 0, 7); g.clip();
      g.strokeStyle = "rgba(120,118,110,0.22)"; g.lineWidth = 2;
      for (var gl = -24; gl <= 24; gl += 6) { g.beginPath(); g.moveTo(gl, -24); g.lineTo(gl, 24); g.moveTo(-24, gl); g.lineTo(24, gl); g.stroke(); }
      g.fillStyle = "rgba(110,58,24,0.25)"; g.beginPath(); g.arc(r() * 10 - 5, r() * 10 - 5, 9, 0, 7); g.fill();
      g.restore();
    }
    // litter: leaves, paper, glass
    for (var lf = 0; lf < 1100; lf++) {
      g.save(); g.translate(r() * WW, r() * WH); g.rotate(r() * 6.28);
      g.fillStyle = ["rgba(92,64,34,0.55)", "rgba(70,52,30,0.5)", "rgba(110,84,40,0.45)", "rgba(58,60,34,0.45)"][r.int(4)];
      g.beginPath(); g.ellipse(0, 0, 2 + r() * 3, 1 + r() * 1.6, 0, 0, 7); g.fill(); g.restore();
    }
    for (var pp = 0; pp < 70; pp++) {
      g.save(); g.translate(r() * WW, r() * WH); g.rotate(r() * 6.28);
      g.fillStyle = "rgba(200,196,180," + (0.18 + r() * 0.2).toFixed(3) + ")"; g.fillRect(-5, -3.5, 7 + r() * 6, 5 + r() * 4); g.restore();
    }
    for (var gs = 0; gs < 500; gs++) { g.fillStyle = "rgba(190,215,225," + (0.15 + r() * 0.3).toFixed(3) + ")"; g.fillRect(r() * WW, r() * WH, 1, 1); }
    // perimeter wall
    g.fillStyle = "#3a3936";
    g.fillRect(0, 0, WW, 14); g.fillRect(0, WH - 14, WW, 14); g.fillRect(0, 0, 14, WH); g.fillRect(WW - 14, 0, 14, WH);
    g.fillStyle = "rgba(255,255,255,0.06)"; g.fillRect(0, 0, WW, 3); g.fillRect(0, 0, 3, WH);
    g.strokeStyle = "rgba(0,0,0,0.5)"; g.lineWidth = 4; g.strokeRect(16, 16, WW - 32, WH - 32);
    // street lamps: pole base, arm and head (the lit lens is drawn live, above the darkness)
    if (!noLamps) lamps.forEach(function (l) {
      var bx = l.x - 40, by = l.y + 30;
      g.strokeStyle = "rgba(0,0,0,0.45)"; g.lineWidth = 6; g.beginPath(); g.moveTo(bx + 6, by + 8); g.lineTo(l.x + 8, l.y + 10); g.stroke();
      g.strokeStyle = "#3b3e41"; g.lineWidth = 5; g.lineCap = "round"; g.beginPath(); g.moveTo(bx, by); g.lineTo(l.x, l.y); g.stroke();
      g.fillStyle = "#2c2f32"; g.beginPath(); g.arc(bx, by, 9, 0, 7); g.fill();
      g.strokeStyle = "rgba(255,255,255,0.1)"; g.lineWidth = 1.5; g.stroke();
      g.save(); g.translate(l.x, l.y); g.rotate(Math.atan2(l.y - by, l.x - bx));
      rrect(g, -10, -7, 26, 14, 5); g.fillStyle = "#26292c"; g.fill();
      g.restore();
    });
    return c;
  }

  function bloodSprite(r, size, small) {
    var c = mk(size, size), g = c.getContext("2d"), h = size / 2;
    var n = small ? 3 : 10;
    for (var i = 0; i < n; i++) {
      var a = r() * 6.28, d = r() * h * (small ? 0.25 : 0.42), rad = h * (small ? 0.2 + r() * 0.2 : 0.14 + r() * 0.3);
      var x = h + Math.cos(a) * d, y = h + Math.sin(a) * d, gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, "rgba(62,4,6,0.95)"); gr.addColorStop(0.75, "rgba(88,9,11,0.88)"); gr.addColorStop(1, "rgba(88,9,11,0)");
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
    }
    for (var j = 0; j < (small ? 3 : 18); j++) {
      var a2 = r() * 6.28, d2 = h * (0.45 + r() * 0.5);
      g.fillStyle = "rgba(80,7,9," + (0.5 + r() * 0.4).toFixed(3) + ")";
      g.beginPath(); g.arc(h + Math.cos(a2) * d2, h + Math.sin(a2) * d2, 0.6 + r() * (small ? 1 : 2.2), 0, 7); g.fill();
    }
    g.globalCompositeOperation = "source-atop"; // wet sheen
    var sh = g.createRadialGradient(h * 0.75, h * 0.7, 0, h, h, h);
    sh.addColorStop(0, "rgba(255,120,120,0.14)"); sh.addColorStop(1, "rgba(0,0,0,0.2)");
    g.fillStyle = sh; g.fillRect(0, 0, size, size);
    return c;
  }

  function fogSprite(r) {
    var s = 256, c = mk(s, s), g = c.getContext("2d");
    g.imageSmoothingEnabled = true;
    g.drawImage(noiseCanvas(6, 6, r, 0, 255), 0, 0, s, s);
    g.globalAlpha = 0.5; g.drawImage(noiseCanvas(24, 24, r, 0, 255), 0, 0, s, s);
    var id = g.getImageData(0, 0, s, s), d = id.data;
    for (var y = 0; y < s; y++) for (var x = 0; x < s; x++) {
      var i = (y * s + x) * 4, dx = x / s - 0.5, dy = y / s - 0.5, fall = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) * 2);
      var v = d[i] / 255;
      d[i] = 185; d[i + 1] = 196; d[i + 2] = 212; d[i + 3] = Math.round(255 * v * fall * fall);
    }
    g.putImageData(id, 0, 0);
    return c;
  }

  var CAR_PAINT = ["#6b2a26", "#2d3a4a", "#5d5f60", "#8a8578", "#3c4a3a", "#4a3b2c", "#23272b", "#7a6a3a"];
  var OM = 36; // sprite margin for drop shadows and debris
  function obstacleSprite(o) {
    var c = mk(o.w + OM * 2, o.h + OM * 2), g = c.getContext("2d"), r = makeRng(Math.round(o.x * 31 + o.y * 17));
    var horiz = o.w >= o.h, L = Math.max(o.w, o.h), Wd = Math.min(o.w, o.h);
    var type = Wd <= 52 && L / Wd > 2.6 ? "barrier" : o.kind === 0 ? (L / Wd >= 1.35 ? "car" : "planter") : o.kind === 1 ? "crates" : "container";
    o.art = type;
    g.translate(OM + o.w / 2, OM + o.h / 2);
    if (!horiz) g.rotate(Math.PI / 2);
    // drop shadow (shadow offsets ignore the rotation, so every sprite shares one light direction)
    g.save(); g.shadowColor = "rgba(0,0,0,0.75)"; g.shadowBlur = 16; g.shadowOffsetX = 9; g.shadowOffsetY = 11; g.fillStyle = "#121212";
    if (type === "car") rrect(g, -L / 2, -Wd * 0.46, L, Wd * 0.92, Wd * 0.28); else rrect(g, -L / 2, -Wd / 2, L, Wd, 3);
    g.fill(); g.restore();
    if (type === "car") drawCar(g, L, Wd, r);
    else if (type === "barrier") drawBarrier(g, L, Wd, r);
    else if (type === "planter") drawPlanter(g, L, Wd, r);
    else if (type === "crates") drawCrates(g, L, Wd, r);
    else drawContainer(g, L, Wd, r);
    // grime pass over everything drawn
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-atop"; g.globalAlpha = 0.3;
    g.fillStyle = g.createPattern(art.grain, "repeat"); g.fillRect(0, 0, c.width, c.height);
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    return c;
  }
  function blotches(g, r, n, x0, y0, w, h, rgb, amax) {
    for (var i = 0; i < n; i++) {
      var x = x0 + r() * w, y = y0 + r() * h, rad = 4 + r() * Math.min(w, h) * 0.35, gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, "rgba(" + rgb + "," + (amax * (0.4 + r() * 0.6)).toFixed(3) + ")"); gr.addColorStop(1, "rgba(" + rgb + ",0)");
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  }
  function glass(g, pts, r) {
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.closePath();
    var gr = g.createLinearGradient(pts[0][0], pts[0][1], pts[2][0], pts[2][1]);
    gr.addColorStop(0, "#0c1217"); gr.addColorStop(0.45, "#1b2731"); gr.addColorStop(0.55, "#2a3a46"); gr.addColorStop(1, "#0a0f13");
    g.fillStyle = gr; g.fill();
    if (r() < 0.6) { // cracked
      g.save(); g.clip();
      var cx = (pts[0][0] + pts[2][0]) / 2 + (r() - 0.5) * 10, cy = (pts[0][1] + pts[2][1]) / 2 + (r() - 0.5) * 10;
      g.strokeStyle = "rgba(200,212,222,0.35)"; g.lineWidth = 0.7;
      for (var k = 0; k < 9; k++) { var a = r() * 6.28, l = 6 + r() * 24; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l); g.stroke(); }
      g.beginPath(); g.arc(cx, cy, 4, 0, 7); g.stroke();
      g.restore();
    }
  }
  function drawCar(g, L, Wd, r) {
    var hw = Wd * 0.46, hl = L / 2, paint = CAR_PAINT[r.int(CAR_PAINT.length)];
    // glass and debris on the ground, behind the car
    g.save(); g.globalCompositeOperation = "destination-over";
    for (var d = 0; d < 40; d++) { g.fillStyle = "rgba(180,205,220," + (0.2 + r() * 0.4).toFixed(3) + ")"; g.fillRect((r() - 0.5) * (L + 40), (r() - 0.5) * (Wd + 40), 1.5, 1.5); }
    g.restore();
    g.fillStyle = "#0b0b0c"; // tyres just outside the body line
    [[-0.62, -1], [0.62, -1], [-0.62, 1], [0.62, 1]].forEach(function (t) { rrect(g, hl * t[0] - L * 0.085, t[1] * hw - (t[1] < 0 ? 3 : 4), L * 0.17, 7, 2); g.fill(); });
    rrect(g, -hl, -hw, L, hw * 2, Wd * 0.28);
    var bg = g.createLinearGradient(0, -hw, 0, hw);
    bg.addColorStop(0, shade(paint, -0.55)); bg.addColorStop(0.2, shade(paint, 0)); bg.addColorStop(0.5, shade(paint, 0.2)); bg.addColorStop(0.8, shade(paint, -0.05)); bg.addColorStop(1, shade(paint, -0.6));
    g.fillStyle = bg; g.fill();
    var wsF = hl - L * 0.3, roofF = wsF - L * 0.14, roofB = -hl + L * 0.3, rwB = roofB - L * 0.1;
    glass(g, [[wsF, -hw * 0.8], [wsF, hw * 0.8], [roofF, hw * 0.68], [roofF, -hw * 0.68]], r);
    glass(g, [[roofB, -hw * 0.68], [roofB, hw * 0.68], [rwB, hw * 0.76], [rwB, -hw * 0.76]], r);
    g.fillStyle = "rgba(10,14,18,0.9)"; // side windows
    g.fillRect(roofB, -hw * 0.9, roofF - roofB, hw * 0.2); g.fillRect(roofB, hw * 0.7, roofF - roofB, hw * 0.2);
    rrect(g, roofB, -hw * 0.68, roofF - roofB, hw * 1.36, 6);
    var rg = g.createLinearGradient(0, -hw, 0, hw);
    rg.addColorStop(0, shade(paint, -0.2)); rg.addColorStop(0.5, shade(paint, 0.28)); rg.addColorStop(1, shade(paint, -0.25));
    g.fillStyle = rg; g.fill();
    g.strokeStyle = "rgba(0,0,0,0.4)"; g.lineWidth = 1; // panel seams
    g.beginPath();
    g.moveTo(wsF + 4, -hw * 0.35); g.lineTo(hl - 6, -hw * 0.3); g.moveTo(wsF + 4, hw * 0.35); g.lineTo(hl - 6, hw * 0.3);
    var door = (roofF + roofB) / 2; g.moveTo(door, -hw); g.lineTo(door, -hw * 0.7); g.moveTo(door, hw); g.lineTo(door, hw * 0.7);
    g.moveTo(rwB - 3, -hw * 0.8); g.lineTo(rwB - 3, hw * 0.8);
    g.stroke();
    g.fillStyle = "rgba(225,220,200,0.75)"; g.fillRect(hl - 5, -hw * 0.82, 4, hw * 0.32); g.fillRect(hl - 5, hw * 0.5, 4, hw * 0.32);
    g.fillStyle = "#5e0f10"; g.fillRect(-hl + 1, -hw * 0.82, 4, hw * 0.3); g.fillRect(-hl + 1, hw * 0.52, 4, hw * 0.3);
    g.fillStyle = shade(paint, -0.4); g.fillRect(wsF - 4, -hw - 4, 7, 5); g.fillRect(wsF - 4, hw - 1, 7, 5);
    // abandoned: rust, dents, dirt
    g.save(); rrect(g, -hl, -hw, L, hw * 2, Wd * 0.28); g.clip();
    blotches(g, r, 7, -hl, -hw, L, hw * 2, "105,55,25", 0.45);
    blotches(g, r, 5, -hl, -hw, L, hw * 2, "0,0,0", 0.35);
    g.restore();
  }
  function drawBarrier(g, L, Wd, r) {
    var segs = Math.max(1, Math.round(L / 95)), sl = L / segs;
    for (var i = 0; i < segs; i++) {
      var x = -L / 2 + i * sl + 1, gr = g.createLinearGradient(0, -Wd / 2, 0, Wd / 2);
      var base = r() < 0.5 ? [88, 86, 80] : [104, 101, 94], col = function (k) { return "rgb(" + Math.round(base[0] * k) + "," + Math.round(base[1] * k) + "," + Math.round(base[2] * k) + ")"; };
      gr.addColorStop(0, col(0.55)); gr.addColorStop(0.35, col(0.95)); gr.addColorStop(0.47, col(1.25)); gr.addColorStop(0.53, col(1.25)); gr.addColorStop(0.65, col(0.95)); gr.addColorStop(1, col(0.5));
      g.fillStyle = gr; rrect(g, x, -Wd / 2, sl - 2, Wd, 3); g.fill();
      g.save(); g.clip();
      blotches(g, r, 4, x, -Wd / 2, sl, Wd, "30,28,24", 0.4);
      if (r() < 0.35) { // faded hazard paint
        g.globalAlpha = 0.18;
        for (var s = x - Wd; s < x + sl; s += 18) { g.fillStyle = r() < 0.5 ? "#c94a2a" : "#d8d2c0"; g.beginPath(); g.moveTo(s, -Wd / 2); g.lineTo(s + 9, -Wd / 2); g.lineTo(s + 9 + Wd, Wd / 2); g.lineTo(s + Wd, Wd / 2); g.fill(); }
        g.globalAlpha = 1;
      }
      g.restore();
      g.fillStyle = "rgba(0,0,0,0.5)"; for (var k = 0; k < 5; k++) g.fillRect(x + r() * sl, (r() - 0.5) * Wd, 2 + r() * 3, 1 + r() * 2);
    }
  }
  function drawPlanter(g, L, Wd, r) {
    rrect(g, -L / 2, -Wd / 2, L, Wd, 4);
    var gr = g.createLinearGradient(-L / 2, -Wd / 2, L / 2, Wd / 2); gr.addColorStop(0, "#77736a"); gr.addColorStop(1, "#4e4b45");
    g.fillStyle = gr; g.fill();
    var inset = 8; rrect(g, -L / 2 + inset, -Wd / 2 + inset, L - inset * 2, Wd - inset * 2, 3);
    g.fillStyle = "#241c15"; g.fill();
    g.save(); g.clip(); blotches(g, r, 8, -L / 2, -Wd / 2, L, Wd, "60,48,34", 0.5); g.restore();
    // a dead shrub
    g.strokeStyle = "#3b2e22"; g.lineCap = "round";
    for (var b = 0; b < 16; b++) {
      var a = r() * 6.28, len = Math.min(L, Wd) * (0.2 + r() * 0.25), mx = Math.cos(a) * len * 0.6, my = Math.sin(a) * len * 0.6;
      g.lineWidth = 1 + r() * 1.6; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(mx + (r() - 0.5) * 8, my + (r() - 0.5) * 8, Math.cos(a) * len, Math.sin(a) * len); g.stroke();
    }
    for (var lf = 0; lf < 22; lf++) { g.fillStyle = r() < 0.5 ? "rgba(70,62,34,0.8)" : "rgba(52,58,32,0.8)"; g.beginPath(); g.arc((r() - 0.5) * L * 0.55, (r() - 0.5) * Wd * 0.55, 1.5 + r() * 2.5, 0, 7); g.fill(); }
  }
  function drawCrates(g, L, Wd, r) {
    var cols = Math.max(1, Math.round(L / 62)), rows = Math.max(1, Math.round(Wd / 62)), cw = L / cols, ch = Wd / rows;
    var woods = ["#6b5132", "#5d462b", "#7a5c38", "#634a2e"];
    for (var i = 0; i < cols; i++) for (var j = 0; j < rows; j++) {
      var x = -L / 2 + i * cw, y = -Wd / 2 + j * ch, wood = woods[r.int(woods.length)];
      g.save(); g.translate(x + cw / 2, y + ch / 2); g.rotate((r() - 0.5) * 0.06);
      var w = cw - 3, h = ch - 3, planks = 4;
      for (var p = 0; p < planks; p++) {
        var py = -h / 2 + p * h / planks;
        g.fillStyle = shade(wood, (r() - 0.5) * 0.25); g.fillRect(-w / 2, py, w, h / planks - 1);
        g.strokeStyle = "rgba(30,20,10,0.25)"; g.lineWidth = 0.6;
        for (var gl = 0; gl < 3; gl++) { var gy = py + 2 + r() * (h / planks - 4); g.beginPath(); g.moveTo(-w / 2, gy); g.bezierCurveTo(-w / 6, gy + (r() - 0.5) * 3, w / 6, gy + (r() - 0.5) * 3, w / 2, gy); g.stroke(); }
      }
      g.fillStyle = shade(wood, -0.3); g.fillRect(-w / 2, -h / 2, 5, h); g.fillRect(w / 2 - 5, -h / 2, 5, h); // battens
      g.strokeStyle = "rgba(15,10,5,0.7)"; g.lineWidth = 1.5; g.strokeRect(-w / 2, -h / 2, w, h);
      g.fillStyle = "rgba(25,25,25,0.8)"; [-1, 1].forEach(function (sx) { for (var n = 0; n < planks; n++) g.fillRect(sx * (w / 2 - 2.5) - 0.8, -h / 2 + (n + 0.5) * h / planks - 0.8, 1.6, 1.6); });
      if (r() < 0.4) { g.fillStyle = "rgba(20,15,10,0.35)"; g.fillRect(-w * 0.2, -h * 0.12, w * 0.4, h * 0.24); } // stencil mark
      g.restore();
    }
  }
  function drawContainer(g, L, Wd, r) {
    var big = L > 140, paint = big ? ["#5a2b22", "#2f4a5a", "#3d4f37", "#6b5a2a"][r.int(4)] : "#2f4536";
    rrect(g, -L / 2, -Wd / 2, L, Wd, 2);
    var gr = g.createLinearGradient(0, -Wd / 2, 0, Wd / 2);
    gr.addColorStop(0, shade(paint, -0.35)); gr.addColorStop(0.5, shade(paint, 0.12)); gr.addColorStop(1, shade(paint, -0.4));
    g.fillStyle = gr; g.fill();
    g.save(); g.clip();
    if (big) { // corrugated roof
      for (var x = -L / 2 + 10; x < L / 2 - 10; x += 6) {
        g.fillStyle = "rgba(255,255,255,0.07)"; g.fillRect(x, -Wd / 2, 2, Wd);
        g.fillStyle = "rgba(0,0,0,0.22)"; g.fillRect(x + 3, -Wd / 2, 2, Wd);
      }
      g.fillStyle = shade(paint, -0.45); g.fillRect(-L / 2, -Wd / 2, 10, Wd); g.fillRect(L / 2 - 10, -Wd / 2, 10, Wd);
      g.fillStyle = "#1b1b1b"; [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (k) { g.fillRect(k[0] * (L / 2 - 4) - 4, k[1] * (Wd / 2 - 4) - 4, 8, 8); });
    } else { // dumpster: two lids and a hinge bar
      g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(-1, -Wd / 2, 2, Wd);
      g.fillStyle = shade(paint, -0.5); g.fillRect(-L / 2, -Wd / 2, L, 5);
      [-1, 1].forEach(function (s) { var lg = g.createLinearGradient(0, -Wd / 2, 0, Wd / 2); lg.addColorStop(0, "rgba(255,255,255,0.08)"); lg.addColorStop(1, "rgba(0,0,0,0.2)"); g.fillStyle = lg; g.fillRect(s < 0 ? -L / 2 + 3 : 2, -Wd / 2 + 6, L / 2 - 5, Wd - 9); });
    }
    blotches(g, r, big ? 12 : 7, -L / 2, -Wd / 2, L, Wd, "120,60,25", 0.5);
    blotches(g, r, 5, -L / 2, -Wd / 2, L, Wd, "0,0,0", 0.3);
    g.restore();
    if (!big) { // trash bags beside it
      g.save(); g.globalCompositeOperation = "destination-over";
      for (var b = 0; b < 3; b++) { var bx = (r() - 0.5) * L, by = Wd / 2 + 6 + r() * 8; var bgd = g.createRadialGradient(bx - 3, by - 3, 1, bx, by, 11); bgd.addColorStop(0, "#2a2c2e"); bgd.addColorStop(1, "#0b0c0d"); g.fillStyle = bgd; g.beginPath(); g.arc(bx, by, 10 + r() * 3, 0, 7); g.fill(); }
      g.restore();
    }
  }

  // ---------- characters ----------
  var SHIRTS = ["#4a4d44", "#5b4a3b", "#3e4954", "#5a5047", "#45403b", "#6b5c48", "#3b3d40", "#5c3a36", "#38463c"];
  var SKINS = ["#8f9a86", "#9aa08c", "#87917f", "#a09a88", "#7f8b7b"];
  function lookOf(z) {
    if (z.look) return z.look;
    var r = makeRng(z.id * 7919 + 13);
    var L = { shirt: SHIRTS[r.int(SHIRTS.length)], skin: SKINS[r.int(SKINS.length)], hair: r() < 0.7 ? ["#1e1a16", "#2e261d", "#4a4036", "#55504a"][r.int(4)] : null, stains: [], tear: [], pus: [], wound: r() * 6.28 };
    if (z.type === "brute") { L.skin = "#7d7a72"; L.shirt = "#3a3430"; }
    else if (z.type === "spitter") { L.skin = "#9aa577"; L.shirt = "#4c5240"; }
    else if (z.type === "runner") L.skin = "#a39d8c";
    for (var i = 0, n = 4 + r.int(4); i < n; i++) L.stains.push({ x: (r() - 0.5) * 1.2, y: (r() - 0.5) * 1.7, s: 0.14 + r() * 0.26 });
    for (var j = 0; j < 16; j++) L.tear.push(0.86 + r() * 0.2);
    for (var k = 0; k < 6; k++) L.pus.push({ x: (r() - 0.5) * 1.2, y: (r() - 0.5) * 1.6, s: 0.07 + r() * 0.08 });
    return (z.look = L);
  }
  function walkOf(e, k) {
    var moved = e.lx === undefined ? 0 : Math.hypot(e.x - e.lx, e.y - e.ly);
    if (moved > 40) moved = 0; // teleports (revive push-back)
    e.lx = e.x; e.ly = e.y;
    e.walk = (e.walk || 0) + moved * k;
    return moved;
  }
  function limb(ctx, sx, sy, ex, ey, bend, w, sleeve, skin) {
    var mx = (sx + ex) / 2, my = (sy + ey) / 2, dx = ex - sx, dy = ey - sy, l = Math.hypot(dx, dy) || 1;
    var kx = mx - dy / l * bend, ky = my + dx / l * bend;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = sleeve; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(kx, ky); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(ex, ey, w * 0.5, 0, 7); ctx.fill();
  }
  function drawZombie(ctx, z) {
    var L = lookOf(z), r = z.r, t = G.time;
    walkOf(z, z.type === "runner" ? 0.2 : 0.12);
    ctx.drawImage(art.shadow, z.x - r * 1.3 + 4, z.y - r * 1.1 + 6, r * 2.6, r * 2.2);
    ctx.save(); ctx.translate(z.x, z.y); ctx.rotate(z.angle + (z.type === "shambler" ? Math.sin(t * 1.3 + z.wob) * 0.12 : 0));
    var st = Math.sin(z.walk);
    ctx.fillStyle = "#1b1917"; // feet
    ctx.beginPath(); ctx.ellipse(st * r * 0.42, -r * 0.34, r * 0.3, r * 0.17, 0, 0, 7); ctx.ellipse(-st * r * 0.42, r * 0.34, r * 0.3, r * 0.17, 0, 0, 7); ctx.fill();
    var sleeve = shade(L.shirt, -0.2), hand = shade(L.skin, -0.28), aw = r * (z.type === "brute" ? 0.4 : 0.3);
    if (z.type === "runner") { // arms pumping
      limb(ctx, r * 0.05, -r * 0.68, r * (0.3 + st * 0.35), -r * 0.86, 3, aw, sleeve, hand);
      limb(ctx, r * 0.05, r * 0.68, r * (0.3 - st * 0.35), r * 0.86, -3, aw, sleeve, hand);
    } else { // arms reaching
      var sway = Math.sin(t * 5 + z.wob) * 0.12;
      limb(ctx, r * 0.05, -r * 0.7, r * 1.35, -r * (0.45 + sway), -2, aw, sleeve, hand);
      limb(ctx, r * 0.05, r * 0.7, r * 1.35, r * (0.45 - sway), 2, aw, sleeve, hand);
      ctx.strokeStyle = shade(L.skin, -0.4); ctx.lineWidth = 1; // fingers
      [-1, 1].forEach(function (s) { var hy = s * r * (0.45 + (s < 0 ? sway : -sway)); for (var f = -1; f <= 1; f++) { ctx.beginPath(); ctx.moveTo(r * 1.42, hy + f * 2); ctx.lineTo(r * 1.65, hy + f * 2.6); ctx.stroke(); } });
    }
    var rx = r * (z.type === "spitter" ? 0.72 : z.type === "runner" ? 0.46 : 0.56), ry = r * (z.type === "brute" ? 1.04 : 0.95);
    ctx.beginPath(); // torso with a ragged outline
    for (var i = 0; i < L.tear.length; i++) { var a = i / L.tear.length * 6.2832; ctx.lineTo(Math.cos(a) * rx * L.tear[i], Math.sin(a) * ry * Math.min(1, L.tear[i] + 0.08)); }
    ctx.closePath();
    var tg = ctx.createRadialGradient(-rx * 0.2, -ry * 0.25, 1, 0, 0, ry * 1.1);
    tg.addColorStop(0, shade(L.shirt, 0.16)); tg.addColorStop(1, shade(L.shirt, -0.5));
    ctx.fillStyle = tg; ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.6)"; ctx.lineWidth = 1.3; ctx.stroke();
    ctx.save(); ctx.clip();
    // shoulders catch light on the near side
    var shl = ctx.createLinearGradient(-rx, 0, rx, 0);
    shl.addColorStop(0, "rgba(0,0,0,0.25)"); shl.addColorStop(0.7, "rgba(255,255,255,0)"); shl.addColorStop(1, "rgba(255,240,220,0.14)");
    ctx.fillStyle = shl; ctx.fillRect(-rx, -ry, rx * 2, ry * 2);
    L.stains.forEach(function (s) {
      var sx = s.x * rx, sy = s.y * ry, sr = s.s * r, sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
      sg.addColorStop(0, "rgba(58,7,7,0.8)"); sg.addColorStop(1, "rgba(58,7,7,0)");
      ctx.fillStyle = sg; ctx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
    });
    if (z.type === "spitter") L.pus.forEach(function (p) { ctx.fillStyle = "rgba(160,196,84,0.75)"; ctx.beginPath(); ctx.arc(p.x * rx, p.y * ry, p.s * r, 0, 7); ctx.fill(); });
    ctx.strokeStyle = "rgba(0,0,0,0.25)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-rx, 0); ctx.lineTo(rx * 0.1, 0); ctx.stroke();
    ctx.restore();
    var hr = r * (z.type === "brute" ? 0.36 : 0.42), hx = r * 0.14; // head
    var hg = ctx.createRadialGradient(hx - hr * 0.3, -hr * 0.3, 1, hx, 0, hr);
    hg.addColorStop(0, shade(L.skin, 0.12)); hg.addColorStop(1, shade(L.skin, -0.5));
    ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(hx, 0, hr, 0, 7); ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.55)"; ctx.lineWidth = 1; ctx.stroke();
    // ears and a sheen on the scalp
    ctx.fillStyle = shade(L.skin, -0.3);
    ctx.beginPath(); ctx.ellipse(hx - hr * 0.05, -hr * 0.95, hr * 0.18, hr * 0.12, 0, 0, 7); ctx.ellipse(hx - hr * 0.05, hr * 0.95, hr * 0.18, hr * 0.12, 0, 0, 7); ctx.fill();
    ctx.fillStyle = "rgba(255,245,230,0.16)"; ctx.beginPath(); ctx.ellipse(hx + hr * 0.15, -hr * 0.3, hr * 0.35, hr * 0.2, 0.4, 0, 7); ctx.fill();
    if (L.hair) {
      ctx.fillStyle = L.hair; ctx.beginPath(); ctx.arc(hx - hr * 0.15, 0, hr * 0.9, Math.PI * 0.55, Math.PI * 1.45); ctx.fill();
      ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.arc(hx + hr * 0.1, -hr * 0.3, hr * 0.35, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
    }
    ctx.fillStyle = "rgba(68,9,9,0.85)"; ctx.beginPath(); ctx.arc(hx + Math.cos(L.wound) * hr * 0.5, Math.sin(L.wound) * hr * 0.5, hr * 0.24, 0, 7); ctx.fill();
    if (z.type === "spitter") { ctx.strokeStyle = "rgba(150,205,80,0.6)"; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(hx + hr * 0.85, 0); ctx.quadraticCurveTo(hx + hr * 1.3, Math.sin(t * 4 + z.wob) * 3, hx + hr * 1.7, 2); ctx.stroke(); }
    if (z.hitT > 0) { ctx.fillStyle = "rgba(255,220,205,0.32)"; ctx.beginPath(); ctx.ellipse(0, 0, rx * 1.1, ry * 1.05, 0, 0, 7); ctx.fill(); }
    ctx.restore();
  }
  function drawCorpse(ctx, c) {
    var L = c.look, r = c.r;
    ctx.save(); ctx.globalAlpha = Math.min(1, c.t / 2.5);
    ctx.translate(c.x, c.y); ctx.rotate(c.a);
    ctx.lineCap = "round";
    ctx.strokeStyle = "#221f1b"; ctx.lineWidth = r * 0.32; // legs
    ctx.beginPath(); ctx.moveTo(-r * 0.3, -r * 0.2); ctx.lineTo(-r * 1.5, -r * 0.5); ctx.moveTo(-r * 0.3, r * 0.2); ctx.lineTo(-r * 1.4, r * 0.6); ctx.stroke();
    ctx.strokeStyle = shade(L.skin, -0.35); ctx.lineWidth = r * 0.24; // arms
    ctx.beginPath(); ctx.moveTo(r * 0.4, -r * 0.45); ctx.lineTo(r * 0.75, -r * 1.25); ctx.moveTo(r * 0.4, r * 0.45); ctx.lineTo(r * 1.15, r * 0.95); ctx.stroke();
    ctx.fillStyle = shade(L.shirt, -0.3); ctx.beginPath(); ctx.ellipse(r * 0.1, 0, r * 0.78, r * 0.52, 0, 0, 7); ctx.fill();
    ctx.fillStyle = shade(L.skin, -0.3); ctx.beginPath(); ctx.arc(r * 1.0, 0, r * 0.36, 0, 7); ctx.fill();
    ctx.restore();
  }
  function drawPlayer(ctx, p) {
    var r = p.r, moved = walkOf(p, 0.11), st = Math.sin(p.walk) * Math.min(1, moved / 2.5), gy = r * 0.22;
    ctx.drawImage(art.shadow, p.x - r * 1.4 + 4, p.y - r * 1.2 + 6, r * 2.8, r * 2.4);
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle);
    ctx.translate(G.flash > 0 ? -1.8 : 0, 0); // recoil
    ctx.fillStyle = "#141414"; // boots
    ctx.beginPath(); ctx.ellipse(st * r * 0.45 + r * 0.05, -r * 0.33, r * 0.32, r * 0.16, 0, 0, 7); ctx.ellipse(-st * r * 0.45 + r * 0.12, r * 0.36, r * 0.32, r * 0.16, 0, 0, 7); ctx.fill();
    rrect(ctx, -r * 1.02, -r * 0.6, r * 0.62, r * 1.2, 4); // backpack + bedroll
    var bp = ctx.createLinearGradient(-r, 0, -r * 0.4, 0); bp.addColorStop(0, "#23231c"); bp.addColorStop(1, "#4a4a3e");
    ctx.fillStyle = bp; ctx.fill();
    ctx.fillStyle = "#5a4a36"; rrect(ctx, -r * 1.12, -r * 0.62, r * 0.26, r * 1.24, 5); ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.45)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-r * 0.99, -r * 0.62); ctx.lineTo(-r * 0.99, r * 0.62); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(0, 0, r * 0.56, r * 0.98, 0, 0, 7); // torso: jacket under a plate carrier
    var jg = ctx.createRadialGradient(-r * 0.1, -r * 0.3, 1, 0, 0, r);
    jg.addColorStop(0, "#5a6450"); jg.addColorStop(1, "#262c21");
    ctx.fillStyle = jg; ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.6)"; ctx.lineWidth = 1.3; ctx.stroke();
    ctx.fillStyle = "#2a2f26"; rrect(ctx, -r * 0.42, -r * 0.58, r * 0.8, r * 1.16, 4); ctx.fill();
    ctx.fillStyle = "#353b30"; for (var pz = -1; pz <= 1; pz++) { rrect(ctx, r * 0.12, pz * r * 0.36 - r * 0.14, r * 0.24, r * 0.28, 2); ctx.fill(); } // pouches
    ctx.fillStyle = "#1c1f1e"; ctx.fillRect(r * 0.15, gy - 2.6, r * 0.55, 5.2); // rifle
    ctx.fillStyle = "#24272a"; ctx.fillRect(r * 0.7, gy - 3, r * 0.78, 6);
    ctx.fillStyle = "#2e3236"; ctx.fillRect(r * 1.48, gy - 2.3, r * 0.48, 4.6);
    ctx.fillStyle = "#0d0d0d"; ctx.fillRect(r * 1.96, gy - 1.2, r * 0.42, 2.4);
    ctx.fillStyle = "#3e454c"; ctx.fillRect(r * 0.86, gy - 1.7, r * 0.38, 3.4);
    ctx.fillStyle = "rgba(120,190,220,0.6)"; ctx.fillRect(r * 1.2, gy - 1.2, 1.2, 2.4);
    ctx.fillStyle = "#101010"; ctx.fillRect(r * 1.56, gy + 2.3, r * 0.3, 2.8);
    limb(ctx, -r * 0.02, r * 0.78, r * 0.82, gy + 1.5, 3, r * 0.3, "#3f4838", "#1b1b1b"); // arms + gloves
    limb(ctx, r * 0.05, -r * 0.78, r * 1.6, gy - 1.5, -3, r * 0.3, "#3f4838", "#1b1b1b");
    var hg = ctx.createRadialGradient(r * 0.02, -r * 0.12, 1, r * 0.08, 0, r * 0.46); // helmet
    hg.addColorStop(0, "#5d6553"); hg.addColorStop(1, "#22261e");
    ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(r * 0.08, 0, r * 0.45, 0, 7); ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.5)"; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = "#1a1c18"; ctx.fillRect(r * 0.3, -r * 0.1, r * 0.14, r * 0.2); // NVG mount
    ctx.fillStyle = "rgba(230,240,220,0.22)"; ctx.beginPath(); ctx.ellipse(r * 0.18, -r * 0.18, r * 0.2, r * 0.1, 0.5, 0, 7); ctx.fill(); // helmet sheen
    ctx.strokeStyle = "rgba(255,240,215,0.28)"; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.ellipse(0, 0, r * 0.56, r * 0.98, 0, -0.9, 0.9); ctx.stroke(); // lit front edge
    if (p.hurt > 0) { ctx.fillStyle = "rgba(255,70,60," + Math.min(0.45, p.hurt) + ")"; ctx.beginPath(); ctx.ellipse(0, 0, r * 0.7, r * 1.05, 0, 0, 7); ctx.fill(); }
    ctx.restore();
  }
  function drawPickup(ctx, pk) {
    if (pk.t < 4 && Math.floor(pk.t * 6) % 2) return;
    ctx.drawImage(art.shadow, pk.x - 18, pk.y - 10, 40, 26);
    ctx.save(); ctx.translate(pk.x, pk.y); ctx.rotate(pk.bob * 0.4 - 0.6);
    if (pk.kind === "health") {
      rrect(ctx, -14, -10, 28, 20, 4);
      var g = ctx.createLinearGradient(0, -10, 0, 10); g.addColorStop(0, "#dcd8cf"); g.addColorStop(1, "#8f8c84");
      ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = "rgba(0,0,0,0.4)"; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = "#a01d1c"; ctx.fillRect(-2.6, -6.5, 5.2, 13); ctx.fillRect(-6.5, -2.6, 13, 5.2);
      ctx.strokeStyle = "rgba(40,40,40,0.55)"; ctx.setLineDash([1.5, 1.5]); ctx.beginPath(); ctx.moveTo(-12, -8); ctx.lineTo(12, -8); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = "#2b2b2b"; ctx.fillRect(-5, -12, 10, 3);
    } else {
      rrect(ctx, -15, -9, 30, 18, 2);
      var a = ctx.createLinearGradient(0, -9, 0, 9); a.addColorStop(0, "#5c6142"); a.addColorStop(1, "#33361f");
      ctx.fillStyle = a; ctx.fill(); ctx.strokeStyle = "rgba(0,0,0,0.5)"; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.fillRect(-15, -4, 30, 1.2);
      ctx.fillStyle = "#26281a"; rrect(ctx, -6, -2, 12, 4, 2); ctx.fill(); // handle
      ctx.fillStyle = "#4a4d33"; ctx.fillRect(10, -6, 4, 12); // latch
      ctx.fillStyle = "rgba(215,190,95,0.65)"; ctx.fillRect(-12, 3, 7, 2); ctx.fillRect(-3, 3, 5, 2); ctx.fillRect(4, 3, 4, 2);
    }
    ctx.restore();
  }

  // ---------- particles & decals ----------
  function bloodBurst(x, y, vx, vy, n, spread, speed) {
    var l = Math.hypot(vx, vy) || 1, base = Math.atan2(vy / l, vx / l);
    for (var i = 0; i < n; i++) {
      var a = base + (rng() - 0.5) * spread, sp = speed * (0.3 + rng() * 0.9);
      G.parts.push({ k: "b", x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, z: 8 + rng() * 10, vz: 40 + rng() * 80, sz: 1 + rng() * 1.8, t: 2 });
    }
  }
  function addDecal(list, max, x, y, size, count) {
    list.push({ x: x, y: y, a: rng() * 6.28, s: size, i: rng.int(count), born: G.time });
    if (list.length > max) list.splice(0, list.length - max);
  }
  function capParts() { if (G.parts.length > 700) G.parts.splice(0, G.parts.length - 700); }
  function stepParts(dt) {
    if (!dt) return;
    var q = Q();
    for (var i = G.parts.length - 1; i >= 0; i--) {
      var o = G.parts[i];
      o.t -= dt;
      if (o.k === "s") { o.x += o.vx * dt; o.y += o.vy * dt; o.vx *= 0.95; o.vy *= 0.95; o.rad += dt * 34; if (o.t <= 0) G.parts.splice(i, 1); continue; }
      if (o.z > 0 || o.vz > 0) {
        o.x += o.vx * dt; o.y += o.vy * dt; o.vz -= 420 * dt; o.z += o.vz * dt;
        if (o.rot !== undefined) o.rot += o.vr * dt;
        if (o.z <= 0) {
          o.z = 0;
          if (o.k === "b") { addDecal(G.drops, q.drops, o.x, o.y, 7 + o.sz * 6, art.drops.length); G.parts.splice(i, 1); continue; }
          if (o.k === "c" && o.vz < -25) { o.vz = -o.vz * 0.35; o.vx *= 0.55; o.vy *= 0.55; o.vr *= 0.5; o.z = 0.01; S.tone(2600 + rng() * 900, 0.03, { type: "sine", vol: 0.012 }); }
          else { o.vz = 0; o.vx = o.vy = 0; o.vr = 0; }
        }
      }
      if (o.t <= 0) G.parts.splice(i, 1);
    }
    for (var c = G.corpses.length - 1; c >= 0; c--) { G.corpses[c].t -= dt; if (G.corpses[c].t <= 0) G.corpses.splice(c, 1); }
  }
  function drawDecals(ctx, list, sprites, maxAge, vw, vh) {
    for (var i = 0; i < list.length; i++) {
      var d = list[i];
      if (d.x + d.s < cam.x || d.x - d.s > cam.x + vw || d.y + d.s < cam.y || d.y - d.s > cam.y + vh) continue;
      ctx.globalAlpha = Math.max(0.22, 0.9 - (G.time - d.born) / maxAge);
      ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.a); ctx.drawImage(sprites[d.i], -d.s / 2, -d.s / 2, d.s, d.s); ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  function drawParts(ctx) {
    for (var i = 0; i < G.parts.length; i++) {
      var o = G.parts[i];
      if (o.k === "c") {
        ctx.save(); ctx.globalAlpha = Math.min(1, o.t); ctx.translate(o.x, o.y - o.z * 0.3); ctx.rotate(o.rot);
        ctx.fillStyle = "#a8843a"; ctx.fillRect(-2.5, -0.9, 5, 1.8); ctx.fillStyle = "#e2c47e"; ctx.fillRect(-2.5, -0.9, 5, 0.6);
        ctx.restore();
      } else if (o.k === "b") {
        ctx.fillStyle = "rgba(92,9,11,0.9)"; ctx.beginPath(); ctx.arc(o.x, o.y - o.z * 0.3, o.sz, 0, 7); ctx.fill();
      } else if (o.k === "d") {
        ctx.fillStyle = "rgba(168,163,152," + Math.min(0.8, o.t * 2).toFixed(3) + ")"; ctx.fillRect(o.x - o.sz / 2, o.y - o.z * 0.3 - o.sz / 2, o.sz, o.sz);
      }
    }
  }
  function drawSmoke(ctx) {
    for (var i = 0; i < G.parts.length; i++) {
      var o = G.parts[i];
      if (o.k !== "s") continue;
      var a = 0.16 * Math.max(0, o.t / o.m), g = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, o.rad);
      g.addColorStop(0, "rgba(190,190,185," + a.toFixed(3) + ")"); g.addColorStop(1, "rgba(190,190,185,0)");
      ctx.fillStyle = g; ctx.fillRect(o.x - o.rad, o.y - o.rad, o.rad * 2, o.rad * 2);
    }
  }
  function drawFog(ctx, dt) {
    ctx.save(); ctx.globalCompositeOperation = "screen"; ctx.globalAlpha = 0.1;
    fogs.forEach(function (f) {
      f.x += f.vx * dt; if (f.x - f.s / 2 > WW) f.x = -f.s / 2;
      ctx.drawImage(art.fog, f.x - f.s / 2, f.y - f.s / 2, f.s, f.s);
    });
    ctx.restore();
  }
  function glow(ctx, x, y, rad, rgb, a) {
    if (rad <= 0.5 || a <= 0) return;
    var g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, "rgba(" + rgb + "," + a.toFixed(3) + ")"); g.addColorStop(1, "rgba(" + rgb + ",0)");
    ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  // ---------- render ----------
  function render(ctx, W, H, dt) {
    if (R3) { render3D(ctx, W, H, dt); return; }
    ctx.fillStyle = "#06080b"; ctx.fillRect(0, 0, W, H);
    if (!G) { renderMenuScene(ctx, W, H); return; }
    var q = Q(), live = S.state === "playing" ? dt || 0 : 0;
    stepParts(live);
    var s = cam.s, p = G.p, shake = G.shake || 0;
    if (live) G.shake = Math.max(0, shake - live * 18);
    var ocx = cam.x, ocy = cam.y;
    if (shake > 0) { cam.x += (Math.random() - 0.5) * shake; cam.y += (Math.random() - 0.5) * shake; }
    var vw = W / s, vh = H / s;
    ctx.save();
    ctx.scale(s, s);
    ctx.translate(-cam.x, -cam.y);
    var sx = Math.max(0, cam.x), sy = Math.max(0, cam.y), sw = Math.min(WW, cam.x + vw) - sx, sh = Math.min(WH, cam.y + vh) - sy;
    if (sw > 0 && sh > 0) ctx.drawImage(art.ground, sx, sy, sw, sh, sx, sy, sw, sh);
    drawDecals(ctx, G.decals, art.blood, 70, vw, vh);
    drawDecals(ctx, G.drops, art.drops, 40, vw, vh);
    G.corpses.forEach(function (c) { drawCorpse(ctx, c); });
    obstacles.forEach(function (o) {
      if (o.x + o.w + OM < cam.x || o.x - OM > cam.x + vw || o.y + o.h + OM < cam.y || o.y - OM > cam.y + vh) return;
      ctx.drawImage(o.spr, o.x - OM, o.y - OM);
    });
    G.pickups.forEach(function (pk) { drawPickup(ctx, pk); });
    drawParts(ctx);
    G.zombies.forEach(function (z) { drawZombie(ctx, z); });
    drawPlayer(ctx, p);
    if (q.smoke) drawSmoke(ctx);
    if (q.fog) drawFog(ctx, live);
    ctx.restore();

    drawDarkness(ctx, W, H);

    // emissive & UI-in-world, above the darkness
    ctx.save();
    ctx.scale(s, s); ctx.translate(-cam.x, -cam.y);
    drawEmissive(ctx);
    G.zombies.forEach(function (z) {
      var ex = Math.cos(z.angle), ey = Math.sin(z.angle), nx = -ey, ny = ex;
      var hx = z.x + ex * z.r * 0.5, hy = z.y + ey * z.r * 0.5, col = z.type === "spitter" ? "170,255,140" : "255,160,80";
      ctx.fillStyle = "rgba(" + col + ",0.6)";
      ctx.beginPath(); ctx.arc(hx + nx * z.r * 0.18, hy + ny * z.r * 0.18, 1.5, 0, 7); ctx.arc(hx - nx * z.r * 0.18, hy - ny * z.r * 0.18, 1.5, 0, 7); ctx.fill();
      if (z.hp < z.maxHp) {
        ctx.fillStyle = "rgba(0,0,0,0.55)"; ctx.fillRect(z.x - 15, z.y - z.r - 11, 30, 3);
        ctx.fillStyle = "rgba(200,50,50,0.85)"; ctx.fillRect(z.x - 15, z.y - z.r - 11, 30 * Math.max(0, z.hp / z.maxHp), 3);
      }
    });
    ctx.font = "700 15px system-ui, sans-serif"; ctx.textAlign = "center";
    G.texts.forEach(function (t) {
      ctx.globalAlpha = Math.min(1, t.t * 2);
      ctx.fillStyle = "rgba(0,0,0,0.6)"; ctx.fillText(t.text, t.x + 1, t.y + 1);
      ctx.fillStyle = t.color; ctx.fillText(t.text, t.x, t.y);
    });
    ctx.globalAlpha = 1;
    ctx.restore();

    if (q.grade) { ctx.save(); ctx.globalCompositeOperation = "soft-light"; ctx.fillStyle = "rgba(70,100,150,0.3)"; ctx.fillRect(0, 0, W, H); ctx.restore(); }
    if (p.hurt > 0) {
      var vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
      vg.addColorStop(0, "rgba(150,10,10,0)"); vg.addColorStop(1, "rgba(150,10,10," + Math.min(0.6, p.hurt * 1.6) + ")");
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    }
    post(ctx, W, H);
    cam.x = ocx; cam.y = ocy;
    drawSticks(ctx);
    drawHud(ctx, W, H);
  }
  /** 3D views: the WebGL canvas underneath draws the world; this canvas only carries the HUD. */
  function render3D(ctx, W, H, dt) {
    var live = S.state === "playing" ? dt || 0 : 0;
    if (G) { stepParts(live); if (live) G.shake = Math.max(0, (G.shake || 0) - live * 18); }
    R3.render(dt || 0, live);
    ctx.clearRect(0, 0, W, H);
    if (!G) return;
    G.zombies.forEach(function (z) {
      if (z.hp >= z.maxHp) return;
      var sp = R3.project(z.x, z.y, R3.headHeight(z.type) + 16);
      if (!sp.vis) return;
      ctx.fillStyle = "rgba(0,0,0,0.55)"; ctx.fillRect(sp.x - 16, sp.y, 32, 4);
      ctx.fillStyle = "rgba(210,50,50,0.9)"; ctx.fillRect(sp.x - 16, sp.y, 32 * Math.max(0, z.hp / z.maxHp), 4);
    });
    ctx.font = "700 15px system-ui, sans-serif"; ctx.textAlign = "center";
    G.texts.forEach(function (t) {
      var sp = R3.project(t.x, t.y, 120);
      if (!sp.vis) return;
      ctx.globalAlpha = Math.min(1, t.t * 2);
      ctx.fillStyle = "rgba(0,0,0,0.6)"; ctx.fillText(t.text, sp.x + 1, sp.y + 1);
      ctx.fillStyle = t.color; ctx.fillText(t.text, sp.x, sp.y);
    });
    ctx.globalAlpha = 1;
    var p = G.p;
    if (p.hurt > 0) {
      var vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
      vg.addColorStop(0, "rgba(150,10,10,0)"); vg.addColorStop(1, "rgba(150,10,10," + Math.min(0.6, p.hurt * 1.6) + ")");
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    }
    if (Q().vignette && !R3.post) post(ctx, W, H);
    drawSticks(ctx);
    drawHud(ctx, W, H);
  }
  function setView(v, quiet) {
    if (!R3) return;
    view = v === "tps" ? "tps" : "iso";
    R3.setView(view, G ? G.p.angle : 0);
    if (view !== "tps") unlockPointer();
    if (!quiet) { S.saved.view = view; S.persist(); }
    if (G && S.state === "playing") G.banner = { text: view === "tps" ? "Third-person view" : "Isometric view", t: 1.2 };
    updateViewBtn();
  }
  var viewBtn = null;
  function updateViewBtn() {
    if (!viewBtn) return;
    viewBtn.querySelector("span").textContent = view === "tps" ? "Third person" : "Isometric";
    viewBtn.title = "Camera view (V): " + (view === "tps" ? "third person" : "isometric");
  }
  function addViewButton() {
    var hud = document.querySelector(".bv-hud");
    if (!hud || !R3) return;
    viewBtn = document.createElement("button");
    viewBtn.className = "bv-icon ll-view";
    viewBtn.setAttribute("aria-label", "Switch camera view");
    viewBtn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13.5" r="3.4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg><span></span>';
    viewBtn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    viewBtn.addEventListener("click", function () { setView(view === "tps" ? "iso" : "tps"); S.focus(); });
    hud.insertBefore(viewBtn, hud.firstChild);
    updateViewBtn();
  }
  function drawEmissive(ctx) {
    var p = G.p, r = p.r, gy = r * 0.22, ca = Math.cos(p.angle), sa = Math.sin(p.angle);
    function local(lx, ly) { return { x: p.x + ca * lx - sa * ly, y: p.y + sa * lx + ca * ly }; }
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    lamps.forEach(function (l) { glow(ctx, l.x, l.y, 30, "255,190,120", 0.35); glow(ctx, l.x, l.y, 7, "255,238,205", 0.95); });
    ctx.lineCap = "round";
    G.bullets.forEach(function (b) {
      var tx = b.x - b.vx * 0.035, ty = b.y - b.vy * 0.035, g = ctx.createLinearGradient(tx, ty, b.x, b.y);
      g.addColorStop(0, "rgba(255,190,110,0)"); g.addColorStop(1, "rgba(255,236,195,0.95)");
      ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(b.x, b.y); ctx.stroke();
    });
    G.spits.forEach(function (sp) {
      glow(ctx, sp.x, sp.y, 18, "140,230,90", 0.35);
      ctx.strokeStyle = "rgba(150,220,100,0.35)"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(sp.x - sp.vx * 0.05, sp.y - sp.vy * 0.05); ctx.lineTo(sp.x, sp.y); ctx.stroke();
      ctx.fillStyle = "rgba(195,248,145,0.9)"; ctx.beginPath(); ctx.arc(sp.x, sp.y, 3.5, 0, 7); ctx.fill();
    });
    G.fx.forEach(function (f) {
      if (f.kind !== "spark") return;
      var a = Math.max(0, f.t / 0.15); glow(ctx, f.x, f.y, 4 + 16 * a, "255,190,110", 0.65 * a);
    });
    var lens = local(r * 1.87, gy + 3.7); glow(ctx, lens.x, lens.y, 9, "255,246,226", 0.55);
    if (G.flash > 0) {
      var k = G.flash / 0.06, m = local(r * 2.4 + 2, gy), fr = makeRng(G.flashSeed);
      glow(ctx, m.x, m.y, 70 * k, "255,165,75", 0.42 * k);
      ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(p.angle);
      ctx.fillStyle = "rgba(255,212,150," + (0.9 * k).toFixed(3) + ")";
      ctx.beginPath(); ctx.moveTo(0, -2.6); ctx.lineTo(16 + fr() * 14, 0); ctx.lineTo(0, 2.6); ctx.closePath(); ctx.fill();
      for (var i = 0; i < 4; i++) {
        ctx.save(); ctx.rotate((i < 2 ? -1 : 1) * (0.5 + fr() * 0.6));
        ctx.beginPath(); ctx.moveTo(0, -1.4); ctx.lineTo(6 + fr() * 8, 0); ctx.lineTo(0, 1.4); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      glow(ctx, 0, 0, 7, "255,250,236", 0.95 * k);
      ctx.restore();
    }
    G.pickups.forEach(function (pk) {
      if (pk.t < 4 && Math.floor(pk.t * 6) % 2) return;
      var tw = 0.5 + 0.5 * Math.sin(S.time * 3 + pk.bob * 5);
      glow(ctx, pk.x, pk.y, 24, pk.kind === "health" ? "255,120,120" : "255,200,120", 0.1 + 0.12 * tw);
    });
    ctx.restore();
  }
  function post(ctx, W, H) {
    var q = Q();
    if (q.vignette) {
      if (!art.vig || art.vigW !== W || art.vigH !== H) {
        var c = mk(W, H), g = c.getContext("2d"), vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.hypot(W, H) * 0.6);
        vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.62)");
        g.fillStyle = vg; g.fillRect(0, 0, W, H);
        art.vig = c; art.vigW = W; art.vigH = H;
      }
      ctx.drawImage(art.vig, 0, 0, W, H);
    }
    if (q.grain) {
      if (!art.grainPat) art.grainPat = ctx.createPattern(art.grain, "repeat");
      var ox = (Math.random() * 256) | 0, oy = (Math.random() * 256) | 0;
      ctx.save(); ctx.globalCompositeOperation = "overlay"; ctx.globalAlpha = 0.07;
      ctx.translate(-ox, -oy); ctx.fillStyle = art.grainPat; ctx.fillRect(ox, oy, W, H);
      ctx.restore();
    }
  }
  /** Short diagonal ticks around the crosshair when a shot connects (red on a kill). */
  function hitMarker(ctx, x, y) {
    if (!(G.hitMark > 0)) return;
    var k = G.hitMark / 0.16, a = 6 + (1 - k) * 3, b = a + 7;
    ctx.save(); ctx.globalAlpha = Math.min(1, k * 1.6); ctx.lineCap = "round";
    ctx.beginPath();
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (d) { ctx.moveTo(x + d[0] * a, y + d[1] * a); ctx.lineTo(x + d[0] * b, y + d[1] * b); });
    ctx.strokeStyle = "rgba(0,0,0,0.55)"; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = G.hitKill ? "#ff4a3a" : "#f2f4f6"; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
  }
  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function drawDarkness(ctx, W, H) {
    var q = Q(), d = S.dpr * q.lq, s = cam.s, p = G.p, t = S.time;
    if (Math.abs(dark.width - Math.round(W * S.dpr * q.lq)) > 1) sizeLight();
    var flick = 1 + Math.sin(t * 13) * 0.012 + Math.sin(t * 31) * 0.008 + (Math.sin(t * 0.7) > 0.996 ? -0.25 : 0);
    var R = 150 * flick + (G.flash > 0 ? 70 : 0), Lc = 540 * flick;
    var aura = lctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, R);
    aura.addColorStop(0, "rgba(0,0,0,0.95)"); aura.addColorStop(0.5, "rgba(0,0,0,0.55)"); aura.addColorStop(1, "rgba(0,0,0,0)");
    var cone = lctx.createRadialGradient(p.x, p.y, 10, p.x, p.y, Lc);
    cone.addColorStop(0, "rgba(0,0,0,0.5)"); cone.addColorStop(0.2, "rgba(0,0,0,0.52)"); cone.addColorStop(0.75, "rgba(0,0,0,0.3)"); cone.addColorStop(1, "rgba(0,0,0,0)");
    var hx = p.x + Math.cos(p.angle) * 190, hy = p.y + Math.sin(p.angle) * 190, hot = lctx.createRadialGradient(hx, hy, 0, hx, hy, 140);
    hot.addColorStop(0, "rgba(0,0,0,0.55)"); hot.addColorStop(1, "rgba(0,0,0,0)");
    function paintLight() {
      lctx.fillStyle = aura; lctx.beginPath(); lctx.arc(p.x, p.y, R, 0, 7); lctx.fill();
      lctx.fillStyle = cone;
      for (var i = 0; i < 5; i++) { var h = 0.55 - i * 0.075; lctx.beginPath(); lctx.moveTo(p.x, p.y); lctx.arc(p.x, p.y, Lc, p.angle - h, p.angle + h); lctx.closePath(); lctx.fill(); }
      lctx.fillStyle = hot; lctx.beginPath(); lctx.moveTo(p.x, p.y); lctx.arc(p.x, p.y, Lc, p.angle - 0.45, p.angle + 0.45); lctx.closePath(); lctx.fill();
    }
    // 1) the player's light, with real occlusion: obstacles cast shadows away from the player
    lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.globalCompositeOperation = "source-over";
    lctx.clearRect(0, 0, lightC.width, lightC.height);
    lctx.setTransform(d * s, 0, 0, d * s, -cam.x * d * s, -cam.y * d * s);
    paintLight();
    if (q.shadows) {
      var near = [];
      lctx.globalCompositeOperation = "destination-out"; lctx.fillStyle = "#000";
      obstacles.forEach(function (o) {
        var cx = Math.max(o.x, Math.min(p.x, o.x + o.w)), cy = Math.max(o.y, Math.min(p.y, o.y + o.h));
        if (Math.hypot(cx - p.x, cy - p.y) > Lc) return;
        near.push(o);
        var pts = [[o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]];
        for (var i = 0; i < 4; i++) {
          var a = pts[i], b = pts[(i + 1) % 4], ax = a[0] - p.x, ay = a[1] - p.y, bx = b[0] - p.x, by = b[1] - p.y;
          var al = Math.hypot(ax, ay) || 1, bl = Math.hypot(bx, by) || 1, F = 1600;
          lctx.beginPath(); lctx.moveTo(a[0], a[1]); lctx.lineTo(b[0], b[1]);
          lctx.lineTo(b[0] + bx / bl * F, b[1] + by / bl * F); lctx.lineTo(a[0] + ax / al * F, a[1] + ay / al * F);
          lctx.closePath(); lctx.fill();
        }
      });
      // the tops of nearby obstacles still catch the light
      lctx.globalCompositeOperation = "source-over";
      near.forEach(function (o) { lctx.save(); lctx.beginPath(); lctx.rect(o.x, o.y, o.w, o.h); lctx.clip(); paintLight(); lctx.restore(); });
    }
    // 2) darkness minus the lights
    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.globalCompositeOperation = "source-over";
    dctx.clearRect(0, 0, dark.width, dark.height);
    dctx.fillStyle = "rgba(3,6,14,0.88)";
    dctx.fillRect(0, 0, dark.width, dark.height);
    dctx.globalCompositeOperation = "destination-out";
    dctx.drawImage(lightC, 0, 0);
    dctx.setTransform(d * s, 0, 0, d * s, -cam.x * d * s, -cam.y * d * s);
    lamps.forEach(function (l) {
      var lr = l.r * 1.15 * (0.97 + 0.03 * Math.sin(t * 7 + l.ph)), lg = dctx.createRadialGradient(l.x, l.y, 5, l.x, l.y, lr);
      lg.addColorStop(0, "rgba(0,0,0,0.82)"); lg.addColorStop(0.45, "rgba(0,0,0,0.5)"); lg.addColorStop(1, "rgba(0,0,0,0)");
      dctx.fillStyle = lg; dctx.beginPath(); dctx.arc(l.x, l.y, lr, 0, 7); dctx.fill();
    });
    if (G.flash > 0) {
      var mg = dctx.createRadialGradient(p.x, p.y, 10, p.x, p.y, 260);
      mg.addColorStop(0, "rgba(0,0,0,0.55)"); mg.addColorStop(1, "rgba(0,0,0,0)");
      dctx.fillStyle = mg; dctx.beginPath(); dctx.arc(p.x, p.y, 260, 0, 7); dctx.fill();
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(dark, 0, 0, W * S.dpr, H * S.dpr);
    ctx.restore();
    // 3) colour of the light: sodium lamps and a warm muzzle flash
    ctx.save(); ctx.globalCompositeOperation = "soft-light";
    lamps.forEach(function (l) {
      var sp = toScreen(l.x, l.y), lr = l.r * 1.2 * s, tg = ctx.createRadialGradient(sp.x, sp.y, 0, sp.x, sp.y, lr);
      tg.addColorStop(0, "rgba(255,165,80,0.5)"); tg.addColorStop(1, "rgba(255,165,80,0)");
      ctx.fillStyle = tg; ctx.fillRect(sp.x - lr, sp.y - lr, lr * 2, lr * 2);
    });
    var bs = toScreen(p.x, p.y), br = 420 * s, bg2 = ctx.createRadialGradient(bs.x, bs.y, 0, bs.x, bs.y, br);
    bg2.addColorStop(0, "rgba(255,236,200,0.35)"); bg2.addColorStop(1, "rgba(255,236,200,0)");
    ctx.fillStyle = bg2; ctx.beginPath(); ctx.moveTo(bs.x, bs.y); ctx.arc(bs.x, bs.y, br, p.angle - 0.5, p.angle + 0.5); ctx.closePath(); ctx.fill();
    if (G.flash > 0) {
      var ps = toScreen(p.x, p.y), fg = ctx.createRadialGradient(ps.x, ps.y, 0, ps.x, ps.y, 220 * s);
      fg.addColorStop(0, "rgba(255,170,90,0.5)"); fg.addColorStop(1, "rgba(255,170,90,0)");
      ctx.fillStyle = fg; ctx.fillRect(ps.x - 220 * s, ps.y - 220 * s, 440 * s, 440 * s);
    }
    ctx.restore();
  }
  function drawSticks(ctx) {
    [touch.move, touch.aim].forEach(function (st, i) {
      if (!st) return;
      ctx.strokeStyle = "rgba(232,236,241,0.35)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(st.ox, st.oy, 56, 0, 7); ctx.stroke();
      ctx.fillStyle = i ? "rgba(255,184,107,0.55)" : "rgba(127,227,240,0.5)";
      var dx = st.x - st.ox, dy = st.y - st.oy, d = Math.hypot(dx, dy), m = Math.min(1, 56 / (d || 1));
      ctx.beginPath(); ctx.arc(st.ox + dx * m, st.oy + dy * m, 24, 0, 7); ctx.fill();
    });
    if (touch.used && !touch.move && !touch.aim && G.time < 30) {
      ctx.fillStyle = "rgba(232,236,241,0.35)"; ctx.font = "600 13px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText("drag left: move", S.W * 0.25, S.H - 40);
      ctx.fillText("drag right: aim + fire", S.W * 0.75, S.H - 40);
    }
  }
  function drawHud(ctx, W, H) {
    var p = G.p;
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
    // panel
    ctx.fillStyle = "rgba(20,23,28,0.88)"; rrect(ctx, 10, 10, 210, 64, 12); ctx.fill();
    ctx.strokeStyle = "#262c35"; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = "#8a93a0"; ctx.font = "600 11px system-ui, sans-serif";
    ctx.fillText("HEALTH", 22, 28);
    ctx.fillStyle = "#262c35"; rrect(ctx, 22, 34, 120, 8, 4); ctx.fill();
    ctx.fillStyle = p.hp > 35 ? "#8fd694" : "#ff8a8a"; rrect(ctx, 22, 34, 120 * p.hp / 100, 8, 4); ctx.fill();
    ctx.fillStyle = "#e8ecf1"; ctx.font = "700 13px system-ui, sans-serif"; ctx.fillText(String(Math.ceil(p.hp)), 150, 43);
    ctx.fillStyle = "#8a93a0"; ctx.font = "600 11px system-ui, sans-serif"; ctx.fillText("WAVE " + G.wave, 22, 62);
    ctx.fillStyle = "#7fe3f0"; ctx.font = "800 18px system-ui, sans-serif"; ctx.textAlign = "right"; ctx.fillText(G.score.toLocaleString("en-US"), 208, 64);
    // ammo (bottom right)
    ctx.textAlign = "right";
    var ax = W - 18, ay = H - 22;
    ctx.fillStyle = "rgba(20,23,28,0.88)"; rrect(ctx, W - 176, H - 76, 162, 62, 12); ctx.fill(); ctx.strokeStyle = "#262c35"; ctx.stroke();
    ctx.fillStyle = G.mag <= 3 ? "#ffb86b" : "#e8ecf1"; ctx.font = "800 28px system-ui, sans-serif";
    ctx.fillText(String(G.mag), W - 104, ay - 14);
    ctx.textAlign = "left";
    ctx.fillStyle = "#8a93a0"; ctx.font = "600 15px system-ui, sans-serif";
    ctx.fillText("/ " + G.reserve, W - 98, ay - 15);
    ctx.textAlign = "right";
    ctx.font = "600 11px system-ui, sans-serif"; ctx.fillText(G.reloadT > 0 ? (G.scavenge ? "SCAVENGING" : "RELOADING") : "AMMO", ax - 12, ay + 2);
    if (G.reloadT > 0) {
      var tot = G.scavenge ? 2.2 : RELOAD;
      ctx.fillStyle = "#262c35"; ctx.fillRect(W - 164, H - 24, 80, 4);
      ctx.fillStyle = "#ffb86b"; ctx.fillRect(W - 164, H - 24, 80 * (1 - G.reloadT / tot), 4);
    }
    for (var i = 0; i < MAG; i++) { ctx.fillStyle = i < G.mag ? "#ffb86b" : "#2a3038"; ctx.fillRect(W - 166 + i * 5.2, H - 66, 3, 9); }
    if (touch.used) {
      var rb = reloadBtnRect();
      ctx.fillStyle = "rgba(20,23,28,0.8)"; rrect(ctx, rb.x, rb.y, rb.w, rb.h, 10); ctx.fill(); ctx.strokeStyle = "#3a4350"; ctx.stroke();
      ctx.fillStyle = "#e8ecf1"; ctx.textAlign = "center"; ctx.font = "700 13px system-ui, sans-serif"; ctx.fillText("Reload", rb.x + rb.w / 2, rb.y + 27);
    }
    if (R3 && view === "tps") {
      var cx = W / 2, cy = H / 2, gap = G.fireT > 0 ? 7 : 4; // the camera aims through the exact screen centre
      ctx.strokeStyle = "rgba(0,0,0,0.5)"; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(cx - 11 - gap, cy); ctx.lineTo(cx - gap, cy); ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + 11 + gap, cy); ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + 11 + gap); ctx.stroke();
      ctx.strokeStyle = "rgba(240,244,248,0.92)"; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = "rgba(255,190,120,0.95)"; ctx.fillRect(cx - 1, cy - 1, 2, 2);
      hitMarker(ctx, cx, cy);
      if (!touch.used && !R3.locked && G.time < 600) {
        ctx.fillStyle = "rgba(232,236,241,0.6)"; ctx.font = "600 12px system-ui, sans-serif"; ctx.textAlign = "center";
        ctx.fillText("Click to aim with the mouse · V switches view", W / 2, H - 28);
      }
    } else if (!touch.used && mouse.seen) {
      // crosshair
      ctx.strokeStyle = "rgba(232,236,241,0.85)"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(mouse.x, mouse.y, 9, 0, 7);
      ctx.moveTo(mouse.x - 14, mouse.y); ctx.lineTo(mouse.x - 5, mouse.y); ctx.moveTo(mouse.x + 5, mouse.y); ctx.lineTo(mouse.x + 14, mouse.y);
      ctx.moveTo(mouse.x, mouse.y - 14); ctx.lineTo(mouse.x, mouse.y - 5); ctx.moveTo(mouse.x, mouse.y + 5); ctx.lineTo(mouse.x, mouse.y + 14);
      ctx.stroke();
      hitMarker(ctx, mouse.x, mouse.y);
    }
    if (G.banner) {
      ctx.globalAlpha = Math.min(1, G.banner.t * 2);
      ctx.textAlign = "center"; ctx.fillStyle = "#e8ecf1"; ctx.font = "800 " + (W < 500 ? 24 : 32) + "px system-ui, sans-serif";
      ctx.fillText(G.banner.text, W / 2, H * 0.28);
      ctx.globalAlpha = 1;
    }
    var left = G.queue + G.zombies.length;
    if (G.wave > 0 && left > 0) {
      ctx.textAlign = "center"; ctx.fillStyle = "#8a93a0"; ctx.font = "600 12px system-ui, sans-serif";
      ctx.fillText(left + " still out there", W < 640 ? 115 : W / 2, W < 640 ? 94 : 26);
    }
  }
  function renderMenuScene(ctx, W, H) {
    // the street under a lone lamp, everything else lost in the dark
    var l = lamps[0], t = S.time, s = Math.max(0.8, Math.min(W / 900, H / 600) * 1.1), vw = W / s, vh = H / s;
    var vx = Math.max(0, Math.min(WW - vw, l.x - vw / 2)), vy = Math.max(0, Math.min(WH - vh, l.y - vh * 0.55));
    ctx.save(); ctx.scale(s, s); ctx.translate(-vx, -vy);
    ctx.drawImage(art.ground, vx, vy, Math.min(vw, WW - vx), Math.min(vh, WH - vy), vx, vy, Math.min(vw, WW - vx), Math.min(vh, WH - vy));
    obstacles.forEach(function (o) { if (o.x + o.w + OM > vx && o.x - OM < vx + vw && o.y + o.h + OM > vy && o.y - OM < vy + vh) ctx.drawImage(o.spr, o.x - OM, o.y - OM); });
    ctx.restore();
    var lx = (l.x - vx) * s, ly = (l.y - vy) * s, R = Math.min(W, H) * 0.55 * (0.98 + 0.02 * Math.sin(t * 7));
    var g = ctx.createRadialGradient(lx, ly, 10, lx, ly, R);
    g.addColorStop(0, "rgba(2,4,8,0.05)"); g.addColorStop(0.5, "rgba(2,4,8,0.55)"); g.addColorStop(1, "rgba(2,4,8,0.96)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.globalCompositeOperation = "soft-light";
    var tg = ctx.createRadialGradient(lx, ly, 0, lx, ly, R * 0.8); tg.addColorStop(0, "rgba(255,165,80,0.55)"); tg.addColorStop(1, "rgba(255,165,80,0)");
    ctx.fillStyle = tg; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    glow(ctx, lx, ly, 34 * s, "255,190,120", 0.4); glow(ctx, lx, ly, 8 * s, "255,238,205", 0.95);
    ctx.restore();
    for (var i = 0; i < 7; i++) {
      var a = i * 0.9 + t * 0.05, d = Math.min(W, H) * (0.46 + (i % 3) * 0.05);
      var ex = lx + Math.cos(a) * d, ey = ly + Math.sin(a) * d * 0.6;
      if (Math.sin(t * 2 + i * 3) < -0.9) continue; // blink
      ctx.fillStyle = "rgba(255,160,80,0.65)";
      ctx.beginPath(); ctx.arc(ex - 3.5, ey, 1.6, 0, 7); ctx.arc(ex + 3.5, ey, 1.6, 0, 7); ctx.fill();
    }
    post(ctx, W, H);
  }

  function showMenu() {
    S.state = "menu";
    G = null;
    S.showOverlay({
      kicker: "BlizzardVerse · Action",
      title: "Last Light",
      body:
        "<p>The power is out and they are coming. Keep your light on and survive wave after wave.</p>" +
        "<ul><li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / arrows to move, <b>mouse</b> to aim, <b>click or hold</b> to fire, <kbd>R</kbd> to reload.</li>" +
        "<li>Touch: drag on the <b>left</b> to move, drag on the <b>right</b> to aim and fire.</li>" +
        (R3 ? "<li>Press <kbd>V</kbd> or the camera button to switch between the <b>isometric</b> and <b>third-person</b> view. In third person the mouse turns the camera.</li>" : "") +
        "<li>Grab <b>ammo crates</b> and <b>med kits</b>. Watch for fast Runners, tough Brutes and Spitters.</li></ul>" +
        (S.saved.best ? "<p>Best score: <b>" + S.saved.best.toLocaleString("en-US") + "</b></p>" : ""),
      buttons: [{ label: "Survive the night", primary: true, id: "ll-play", onClick: newGame }]
    });
  }

  // ---------- test hooks ----------
  window.__BV_TEST__ = {
    get state() {
      return G ? {
        mode: S.state, hp: G.p.hp, x: G.p.x, y: G.p.y, angle: G.p.angle, score: G.score, wave: G.wave,
        zombies: G.zombies.length, kills: G.kills, mag: G.mag, reserve: G.reserve, reloading: G.reloadT > 0,
        over: G.over, pickups: G.pickups.length, shots: G.shots, continued: !!G.continued, awaitingReward: !!G.awaitingReward
      } : { mode: S.state };
    },
    seed: function (n) { rng = makeRng(n); },
    start: function () { newGame(); },
    setAutoWaves: function (on) { autoWaves = !!on; },
    /** Spawn a zombie relative to the player (world units). */
    spawnZombie: function (type, dx, dy, frozen) { return spawnZombie(type || "shambler", G.p.x + dx, G.p.y + dy, frozen !== false).id; },
    unfreeze: function () { G.zombies.forEach(function (z) { z.frozen = false; }); },
    setHp: function (n) { G.p.hp = n; },
    killAll: function () { G.zombies.slice().forEach(function (z) { hurtZombie(z, 1e9, 1, 0); }); G.queue = 0; },
    /** Client (CSS px) coordinates of the player and of a world offset from the player. */
    playerScreen: function (dx, dy) {
      if (R3) return R3.project(G.p.x + (dx || 0), G.p.y + (dy || 0), 76);
      updateCamera(); return toScreen(G.p.x + (dx || 0), G.p.y + (dy || 0));
    },
    get view() { return R3 ? view : "2d"; },
    setView: function (v) { setView(v); },
    /** 3D close-up camera for screenshots: look at (x, y, h) from an offset; no arguments restores the game camera. */
    debugCam: function (x, y, h, ox, oy, oh) { if (R3 && R3.debugCam) R3.debugCam(x, y, h, ox, oy, oh); }
  };

  buildArt();
  try {
    R3 = window.LastLight3D ? window.LastLight3D({
      S: S, WW: WW, WH: WH, obstacles: obstacles, lamps: lamps, art: art, carPaint: CAR_PAINT,
      buildGround: buildGround, lookOf: lookOf, getG: function () { return G; }
    }) : null;
  } catch (err) { R3 = null; if (window.console) console.warn("Last Light: 3D unavailable, using 2D", err); }
  if (R3) { view = S.saved.view === "tps" ? "tps" : "iso"; R3.setView(view, 0); addViewButton(); }
  S.start();
  showMenu();
})();
