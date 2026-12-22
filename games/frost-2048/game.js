/* Frost 2048 — original sliding-tile merge puzzle for BlizzardVerse. */
(function () {
  "use strict";
  var S = window.Shell, C = S.C, ctx = S.ctx;
  var KEY = "frost-2048";
  var SLIDE = 0.11, POP = 0.17, APPEAR = 0.14;
  var MAX_MOVES = 20000;

  // Rules shared bit-for-bit with src/lib/games/replay-2048.ts ("2048-v1").
  function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}

  var ACH = [
    { id: "reach-256", name: "Cold Snap", value: 256 },
    { id: "reach-512", name: "Deep Freeze", value: 512 },
    { id: "reach-1024", name: "Permafrost", value: 1024 },
    { id: "reach-2048", name: "Frost 2048", value: 2048 },
    { id: "score-20000", name: "Avalanche", score: 20000 }
  ];
  S.defineAchievements(ACH);

  var TILE_STYLE = {
    2: ["#1d2731", "#bfe9f0"],
    4: ["#203140", "#d6f5f9"],
    8: ["#224556", "#e8fbfd"],
    16: ["#25596c", "#effdff"],
    32: ["#2b6f84", "#ffffff"],
    64: ["#3a8ea3", "#ffffff"],
    128: ["#5cc3d6", "#08262d"],
    256: ["#7fe3f0", "#08262d"],
    512: ["#b8f1f7", "#0b2a31"],
    1024: ["#ffd3a1", "#3a1f05"],
    2048: ["#ffb86b", "#331a02"],
    4096: ["#ff9a52", "#2a1300"]
  };
  function tileStyle(v) { return TILE_STYLE[v] || ["#f3efe8", "#1a1206"]; }

  var game = null;
  var best = 0;
  var uid = 1;
  var moveStart = -10;
  var ghosts = [];
  var particles = [];
  var floaters = [];
  var bumpT = 0, bumpDir = "L";
  var layout = {};
  var flakes = [];
  for (var fi = 0; fi < 46; fi++) {
    flakes.push({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.6, s: 0.008 + Math.random() * 0.02, p: Math.random() * 6.28 });
  }

  function makeTile(v, pos, kind) { return { id: uid++, v: v, pos: pos, from: pos, kind: kind }; }

  function spawn() {
    var empties = [];
    for (var i = 0; i < 16; i++) if (!game.cells[i]) empties.push(i);
    if (!empties.length) return;
    var idx = empties[Math.floor(game.rng() * empties.length)];
    var v = game.rng() < 0.9 ? 2 : 4;
    game.cells[idx] = makeTile(v, idx, "new");
  }

  function lineIndices(dir, k) {
    var out = [];
    for (var j = 0; j < 4; j++) {
      var r, c;
      if (dir === "L") { r = k; c = j; }
      else if (dir === "R") { r = k; c = 3 - j; }
      else if (dir === "U") { r = j; c = k; }
      else { r = 3 - j; c = k; }
      out.push(r * 4 + c);
    }
    return out;
  }

  function canMove() {
    for (var i = 0; i < 16; i++) {
      var t = game.cells[i];
      if (!t) return true;
      var r = i >> 2, c = i & 3;
      if (c < 3 && game.cells[i + 1] && game.cells[i + 1].v === t.v) return true;
      if (r < 3 && game.cells[i + 4] && game.cells[i + 4].v === t.v) return true;
    }
    return false;
  }

  function updateMax() {
    var m = 0;
    for (var i = 0; i < 16; i++) if (game.cells[i] && game.cells[i].v > m) m = game.cells[i].v;
    game.maxTile = m;
  }

  function newGame(seed, quiet) {
    seed = (seed == null ? S.randomSeed() : Number(seed)) >>> 0;
    game = {
      seed: seed, rng: mulberry32(seed), cells: new Array(16).fill(null),
      score: 0, moves: "", over: false, elapsed: 0, maxTile: 0, overT: 0,
      shown: false, startBest: best
    };
    spawn(); spawn();
    updateMax();
    ghosts = []; particles = []; floaters = [];
    moveStart = S.time - SLIDE;
    if (!quiet) {
      S.hideOverlay();
      if (window.BV) BV.score(0);
      save();
    }
  }

  function move(dir, silent) {
    if (!game || game.over || "UDLR".indexOf(dir) < 0 || dir.length !== 1) return false;
    if (game.moves.length >= MAX_MOVES) return false;
    var next = new Array(16).fill(null);
    var changed = false, gained = 0, newGhosts = [], mergedVals = [];
    for (var i = 0; i < 16; i++) {
      var t0 = game.cells[i];
      if (t0) { t0.from = t0.pos; if (t0.kind !== "idle") t0.kind = "idle"; }
    }
    for (var k = 0; k < 4; k++) {
      var idx = lineIndices(dir, k);
      var line = [];
      for (var j = 0; j < 4; j++) if (game.cells[idx[j]]) line.push(game.cells[idx[j]]);
      var out = 0;
      for (var n = 0; n < line.length; n++) {
        var t = line[n], target = idx[out];
        var u = line[n + 1];
        if (u && u.v === t.v) {
          var m = makeTile(t.v * 2, target, "merge");
          gained += m.v;
          mergedVals.push(m.v);
          newGhosts.push({ v: t.v, from: t.pos, pos: target }, { v: u.v, from: u.pos, pos: target });
          next[target] = m;
          changed = true;
          n++;
        } else {
          if (t.pos !== target) changed = true;
          t.pos = target;
          next[target] = t;
        }
        out++;
      }
    }
    if (!changed) {
      for (var q = 0; q < 16; q++) if (game.cells[q]) game.cells[q].from = game.cells[q].pos;
      if (!silent) { bumpT = 0.18; bumpDir = dir; S.tone(150, 0.07, { type: "triangle", vol: 0.06 }); }
      return false;
    }
    game.cells = next;
    game.score += gained;
    game.moves += dir;
    spawn();
    updateMax();
    if (game.score > best) best = game.score;
    if (!canMove()) game.over = true;
    if (silent) return true;

    moveStart = S.time;
    ghosts = newGhosts;
    S.noise(0.07, { freq: 2600, q: 0.6, vol: 0.035 });
    if (mergedVals.length) {
      var top = Math.max.apply(null, mergedVals);
      var nIdx = Math.round(Math.log2(top));
      var scale = [0, 2, 4, 7, 9];
      var semis = 12 * Math.floor(nIdx / 5) + scale[nIdx % 5];
      S.tone(196 * Math.pow(2, semis / 12), 0.2, { type: "triangle", vol: 0.11, delay: SLIDE * 0.7 });
      if (gained) floaters = [{ text: "+" + gained, t: 0 }];
      for (var p = 0; p < 16; p++) {
        var mt = game.cells[p];
        if (mt && mt.kind === "merge") burst(mt.pos, mt.v);
      }
    }
    if (window.BV) BV.score(game.score);
    checkAchievements();
    if (game.over) endGame(); else save();
    return true;
  }

  function checkAchievements() {
    for (var i = 0; i < ACH.length; i++) {
      var a = ACH[i];
      if (a.value && game.maxTile >= a.value && S.unlock(a.id) && a.value === 2048) {
        S.tone(523, 0.3, { type: "triangle", vol: 0.12, delay: 0.25 });
        S.tone(784, 0.4, { type: "triangle", vol: 0.12, delay: 0.38 });
      }
      if (a.score && game.score >= a.score) S.unlock(a.id);
    }
  }

  function endGame() {
    var g = game;
    if (window.BV) {
      BV.gameOver(g.score, {
        durationMs: Math.round(g.elapsed),
        stats: { moves: g.moves.length, maxTile: g.maxTile },
        replay: { seed: g.seed, moves: g.moves }
      });
    }
    save();
    S.tone(392, 0.25, { type: "triangle", vol: 0.1 });
    S.tone(311, 0.3, { type: "triangle", vol: 0.1, delay: 0.16 });
    S.tone(233, 0.5, { type: "triangle", vol: 0.1, delay: 0.34 });
  }

  function showGameOver() {
    var g = game;
    g.shown = true;
    var record = g.score > g.startBest && g.score > 0;
    S.showOverlay({
      kicker: "Board frozen",
      title: g.score.toLocaleString("en-US"),
      badge: record ? "New best score" : "",
      stats: [["Best", best.toLocaleString("en-US")], ["Top tile", String(g.maxTile)], ["Moves", String(g.moves.length)]],
      button: "Play again",
      hint: "Enter to play again",
      onButton: function () { newGame(); }
    });
  }

  function save() {
    var data = { v: 1, best: best, unlocked: S.unlocked, game: null };
    if (game && !game.over && game.moves.length > 0) {
      data.game = { seed: game.seed, moves: game.moves, score: game.score, elapsed: Math.round(game.elapsed) };
    }
    S.persist(KEY, data);
  }

  function restore(saved) {
    if (typeof saved.best === "number" && saved.best > best) best = Math.floor(saved.best);
    var g = saved.game;
    if (!g || game.moves.length > 0) return;
    if (typeof g.seed !== "number" || typeof g.moves !== "string" || !/^[UDLR]*$/.test(g.moves) || g.moves.length > MAX_MOVES) return;
    newGame(g.seed, true);
    for (var i = 0; i < g.moves.length; i++) {
      if (!move(g.moves.charAt(i), true)) { newGame(null, true); break; }
    }
    if (game.over) newGame(null, true);
    game.elapsed = typeof g.elapsed === "number" ? g.elapsed : 0;
    game.startBest = best;
    moveStart = -10;
    if (window.BV) BV.score(game.score);
  }

  /* ---------- effects ---------- */
  function cellXY(pos) {
    var r = pos >> 2, c = pos & 3;
    return { x: layout.bx + layout.gap + c * (layout.cell + layout.gap), y: layout.by + layout.gap + r * (layout.cell + layout.gap) };
  }
  function burst(pos, v) {
    var p = cellXY(pos), cx = p.x + layout.cell / 2, cy = p.y + layout.cell / 2;
    var col = v >= 1024 ? C.warm : C.ice;
    if (v < 32) return;
    var count = v >= 256 ? 10 : 6, rr = layout.cell * 0.5;
    for (var i = 0; i < count && particles.length < 60; i++) {
      var a = (i / count) * Math.PI * 2 + Math.random() * 0.5, sp = 50 + Math.random() * 90;
      particles.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 0.3 + Math.random() * 0.2, col: col, delay: SLIDE, s: 2 + Math.random() * 2 });
    }
  }

  /* ---------- layout ---------- */
  S.onResize(function (W, H) {
    var colW = Math.min(W - 28, 500);
    var hudH = 70, foot = 44, gapY = 14;
    var B = Math.max(200, Math.min(colW, H - hudH - foot - gapY - 24));
    colW = Math.max(B, Math.min(colW, B + 0));
    var blockH = hudH + gapY + B + foot;
    var y0 = Math.max(10, (H - blockH) / 2);
    layout.x = (W - B) / 2;
    layout.w = B;
    layout.y0 = y0;
    layout.bx = (W - B) / 2;
    layout.by = y0 + hudH + gapY;
    layout.B = B;
    layout.gap = Math.round(B * 0.03);
    layout.cell = (B - layout.gap * 5) / 4;
    layout.footY = layout.by + B + 14;
    var bw = 104, bh = 32;
    layout.btn = { x: layout.bx + B - bw, y: layout.footY, w: bw, h: bh };
  });

  /* ---------- input ---------- */
  var KEYMAP = { ArrowUp: "U", ArrowDown: "D", ArrowLeft: "L", ArrowRight: "R", w: "U", s: "D", a: "L", d: "R", W: "U", S: "D", A: "L", D: "R" };
  window.addEventListener("keydown", function (e) {
    if (S.overlayVisible) return;
    var d = KEYMAP[e.key];
    if (d) { e.preventDefault(); move(d); return; }
    if ((e.key === "n" || e.key === "N" || e.key === "r" || e.key === "R") && !e.repeat) newGame();
  });
  S.gestures(S.canvas, {
    threshold: 22,
    swipe: function (dir) { if (!S.overlayVisible) move(dir); },
    tap: function (x, y) {
      var b = layout.btn;
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) newGame();
    }
  });

  /* ---------- render ---------- */
  function update(dt) {
    if (!game) return;
    if (!game.over && game.moves.length > 0) game.elapsed += dt * 1000;
    if (game.over && !game.shown) {
      game.overT += dt;
      if (game.overT > 0.75) showGameOver();
    }
    if (bumpT > 0) bumpT = Math.max(0, bumpT - dt);
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92;
      if (p.life > p.max) particles.splice(i, 1);
    }
    for (var f = floaters.length - 1; f >= 0; f--) {
      floaters[f].t += dt;
      if (floaters[f].t > 0.8) floaters.splice(f, 1);
    }
  }

  /* ---------- graphics (quality-aware, cached sprites) ---------- */
  var QL = { low: 0, medium: 1, high: 2 };
  function Q() { var q = QL[S.quality]; return q === undefined ? 2 : q; }
  function mkCanvas(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  function rr(g, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    g.beginPath(); g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  // Mix a #rrggbb colour toward white (k > 0) or black (k < 0).
  function shade(hex, k) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, t = k < 0 ? 0 : 255, a = Math.abs(k);
    return "rgb(" + Math.round(r + (t - r) * a) + "," + Math.round(g + (t - g) * a) + "," + Math.round(b + (t - b) * a) + ")";
  }
  function softDot() {
    var c = mkCanvas(32, 32), g = c.getContext("2d"), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, "rgba(235,248,255,1)"); gr.addColorStop(0.35, "rgba(220,242,250,0.55)"); gr.addColorStop(1, "rgba(220,242,250,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32); return c;
  }
  var DOT = softDot();

  // Tile sprites: a bevelled block of clear ice with frost inclusions, cached per value/size/quality.
  var tileCache = {}, tileKey = "";
  function tileSprite(v, s) {
    var q = Q(), dpr = S.dpr, key = Math.round(s * dpr) + ":" + q;
    if (key !== tileKey) { tileCache = {}; tileKey = key; }
    if (tileCache[v]) return tileCache[v];
    var pad = Math.ceil(s * 0.2), full = s + pad * 2;
    var c = mkCanvas(full * dpr, full * dpr), g = c.getContext("2d");
    g.scale(dpr, dpr);
    var st = tileStyle(v), r = Math.max(4, s * 0.12), x = pad, y = pad, hot = v >= 1024;
    if (q > 0) {
      g.save();
      g.shadowColor = "rgba(0,0,0,0.6)"; g.shadowBlur = s * 0.1; g.shadowOffsetY = s * 0.05;
      g.fillStyle = st[0]; rr(g, x, y, s, s, r); g.fill();
      g.restore();
      if (v >= 128) {
        g.save();
        g.shadowColor = hot ? "rgba(255,170,90,0.75)" : "rgba(127,227,240,0.6)";
        g.shadowBlur = s * (hot ? 0.26 : v >= 512 ? 0.2 : 0.12);
        g.fillStyle = st[0]; rr(g, x, y, s, s, r); g.fill();
        g.restore();
      }
    }
    var bg = g.createLinearGradient(x, y, x + s * 0.45, y + s);
    bg.addColorStop(0, shade(st[0], 0.24)); bg.addColorStop(0.5, st[0]); bg.addColorStop(1, shade(st[0], -0.38));
    g.fillStyle = bg; rr(g, x, y, s, s, r); g.fill();
    g.save(); rr(g, x, y, s, s, r); g.clip();
    var rnd = mulberry32(v * 7919 + 13);
    if (q > 0) {
      // milky depth: a soft cloud deep inside the ice
      var cl = g.createRadialGradient(x + s * 0.6, y + s * 0.65, 0, x + s * 0.6, y + s * 0.65, s * 0.6);
      cl.addColorStop(0, "rgba(255,255,255,0.10)"); cl.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = cl; g.fillRect(x, y, s, s);
      // fracture lines and trapped bubbles
      var lines = q > 1 ? 9 : 5;
      for (var i = 0; i < lines; i++) {
        var px = x + rnd() * s, py = y + rnd() * s, a = rnd() * 6.283, L = s * (0.15 + rnd() * 0.45);
        g.strokeStyle = "rgba(255,255,255," + (0.05 + rnd() * 0.08) + ")"; g.lineWidth = 0.5 + rnd() * 0.9;
        g.beginPath(); g.moveTo(px, py);
        var mx = px + Math.cos(a) * L * 0.5 + (rnd() - 0.5) * s * 0.1, my = py + Math.sin(a) * L * 0.5 + (rnd() - 0.5) * s * 0.1;
        g.lineTo(mx, my); g.lineTo(px + Math.cos(a) * L, py + Math.sin(a) * L); g.stroke();
      }
      for (var b = 0; b < (q > 1 ? 16 : 7); b++) {
        var br = 0.5 + rnd() * s * 0.022, bx2 = x + rnd() * s, by2 = y + rnd() * s;
        g.fillStyle = "rgba(255,255,255," + (0.06 + rnd() * 0.1) + ")";
        g.beginPath(); g.arc(bx2, by2, br, 0, 6.283); g.fill();
      }
      // frost creeping in from the corners
      if (q > 1) {
        for (var k = 0; k < 2; k++) {
          var fx = k ? x + s : x, fy = k ? y + s : y;
          var fr = g.createRadialGradient(fx, fy, 0, fx, fy, s * 0.42);
          fr.addColorStop(0, "rgba(240,252,255,0.20)"); fr.addColorStop(1, "rgba(240,252,255,0)");
          g.fillStyle = fr; g.fillRect(x, y, s, s);
        }
      }
    }
    // top-left facet catches the light
    var hg = g.createLinearGradient(x, y, x + s * 0.55, y + s * 0.55);
    hg.addColorStop(0, "rgba(255,255,255," + (q ? 0.24 : 0.08) + ")"); hg.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = hg; g.beginPath(); g.moveTo(x, y); g.lineTo(x + s * 0.72, y); g.lineTo(x, y + s * 0.72); g.closePath(); g.fill();
    g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(x, y + s - Math.max(2, s * 0.06), s, s);
    if (q > 1) {
      var sg = g.createRadialGradient(x + s * 0.26, y + s * 0.2, 0, x + s * 0.26, y + s * 0.2, s * 0.32);
      sg.addColorStop(0, "rgba(255,255,255,0.30)"); sg.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = sg; g.fillRect(x, y, s, s);
    }
    g.restore();
    // bevel rim: bright on top, dark underneath
    var lw = Math.max(1.2, s * 0.03);
    var eg = g.createLinearGradient(x, y, x, y + s);
    eg.addColorStop(0, "rgba(255,255,255,0.5)"); eg.addColorStop(0.45, "rgba(255,255,255,0.08)"); eg.addColorStop(1, "rgba(0,0,0,0.35)");
    g.strokeStyle = eg; g.lineWidth = lw; rr(g, x + lw / 2, y + lw / 2, s - lw, s - lw, r - lw / 2); g.stroke();
    // engraved number
    var txt = String(v), digits = txt.length;
    var fs = s * (digits <= 2 ? 0.44 : digits === 3 ? 0.36 : digits === 4 ? 0.29 : 0.23);
    var cx = x + s / 2, cy = y + s / 2 + fs * 0.04;
    g.font = S.font(fs, 800); g.textAlign = "center"; g.textBaseline = "middle";
    var darkText = parseInt(st[1].slice(1, 3), 16) < 128;
    if (q > 0) {
      g.fillStyle = darkText ? "rgba(255,255,255,0.45)" : "rgba(0,20,30,0.5)";
      g.fillText(txt, cx, cy + Math.max(1, fs * 0.05));
      if (!darkText && v >= 32) { g.save(); g.shadowColor = hot ? "rgba(255,200,140,0.8)" : "rgba(170,240,255,0.8)"; g.shadowBlur = fs * 0.25; g.fillStyle = st[1]; g.fillText(txt, cx, cy); g.restore(); }
    }
    g.fillStyle = st[1]; g.fillText(txt, cx, cy);
    tileCache[v] = { c: c, pad: pad, full: full };
    return tileCache[v];
  }

  // Board: a frosted slab with recessed wells, cached per size/quality.
  var boardC = null, boardKey = "";
  function boardSprite() {
    var q = Q(), B = layout.B, dpr = S.dpr, key = B + ":" + dpr + ":" + q;
    if (boardKey === key && boardC) return boardC;
    var pad = 30, c = mkCanvas((B + pad * 2) * dpr, (B + pad * 2) * dpr), g = c.getContext("2d");
    g.scale(dpr, dpr); g.translate(pad, pad);
    g.save();
    if (q > 0) { g.shadowColor = "rgba(0,0,0,0.65)"; g.shadowBlur = 26; g.shadowOffsetY = 12; }
    g.fillStyle = "#121a22"; rr(g, 0, 0, B, B, 16); g.fill();
    g.restore();
    var bg = g.createLinearGradient(0, 0, B, B);
    bg.addColorStop(0, "#22323f"); bg.addColorStop(0.5, "#16212b"); bg.addColorStop(1, "#0f161d");
    g.fillStyle = bg; rr(g, 0, 0, B, B, 16); g.fill();
    g.save(); rr(g, 0, 0, B, B, 16); g.clip();
    var rnd = mulberry32(4242);
    if (q > 0) {
      for (var i = 0; i < (q > 1 ? 1100 : 400); i++) {
        g.fillStyle = "rgba(200,235,245," + (rnd() * 0.06) + ")";
        g.fillRect(rnd() * B, rnd() * B, 1 + rnd() * 1.6, 1 + rnd() * 1.6);
      }
      for (var k = 0; k < (q > 1 ? 8 : 3); k++) {
        var px = rnd() * B, py = rnd() * B, a = rnd() * 6.283;
        g.strokeStyle = "rgba(190,235,245," + (0.05 + rnd() * 0.06) + ")"; g.lineWidth = 0.7;
        g.beginPath(); g.moveTo(px, py);
        for (var sgm = 0; sgm < 6; sgm++) { a += (rnd() - 0.5) * 0.9; px += Math.cos(a) * B * 0.06; py += Math.sin(a) * B * 0.06; g.lineTo(px, py); }
        g.stroke();
      }
      var corners = [[0, 0], [B, 0], [0, B], [B, B]];
      for (var cI = 0; cI < 4; cI++) {
        var fr = g.createRadialGradient(corners[cI][0], corners[cI][1], 0, corners[cI][0], corners[cI][1], B * 0.3);
        fr.addColorStop(0, "rgba(225,247,255,0.14)"); fr.addColorStop(1, "rgba(225,247,255,0)");
        g.fillStyle = fr; g.fillRect(0, 0, B, B);
      }
    }
    var cell = layout.cell, rad = Math.max(4, cell * 0.12);
    for (var w = 0; w < 16; w++) {
      var p = cellXY(w), wx = p.x - layout.bx, wy = p.y - layout.by;
      var wg = g.createLinearGradient(wx, wy, wx, wy + cell);
      wg.addColorStop(0, "#0a0f14"); wg.addColorStop(1, "#141c24");
      g.fillStyle = wg; rr(g, wx, wy, cell, cell, rad); g.fill();
      if (q > 0) {
        // inner shadow from the lip above
        g.save(); rr(g, wx, wy, cell, cell, rad); g.clip();
        var lwI = cell * 0.2;
        g.shadowColor = "rgba(0,0,0,0.85)"; g.shadowBlur = cell * 0.1; g.shadowOffsetY = cell * 0.04;
        g.strokeStyle = "#000"; g.lineWidth = lwI; rr(g, wx - lwI / 2, wy - lwI / 2, cell + lwI, cell + lwI, rad + lwI / 2); g.stroke();
        g.restore();
      }
      var lg = g.createLinearGradient(wx, wy, wx, wy + cell);
      lg.addColorStop(0, "rgba(0,0,0,0.3)"); lg.addColorStop(0.7, "rgba(150,220,235,0)"); lg.addColorStop(1, "rgba(150,220,235,0.18)");
      g.strokeStyle = lg; g.lineWidth = 1; rr(g, wx + 0.5, wy + 0.5, cell - 1, cell - 1, rad); g.stroke();
    }
    g.restore();
    var eg = g.createLinearGradient(0, 0, 0, B);
    eg.addColorStop(0, "rgba(190,240,250,0.38)"); eg.addColorStop(1, "rgba(190,240,250,0.05)");
    g.strokeStyle = eg; g.lineWidth = 1.5; rr(g, 0.75, 0.75, B - 1.5, B - 1.5, 15.3); g.stroke();
    boardC = { c: c, pad: pad }; boardKey = key;
    return boardC;
  }

  // Static backdrop: night sky, distant glacier ridges and a vignette, cached per screen size/quality.
  var bgC = null, bgKey = "";
  function backdrop() {
    var q = Q(), W = S.W, H = S.H, dpr = S.dpr, key = W + "x" + H + ":" + dpr + ":" + q;
    if (bgKey === key && bgC) return bgC;
    var c = mkCanvas(W * dpr, H * dpr), g = c.getContext("2d");
    g.scale(dpr, dpr);
    var sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#070b12"); sky.addColorStop(0.55, "#0c1520"); sky.addColorStop(1, "#0a1016");
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    var rnd = mulberry32(777);
    if (q > 0) {
      for (var i = 0; i < (q > 1 ? 160 : 70); i++) {
        var a = rnd() * rnd();
        g.fillStyle = "rgba(220,240,255," + (0.15 + a * 0.6) + ")";
        g.fillRect(rnd() * W, rnd() * H * 0.6, 1 + (a > 0.5 ? 0.6 : 0), 1 + (a > 0.5 ? 0.6 : 0));
      }
      var ridges = q > 1 ? 3 : 2;
      for (var rI = 0; rI < ridges; rI++) {
        var base = H * (0.62 + rI * 0.1), amp = H * (0.16 - rI * 0.035), shadeK = rI / ridges;
        g.beginPath(); g.moveTo(0, H);
        var x = 0, y = base - amp * rnd();
        g.lineTo(0, y);
        while (x < W) { x += 30 + rnd() * 70; y = base - amp * (0.2 + rnd() * 0.8); g.lineTo(x, y); }
        g.lineTo(W, H); g.closePath();
        var mg = g.createLinearGradient(0, base - amp, 0, H);
        mg.addColorStop(0, "rgba(" + Math.round(40 + 20 * (1 - shadeK)) + "," + Math.round(62 + 25 * (1 - shadeK)) + "," + Math.round(80 + 25 * (1 - shadeK)) + ",1)");
        mg.addColorStop(0.35, "rgb(" + Math.round(18 + 6 * shadeK) + "," + Math.round(28 + 6 * shadeK) + "," + Math.round(38 + 6 * shadeK) + ")");
        mg.addColorStop(1, "#090e13");
        g.fillStyle = mg; g.fill();
      }
      var glow = g.createRadialGradient(W / 2, layout.by + layout.B / 2, 10, W / 2, layout.by + layout.B / 2, Math.max(W, H) * 0.6);
      glow.addColorStop(0, "rgba(127,227,240,0.10)"); glow.addColorStop(1, "rgba(127,227,240,0)");
      g.fillStyle = glow; g.fillRect(0, 0, W, H);
      var vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.55)");
      g.fillStyle = vg; g.fillRect(0, 0, W, H);
    }
    bgC = c; bgKey = key;
    return c;
  }

  function drawAurora() {
    var W = S.W, H = S.H, t = S.time;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (var b = 0; b < 2; b++) {
      var y0 = H * (0.14 + b * 0.1), amp = H * 0.05;
      ctx.beginPath();
      for (var x = 0; x <= W + 20; x += 20) {
        var y = y0 + Math.sin(x * 0.006 + t * (0.25 + b * 0.1) + b * 2) * amp + Math.sin(x * 0.017 - t * 0.4) * amp * 0.3;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (var x2 = W + 20; x2 >= 0; x2 -= 20) {
        var y2 = y0 + Math.sin(x2 * 0.006 + t * (0.25 + b * 0.1) + b * 2) * amp + H * 0.16;
        ctx.lineTo(x2, y2);
      }
      ctx.closePath();
      var gr = ctx.createLinearGradient(0, y0 - amp, 0, y0 + H * 0.18);
      gr.addColorStop(0, b ? "rgba(120,90,255,0)" : "rgba(80,255,200,0)");
      gr.addColorStop(0.25, b ? "rgba(120,110,255,0.07)" : "rgba(80,255,200,0.09)");
      gr.addColorStop(1, "rgba(80,255,200,0)");
      ctx.fillStyle = gr; ctx.fill();
    }
    ctx.restore();
  }

  function drawBackground() {
    var W = S.W, H = S.H, q = Q();
    ctx.drawImage(backdrop(), 0, 0, W, H);
    if (q > 1) drawAurora();
    if (q === 0) {
      ctx.fillStyle = "rgba(220,240,248,0.35)";
      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i];
        var y = ((f.y + S.time * f.s) % 1) * (H + 10) - 5;
        var x = f.x * W + Math.sin(S.time * 0.6 + f.p) * 10;
        ctx.globalAlpha = 0.25 + 0.35 * (f.r / 2.2);
        ctx.beginPath(); ctx.arc(x, y, f.r, 0, 6.283); ctx.fill();
      }
      ctx.globalAlpha = 1;
      return;
    }
    // soft, depth-layered snow; the nearest flakes are large and blurred
    var n = q > 1 ? flakes.length : 28;
    for (var j = 0; j < n; j++) {
      var fl = flakes[j], near = j % 9 === 0 && q > 1;
      var sz = near ? fl.r * 9 : fl.r * 3.2, sp = near ? fl.s * 2.4 : fl.s;
      var fy = ((fl.y + S.time * sp) % 1) * (H + sz * 2) - sz;
      var fx = fl.x * W + Math.sin(S.time * 0.6 + fl.p) * (near ? 22 : 10);
      ctx.globalAlpha = near ? 0.18 : 0.25 + 0.4 * (fl.r / 2.2);
      ctx.drawImage(DOT, fx - sz / 2, fy - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;
  }

  function drawBox(x, y, w, h, label, value, accent) {
    var g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, "#1c2530"); g.addColorStop(1, "#11171e");
    ctx.fillStyle = g;
    S.roundRect(x, y, w, h, 10); ctx.fill();
    var eg = ctx.createLinearGradient(x, y, x, y + h);
    eg.addColorStop(0, "rgba(190,240,250,0.3)"); eg.addColorStop(1, "rgba(190,240,250,0.04)");
    ctx.strokeStyle = eg; ctx.lineWidth = 1; ctx.stroke();
    ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = C.dim; ctx.font = S.font(10, 700);
    ctx.fillText(label, x + w / 2, y + 17);
    ctx.fillStyle = accent; ctx.font = S.font(value.length > 6 ? 17 : 20, 800);
    ctx.fillText(value, x + w / 2, y + h - 11);
  }

  function drawHud() {
    var x = layout.bx, y = layout.y0, B = layout.B;
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = C.ice; ctx.font = S.font(12, 800);
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = "3px";
    ctx.fillText("FROST", x + 2, y + 18);
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = "0px";
    var ty = y + (B < 330 ? 54 : 60);
    ctx.font = S.font(B < 330 ? 34 : 42, 800);
    if (Q() > 0) {
      var tg = ctx.createLinearGradient(0, ty - 36, 0, ty);
      tg.addColorStop(0, "#ffffff"); tg.addColorStop(1, "#9fdfea");
      ctx.save(); ctx.shadowColor = "rgba(127,227,240,0.45)"; ctx.shadowBlur = 14;
      ctx.fillStyle = tg; ctx.fillText("2048", x, ty); ctx.restore();
    } else {
      ctx.fillStyle = C.text; ctx.fillText("2048", x, ty);
    }
    var bw = B < 330 ? 74 : 92, bh = 54;
    drawBox(x + B - bw, y + 6, bw, bh, "BEST", best.toLocaleString("en-US"), C.warm);
    drawBox(x + B - bw * 2 - 8, y + 6, bw, bh, "SCORE", game.score.toLocaleString("en-US"), C.text);
    for (var i = 0; i < floaters.length; i++) {
      var f = floaters[i], t = f.t / 0.8;
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = C.ice; ctx.font = S.font(15, 800); ctx.textAlign = "center";
      ctx.fillText(f.text, x + B - bw * 1.5 - 8, y + 4 - t * 26);
    }
    ctx.globalAlpha = 1;
  }

  function drawTile(v, x, y, s, scale) {
    var sp = tileSprite(v, s), k = scale, d = sp.full * k;
    ctx.drawImage(sp.c, x + s / 2 - d / 2, y + s / 2 - d / 2, d, d);
  }

  function render() {
    if (!game) return;
    drawBackground();
    drawHud();
    var B = layout.B, gap = layout.gap, cell = layout.cell;
    var bx = layout.bx, by = layout.by;
    if (bumpT > 0) {
      var k = Math.sin((0.18 - bumpT) / 0.18 * Math.PI) * 5;
      if (bumpDir === "L") bx -= k; else if (bumpDir === "R") bx += k; else if (bumpDir === "U") by -= k; else by += k;
    }
    var ox = bx - layout.bx, oy = by - layout.by;
    var bs = boardSprite();
    ctx.drawImage(bs.c, bx - bs.pad, by - bs.pad, B + bs.pad * 2, B + bs.pad * 2);
    var t = S.time - moveStart;
    var slideK = S.easeOut(S.clamp(t / SLIDE, 0, 1));
    if (t < SLIDE) {
      for (var gI = 0; gI < ghosts.length; gI++) {
        var gh = ghosts[gI], a = cellXY(gh.from), b = cellXY(gh.pos);
        drawTile(gh.v, S.lerp(a.x, b.x, slideK) + ox, S.lerp(a.y, b.y, slideK) + oy, cell, 1);
      }
    }
    for (var j = 0; j < 16; j++) {
      var tile = game.cells[j];
      if (!tile) continue;
      var scale = 1;
      if (tile.kind === "new") {
        var at = (t - SLIDE) / APPEAR;
        if (at < 0) continue;
        scale = at >= 1 ? 1 : 0.3 + 0.7 * S.easeOut(at);
      } else if (tile.kind === "merge") {
        var mt = (t - SLIDE * 0.85) / POP;
        if (mt < 0) continue;
        scale = mt >= 1 ? 1 : 1 + 0.14 * Math.sin(mt * Math.PI);
      }
      var fa = cellXY(tile.from), fb = cellXY(tile.pos);
      var k2 = tile.kind === "idle" ? slideK : 1;
      var tx = S.lerp(fa.x, fb.x, k2) + ox, ty = S.lerp(fa.y, fb.y, k2) + oy;
      drawTile(tile.v, tx, ty, cell, scale);
      // merge flash: an expanding ring of cold light
      if (tile.kind === "merge" && Q() > 0 && mt < 1) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = (1 - mt) * 0.7;
        ctx.strokeStyle = tile.v >= 1024 ? "#ffcf9a" : "#bff6ff";
        ctx.lineWidth = 2 + (1 - mt) * 3;
        var rg = cell * (0.55 + mt * 0.35);
        S.roundRect(tx + cell / 2 - rg, ty + cell / 2 - rg, rg * 2, rg * 2, rg * 0.3); ctx.stroke();
        ctx.restore();
      }
    }
    var fancy = Q() > 0;
    if (fancy) { ctx.save(); ctx.globalCompositeOperation = "lighter"; }
    for (var pi = 0; pi < particles.length; pi++) {
      var pt = particles[pi];
      if (pt.delay > 0) continue;
      ctx.globalAlpha = 1 - pt.life / pt.max;
      ctx.fillStyle = pt.col;
      ctx.save(); ctx.translate(pt.x + ox, pt.y + oy); ctx.rotate(pt.life * 8);
      if (fancy) {
        // ice shard: a thin glinting diamond with a soft halo
        ctx.drawImage(DOT, -pt.s * 2, -pt.s * 2, pt.s * 4, pt.s * 4);
        ctx.beginPath(); ctx.moveTo(0, -pt.s * 1.4); ctx.lineTo(pt.s * 0.5, 0); ctx.lineTo(0, pt.s * 1.4); ctx.lineTo(-pt.s * 0.5, 0); ctx.closePath(); ctx.fill();
      } else {
        ctx.fillRect(-pt.s / 2, -pt.s / 2, pt.s, pt.s);
      }
      ctx.restore();
    }
    if (fancy) ctx.restore();
    ctx.globalAlpha = 1;
    if (game.over) {
      ctx.fillStyle = "rgba(11,13,16," + Math.min(0.55, game.overT) + ")";
      S.roundRect(bx, by, B, B, 14); ctx.fill();
    }
    // footer
    var fy = layout.footY;
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillStyle = C.dim; ctx.font = S.font(B < 360 ? 11.5 : 13, 500);
    ctx.fillText(S.touch ? "Swipe to slide · merge to 2048" : "Arrows / WASD to slide · N for new game", bx, fy + 16);
    var btn = layout.btn;
    ctx.fillStyle = C.surface2;
    S.roundRect(btn.x, btn.y, btn.w, btn.h, 8); ctx.fill();
    ctx.strokeStyle = "#33404b"; ctx.stroke();
    ctx.fillStyle = C.ice; ctx.font = S.font(13, 700); ctx.textAlign = "center";
    ctx.fillText("New game", btn.x + btn.w / 2, btn.y + btn.h / 2 + 1);
  }

  /* ---------- boot ---------- */
  S.autoResume = true;
  newGame(null, true);
  S.connect({
    key: KEY,
    onInit: restore,
    onRestart: function () { newGame(); }
  });
  S.onPauseChange = function () { /* turn-based: nothing animates while hidden */ };
  S.loop(update, render);

  window.__BV_TEST__ = {
    get state() {
      return {
        board: game.cells.map(function (t) { return t ? t.v : 0; }),
        score: game.score, over: game.over, seed: game.seed, moves: game.moves,
        maxTile: game.maxTile, best: best
      };
    },
    newGame: function (seed) { newGame(seed); },
    move: function (d) { return move(String(d)); }
  };
})();
