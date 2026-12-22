/* Crystal Cascade — original match-3 puzzle for BlizzardVerse. */
(function () {
  "use strict";

  var N = 8, TYPES = 6, MOVES = 30, PRISM = 6;
  var COLORS = ["#ff6b7a", "#ffb86b", "#7fe3f0", "#6fdc8c", "#b48cff", "#ffe27a"];
  var DARK = ["#8f2f3c", "#9a5a22", "#2c7f8c", "#2a7d45", "#5f3fa6", "#9c8424"];
  var NAMES = ["Ruby", "Amber", "Ice", "Jade", "Violet", "Sun"];

  var rng = makeRng(Date.now() & 0xffffffff);
  var G = null;
  var L = { cs: 60, ox: 0, oy: 0, size: 480, top: 70 };
  var nextId = 1;

  var S = createShell({
    slug: "crystal-cascade",
    title: "Crystal Cascade",
    onResize: layout,
    onRestart: function () { newGame(); },
    onInit: function () { if (S.state === "menu") showMenu(); },
    update: update,
    render: render
  });

  function gem(t, r, c, fromRow) {
    return { id: nextId++, t: t, sp: null, x: c, y: fromRow === undefined ? r : fromRow, s: 1, dying: false, vy: 0, pulse: 0 };
  }
  function newGame() {
    G = {
      board: [], score: 0, moves: MOVES, over: false, phase: "idle", cascade: 0,
      selected: null, cursor: { r: 3, c: 3 }, kb: false, texts: [], sparks: [], beams: [],
      onSettled: null, clearT: 0, swapPair: null, banner: null, bestCascade: 0, specialsMade: 0, matches: 0
    };
    fillBoard();
    S.begin();
  }
  function fillBoard() {
    var tries = 0;
    do {
      G.board = [];
      for (var r = 0; r < N; r++) {
        G.board.push([]);
        for (var c = 0; c < N; c++) {
          var t, guard = 0;
          do {
            t = rng.int(TYPES);
            guard++;
          } while (guard < 50 && ((c >= 2 && G.board[r][c - 1].t === t && G.board[r][c - 2].t === t) || (r >= 2 && G.board[r - 1][c].t === t && G.board[r - 2][c].t === t)));
          G.board[r].push(gem(t, r, c, r - N - 1));
        }
      }
      tries++;
    } while (!hasMoves() && tries < 50);
    G.phase = "fall";
    G.onSettled = function () { G.phase = "idle"; };
  }

  // ---------- matching ----------
  function typeAt(r, c) { var g = G.board[r] && G.board[r][c]; return g ? g.t : -1; }
  function findRuns() {
    var runs = [];
    for (var r = 0; r < N; r++) {
      var c = 0;
      while (c < N) {
        var t = typeAt(r, c), e = c + 1;
        while (e < N && typeAt(r, e) === t) e++;
        if (t >= 0 && t !== PRISM && e - c >= 3) { var cells = []; for (var k = c; k < e; k++) cells.push([r, k]); runs.push({ dir: "h", cells: cells }); }
        c = e;
      }
    }
    for (var c2 = 0; c2 < N; c2++) {
      var r2 = 0;
      while (r2 < N) {
        var t2 = typeAt(r2, c2), e2 = r2 + 1;
        while (e2 < N && typeAt(e2, c2) === t2) e2++;
        if (t2 >= 0 && t2 !== PRISM && e2 - r2 >= 3) { var cl = []; for (var k2 = r2; k2 < e2; k2++) cl.push([k2, c2]); runs.push({ dir: "v", cells: cl }); }
        r2 = e2;
      }
    }
    return runs;
  }
  function groupRuns(runs) {
    // merge runs that share a cell (L / T shapes)
    var groups = [];
    runs.forEach(function (run) {
      var key = {};
      run.cells.forEach(function (p) { key[p[0] * N + p[1]] = 1; });
      var merged = null;
      for (var i = groups.length - 1; i >= 0; i--) {
        var g = groups[i];
        if (run.cells.some(function (p) { return g.keys[p[0] * N + p[1]]; })) {
          if (!merged) { merged = g; } else { Object.assign(merged.keys, g.keys); merged.runs = merged.runs.concat(g.runs); groups.splice(i, 1); }
        }
      }
      if (merged) { Object.assign(merged.keys, key); merged.runs.push(run); }
      else groups.push({ keys: key, runs: [run] });
    });
    return groups;
  }
  function hasMoves() {
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
      if (G.board[r][c] && G.board[r][c].t === PRISM) return true;
      var dirs = [[0, 1], [1, 0]];
      for (var d = 0; d < 2; d++) {
        var r2 = r + dirs[d][0], c2 = c + dirs[d][1];
        if (r2 >= N || c2 >= N) continue;
        swapRaw(r, c, r2, c2);
        var ok = makesMatch(r, c) || makesMatch(r2, c2);
        swapRaw(r, c, r2, c2);
        if (ok) return true;
      }
    }
    return false;
  }
  function makesMatch(r, c) {
    var t = typeAt(r, c);
    if (t < 0 || t === PRISM) return false;
    var h = 1, v = 1, k;
    for (k = c - 1; k >= 0 && typeAt(r, k) === t; k--) h++;
    for (k = c + 1; k < N && typeAt(r, k) === t; k++) h++;
    for (k = r - 1; k >= 0 && typeAt(k, c) === t; k--) v++;
    for (k = r + 1; k < N && typeAt(k, c) === t; k++) v++;
    return h >= 3 || v >= 3;
  }
  function swapRaw(r1, c1, r2, c2) { var t = G.board[r1][c1]; G.board[r1][c1] = G.board[r2][c2]; G.board[r2][c2] = t; }
  function findMoveHint() {
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
      var dirs = [[0, 1], [1, 0]];
      for (var d = 0; d < 2; d++) {
        var r2 = r + dirs[d][0], c2 = c + dirs[d][1];
        if (r2 >= N || c2 >= N) continue;
        if (G.board[r][c].t === PRISM || G.board[r2][c2].t === PRISM) return [[r, c], [r2, c2]];
        swapRaw(r, c, r2, c2);
        var ok = makesMatch(r, c) || makesMatch(r2, c2);
        swapRaw(r, c, r2, c2);
        if (ok) return [[r, c], [r2, c2]];
      }
    }
    return null;
  }

  // ---------- turn flow ----------
  function adjacent(a, b) { return Math.abs(a.r - b.r) + Math.abs(a.c - b.c) === 1; }
  function trySwap(a, b) {
    if (!G || G.over || G.phase !== "idle" || S.state !== "playing" || !adjacent(a, b)) return false;
    G.selected = null;
    swapRaw(a.r, a.c, b.r, b.c);
    G.phase = "swap";
    G.idleT = 0;
    S.tone(600, 0.05, { type: "sine", vol: 0.05 });
    G.onSettled = function () {
      var ga = G.board[b.r][b.c], gb = G.board[a.r][a.c]; // ga moved to b
      if (ga.t === PRISM || gb.t === PRISM) {
        G.moves--;
        var set = {};
        if (ga.t === PRISM && gb.t === PRISM) { for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) set[r * N + c] = 1; }
        else {
          var prismCell = ga.t === PRISM ? b : a, other = ga.t === PRISM ? gb : ga;
          set[prismCell.r * N + prismCell.c] = 1;
          prismBlast(other.t, set, prismCell);
        }
        S.achieve("first-match", "First Spark");
        G.cascade = 1;
        beginClear(set, []);
        return;
      }
      var runs = findRuns();
      if (!runs.length) {
        swapRaw(a.r, a.c, b.r, b.c);
        G.phase = "unswap";
        S.tone(200, 0.12, { type: "square", vol: 0.04 });
        G.onSettled = function () { G.phase = "idle"; };
        return;
      }
      G.moves--;
      G.cascade = 1;
      resolve(runs, [a, b]);
    };
    return true;
  }
  function prismBlast(t, set, from) {
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) if (G.board[r][c] && G.board[r][c].t === t) set[r * N + c] = 1;
    G.beams.push({ kind: "prism", r: from.r, c: from.c, t: 0.5, color: t });
    S.tone(880, 0.3, { type: "sine", vol: 0.1, slide: 1760 });
  }
  function resolve(runs, prefer) {
    var groups = groupRuns(runs);
    var set = {}, creates = [];
    groups.forEach(function (g) {
      Object.keys(g.keys).forEach(function (k) { set[k] = 1; });
      var maxLen = 0, dir = "h", hasH = false, hasV = false;
      g.runs.forEach(function (run) { if (run.cells.length > maxLen) { maxLen = run.cells.length; dir = run.dir; } if (run.dir === "h") hasH = true; else hasV = true; });
      var sp = null;
      if (maxLen >= 5) sp = "prism";
      else if (hasH && hasV) sp = "burst";
      else if (maxLen === 4) sp = dir === "h" ? "h" : "v";
      if (!sp) return;
      var at = null;
      (prefer || []).forEach(function (p) { if (!at && g.keys[p.r * N + p.c]) at = p; });
      if (!at) {
        if (hasH && hasV) { // the intersection cell
          var cnt = {};
          g.runs.forEach(function (run) { run.cells.forEach(function (p) { var k = p[0] * N + p[1]; cnt[k] = (cnt[k] || 0) + 1; }); });
          var ik = Object.keys(cnt).filter(function (k) { return cnt[k] > 1; })[0];
          at = { r: Math.floor(ik / N), c: ik % N };
        } else {
          var longest = g.runs.filter(function (run) { return run.cells.length === maxLen; })[0];
          var mid = longest.cells[Math.floor(longest.cells.length / 2)];
          at = { r: mid[0], c: mid[1] };
        }
      }
      creates.push({ r: at.r, c: at.c, sp: sp, t: G.board[at.r][at.c].t });
    });
    G.matches++;
    S.achieve("first-match", "First Spark");
    beginClear(set, creates);
  }
  function beginClear(set, creates) {
    // expand by specials caught in the blast (chain reactions)
    var queue = Object.keys(set).map(Number), seenSp = {};
    var createKeys = {};
    creates.forEach(function (cr) { createKeys[cr.r * N + cr.c] = 1; });
    while (queue.length) {
      var k = queue.shift(), r = Math.floor(k / N), c = k % N, g = G.board[r][c];
      if (!g || !g.sp || seenSp[g.id]) continue;
      if (createKeys[k] && !g.sp) continue;
      seenSp[g.id] = 1;
      var add = [];
      if (g.sp === "h") { for (var i = 0; i < N; i++) add.push(r * N + i); G.beams.push({ kind: "h", r: r, c: c, t: 0.35 }); }
      else if (g.sp === "v") { for (var j = 0; j < N; j++) add.push(j * N + c); G.beams.push({ kind: "v", r: r, c: c, t: 0.35 }); }
      else if (g.sp === "burst") {
        for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) if (r + dr >= 0 && r + dr < N && c + dc >= 0 && c + dc < N) add.push((r + dr) * N + c + dc);
        G.beams.push({ kind: "burst", r: r, c: c, t: 0.4 });
      } else if (g.sp === "prism") {
        // a prism caught in a blast clears the most common colour
        var counts = [0, 0, 0, 0, 0, 0];
        G.board.forEach(function (row) { row.forEach(function (x) { if (x && x.t < TYPES) counts[x.t]++; }); });
        var best = counts.indexOf(Math.max.apply(null, counts));
        var tmp = {};
        prismBlast(best, tmp, { r: r, c: c });
        add = Object.keys(tmp).map(Number);
      }
      if (g.sp !== "prism") S.noise(0.25, { freq: 2200, filter: "bandpass", vol: 0.12 });
      add.forEach(function (a) { if (!set[a]) { set[a] = 1; queue.push(a); } });
    }
    // a special just being created is not consumed by its own match
    creates.forEach(function (cr) { delete set[cr.r * N + cr.c]; });
    var count = 0, sx = 0, sy = 0;
    Object.keys(set).forEach(function (k) {
      k = Number(k);
      var r = Math.floor(k / N), c = k % N, g = G.board[r][c];
      if (!g) return;
      g.dying = true; count++; sx += c; sy += r;
      for (var p = 0; p < 5; p++) {
        var a = rng() * 6.28, sp = 1 + rng() * 3;
        G.sparks.push({ x: c + 0.5, y: r + 0.5, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: 0.5, color: g.t < TYPES ? COLORS[g.t] : "#ffffff" });
      }
    });
    creates.forEach(function (cr) {
      var g = G.board[cr.r][cr.c];
      if (cr.sp === "prism") { g.t = PRISM; }
      g.sp = cr.sp; g.pulse = 0.5;
      G.specialsMade++;
      S.achieve("gem-smith", "Gem Smith");
      if (cr.sp === "prism") S.achieve("prism-forged", "Prism Forged");
      S.tone(1046, 0.2, { type: "triangle", vol: 0.1, delay: 0.05 });
    });
    var pts = count * 10 * G.cascade + creates.length * 50;
    G.score += pts;
    S.setScore(G.score);
    if (count) G.texts.push({ x: sx / count + 0.5, y: sy / count + 0.5, text: "+" + pts + (G.cascade > 1 ? "  ×" + G.cascade : ""), t: 0.9 });
    var base = [523, 587, 659, 698, 784, 880, 988, 1046][Math.min(7, G.cascade - 1)];
    S.tone(base, 0.14, { type: "triangle", vol: 0.1 });
    S.tone(base * 1.5, 0.12, { type: "sine", vol: 0.05, delay: 0.04 });
    G.bestCascade = Math.max(G.bestCascade, G.cascade);
    if (G.cascade >= 4) S.achieve("chain-4", "Chain Reaction");
    if (G.score >= 3000) S.achieve("score-3000", "Gleaming");
    if (G.score >= 8000) S.achieve("score-8000", "Crystal Crown");
    G.phase = "clear";
    G.clearT = 0.22;
  }
  function afterClear() {
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) if (G.board[r][c] && G.board[r][c].dying) G.board[r][c] = null;
    // gravity + refill
    for (var c2 = 0; c2 < N; c2++) {
      var write = N - 1;
      for (var r2 = N - 1; r2 >= 0; r2--) {
        var g = G.board[r2][c2];
        if (g) { G.board[r2][c2] = null; G.board[write][c2] = g; write--; }
      }
      var missing = write + 1;
      for (var k = write; k >= 0; k--) G.board[k][c2] = gem(rng.int(TYPES), k, c2, k - missing - 0.3);
    }
    G.phase = "fall";
    G.onSettled = function () {
      var runs = findRuns();
      if (runs.length) { G.cascade++; resolve(runs, []); return; }
      endTurn();
    };
  }
  function endTurn() {
    G.phase = "idle";
    G.cascade = 0;
    if (G.moves <= 0) { finish(); return; }
    if (!hasMoves()) shuffle();
  }
  function shuffle() {
    var gems = [];
    G.board.forEach(function (row) { row.forEach(function (g) { gems.push(g); }); });
    var tries = 0;
    do {
      for (var i = gems.length - 1; i > 0; i--) { var j = rng.int(i + 1), t = gems[i]; gems[i] = gems[j]; gems[j] = t; }
      for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) G.board[r][c] = gems[r * N + c];
      tries++;
      if (tries > 60) { gems.forEach(function (g) { if (g.t !== PRISM) g.t = rng.int(TYPES); }); }
    } while ((findRuns().length || !hasMoves()) && tries < 400);
    G.banner = { text: "No moves left — shuffling", t: 1.6 };
    G.shuffles = (G.shuffles || 0) + 1;
    G.phase = "fall";
    G.onSettled = function () { G.phase = "idle"; };
    S.noise(0.4, { freq: 1500, filter: "bandpass", vol: 0.1 });
  }
  function finish() {
    G.over = true;
    [0, 4, 7, 12].forEach(function (s, i) { S.tone(440 * Math.pow(2, s / 12), 0.25, { type: "triangle", vol: 0.09, delay: i * 0.1 }); });
    S.gameOver(G.score, {
      title: "Out of moves",
      stats: { moves: MOVES, bestCascade: G.bestCascade, specials: G.specialsMade, shuffles: G.shuffles || 0 },
      lines: [["Moves used", MOVES], ["Best cascade", "×" + G.bestCascade], ["Specials made", G.specialsMade], ["Matches", G.matches]],
      delay: 600
    });
  }

  // ---------- update ----------
  function update(dt) {
    if (!G) return;
    G.idleT = (G.idleT || 0) + dt;
    var settled = true;
    var swapSpeed = 8;
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
      var g = G.board[r][c];
      if (!g) continue;
      if (g.pulse > 0) g.pulse -= dt;
      if (G.phase === "swap" || G.phase === "unswap") {
        var dx = c - g.x, dy = r - g.y, d = Math.hypot(dx, dy);
        var st = swapSpeed * dt;
        if (d <= st) { g.x = c; g.y = r; } else { g.x += dx / d * st; g.y += dy / d * st; settled = false; }
      } else if (G.phase === "fall") {
        g.x = c;
        if (g.y < r) {
          g.vy = Math.min(22, g.vy + 60 * dt);
          g.y += g.vy * dt;
          if (g.y >= r) { g.y = r; g.vy = 0; } else settled = false;
        } else { g.y = r; g.vy = 0; }
      }
      if (g.dying) g.s = Math.max(0, g.s - dt / 0.22);
    }
    if (G.phase === "clear") {
      G.clearT -= dt;
      if (G.clearT <= 0) afterClear();
    } else if ((G.phase === "swap" || G.phase === "unswap" || G.phase === "fall") && settled) {
      var cb = G.onSettled; G.onSettled = null;
      if (G.phase === "fall") S.tone(300, 0.04, { type: "sine", vol: 0.03 });
      if (cb) cb();
    }
    for (var i = G.sparks.length - 1; i >= 0; i--) { var s = G.sparks[i]; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 6 * dt; s.t -= dt; if (s.t <= 0) G.sparks.splice(i, 1); }
    for (var j = G.texts.length - 1; j >= 0; j--) { G.texts[j].t -= dt; G.texts[j].y -= dt * 0.8; if (G.texts[j].t <= 0) G.texts.splice(j, 1); }
    for (var k = G.beams.length - 1; k >= 0; k--) { G.beams[k].t -= dt; if (G.beams[k].t <= 0) G.beams.splice(k, 1); }
    if (G.banner) { G.banner.t -= dt; if (G.banner.t <= 0) G.banner = null; }
  }

  // ---------- layout & input ----------
  function layout() {
    var W = S.W, H = S.H;
    var wide = W > H * 1.25 && W > 760;
    L.wide = wide;
    if (wide) {
      var side = 230;
      L.size = Math.min(H - 40, W - side - 60, 680);
      L.cs = Math.floor(L.size / N); L.size = L.cs * N;
      L.ox = Math.round((W - L.size + side) / 2); L.oy = Math.round((H - L.size) / 2);
      L.hx = L.ox - side - 10; L.hy = L.oy;
    } else {
      L.top = 112;
      L.size = Math.min(W - 20, H - L.top - 20, 640);
      L.cs = Math.floor(L.size / N); L.size = L.cs * N;
      L.ox = Math.round((W - L.size) / 2);
      var total = 92 + 20 + L.size;
      L.hudY = Math.max(8, Math.round((H - total) / 2 - 20));
      L.oy = L.hudY + 92 + 20;
    }
  }
  function cellAt(x, y) {
    var c = Math.floor((x - L.ox) / L.cs), r = Math.floor((y - L.oy) / L.cs);
    if (r < 0 || c < 0 || r >= N || c >= N) return null;
    return { r: r, c: c };
  }
  function clickCell(cell) {
    if (!G || G.over || S.state !== "playing" || !cell) return;
    if (G.phase !== "idle") return;
    G.idleT = 0;
    if (!G.selected) { G.selected = cell; S.tone(760, 0.04, { vol: 0.05 }); return; }
    if (G.selected.r === cell.r && G.selected.c === cell.c) { G.selected = null; return; }
    if (adjacent(G.selected, cell)) { trySwap(G.selected, cell); return; }
    G.selected = cell;
    S.tone(760, 0.04, { vol: 0.05 });
  }
  var drag = null;
  S.canvas.addEventListener("pointerdown", function (e) {
    S.focus();
    var cell = cellAt(e.clientX, e.clientY);
    drag = cell ? { cell: cell, x: e.clientX, y: e.clientY, id: e.pointerId, used: false } : null;
    if (G) G.kb = false;
    try { S.canvas.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();
  });
  S.canvas.addEventListener("pointermove", function (e) {
    if (!drag || drag.used || drag.id !== e.pointerId) return;
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) > L.cs * 0.35) {
      drag.used = true;
      var to = Math.abs(dx) > Math.abs(dy) ? { r: drag.cell.r, c: drag.cell.c + (dx > 0 ? 1 : -1) } : { r: drag.cell.r + (dy > 0 ? 1 : -1), c: drag.cell.c };
      if (to.r >= 0 && to.c >= 0 && to.r < N && to.c < N && G && G.phase === "idle") trySwap(drag.cell, to);
    }
  });
  S.canvas.addEventListener("pointerup", function (e) {
    if (!drag || drag.id !== e.pointerId) return;
    if (!drag.used) clickCell(drag.cell);
    drag = null;
  });
  S.canvas.addEventListener("pointercancel", function () { drag = null; });
  window.addEventListener("keydown", function (e) {
    if (!G || S.state !== "playing") return;
    var k = e.key, cur = G.cursor;
    var d = k === "ArrowLeft" ? [0, -1] : k === "ArrowRight" ? [0, 1] : k === "ArrowUp" ? [-1, 0] : k === "ArrowDown" ? [1, 0] : null;
    if (d) {
      G.kb = true;
      cur.r = Math.max(0, Math.min(N - 1, cur.r + d[0]));
      cur.c = Math.max(0, Math.min(N - 1, cur.c + d[1]));
      e.preventDefault();
    } else if (k === "Enter" || k === " ") {
      G.kb = true;
      clickCell({ r: cur.r, c: cur.c });
      e.preventDefault();
    }
  });

  // ---------- drawing ----------
  // 0 = low, 1 = medium, 2 = high (S.quality from the host). Gameplay is identical at every level.
  function Q() { return S.quality === "low" ? 0 : S.quality === "medium" ? 1 : 2; }
  function mk(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function hexRgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function mixHex(a, b, t) {
    var A = hexRgb(a), B = hexRgb(b);
    return "rgb(" + Math.round(A[0] + (B[0] - A[0]) * t) + "," + Math.round(A[1] + (B[1] - A[1]) * t) + "," + Math.round(A[2] + (B[2] - A[2]) * t) + ")";
  }
  var DOT = (function () {
    var c = mk(32, 32), x = c.getContext("2d"), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.3, "rgba(255,255,255,0.5)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = gr; x.fillRect(0, 0, 32, 32); return c;
  })();
  function shapePath(ctx, t, R) {
    ctx.beginPath();
    var i, a;
    if (t === 0) { ctx.moveTo(0, -R); ctx.lineTo(R * 0.82, 0); ctx.lineTo(0, R); ctx.lineTo(-R * 0.82, 0); }
    else if (t === 1) { ctx.arc(0, 0, R * 0.86, 0, Math.PI * 2); }
    else if (t === 2) { for (i = 0; i < 6; i++) { a = i * Math.PI / 3 + Math.PI / 6; ctx.lineTo(Math.cos(a) * R * 0.92, Math.sin(a) * R * 0.92); } }
    else if (t === 3) { var s = R * 0.76; ctx.moveTo(-s + 4, -s); ctx.lineTo(s - 4, -s); ctx.quadraticCurveTo(s, -s, s, -s + 4); ctx.lineTo(s, s - 4); ctx.quadraticCurveTo(s, s, s - 4, s); ctx.lineTo(-s + 4, s); ctx.quadraticCurveTo(-s, s, -s, s - 4); ctx.lineTo(-s, -s + 4); ctx.quadraticCurveTo(-s, -s, -s + 4, -s); }
    else if (t === 4) { ctx.moveTo(0, -R * 0.95); ctx.lineTo(R * 0.92, R * 0.7); ctx.lineTo(-R * 0.92, R * 0.7); }
    else if (t === 5) { for (i = 0; i < 10; i++) { a = -Math.PI / 2 + i * Math.PI / 5; var rad = i % 2 ? R * 0.45 : R * 0.98; ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); } }
    ctx.closePath();
  }
  // Outline of each cut as a polygon, used to build its facets.
  function cutVerts(t, R) {
    var v = [], i, a;
    if (t === 0) v = [[0, -R], [R * 0.82, 0], [0, R], [-R * 0.82, 0]];
    else if (t === 1) for (i = 0; i < 12; i++) { a = i * Math.PI / 6; v.push([Math.cos(a) * R * 0.86, Math.sin(a) * R * 0.86]); }
    else if (t === 2) for (i = 0; i < 6; i++) { a = i * Math.PI / 3 + Math.PI / 6; v.push([Math.cos(a) * R * 0.92, Math.sin(a) * R * 0.92]); }
    else if (t === 3) { var s = R * 0.76, k = R * 0.22; v = [[-s + k, -s], [s - k, -s], [s, -s + k], [s, s - k], [s - k, s], [-s + k, s], [-s, s - k], [-s, -s + k]]; }
    else if (t === 4) v = [[0, -R * 0.95], [R * 0.92, R * 0.7], [-R * 0.92, R * 0.7]];
    else for (i = 0; i < 10; i++) { a = -Math.PI / 2 + i * Math.PI / 5; var rad = i % 2 ? R * 0.45 : R * 0.98; v.push([Math.cos(a) * rad, Math.sin(a) * rad]); }
    return v;
  }
  function poly(ctx, pts) { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath(); }

  // Gem sprites: a faceted cut lit from the upper left, cached per cell size and quality.
  var gemCache = {}, gemKey = "";
  function gemSprite(t, cs) {
    var q = Q(), d = S.dpr, key = Math.round(cs * d) + ":" + q;
    if (key !== gemKey) { gemCache = {}; gemKey = key; }
    if (gemCache[t]) return gemCache[t];
    var R = cs * 0.38, half = Math.ceil(R * 1.7), size = half * 2;
    var c = mk(size * d, size * d), x = c.getContext("2d");
    x.scale(d, d); x.translate(half, half);
    var col = t === PRISM ? "#ffffff" : COLORS[t], dark = t === PRISM ? "#9aa8b8" : DARK[t];
    if (t === PRISM) {
      if (q > 0) { x.save(); x.shadowColor = "rgba(255,255,255,0.75)"; x.shadowBlur = R * 0.6; x.fillStyle = "#fff"; x.beginPath(); x.arc(0, 0, R * 0.9, 0, 7); x.fill(); x.restore(); }
      var n = q > 0 ? 12 : 6;
      for (var p = 0; p < n; p++) {
        var a0 = p * Math.PI * 2 / n, a1 = (p + 1) * Math.PI * 2 / n, base = COLORS[p % 6];
        x.fillStyle = q > 0 ? (p % 2 ? mixHex(base, "#ffffff", 0.35) : base) : base;
        x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, R * 0.95, a0, a1); x.closePath(); x.fill();
      }
      if (q > 0) {
        var core = x.createRadialGradient(-R * 0.15, -R * 0.15, 0, 0, 0, R * 0.55);
        core.addColorStop(0, "#ffffff"); core.addColorStop(0.6, "rgba(240,250,255,0.95)"); core.addColorStop(1, "rgba(200,230,255,0.6)");
        x.fillStyle = core;
      } else x.fillStyle = "#f4fbff";
      x.beginPath(); x.arc(0, 0, R * 0.45, 0, 7); x.fill();
      x.strokeStyle = "rgba(255,255,255,0.85)"; x.lineWidth = 2; x.beginPath(); x.arc(0, 0, R * 0.95, 0, 7); x.stroke();
      gemCache[t] = { c: c, half: half, R: R };
      return gemCache[t];
    }
    if (q === 0) {
      shapePath(x, t, R);
      var grd = x.createLinearGradient(-R, -R, R, R);
      grd.addColorStop(0, col); grd.addColorStop(1, dark);
      x.fillStyle = grd; x.fill();
      x.lineWidth = Math.max(1.5, R * 0.07); x.strokeStyle = "rgba(255,255,255,0.35)"; x.stroke();
      x.save(); shapePath(x, t, R); x.clip();
      x.fillStyle = "rgba(255,255,255,0.28)";
      x.beginPath(); x.moveTo(-R, -R); x.lineTo(R * 0.2, -R); x.lineTo(-R, R * 0.15); x.closePath(); x.fill();
      x.restore();
      gemCache[t] = { c: c, half: half, R: R };
      return gemCache[t];
    }
    var V = cutVerts(t, R), cx = 0, cy = 0, i;
    for (i = 0; i < V.length; i++) { cx += V[i][0] / V.length; cy += V[i][1] / V.length; }
    // halo of coloured light and a contact shadow
    x.save();
    x.shadowColor = "rgba(0,0,0,0.6)"; x.shadowBlur = R * 0.35; x.shadowOffsetY = R * 0.18;
    x.fillStyle = dark; poly(x, V); x.fill();
    x.restore();
    if (q > 1) {
      var halo = x.createRadialGradient(cx, cy, R * 0.4, cx, cy, R * 1.5);
      halo.addColorStop(0, "rgba(" + hexRgb(col).join(",") + ",0.28)"); halo.addColorStop(1, "rgba(" + hexRgb(col).join(",") + ",0)");
      x.fillStyle = halo; x.fillRect(-half, -half, size, size);
    }
    // the table: the same outline, scaled toward the centre
    var tk = t === 5 ? 0.42 : 0.52, T = [];
    for (i = 0; i < V.length; i++) T.push([cx + (V[i][0] - cx) * tk, cy + (V[i][1] - cy) * tk]);
    var LX = -0.55, LY = -0.83;
    for (i = 0; i < V.length; i++) {
      var j = (i + 1) % V.length;
      var mx = (V[i][0] + V[j][0]) / 2 - cx, my = (V[i][1] + V[j][1]) / 2 - cy, ml = Math.hypot(mx, my) || 1;
      var lit = (mx / ml) * LX + (my / ml) * LY;
      x.fillStyle = lit > 0 ? mixHex(col, "#ffffff", lit * 0.5) : mixHex(col, dark, Math.min(1, -lit * 0.9));
      poly(x, [V[i], V[j], T[j], T[i]]); x.fill();
      x.strokeStyle = "rgba(255,255,255," + (0.12 + Math.max(0, lit) * 0.25) + ")"; x.lineWidth = 0.8; x.stroke();
    }
    var tg = x.createLinearGradient(cx - R * 0.5, cy - R * 0.5, cx + R * 0.5, cy + R * 0.5);
    tg.addColorStop(0, mixHex(col, "#ffffff", 0.35)); tg.addColorStop(0.55, col); tg.addColorStop(1, mixHex(col, dark, 0.45));
    x.fillStyle = tg; poly(x, T); x.fill();
    if (q > 1) {
      // star facets on the table and light scattered inside the stone
      x.strokeStyle = "rgba(255,255,255,0.16)"; x.lineWidth = 0.7;
      for (i = 0; i < T.length; i++) { x.beginPath(); x.moveTo(cx, cy); x.lineTo(T[i][0], T[i][1]); x.stroke(); }
      var inner = x.createRadialGradient(cx + R * 0.15, cy + R * 0.2, 0, cx + R * 0.15, cy + R * 0.2, R * 0.6);
      inner.addColorStop(0, "rgba(255,255,255,0.22)"); inner.addColorStop(1, "rgba(255,255,255,0)");
      x.fillStyle = inner; poly(x, V); x.fill();
    }
    x.strokeStyle = "rgba(255,255,255,0.3)"; x.lineWidth = 0.9; poly(x, T); x.stroke();
    // rim and specular glint
    x.lineWidth = Math.max(1.2, R * 0.05); x.strokeStyle = "rgba(255,255,255,0.4)"; poly(x, V); x.stroke();
    x.save(); poly(x, V); x.clip();
    var sg = x.createRadialGradient(cx - R * 0.35, cy - R * 0.4, 0, cx - R * 0.35, cy - R * 0.4, R * 0.45);
    sg.addColorStop(0, "rgba(255,255,255,0.75)"); sg.addColorStop(0.4, "rgba(255,255,255,0.2)"); sg.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = sg; x.fillRect(-half, -half, size, size);
    x.restore();
    gemCache[t] = { c: c, half: half, R: R };
    return gemCache[t];
  }

  function twinkle(ctx, x, y, s, a) {
    ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = a;
    ctx.drawImage(DOT, x - s * 0.6, y - s * 0.6, s * 1.2, s * 1.2);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.09, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s * 0.09, y); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x - s, y); ctx.lineTo(x, y + s * 0.09); ctx.lineTo(x + s, y); ctx.lineTo(x, y - s * 0.09); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawGem(ctx, g, cx, cy, cs, sel) {
    var R = cs * 0.38 * g.s * (1 + (g.pulse > 0 ? Math.sin(g.pulse * 20) * 0.08 : 0)) * (sel ? 1.08 : 1);
    if (R <= 0.5) return;
    var sp = gemSprite(g.t, cs), k = R / sp.R, h = sp.half * k;
    ctx.save();
    ctx.translate(cx, cy);
    if (g.t === PRISM) {
      ctx.rotate(S.time * 1.2);
      ctx.drawImage(sp.c, -h, -h, h * 2, h * 2);
      ctx.restore();
      if (Q() > 0) twinkle(ctx, cx + Math.cos(S.time * 2) * R * 0.4, cy + Math.sin(S.time * 2) * R * 0.4, R * 0.55, 0.7 + 0.3 * Math.sin(S.time * 6));
      return;
    }
    ctx.drawImage(sp.c, -h, -h, h * 2, h * 2);
    if (g.sp === "h" || g.sp === "v") {
      ctx.rotate(g.sp === "v" ? Math.PI / 2 : 0);
      if (Q() > 0) { ctx.shadowColor = "rgba(255,255,255,0.9)"; ctx.shadowBlur = R * 0.4; }
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = Math.max(2, R * 0.12); ctx.lineCap = "round";
      var off = Math.sin(S.time * 6) * R * 0.1;
      ctx.beginPath(); ctx.moveTo(-R * 0.55 - off, 0); ctx.lineTo(R * 0.55 + off, 0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(R * 0.55 + off - R * 0.2, -R * 0.2); ctx.lineTo(R * 0.55 + off, 0); ctx.lineTo(R * 0.55 + off - R * 0.2, R * 0.2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-R * 0.55 - off + R * 0.2, -R * 0.2); ctx.lineTo(-R * 0.55 - off, 0); ctx.lineTo(-R * 0.55 - off + R * 0.2, R * 0.2); ctx.stroke();
    } else if (g.sp === "burst") {
      if (Q() > 0) { ctx.shadowColor = "rgba(255,200,140,0.9)"; ctx.shadowBlur = R * 0.5; }
      ctx.strokeStyle = "rgba(255,255,255," + (0.55 + 0.35 * Math.sin(S.time * 5)) + ")"; ctx.lineWidth = Math.max(2, R * 0.1);
      ctx.beginPath(); ctx.arc(0, 0, R * 1.08, 0, 7); ctx.stroke();
      ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(0, 0, R * 0.2, 0, 7); ctx.fill();
    }
    ctx.restore();
    // an occasional glint travels across idle stones
    if (Q() > 1 && g.id) {
      var ph = (S.time * 0.55 + g.id * 0.618) % 6;
      if (ph < 0.5) twinkle(ctx, cx - R * 0.3, cy - R * 0.35, R * 0.5, Math.sin(ph / 0.5 * Math.PI));
    }
  }

  // Crystal cave backdrop: dark rock, coloured glows and soft bokeh, cached per size/quality.
  var bgC = null, bgKey = "";
  function backdrop(W, H) {
    var q = Q(), d = S.dpr, key = W + "x" + H + ":" + d + ":" + q;
    if (bgC && bgKey === key) return bgC;
    var c = mk(W * d, H * d), x = c.getContext("2d");
    x.scale(d, d);
    var base = x.createLinearGradient(0, 0, 0, H);
    base.addColorStop(0, "#0b0d16"); base.addColorStop(1, "#07080d");
    x.fillStyle = base; x.fillRect(0, 0, W, H);
    var rnd = makeRng(2024);
    if (q > 0) {
      var glows = [["127,227,240", 0.2, 0.25], ["180,140,255", 0.82, 0.3], ["255,107,122", 0.15, 0.85], ["111,220,140", 0.88, 0.8]];
      for (var i = 0; i < glows.length; i++) {
        var gx = glows[i][1] * W, gy = glows[i][2] * H, gr = x.createRadialGradient(gx, gy, 0, gx, gy, Math.max(W, H) * 0.45);
        gr.addColorStop(0, "rgba(" + glows[i][0] + ",0.10)"); gr.addColorStop(1, "rgba(" + glows[i][0] + ",0)");
        x.fillStyle = gr; x.fillRect(0, 0, W, H);
      }
      // distant crystal shards along the edges
      var shards = q > 1 ? 26 : 12;
      for (var s = 0; s < shards; s++) {
        var left = s % 2 === 0, sx = left ? rnd() * W * 0.22 : W - rnd() * W * 0.22, sy = H * (0.35 + rnd() * 0.7);
        var sh = H * (0.08 + rnd() * 0.22), sw = sh * (0.18 + rnd() * 0.15), lean = (rnd() - 0.5) * 0.6;
        var col = COLORS[s % 6];
        var sg = x.createLinearGradient(sx, sy - sh, sx, sy);
        sg.addColorStop(0, "rgba(" + hexRgb(col).join(",") + ",0.22)"); sg.addColorStop(1, "rgba(" + hexRgb(col).join(",") + ",0.02)");
        x.fillStyle = sg;
        x.beginPath(); x.moveTo(sx - sw / 2, sy); x.lineTo(sx + lean * sh, sy - sh); x.lineTo(sx + sw / 2, sy); x.closePath(); x.fill();
        x.strokeStyle = "rgba(255,255,255,0.05)"; x.lineWidth = 1; x.stroke();
      }
      for (var b = 0; b < (q > 1 ? 30 : 12); b++) {
        var br = 4 + rnd() * 26, bcol = hexRgb(COLORS[b % 6]);
        x.globalAlpha = 0.05 + rnd() * 0.08;
        x.fillStyle = "rgb(" + bcol.join(",") + ")";
        x.beginPath(); x.arc(rnd() * W, rnd() * H, br, 0, 7); x.fill();
      }
      x.globalAlpha = 1;
      var vg = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
      vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.6)");
      x.fillStyle = vg; x.fillRect(0, 0, W, H);
    } else {
      var bg = x.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, Math.max(W, H) * 0.7);
      bg.addColorStop(0, "rgba(127,227,240,0.05)"); bg.addColorStop(1, "rgba(0,0,0,0)");
      x.fillStyle = bg; x.fillRect(0, 0, W, H);
    }
    bgC = c; bgKey = key;
    return c;
  }

  // Board: dark velvet tray with recessed sockets, cached per size/quality.
  var boardC = null, boardKey = "";
  function boardSprite() {
    var q = Q(), d = S.dpr, cs = L.cs, size = L.size, key = cs + ":" + size + ":" + d + ":" + q;
    if (boardC && boardKey === key) return boardC;
    var pad = 34, F = size + 16, c = mk((F + pad * 2) * d, (F + pad * 2) * d), x = c.getContext("2d");
    x.scale(d, d); x.translate(pad, pad);
    x.save();
    if (q > 0) { x.shadowColor = "rgba(0,0,0,0.7)"; x.shadowBlur = 28; x.shadowOffsetY = 12; }
    x.fillStyle = "#14171c"; rr(x, 0, 0, F, F, 14); x.fill();
    x.restore();
    var bg = x.createLinearGradient(0, 0, F, F);
    bg.addColorStop(0, "#1e2330"); bg.addColorStop(1, "#11131a");
    x.fillStyle = bg; rr(x, 0, 0, F, F, 14); x.fill();
    for (var r = 0; r < N; r++) for (var cc = 0; cc < N; cc++) {
      var wx = 8 + cc * cs + 1.5, wy = 8 + r * cs + 1.5, ws = cs - 3;
      var wg = x.createLinearGradient(wx, wy, wx, wy + ws);
      wg.addColorStop(0, (r + cc) % 2 ? "#0f1218" : "#12161d"); wg.addColorStop(1, (r + cc) % 2 ? "#181c24" : "#1b2029");
      x.fillStyle = wg; rr(x, wx, wy, ws, ws, 6); x.fill();
      if (q > 0) {
        x.save(); rr(x, wx, wy, ws, ws, 6); x.clip();
        var lw = ws * 0.2;
        x.shadowColor = "rgba(0,0,0,0.8)"; x.shadowBlur = ws * 0.1; x.shadowOffsetY = ws * 0.04;
        x.strokeStyle = "#000"; x.lineWidth = lw; rr(x, wx - lw / 2, wy - lw / 2, ws + lw, ws + lw, 6 + lw / 2); x.stroke();
        x.restore();
      }
    }
    var eg = x.createLinearGradient(0, 0, 0, F);
    eg.addColorStop(0, "rgba(200,220,255,0.3)"); eg.addColorStop(1, "rgba(200,220,255,0.04)");
    x.strokeStyle = eg; x.lineWidth = 1.5; rr(x, 0.75, 0.75, F - 1.5, F - 1.5, 13.3); x.stroke();
    boardC = { c: c, pad: pad, F: F }; boardKey = key;
    return boardC;
  }

  var motes = [];
  for (var mi = 0; mi < 30; mi++) motes.push({ x: Math.random(), y: Math.random(), s: 0.004 + Math.random() * 0.012, p: Math.random() * 6.28, c: mi % 6 });

  function render(ctx, W, H) {
    var q = Q();
    ctx.drawImage(backdrop(W, H), 0, 0, W, H);
    if (q > 1) {
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      for (var m = 0; m < motes.length; m++) {
        var mo = motes[m], my = (1 - ((mo.y + S.time * mo.s) % 1)) * H, mx = mo.x * W + Math.sin(S.time * 0.5 + mo.p) * 18;
        ctx.globalAlpha = 0.25 + 0.2 * Math.sin(S.time * 2 + mo.p);
        ctx.drawImage(DOT, mx - 5, my - 5, 10, 10);
      }
      ctx.restore();
    }
    var cs = L.cs;
    // board
    var bs = boardSprite();
    ctx.drawImage(bs.c, L.ox - 8 - bs.pad, L.oy - 8 - bs.pad, bs.F + bs.pad * 2, bs.F + bs.pad * 2);
    if (!G) { menuGems(ctx); return; }
    // hint after idling
    var hint = G.phase === "idle" && G.idleT > 6 && !G.over ? findMoveHint() : null;
    if (hint) {
      ctx.strokeStyle = "rgba(255,184,107," + (0.4 + 0.3 * Math.sin(S.time * 5)) + ")"; ctx.lineWidth = 2;
      hint.forEach(function (p) { rr(ctx, L.ox + p[1] * cs + 3, L.oy + p[0] * cs + 3, cs - 6, cs - 6, 7); ctx.stroke(); });
    }
    if (G.selected) {
      ctx.fillStyle = "rgba(127,227,240,0.16)";
      rr(ctx, L.ox + G.selected.c * cs + 1.5, L.oy + G.selected.r * cs + 1.5, cs - 3, cs - 3, 6); ctx.fill();
      ctx.save();
      if (q > 0) { ctx.shadowColor = "rgba(127,227,240,0.9)"; ctx.shadowBlur = 10; }
      ctx.strokeStyle = "#7fe3f0"; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.beginPath(); ctx.rect(L.ox - 4, L.oy - 4, L.size + 8, L.size + 8); ctx.clip();
    for (var r2 = 0; r2 < N; r2++) for (var c2 = 0; c2 < N; c2++) {
      var g = G.board[r2][c2];
      if (!g) continue;
      var isSel = G.selected && G.selected.r === r2 && G.selected.c === c2;
      drawGem(ctx, g, L.ox + (g.x + 0.5) * cs, L.oy + (g.y + 0.5) * cs, cs, isSel);
    }
    // beams
    if (q > 0) ctx.globalCompositeOperation = "lighter";
    G.beams.forEach(function (b) {
      // Clamp to [0, 1]: prism beams start at t = 0.5, and a > 1.25 gave the prism ring a
      // negative radius, so ctx.arc threw and froze the game.
      var a = Math.min(1, Math.max(0, b.t / 0.35));
      if (q > 0) { ctx.shadowColor = "rgba(220,245,255,0.9)"; ctx.shadowBlur = cs * 0.5; }
      ctx.fillStyle = "rgba(240,252,255," + (0.6 * a) + ")";
      if (b.kind === "h") ctx.fillRect(L.ox, L.oy + (b.r + 0.5) * cs - cs * 0.18 * a, L.size, cs * 0.36 * a);
      else if (b.kind === "v") ctx.fillRect(L.ox + (b.c + 0.5) * cs - cs * 0.18 * a, L.oy, cs * 0.36 * a, L.size);
      else if (b.kind === "burst") { ctx.strokeStyle = "rgba(255,184,107," + a + ")"; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(L.ox + (b.c + 0.5) * cs, L.oy + (b.r + 0.5) * cs, cs * (1.6 - a * 0.6), 0, 7); ctx.stroke(); }
      else if (b.kind === "prism") { ctx.strokeStyle = COLORS[b.color] || "#fff"; ctx.globalAlpha = a; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(L.ox + (b.c + 0.5) * cs, L.oy + (b.r + 0.5) * cs, cs * (5 - a * 4), 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
      ctx.shadowBlur = 0;
    });
    ctx.restore();
    if (q > 0) {
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      G.sparks.forEach(function (s) {
        var a = Math.max(0, Math.min(1, s.t * 2)), sx = L.ox + s.x * cs, sy = L.oy + s.y * cs, sz = cs * 0.22;
        ctx.globalAlpha = a * 0.8;
        ctx.drawImage(DOT, sx - sz, sy - sz, sz * 2, sz * 2);
        ctx.globalAlpha = a; ctx.fillStyle = s.color;
        ctx.beginPath(); ctx.moveTo(sx, sy - 3); ctx.lineTo(sx + 2, sy); ctx.lineTo(sx, sy + 3); ctx.lineTo(sx - 2, sy); ctx.closePath(); ctx.fill();
      });
      ctx.restore();
    } else {
      G.sparks.forEach(function (s) { ctx.globalAlpha = Math.max(0, s.t * 2); ctx.fillStyle = s.color; ctx.fillRect(L.ox + s.x * cs - 2, L.oy + s.y * cs - 2, 4, 4); });
    }
    ctx.globalAlpha = 1;
    if (G.kb && !G.over) {
      ctx.strokeStyle = "#ffb86b"; ctx.lineWidth = 2.5;
      rr(ctx, L.ox + G.cursor.c * cs + 2, L.oy + G.cursor.r * cs + 2, cs - 4, cs - 4, 7); ctx.stroke();
    }
    ctx.font = "800 " + Math.max(14, Math.round(cs * 0.32)) + "px system-ui, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    G.texts.forEach(function (t) {
      ctx.globalAlpha = Math.min(1, t.t * 2);
      ctx.fillStyle = "#0b0d10"; ctx.fillText(t.text, L.ox + t.x * cs + 1, L.oy + t.y * cs + 2);
      ctx.fillStyle = "#ffffff"; ctx.fillText(t.text, L.ox + t.x * cs, L.oy + t.y * cs);
    });
    ctx.globalAlpha = 1;
    if (G.banner) {
      ctx.font = "700 16px system-ui, sans-serif";
      var tw = ctx.measureText(G.banner.text).width + 30;
      ctx.fillStyle = "rgba(20,23,28,0.94)"; rr(ctx, W / 2 - tw / 2, L.oy + L.size / 2 - 20, tw, 40, 10); ctx.fill();
      ctx.strokeStyle = "#ffb86b"; ctx.stroke();
      ctx.fillStyle = "#e8ecf1"; ctx.fillText(G.banner.text, W / 2, L.oy + L.size / 2);
    }
    drawHud(ctx, W);
  }
  function statBlock(ctx, x, y, label, value, color, big) {
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#8a93a0"; ctx.font = "600 12px system-ui, sans-serif"; ctx.fillText(label, x, y);
    ctx.fillStyle = color; ctx.font = "800 " + (big || 26) + "px system-ui, sans-serif"; ctx.fillText(value, x, y + (big || 26) + 4);
  }
  function drawHud(ctx, W) {
    var best = Math.max(S.saved.best || 0, G.score);
    if (L.wide) {
      var x = L.hx, y = L.oy + 8;
      ctx.fillStyle = "#14171c"; rr(ctx, x, L.oy - 8, 220, 280, 14); ctx.fill(); ctx.strokeStyle = "#262c35"; ctx.stroke();
      statBlock(ctx, x + 20, y + 18, "SCORE", G.score.toLocaleString("en-US"), "#7fe3f0", 34);
      statBlock(ctx, x + 20, y + 92, "MOVES LEFT", String(G.moves), G.moves <= 5 ? "#ffb86b" : "#e8ecf1", 30);
      // move bar
      ctx.fillStyle = "#262c35"; rr(ctx, x + 20, y + 140, 180, 6, 3); ctx.fill();
      ctx.fillStyle = G.moves <= 5 ? "#ffb86b" : "#7fe3f0"; rr(ctx, x + 20, y + 140, 180 * G.moves / MOVES, 6, 3); ctx.fill();
      statBlock(ctx, x + 20, y + 176, "BEST", best.toLocaleString("en-US"), "#e8ecf1", 22);
      if (G.cascade > 1) statBlock(ctx, x + 20, y + 236, "CASCADE", "×" + G.cascade, "#ffb86b", 22);
    } else {
      var hy = L.hudY, hx = L.ox - 8, w = L.size + 16;
      var reserve = hy < 52 ? 96 : 0; // keep clear of the pause / mute buttons
      w -= reserve;
      ctx.fillStyle = "#14171c"; rr(ctx, hx, hy, w, 84, 14); ctx.fill(); ctx.strokeStyle = "#262c35"; ctx.stroke();
      statBlock(ctx, hx + 16, hy + 22, "SCORE", G.score.toLocaleString("en-US"), "#7fe3f0", 26);
      statBlock(ctx, hx + 16 + (w - 32) * 0.5, hy + 22, "MOVES", String(G.moves), G.moves <= 5 ? "#ffb86b" : "#e8ecf1", 26);
      if (w > 300) statBlock(ctx, hx + 16 + (w - 32) * 0.75, hy + 22, "BEST", best.toLocaleString("en-US"), "#8a93a0", 18);
      ctx.fillStyle = "#262c35"; rr(ctx, hx + 16, hy + 68, w - 32, 5, 2.5); ctx.fill();
      ctx.fillStyle = G.moves <= 5 ? "#ffb86b" : "#7fe3f0"; rr(ctx, hx + 16, hy + 68, (w - 32) * G.moves / MOVES, 5, 2.5); ctx.fill();
    }
  }
  function menuGems(ctx) {
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
      ctx.globalAlpha = 0.35;
      drawGem(ctx, { t: (r * 3 + c * 2 + Math.floor(S.time)) % TYPES, s: 1, pulse: 0 }, L.ox + (c + 0.5) * L.cs, L.oy + (r + 0.5) * L.cs, L.cs, false);
    }
    ctx.globalAlpha = 1;
  }

  function showMenu() {
    S.state = "menu";
    G = null;
    S.showOverlay({
      kicker: "BlizzardVerse · Puzzle",
      title: "Crystal Cascade",
      body:
        "<p>Swap neighbouring crystals to line up <b>3 or more</b> of a kind. You have <b>" + MOVES + " moves</b> — make each one count.</p>" +
        "<ul><li><b>4 in a line</b> forges a Striker that clears its whole row or column.</li>" +
        "<li><b>L or T shapes</b> forge a Burst that shatters a 3×3 area.</li>" +
        "<li><b>5 in a line</b> forges a Prism: swap it with any crystal to clear every one of that colour.</li>" +
        "<li>Cascades multiply points. Drag, or click two crystals. Keys: <kbd>←↑→↓</kbd> + <kbd>Enter</kbd>.</li></ul>" +
        (S.saved.best ? "<p>Best score: <b>" + S.saved.best.toLocaleString("en-US") + "</b></p>" : ""),
      buttons: [{ label: "Play " + MOVES + " moves", primary: true, id: "cc-play", onClick: newGame }]
    });
  }

  // ---------- test hooks ----------
  window.__BV_TEST__ = {
    get state() {
      return G ? {
        mode: S.state, score: G.score, moves: G.moves, phase: G.phase, over: G.over, cascade: G.cascade,
        selected: G.selected ? { r: G.selected.r, c: G.selected.c } : null, cursor: { r: G.cursor.r, c: G.cursor.c },
        board: G.board.map(function (row) { return row.map(function (g) { return g ? g.t : -1; }); }),
        specials: G.board.map(function (row) { return row.map(function (g) { return g && g.sp ? g.sp : ""; }); }),
        hasMoves: hasMoves()
      } : { mode: S.state };
    },
    seed: function (n) { rng = makeRng(n); },
    start: function () { newGame(); },
    /** types: 8x8 array of 0..5 (6 = prism). Gems snap into place immediately. */
    setBoard: function (types) {
      for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
        var g = gem(types[r][c], r, c);
        if (types[r][c] === PRISM) g.sp = "prism";
        G.board[r][c] = g;
      }
      G.phase = "idle"; G.selected = null; G.onSettled = null;
    },
    setMoves: function (n) { G.moves = n; },
    cellCenter: function (r, c) { return { x: L.ox + (c + 0.5) * L.cs, y: L.oy + (r + 0.5) * L.cs }; },
    cellSize: function () { return L.cs; }
  };

  S.start();
  showMenu();
})();
