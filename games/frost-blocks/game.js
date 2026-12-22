/* Frost Blocks — original 8x8 block placement puzzle for BlizzardVerse. */
(function () {
  "use strict";
  var S = window.Shell, C = S.C, ctx = S.ctx;
  var KEY = "frost-blocks";
  var N = 8;

  var ART = {
    mono: ["#"],
    d2h: ["##"], d2v: ["#", "#"],
    i3h: ["###"], i3v: ["#", "#", "#"],
    i4h: ["####"], i4v: ["#", "#", "#", "#"],
    i5h: ["#####"], i5v: ["#", "#", "#", "#", "#"],
    o2: ["##", "##"], o3: ["###", "###", "###"],
    r23: ["###", "###"], r32: ["##", "##", "##"],
    l3a: ["#.", "##"], l3b: ["##", "#."], l3c: ["##", ".#"], l3d: [".#", "##"],
    t4a: ["###", ".#."], t4b: [".#.", "###"], t4c: ["#.", "##", "#."], t4d: [".#", "##", ".#"],
    s4h: [".##", "##."], s4v: ["#.", "##", ".#"], z4h: ["##.", ".##"], z4v: [".#", "##", "#."],
    l4a: ["#.", "#.", "##"], l4b: ["###", "#.."], l4c: ["##", ".#", ".#"], l4d: ["..#", "###"],
    j4a: [".#", ".#", "##"], j4b: ["#..", "###"], j4c: ["##", "#.", "#."], j4d: ["###", "..#"],
    bl1: ["#..", "#..", "###"], bl2: ["###", "#..", "#.."], bl3: ["###", "..#", "..#"], bl4: ["..#", "..#", "###"]
  };
  // [names, weight per shape, color index]
  var FAMILIES = [
    [["mono"], 2, 4], [["d2h", "d2v"], 2.5, 4], [["i3h", "i3v"], 3, 0], [["i4h", "i4v"], 2.5, 1],
    [["i5h", "i5v"], 1.5, 1], [["o2"], 4, 3], [["o3"], 2, 2], [["r23", "r32"], 1.6, 2],
    [["l3a", "l3b", "l3c", "l3d"], 1.6, 5], [["t4a", "t4b", "t4c", "t4d"], 1, 0],
    [["s4h", "s4v", "z4h", "z4v"], 0.9, 5], [["l4a", "l4b", "l4c", "l4d", "j4a", "j4b", "j4c", "j4d"], 0.7, 3],
    [["bl1", "bl2", "bl3", "bl4"], 0.8, 1]
  ];
  var COLORS = ["#7fe3f0", "#4fb3c8", "#a7b6ff", "#ffb86b", "#f3d9b8", "#8fdcbc"];
  var SHAPES = {}, TABLE = [], TOTAL = 0;
  FAMILIES.forEach(function (f) {
    f[0].forEach(function (name) {
      var art = ART[name], cells = [];
      for (var r = 0; r < art.length; r++) for (var c = 0; c < art[r].length; c++) if (art[r].charAt(c) === "#") cells.push([r, c]);
      SHAPES[name] = { name: name, cells: cells, rows: art.length, cols: art[0].length, color: f[2] };
      TABLE.push([name, f[1]]);
      TOTAL += f[1];
    });
  });

  var ACH = [
    { id: "first-clear", name: "Thaw", desc: "lines" },
    { id: "triple-clear", name: "Ice Breaker" },
    { id: "combo-3", name: "Cold Streak" },
    { id: "score-2000", name: "Glacier Architect" }
  ];
  S.defineAchievements(ACH);

  var g = null, best = 0, mode = "play";
  var L = {};
  var drag = null, hover = null;
  var effects = [], floaters = [], pops = new Array(N * N).fill(-10);

  /* ---------- core rules ---------- */
  function fits(board, shape, r, c) {
    if (r < 0 || c < 0 || r + shape.rows > N || c + shape.cols > N) return false;
    for (var i = 0; i < shape.cells.length; i++) {
      if (board[(r + shape.cells[i][0]) * N + c + shape.cells[i][1]]) return false;
    }
    return true;
  }
  function anyFit(board, shape) {
    for (var r = 0; r <= N - shape.rows; r++) for (var c = 0; c <= N - shape.cols; c++) if (fits(board, shape, r, c)) return { r: r, c: c };
    return null;
  }
  function pickShape() {
    var x = g.rng() * TOTAL;
    for (var i = 0; i < TABLE.length; i++) { x -= TABLE[i][1]; if (x <= 0) return TABLE[i][0]; }
    return TABLE[TABLE.length - 1][0];
  }
  function refill() {
    var set;
    for (var attempt = 0; attempt < 4; attempt++) {
      set = [pickShape(), pickShape(), pickShape()];
      if (set.some(function (n) { return anyFit(g.board, SHAPES[n]); })) break;
    }
    g.pieces = set;
    g.dealT = S.time;
  }
  function linesFor(board) {
    var rows = [], cols = [];
    for (var r = 0; r < N; r++) { var full = true; for (var c = 0; c < N; c++) if (!board[r * N + c]) { full = false; break; } if (full) rows.push(r); }
    for (var c2 = 0; c2 < N; c2++) { var full2 = true; for (var r2 = 0; r2 < N; r2++) if (!board[r2 * N + c2]) { full2 = false; break; } if (full2) cols.push(c2); }
    return { rows: rows, cols: cols };
  }
  function checkOver() {
    for (var i = 0; i < 3; i++) if (g.pieces[i] && anyFit(g.board, SHAPES[g.pieces[i]])) return false;
    return true;
  }

  function newGame(seed, quiet) {
    seed = (seed == null ? S.randomSeed() : Number(seed)) >>> 0;
    g = { seed: seed, rng: S.mulberry32(seed), board: new Array(N * N).fill(0), pieces: [null, null, null], score: 0, combo: 0, placed: 0, lines: 0, time: 0, startBest: best, over: false, overT: 0, shown: false, selected: -1, kb: null, dealT: 0 };
    refill();
    effects = []; floaters = []; pops = new Array(N * N).fill(-10);
    drag = null; hover = null;
    mode = "play";
    if (!quiet) {
      S.hideOverlay();
      if (window.BV) BV.score(0);
      save();
    }
  }

  function place(i, r, c) {
    var name = g.pieces[i];
    if (!name || g.over) return false;
    var sh = SHAPES[name];
    if (!fits(g.board, sh, r, c)) return false;
    var cx = 0, cy = 0;
    sh.cells.forEach(function (p) {
      var idx = (r + p[0]) * N + c + p[1];
      g.board[idx] = sh.color + 1;
      pops[idx] = S.time;
      cx += c + p[1] + 0.5; cy += r + p[0] + 0.5;
    });
    cx /= sh.cells.length; cy /= sh.cells.length;
    g.pieces[i] = null;
    g.placed++;
    var gained = sh.cells.length;
    var ln = linesFor(g.board);
    var count = ln.rows.length + ln.cols.length;
    if (count) {
      g.combo++;
      var bonus = 10 * count * count * g.combo;
      gained += bonus;
      g.lines += count;
      var cleared = {};
      ln.rows.forEach(function (rr) { for (var k = 0; k < N; k++) cleared[rr * N + k] = 1; });
      ln.cols.forEach(function (cc) { for (var k = 0; k < N; k++) cleared[k * N + cc] = 1; });
      Object.keys(cleared).forEach(function (key, n) {
        var idx = Number(key);
        effects.push({ idx: idx, color: g.board[idx] - 1, t: 0, delay: n * 0.006 });
        g.board[idx] = 0;
      });
      floaters.push({ x: cx, y: cy - 0.6, text: count > 1 ? count + " lines +" + bonus : "+" + bonus, t: 0, warm: true });
      if (g.combo > 1) floaters.push({ x: cx, y: cy + 0.4, text: "Combo x" + g.combo, t: -0.12, warm: false });
      var base = 523;
      for (var s = 0; s < Math.min(count, 4); s++) S.tone(base * Math.pow(2, [0, 4, 7, 12][s] / 12), 0.22, { type: "triangle", vol: 0.1, delay: s * 0.06 });
      S.noise(0.3, { freq: 5000, sweep: 1200, q: 0.5, vol: 0.06 });
      S.unlock("first-clear");
      if (count >= 3) S.unlock("triple-clear");
      if (g.combo >= 3) S.unlock("combo-3");
    } else {
      g.combo = 0;
      S.tone(330 + sh.cells.length * 30, 0.08, { type: "triangle", vol: 0.09 });
      S.noise(0.05, { freq: 900, q: 1, vol: 0.05 });
    }
    g.score += gained;
    if (g.score > best) best = g.score;
    if (g.score >= 2000) S.unlock("score-2000");
    if (!g.pieces[0] && !g.pieces[1] && !g.pieces[2]) refill();
    if (window.BV) BV.score(g.score);
    // keep keyboard flow: move selection to the next available piece
    if (g.selected === i) {
      g.selected = -1; g.kb = null;
      if (lastInputKeyboard) selectNext(1);
    }
    if (checkOver()) endGame(); else save();
    return true;
  }

  function endGame() {
    g.over = true;
    g.selected = -1; g.kb = null; drag = null;
    if (window.BV) {
      BV.gameOver(g.score, { durationMs: Math.round(g.time * 1000), stats: { placed: g.placed, lines: g.lines } });
    }
    S.tone(392, 0.25, { type: "triangle", vol: 0.1 });
    S.tone(294, 0.4, { type: "triangle", vol: 0.1, delay: 0.18 });
    save();
  }

  function showGameOver() {
    g.shown = true;
    mode = "over";
    S.showOverlay({
      kicker: "No room left",
      title: g.score.toLocaleString("en-US"),
      badge: g.score > g.startBest && g.score > 0 ? "New best score" : "",
      stats: [["Lines", String(g.lines)], ["Pieces", String(g.placed)], ["Best", best.toLocaleString("en-US")]],
      button: "Play again",
      hint: "Enter to play again",
      onButton: function () { newGame(); }
    });
  }

  function save() {
    var data = { v: 1, best: best, unlocked: S.unlocked, game: null };
    if (g && !g.over && g.placed > 0) data.game = { board: g.board.slice(), pieces: g.pieces.slice(), score: g.score, combo: g.combo, placed: g.placed, lines: g.lines };
    S.persist(KEY, data);
  }
  function restore(saved) {
    if (typeof saved.best === "number" && saved.best > best) best = Math.floor(saved.best);
    var s = saved.game;
    if (!s || g.placed > 0 || !Array.isArray(s.board) || s.board.length !== N * N || !Array.isArray(s.pieces) || s.pieces.length !== 3) return;
    var okPieces = s.pieces.every(function (p) { return p === null || SHAPES[p]; });
    if (!okPieces || s.pieces.every(function (p) { return p === null; })) return;
    g.board = s.board.map(function (v) { v = Number(v) | 0; return v >= 0 && v <= COLORS.length ? v : 0; });
    g.pieces = s.pieces.slice();
    g.score = Number(s.score) || 0; g.combo = Number(s.combo) || 0; g.placed = Number(s.placed) || 0; g.lines = Number(s.lines) || 0;
    if (checkOver()) { newGame(null, true); return; }
    if (window.BV) BV.score(g.score);
  }

  /* ---------- selection / keyboard ---------- */
  var lastInputKeyboard = false;
  function defaultSpot(sh) {
    var best0 = null, bd = 1e9, cr = (N - sh.rows) / 2, cc = (N - sh.cols) / 2;
    for (var r = 0; r <= N - sh.rows; r++) for (var c = 0; c <= N - sh.cols; c++) {
      if (!fits(g.board, sh, r, c)) continue;
      var d = Math.abs(r - cr) + Math.abs(c - cc);
      if (d < bd) { bd = d; best0 = { r: r, c: c }; }
    }
    return best0 || { r: Math.floor(cr), c: Math.floor(cc) };
  }
  function select(i) {
    if (!g.pieces[i] || g.over) return;
    g.selected = i;
    g.kb = defaultSpot(SHAPES[g.pieces[i]]);
    S.tone(660, 0.04, { type: "sine", vol: 0.05 });
  }
  function selectNext(step) {
    for (var k = 1; k <= 3; k++) {
      var i = ((g.selected < 0 ? (step > 0 ? -1 : 3) : g.selected) + step * k + 6) % 3;
      if (g.pieces[i]) { select(i); return; }
    }
  }
  window.addEventListener("keydown", function (e) {
    if (S.overlayVisible || g.over) return;
    lastInputKeyboard = true;
    var k = e.key;
    if (k === "1" || k === "2" || k === "3") { select(Number(k) - 1); return; }
    if (k === "Tab") { e.preventDefault(); selectNext(e.shiftKey ? -1 : 1); return; }
    if (k === "Escape") { g.selected = -1; g.kb = null; return; }
    if ((k === "n" || k === "N") && !e.repeat) { newGame(); return; }
    var mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], w: [-1, 0], s: [1, 0], a: [0, -1], d: [0, 1] }[k];
    if (mv) {
      e.preventDefault();
      if (g.selected < 0) { selectNext(1); return; }
      var sh = SHAPES[g.pieces[g.selected]];
      g.kb.r = S.clamp(g.kb.r + mv[0], 0, N - sh.rows);
      g.kb.c = S.clamp(g.kb.c + mv[1], 0, N - sh.cols);
      return;
    }
    if (k === "Enter" || k === " ") {
      e.preventDefault();
      if (g.selected < 0) { selectNext(1); return; }
      if (!place(g.selected, g.kb.r, g.kb.c)) S.tone(140, 0.08, { type: "triangle", vol: 0.06 });
    }
  });

  /* ---------- pointer drag & drop ---------- */
  function slotAt(x, y) {
    for (var i = 0; i < 3; i++) {
      var s = L.slots[i];
      if (x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h) return i;
    }
    return -1;
  }
  function ghostFromPointer(i, x, y, lift) {
    var sh = SHAPES[g.pieces[i]];
    var pw = sh.cols * L.cell, ph = sh.rows * L.cell;
    var px = x - pw / 2, py = y - ph / 2 - (lift ? L.cell * 1.4 + ph / 2 : 0);
    var c = Math.round((px - L.bx) / L.cell), r = Math.round((py - L.by) / L.cell);
    if (r < -2 || c < -2 || r > N + 1 || c > N + 1) return null;
    return { r: r, c: c, valid: fits(g.board, sh, r, c), px: px, py: py };
  }
  S.canvas.addEventListener("pointerdown", function (e) {
    if (S.overlayVisible || g.over) return;
    lastInputKeyboard = false;
    var i = slotAt(e.clientX, e.clientY);
    if (i >= 0 && g.pieces[i]) {
      g.selected = i; g.kb = null;
      drag = { i: i, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, lift: e.pointerType === "touch", moved: false, ghost: null };
      S.tone(520, 0.04, { type: "sine", vol: 0.05 });
      return;
    }
    // tap-to-place on the board for a selected piece
    if (g.selected >= 0 && g.pieces[g.selected]) {
      var gh = ghostFromPointer(g.selected, e.clientX, e.clientY, false);
      if (gh && gh.valid) place(g.selected, gh.r, gh.c);
    }
  });
  S.canvas.addEventListener("pointermove", function (e) {
    if (!drag) {
      hover = (g && g.selected >= 0 && g.pieces[g.selected] && e.pointerType === "mouse") ? ghostFromPointer(g.selected, e.clientX, e.clientY, false) : null;
      return;
    }
    drag.x = e.clientX; drag.y = e.clientY;
    if (Math.abs(drag.x - drag.sx) + Math.abs(drag.y - drag.sy) > 6) drag.moved = true;
    drag.ghost = ghostFromPointer(drag.i, drag.x, drag.y, drag.lift);
  });
  function endDrag(e) {
    if (!drag) return;
    var d = drag;
    drag = null;
    if (e.type === "pointerup" && d.moved) {
      var gh = ghostFromPointer(d.i, e.clientX, e.clientY, d.lift);
      if (gh && gh.valid && place(d.i, gh.r, gh.c)) return;
      if (gh) S.tone(150, 0.08, { type: "triangle", vol: 0.06 });
    }
  }
  S.canvas.addEventListener("pointerup", endDrag);
  S.canvas.addEventListener("pointercancel", endDrag);
  S.canvas.addEventListener("pointerleave", function () { hover = null; });

  /* ---------- layout ---------- */
  function relayout(W, H) {
    var landscape = W > H * 1.08;
    var hud = 70;
    var B;
    if (landscape) {
      B = Math.min(H - hud - 40, (W - 60) / 1.42, 560);
    } else {
      B = Math.min(W - 28, (H - hud - 40) / 1.38, 560);
    }
    var cell = Math.max(12, Math.floor(B / N));
    B = cell * N;
    L.cell = cell; L.B = B;
    var slotSize = Math.floor(B / 3);
    L.slots = [];
    if (landscape) {
      var totalW = B + 24 + slotSize * 1.25;
      L.bx = Math.round((W - totalW) / 2);
      L.by = Math.round(hud + (H - hud - B) / 2 - 10);
      for (var i = 0; i < 3; i++) L.slots.push({ x: L.bx + B + 24, y: L.by + i * slotSize, w: Math.round(slotSize * 1.25), h: slotSize - 8 });
    } else {
      var totalH = hud + B + 16 + slotSize;
      L.bx = Math.round((W - B) / 2);
      L.by = Math.round(Math.max(hud, (H - totalH) / 2 + hud));
      for (var j = 0; j < 3; j++) L.slots.push({ x: L.bx + j * slotSize + 3, y: L.by + B + 16, w: slotSize - 6, h: slotSize - 6 });
    }
    L.trayScale = Math.min(0.55, (slotSize - 16) / (5 * cell));
  }
  S.onResize(relayout);

  /* ---------- update/render ---------- */
  function update(dt) {
    if (!g) return;
    if (!g.over && g.placed > 0) g.time += dt;
    if (g.over && !g.shown) { g.overT += dt; if (g.overT > 0.7) showGameOver(); }
    for (var i = effects.length - 1; i >= 0; i--) { effects[i].t += dt; if (effects[i].t > 0.45 + effects[i].delay) effects.splice(i, 1); }
    for (var f = floaters.length - 1; f >= 0; f--) { floaters[f].t += dt; if (floaters[f].t > 1) floaters.splice(f, 1); }
  }

  /* ---------- graphics (quality-aware, cached sprites) ---------- */
  var QL = { low: 0, medium: 1, high: 2 };
  function Q() { var q = QL[S.quality]; return q === undefined ? 2 : q; }
  function mkCanvas(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  function rr(gc, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    gc.beginPath(); gc.moveTo(x + r, y);
    gc.arcTo(x + w, y, x + w, y + h, r); gc.arcTo(x + w, y + h, x, y + h, r);
    gc.arcTo(x, y + h, x, y, r); gc.arcTo(x, y, x + w, y, r); gc.closePath();
  }
  function shade(hex, k) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, gg = (n >> 8) & 255, b = n & 255, t = k < 0 ? 0 : 255, a = Math.abs(k);
    return "rgb(" + Math.round(r + (t - r) * a) + "," + Math.round(gg + (t - gg) * a) + "," + Math.round(b + (t - b) * a) + ")";
  }
  var DOT = (function () {
    var c = mkCanvas(32, 32), x = c.getContext("2d"), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, "rgba(235,248,255,1)"); gr.addColorStop(0.35, "rgba(220,242,250,0.55)"); gr.addColorStop(1, "rgba(220,242,250,0)");
    x.fillStyle = gr; x.fillRect(0, 0, 32, 32); return c;
  })();
  var flakes = [];
  for (var fi = 0; fi < 40; fi++) flakes.push({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.6, s: 0.008 + Math.random() * 0.02, p: Math.random() * 6.28 });

  // A block is a bevelled, faceted crystal: lit table on top, darker pavilion facets on the sides.
  var cellCache = {}, cellKey = "";
  function cellSprite(color, s) {
    var q = Q(), dpr = S.dpr, key = Math.round(s * dpr) + ":" + q;
    if (key !== cellKey) { cellCache = {}; cellKey = key; }
    if (cellCache[color]) return cellCache[color];
    var pad = Math.ceil(s * 0.18), full = s + pad * 2;
    var c = mkCanvas(full * dpr, full * dpr), x = c.getContext("2d");
    x.scale(dpr, dpr);
    var o = pad + 1, sz = s - 2, r = Math.max(3, sz * 0.18);
    if (q > 0) {
      x.save(); x.shadowColor = "rgba(0,0,0,0.55)"; x.shadowBlur = s * 0.14; x.shadowOffsetY = s * 0.07;
      x.fillStyle = color; rr(x, o, o, sz, sz, r); x.fill(); x.restore();
    }
    var body = x.createLinearGradient(o, o, o + sz * 0.3, o + sz);
    body.addColorStop(0, shade(color, 0.25)); body.addColorStop(0.6, color); body.addColorStop(1, shade(color, -0.4));
    x.fillStyle = body; rr(x, o, o, sz, sz, r); x.fill();
    x.save(); rr(x, o, o, sz, sz, r); x.clip();
    if (q > 0) {
      // bevel facets around an inset table
      var b = sz * 0.17, ix = o + b, iy = o + b, iw = sz - b * 2;
      var facets = [
        [[o, o], [o + sz, o], [ix + iw, iy], [ix, iy], "rgba(255,255,255,0.34)"],
        [[o, o], [ix, iy], [ix, iy + iw], [o, o + sz], "rgba(255,255,255,0.14)"],
        [[o + sz, o], [o + sz, o + sz], [ix + iw, iy + iw], [ix + iw, iy], "rgba(0,0,0,0.16)"],
        [[o, o + sz], [ix, iy + iw], [ix + iw, iy + iw], [o + sz, o + sz], "rgba(0,0,0,0.32)"]
      ];
      for (var f = 0; f < 4; f++) {
        var P = facets[f];
        x.fillStyle = P[4];
        x.beginPath(); x.moveTo(P[0][0], P[0][1]); x.lineTo(P[1][0], P[1][1]); x.lineTo(P[2][0], P[2][1]); x.lineTo(P[3][0], P[3][1]); x.closePath(); x.fill();
      }
      var tg = x.createLinearGradient(ix, iy, ix + iw, iy + iw);
      tg.addColorStop(0, shade(color, 0.18)); tg.addColorStop(1, shade(color, -0.12));
      x.fillStyle = tg; rr(x, ix, iy, iw, iw, Math.max(2, r * 0.5)); x.fill();
      if (q > 1) {
        // frost inclusions and a specular glint on the table
        var rnd = S.mulberry32(color.length * 131 + parseInt(color.slice(1), 16) % 977);
        for (var k = 0; k < 5; k++) {
          x.strokeStyle = "rgba(255,255,255," + (0.08 + rnd() * 0.1) + ")"; x.lineWidth = 0.7;
          var px = ix + rnd() * iw, py = iy + rnd() * iw, a = rnd() * 6.283, L2 = iw * (0.2 + rnd() * 0.35);
          x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * L2, py + Math.sin(a) * L2); x.stroke();
        }
        var sg = x.createRadialGradient(ix + iw * 0.25, iy + iw * 0.22, 0, ix + iw * 0.25, iy + iw * 0.22, iw * 0.5);
        sg.addColorStop(0, "rgba(255,255,255,0.45)"); sg.addColorStop(1, "rgba(255,255,255,0)");
        x.fillStyle = sg; x.fillRect(ix, iy, iw, iw);
      }
      x.strokeStyle = "rgba(255,255,255,0.22)"; x.lineWidth = 0.8; rr(x, ix, iy, iw, iw, Math.max(2, r * 0.5)); x.stroke();
    } else {
      x.fillStyle = "rgba(255,255,255,0.22)";
      x.beginPath(); x.moveTo(o, o); x.lineTo(o + sz * 0.55, o); x.lineTo(o, o + sz * 0.55); x.closePath(); x.fill();
      x.fillStyle = "rgba(0,0,0,0.18)"; x.fillRect(o, o + sz * 0.82, sz, sz);
    }
    x.restore();
    var eg = x.createLinearGradient(o, o, o, o + sz);
    eg.addColorStop(0, "rgba(255,255,255,0.45)"); eg.addColorStop(1, "rgba(0,0,0,0.3)");
    x.strokeStyle = eg; x.lineWidth = 1; rr(x, o + 0.5, o + 0.5, sz - 1, sz - 1, r); x.stroke();
    cellCache[color] = { c: c, full: full };
    return cellCache[color];
  }

  // Frosted slab with recessed wells, cached per size/quality.
  var boardC = null, boardKey = "";
  function boardSprite() {
    var q = Q(), B = L.B, cell = L.cell, dpr = S.dpr, key = B + ":" + cell + ":" + dpr + ":" + q;
    if (boardC && boardKey === key) return boardC;
    var pad = 36, F = B + 16, c = mkCanvas((F + pad * 2) * dpr, (F + pad * 2) * dpr), x = c.getContext("2d");
    x.scale(dpr, dpr); x.translate(pad, pad);
    x.save();
    if (q > 0) { x.shadowColor = "rgba(0,0,0,0.65)"; x.shadowBlur = 26; x.shadowOffsetY = 12; }
    x.fillStyle = "#121a22"; rr(x, 0, 0, F, F, 14); x.fill();
    x.restore();
    var bg = x.createLinearGradient(0, 0, F, F);
    bg.addColorStop(0, "#22323f"); bg.addColorStop(0.5, "#16212b"); bg.addColorStop(1, "#0f161d");
    x.fillStyle = bg; rr(x, 0, 0, F, F, 14); x.fill();
    var rnd = S.mulberry32(9090);
    if (q > 0) {
      x.save(); rr(x, 0, 0, F, F, 14); x.clip();
      for (var i = 0; i < (q > 1 ? 1000 : 380); i++) {
        x.fillStyle = "rgba(200,235,245," + (rnd() * 0.06) + ")";
        x.fillRect(rnd() * F, rnd() * F, 1 + rnd() * 1.6, 1 + rnd() * 1.6);
      }
      var corners = [[0, 0], [F, 0], [0, F], [F, F]];
      for (var cI = 0; cI < 4; cI++) {
        var fr = x.createRadialGradient(corners[cI][0], corners[cI][1], 0, corners[cI][0], corners[cI][1], F * 0.28);
        fr.addColorStop(0, "rgba(225,247,255,0.13)"); fr.addColorStop(1, "rgba(225,247,255,0)");
        x.fillStyle = fr; x.fillRect(0, 0, F, F);
      }
      x.restore();
    }
    var rad = Math.max(3, cell * 0.14);
    for (var rI = 0; rI < N; rI++) for (var cJ = 0; cJ < N; cJ++) {
      var wx = 8 + cJ * cell + 2, wy = 8 + rI * cell + 2, ws = cell - 4;
      var wg = x.createLinearGradient(wx, wy, wx, wy + ws);
      wg.addColorStop(0, "#0a0f14"); wg.addColorStop(1, "#151d25");
      x.fillStyle = wg; rr(x, wx, wy, ws, ws, rad); x.fill();
      if (q > 0) {
        x.save(); rr(x, wx, wy, ws, ws, rad); x.clip();
        var lw = ws * 0.2;
        x.shadowColor = "rgba(0,0,0,0.85)"; x.shadowBlur = ws * 0.1; x.shadowOffsetY = ws * 0.05;
        x.strokeStyle = "#000"; x.lineWidth = lw; rr(x, wx - lw / 2, wy - lw / 2, ws + lw, ws + lw, rad + lw / 2); x.stroke();
        x.restore();
        var lg = x.createLinearGradient(wx, wy, wx, wy + ws);
        lg.addColorStop(0, "rgba(150,220,235,0)"); lg.addColorStop(0.75, "rgba(150,220,235,0)"); lg.addColorStop(1, "rgba(150,220,235,0.16)");
        x.strokeStyle = lg; x.lineWidth = 1; rr(x, wx + 0.5, wy + 0.5, ws - 1, ws - 1, rad); x.stroke();
      }
    }
    var eg = x.createLinearGradient(0, 0, 0, F);
    eg.addColorStop(0, "rgba(190,240,250,0.38)"); eg.addColorStop(1, "rgba(190,240,250,0.05)");
    x.strokeStyle = eg; x.lineWidth = 1.5; rr(x, 0.75, 0.75, F - 1.5, F - 1.5, 13.3); x.stroke();
    boardC = { c: c, pad: pad, F: F }; boardKey = key;
    return boardC;
  }

  // Night sky over glacier ridges, with a vignette; cached per screen size/quality.
  var bgC = null, bgKey = "";
  function backdrop() {
    var q = Q(), W = S.W, H = S.H, dpr = S.dpr, key = W + "x" + H + ":" + dpr + ":" + q + ":" + L.bx;
    if (bgC && bgKey === key) return bgC;
    var c = mkCanvas(W * dpr, H * dpr), x = c.getContext("2d");
    x.scale(dpr, dpr);
    var sky = x.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#070b12"); sky.addColorStop(0.55, "#0c1520"); sky.addColorStop(1, "#0a1016");
    x.fillStyle = sky; x.fillRect(0, 0, W, H);
    var rnd = S.mulberry32(31337);
    if (q > 0) {
      for (var i = 0; i < (q > 1 ? 160 : 70); i++) {
        var a = rnd() * rnd();
        x.fillStyle = "rgba(220,240,255," + (0.15 + a * 0.6) + ")";
        x.fillRect(rnd() * W, rnd() * H * 0.6, 1, 1);
      }
      for (var rI = 0; rI < (q > 1 ? 3 : 2); rI++) {
        var base = H * (0.62 + rI * 0.1), amp = H * (0.16 - rI * 0.035), k = rI / 3;
        x.beginPath(); x.moveTo(0, H);
        var px = 0; x.lineTo(0, base - amp * rnd());
        while (px < W) { px += 30 + rnd() * 70; x.lineTo(px, base - amp * (0.2 + rnd() * 0.8)); }
        x.lineTo(W, H); x.closePath();
        var mg = x.createLinearGradient(0, base - amp, 0, H);
        mg.addColorStop(0, "rgb(" + Math.round(60 - 20 * k) + "," + Math.round(87 - 25 * k) + "," + Math.round(105 - 25 * k) + ")");
        mg.addColorStop(0.35, "rgb(" + Math.round(18 + 6 * k) + "," + Math.round(28 + 6 * k) + "," + Math.round(38 + 6 * k) + ")");
        mg.addColorStop(1, "#090e13");
        x.fillStyle = mg; x.fill();
      }
      var vg = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.55)");
      x.fillStyle = vg; x.fillRect(0, 0, W, H);
    }
    var glow = x.createRadialGradient(L.bx + L.B / 2, L.by + L.B / 2, 10, L.bx + L.B / 2, L.by + L.B / 2, Math.max(W, H) * 0.6);
    glow.addColorStop(0, "rgba(127,227,240,0.08)"); glow.addColorStop(1, "rgba(127,227,240,0)");
    x.fillStyle = glow; x.fillRect(0, 0, W, H);
    bgC = c; bgKey = key;
    return c;
  }

  function drawBackdrop() {
    var W = S.W, H = S.H, q = Q();
    ctx.drawImage(backdrop(), 0, 0, W, H);
    if (q === 0) return;
    var n = q > 1 ? flakes.length : 22;
    for (var j = 0; j < n; j++) {
      var fl = flakes[j], near = j % 9 === 0 && q > 1;
      var sz = near ? fl.r * 9 : fl.r * 3.2, sp = near ? fl.s * 2.4 : fl.s;
      var fy = ((fl.y + S.time * sp) % 1) * (H + sz * 2) - sz;
      var fx = fl.x * W + Math.sin(S.time * 0.6 + fl.p) * (near ? 22 : 10);
      ctx.globalAlpha = near ? 0.16 : 0.22 + 0.35 * (fl.r / 2.2);
      ctx.drawImage(DOT, fx - sz / 2, fy - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;
  }

  function drawCell(x, y, s, color, alpha, scale) {
    scale = scale == null ? 1 : scale;
    var sp = cellSprite(color, s), d = sp.full * scale;
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.drawImage(sp.c, x + s / 2 - d / 2, y + s / 2 - d / 2, d, d);
    ctx.globalAlpha = 1;
  }

  function drawPiece(name, x, y, cell, alpha, dim) {
    var sh = SHAPES[name];
    for (var i = 0; i < sh.cells.length; i++) {
      drawCell(x + sh.cells[i][1] * cell, y + sh.cells[i][0] * cell, cell, dim ? "#3a4350" : COLORS[sh.color], alpha);
    }
  }

  function currentGhost() {
    if (drag && drag.moved && drag.ghost) return { i: drag.i, r: drag.ghost.r, c: drag.ghost.c, valid: drag.ghost.valid };
    if (!drag && g.selected >= 0 && g.pieces[g.selected]) {
      if (hover && !lastInputKeyboard) return { i: g.selected, r: hover.r, c: hover.c, valid: hover.valid };
      if (g.kb) return { i: g.selected, r: g.kb.r, c: g.kb.c, valid: fits(g.board, SHAPES[g.pieces[g.selected]], g.kb.r, g.kb.c), kb: true };
    }
    return null;
  }

  function render() {
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    drawBackdrop();
    if (!g) return;
    var cell = L.cell, bx = L.bx, by = L.by, B = L.B;

    // HUD
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
    ctx.fillStyle = C.ice; ctx.font = S.font(11, 800); ctx.fillText("SCORE", bx, by - 44);
    ctx.fillStyle = C.text; ctx.font = S.font(28, 800); ctx.fillText(g.score.toLocaleString("en-US"), bx, by - 14);
    var right = L.slots[2].x + L.slots[2].w;
    ctx.textAlign = "right";
    ctx.fillStyle = C.dim; ctx.font = S.font(11, 800); ctx.fillText("BEST", right, by - 44);
    ctx.fillStyle = C.warm; ctx.font = S.font(20, 800); ctx.fillText(best.toLocaleString("en-US"), right, by - 14);
    if (g.combo > 1) {
      ctx.textAlign = "center"; ctx.fillStyle = C.warm; ctx.font = S.font(13, 800);
      ctx.fillText("COMBO x" + g.combo, bx + B / 2, by - 16);
    }

    // board
    var bs = boardSprite();
    ctx.drawImage(bs.c, bx - 8 - bs.pad, by - 8 - bs.pad, bs.F + bs.pad * 2, bs.F + bs.pad * 2);
    var ghost = currentGhost();
    var preview = {};
    if (ghost && ghost.valid) {
      var tmp = g.board.slice(), sh = SHAPES[g.pieces[ghost.i]];
      sh.cells.forEach(function (p) { tmp[(ghost.r + p[0]) * N + ghost.c + p[1]] = 1; });
      var ln = linesFor(tmp);
      ln.rows.forEach(function (rr) { for (var k = 0; k < N; k++) preview[rr * N + k] = 1; });
      ln.cols.forEach(function (cc) { for (var k = 0; k < N; k++) preview[k * N + cc] = 1; });
    }
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
      var idx = r * N + c, x = bx + c * cell, y = by + r * cell;
      if (preview[idx]) {
        ctx.fillStyle = "rgba(127,227,240,0.16)";
        S.roundRect(x + 2, y + 2, cell - 4, cell - 4, Math.max(3, cell * 0.14)); ctx.fill();
      }
      var v = g.board[idx];
      if (v) {
        var pt = S.time - pops[idx], sc = pt < 0.18 ? 0.86 + 0.14 * S.easeOut(pt / 0.18) : 1;
        drawCell(x, y, cell, g.over ? "#4a5462" : preview[idx] ? "#c9f4f9" : COLORS[v - 1], 1, sc);
      }
    }
    // clearing effects
    effects.forEach(function (e) {
      var t = Math.max(0, e.t - e.delay) / 0.45;
      var x = bx + (e.idx % N) * cell, y = by + Math.floor(e.idx / N) * cell;
      if (t < 0.25) drawCell(x, y, cell, "#ffffff", 0.9);
      else drawCell(x, y, cell, COLORS[e.color] || C.ice, 1 - (t - 0.25) / 0.75, 1 - (t - 0.25) * 0.9);
      // shattering sparkle: a few glints flung out of the breaking block
      if (Q() > 0 && t > 0) {
        ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = Math.max(0, 1 - t) * 0.85;
        var cx0 = x + cell / 2, cy0 = y + cell / 2, nS = Q() > 1 ? 4 : 2;
        for (var k = 0; k < nS; k++) {
          var ang = (e.idx * 2.39 + k * 1.571), dist = cell * (0.2 + t * 0.9), ss = cell * (0.35 - t * 0.2);
          ctx.drawImage(DOT, cx0 + Math.cos(ang) * dist - ss / 2, cy0 + Math.sin(ang) * dist - ss / 2 + t * t * cell * 0.6, ss, ss);
        }
        ctx.restore();
      }
    });
    // ghost
    if (ghost) {
      var gsh = SHAPES[g.pieces[ghost.i]];
      gsh.cells.forEach(function (p) {
        var rr = ghost.r + p[0], cc = ghost.c + p[1];
        if (rr < 0 || cc < 0 || rr >= N || cc >= N) return;
        var x = bx + cc * cell, y = by + rr * cell;
        if (ghost.valid) {
          var col = COLORS[gsh.color];
          drawCell(x, y, cell, col, 0.22);
          ctx.strokeStyle = col; ctx.lineWidth = 2;
          S.roundRect(x + 3, y + 3, cell - 6, cell - 6, Math.max(3, cell * 0.16)); ctx.stroke();
        }
        else {
          ctx.strokeStyle = "rgba(255,122,122,0.75)"; ctx.lineWidth = 2;
          S.roundRect(x + 4, y + 4, cell - 8, cell - 8, 5); ctx.stroke();
        }
      });
      if (ghost.kb) {
        ctx.strokeStyle = ghost.valid ? C.ice : C.danger; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
        S.roundRect(bx + ghost.c * cell, by + ghost.r * cell, gsh.cols * cell, gsh.rows * cell, 6); ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // tray
    for (var i = 0; i < 3; i++) {
      var s = L.slots[i];
      var sel = g.selected === i;
      var tg = ctx.createLinearGradient(s.x, s.y, s.x, s.y + s.h);
      tg.addColorStop(0, sel ? "rgba(32,52,64,0.85)" : "rgba(22,30,38,0.8)"); tg.addColorStop(1, sel ? "rgba(18,32,40,0.85)" : "rgba(12,16,21,0.8)");
      ctx.fillStyle = tg;
      S.roundRect(s.x, s.y, s.w, s.h, 12); ctx.fill();
      ctx.strokeStyle = sel ? "rgba(127,227,240,0.7)" : "rgba(160,220,235,0.14)"; ctx.lineWidth = sel ? 2 : 1; ctx.stroke();
      ctx.fillStyle = sel ? C.ice : "#4d5664"; ctx.font = S.font(11, 800); ctx.textAlign = "left";
      ctx.fillText(String(i + 1), s.x + 9, s.y + 17);
      var name = g.pieces[i];
      if (!name || (drag && drag.i === i && drag.moved)) continue;
      var sh2 = SHAPES[name], tc = cell * L.trayScale;
      var deal = S.clamp((S.time - g.dealT - i * 0.05) / 0.25, 0, 1);
      var tcs = tc * (0.6 + 0.4 * S.easeOut(deal));
      var px = s.x + (s.w - sh2.cols * tcs) / 2, py = s.y + (s.h - sh2.rows * tcs) / 2;
      drawPiece(name, px, py, tcs, deal, !anyFit(g.board, sh2) && !g.over);
    }
    // dragged piece follows pointer
    if (drag && drag.moved) {
      var dsh = SHAPES[g.pieces[drag.i]];
      var gp = ghostFromPointer(drag.i, drag.x, drag.y, drag.lift);
      var dx = gp ? gp.px : drag.x - dsh.cols * cell / 2, dy = gp ? gp.py : drag.y - dsh.rows * cell / 2;
      drawPiece(g.pieces[drag.i], dx, dy, cell, 0.92);
    }
    // floaters
    floaters.forEach(function (f) {
      if (f.t < 0) return;
      ctx.globalAlpha = 1 - f.t;
      ctx.fillStyle = f.warm ? C.warm : C.ice; ctx.font = S.font(Math.max(14, cell * 0.36), 800); ctx.textAlign = "center";
      ctx.fillText(f.text, bx + f.x * cell, by + f.y * cell - f.t * 30);
      ctx.globalAlpha = 1;
    });
    // hint
    ctx.textAlign = "center"; ctx.fillStyle = "#6f7988"; ctx.font = S.font(12, 500);
    var hintY = Math.min(S.H - 14, Math.max(L.by + B + 30, L.slots[2].y + L.slots[2].h + 22));
    ctx.fillText(S.touch ? "Drag a piece onto the board · fill rows or columns to clear" : "Drag pieces · or 1-3 / Tab, arrows, Enter · N new game", S.W / 2, hintY);
  }

  /* ---------- boot ---------- */
  S.autoResume = true;
  newGame(null, true);
  S.connect({ key: KEY, onInit: restore, onRestart: function () { newGame(); } });
  S.loop(update, render);

  window.__BV_TEST__ = {
    get state() {
      return {
        board: g.board.map(function (v) { return v ? 1 : 0; }), pieces: g.pieces.slice(), score: g.score,
        over: g.over, selected: g.selected, ghost: g.kb ? { r: g.kb.r, c: g.kb.c } : null, placed: g.placed, mode: mode, best: best
      };
    },
    newGame: function (seed) { newGame(seed); },
    loadBoard: function (cells, pieces) {
      newGame(1, true);
      g.board = cells.map(function (v) { return v ? 3 : 0; });
      g.pieces = pieces.slice(0, 3);
      g.dealT = -10;
    },
    layout: function () {
      return { bx: L.bx, by: L.by, cell: L.cell, slots: L.slots.map(function (s) { return { x: s.x, y: s.y, w: s.w, h: s.h }; }) };
    },
    autoPlace: function () {
      for (var i = 0; i < 3; i++) {
        if (!g.pieces[i]) continue;
        var spot = anyFit(g.board, SHAPES[g.pieces[i]]);
        if (spot) return place(i, spot.r, spot.c);
      }
      return false;
    }
  };
})();
