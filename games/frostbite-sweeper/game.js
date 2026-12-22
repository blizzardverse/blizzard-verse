/* Frostbite Sweeper — original minesweeper-style puzzle for BlizzardVerse. */
(function () {
  "use strict";

  var DIFFS = {
    beginner: { name: "Beginner", rows: 9, cols: 9, mines: 10, base: 1000, perSec: 5, floor: 100 },
    intermediate: { name: "Intermediate", rows: 16, cols: 16, mines: 40, base: 4000, perSec: 8, floor: 400 },
    expert: { name: "Expert", rows: 16, cols: 30, mines: 99, base: 10000, perSec: 10, floor: 1000 }
  };
  var NUM_COLORS = ["", "#7fe3f0", "#8fd694", "#ffb86b", "#c3a6ff", "#ff8a8a", "#6fd3c1", "#e8ecf1", "#9aa3ae"];
  var TOP = 58, BOTTOM = 70, SIDE = 12;

  var rng = makeRng(Date.now() & 0xffffffff);
  var G = null; // current board
  var lastDiff = "beginner";
  var layout = { cs: 30, ox: 0, oy: 0, rot: false, dCols: 9, dRows: 9, bw: 0, bh: 0, panX: 0, panY: 0, pannable: false, areaW: 0, areaH: 0 };
  var hover = null;
  var kbActive = false;

  var S = createShell({
    slug: "frostbite-sweeper",
    title: "Frostbite Sweeper",
    onResize: function () { computeLayout(); },
    onRestart: function () { newGame(lastDiff); },
    onInit: function () { if (S.state === "menu") showMenu(); },
    update: update,
    render: render
  });

  // ---------- DOM bottom bar ----------
  var bar = document.createElement("div");
  bar.className = "sw-bar";
  bar.innerHTML =
    '<button class="tool" id="sw-flag" aria-pressed="false" title="Flag mode (F)"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 3v18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M7 4h10l-3 4 3 4H7z" fill="currentColor"/></svg><span>Flag mode</span></button>' +
    '<button class="tool" id="sw-new" title="New board (N)"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M19 12a7 7 0 1 1-2.05-4.95" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M19 4v4.5h-4.5" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg><span>New board</span></button>';
  document.body.appendChild(bar);
  var flagBtn = document.getElementById("sw-flag");
  var newBtn = document.getElementById("sw-new");
  flagBtn.addEventListener("click", function () { setFlagMode(!G || !G.flagMode); S.focus(); });
  newBtn.addEventListener("click", function () { newGame(lastDiff); });
  function setFlagMode(on) {
    if (!G) return;
    G.flagMode = !!on;
    flagBtn.setAttribute("aria-pressed", on ? "true" : "false");
    flagBtn.classList.toggle("on", !!on);
  }
  function showBar(v) { bar.style.display = v ? "flex" : "none"; }
  showBar(false);

  // ---------- board ----------
  function newGame(diffKey, opts) {
    var d = DIFFS[diffKey] || DIFFS.beginner;
    lastDiff = DIFFS[diffKey] ? diffKey : "beginner";
    var n = d.rows * d.cols;
    G = {
      diff: lastDiff, rows: d.rows, cols: d.cols, mineCount: d.mines,
      cells: [], placed: false, started: false, elapsed: 0,
      over: false, won: false, revealed: 0, flags: 0, flagsPlaced: 0,
      exploded: -1, cursor: { r: Math.floor(d.rows / 2), c: Math.floor(d.cols / 2) },
      flagMode: false, clicks: 0, wonAt: 0
    };
    for (var i = 0; i < n; i++) G.cells.push({ mine: false, adj: 0, open: false, flag: false, openAt: 0 });
    setFlagMode(false);
    layout.panX = 0; layout.panY = 0;
    computeLayout();
    centerPan();
    showBar(true);
    if (!(opts && opts.noBegin)) S.begin();
  }
  function idx(r, c) { return r * G.cols + c; }
  function inB(r, c) { return r >= 0 && c >= 0 && r < G.rows && c < G.cols; }
  function neighbors(r, c) {
    var out = [];
    for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
      if ((dr || dc) && inB(r + dr, c + dc)) out.push([r + dr, c + dc]);
    }
    return out;
  }
  function computeAdj() {
    for (var r = 0; r < G.rows; r++) for (var c = 0; c < G.cols; c++) {
      var n = 0;
      neighbors(r, c).forEach(function (p) { if (G.cells[idx(p[0], p[1])].mine) n++; });
      G.cells[idx(r, c)].adj = n;
    }
  }
  function placeMines(sr, sc) {
    var excluded = {};
    excluded[idx(sr, sc)] = true;
    neighbors(sr, sc).forEach(function (p) { excluded[idx(p[0], p[1])] = true; });
    var pool = [];
    for (var i = 0; i < G.cells.length; i++) if (!excluded[i]) pool.push(i);
    if (pool.length < G.mineCount) { // degenerate fallback: only exclude the clicked cell
      pool = [];
      for (var j = 0; j < G.cells.length; j++) if (j !== idx(sr, sc)) pool.push(j);
    }
    for (var k = pool.length - 1; k > 0; k--) {
      var s = rng.int(k + 1), t = pool[k]; pool[k] = pool[s]; pool[s] = t;
    }
    for (var m = 0; m < G.mineCount; m++) G.cells[pool[m]].mine = true;
    G.placed = true;
    computeAdj();
  }

  function reveal(r, c) {
    if (!G || G.over || !inB(r, c)) return;
    var cell = G.cells[idx(r, c)];
    if (cell.flag || cell.open) return;
    if (!G.placed) placeMines(r, c);
    G.started = true;
    G.clicks++;
    if (cell.mine) { lose(r, c); return; }
    var q = [[r, c]], count = 0;
    var seen = {};
    seen[idx(r, c)] = true;
    while (q.length) {
      var p = q.shift();
      var cc = G.cells[idx(p[0], p[1])];
      if (cc.open || cc.flag) continue;
      cc.open = true;
      cc.openAt = S.time + Math.min(0.5, (Math.abs(p[0] - r) + Math.abs(p[1] - c)) * 0.018);
      G.revealed++; count++;
      if (cc.adj === 0) {
        neighbors(p[0], p[1]).forEach(function (n) {
          var k = idx(n[0], n[1]);
          if (!seen[k] && !G.cells[k].mine) { seen[k] = true; q.push(n); }
        });
      }
    }
    if (count > 8) { S.noise(0.25, { freq: 2400, filter: "highpass", vol: 0.08 }); S.tone(880, 0.12, { type: "triangle", vol: 0.06 }); }
    else S.tone(520 + cell.adj * 60, 0.07, { type: "triangle", vol: 0.08 });
    checkWin();
  }
  function chord(r, c) {
    if (!G || G.over) return;
    var cell = G.cells[idx(r, c)];
    if (!cell.open || cell.adj === 0) return;
    var nb = neighbors(r, c), flags = 0;
    nb.forEach(function (p) { if (G.cells[idx(p[0], p[1])].flag) flags++; });
    if (flags !== cell.adj) { S.tone(220, 0.06, { type: "square", vol: 0.03 }); return; }
    for (var i = 0; i < nb.length && !G.over; i++) {
      var n = G.cells[idx(nb[i][0], nb[i][1])];
      if (!n.open && !n.flag) reveal(nb[i][0], nb[i][1]);
    }
  }
  function toggleFlag(r, c) {
    if (!G || G.over || !inB(r, c)) return;
    var cell = G.cells[idx(r, c)];
    if (cell.open) return;
    cell.flag = !cell.flag;
    G.flags += cell.flag ? 1 : -1;
    if (cell.flag) { G.flagsPlaced++; S.tone(990, 0.06, { type: "sine", vol: 0.08 }); }
    else S.tone(660, 0.05, { type: "sine", vol: 0.06 });
  }
  function act(r, c, kind) {
    if (!G || G.over || S.state !== "playing" || !inB(r, c)) return;
    var cell = G.cells[idx(r, c)];
    if (kind === "flag") { toggleFlag(r, c); return; }
    if (kind === "chord") { chord(r, c); return; }
    if (cell.open) { chord(r, c); return; }
    if (G.flagMode) { toggleFlag(r, c); return; }
    reveal(r, c);
  }
  function checkWin() {
    if (G.over) return;
    if (G.revealed === G.rows * G.cols - G.mineCount) win();
  }
  function timeSecs() { return Math.floor(G.elapsed); }
  function fmtTime(t) { return (Math.round(t * 10) / 10).toFixed(1) + "s"; }
  function win() {
    G.over = true; G.won = true; G.wonAt = S.time;
    G.cells.forEach(function (c) { if (c.mine && !c.flag) { c.flag = true; G.flags++; } });
    var d = DIFFS[G.diff];
    var score = Math.max(d.floor, d.base - d.perSec * timeSecs());
    var t = G.elapsed;
    if (!S.saved.times || typeof S.saved.times !== "object") S.saved.times = {};
    var prev = S.saved.times[G.diff];
    var newBest = !(typeof prev === "number") || t < prev;
    if (newBest) S.saved.times[G.diff] = Math.round(t * 10) / 10;
    S.saved.best = Math.max(S.saved.best || 0, score);
    S.saved.wins = (S.saved.wins || 0) + 1;
    [0, 4, 7, 12].forEach(function (s, i) { S.tone(523 * Math.pow(2, s / 12), 0.25, { type: "triangle", vol: 0.1, delay: i * 0.09 }); });
    S.achieve("first-thaw", "First Thaw");
    if (G.diff === "intermediate") S.achieve("deep-freeze", "Deep Freeze");
    if (G.diff === "expert") S.achieve("glacier-master", "Glacier Master");
    if (G.diff === "beginner" && t < 30) S.achieve("quick-thaw", "Quick Thaw");
    if (G.flagsPlaced === 0) S.achieve("flagless", "No Flags Needed");
    S.gameOver(score, {
      title: "Board cleared",
      kicker: d.name + " · " + fmtTime(t),
      customBest: true, newBest: newBest,
      best: fmtTime(S.saved.times[G.diff]) + " (" + d.name + ")",
      stats: { difficulty: G.diff, won: true, seconds: Math.round(t * 10) / 10, clicks: G.clicks, flags: G.flagsPlaced },
      lines: [["Time", fmtTime(t)], ["Clicks", G.clicks], ["Flags", G.flagsPlaced], ["Mines", G.mineCount]],
      buttons: overButtons(),
      delay: 700
    });
  }
  function lose(r, c) {
    G.over = true; G.won = false;
    G.exploded = idx(r, c);
    G.cells.forEach(function (cl, i) { if (cl.mine) cl.openAt = S.time + 0.05 + (i % 17) * 0.02; });
    S.noise(0.6, { freq: 900, sweep: 120, vol: 0.3 });
    S.tone(160, 0.5, { type: "sawtooth", slide: 50, vol: 0.12 });
    var d = DIFFS[G.diff];
    var score = G.revealed; // consolation: safe cells uncovered (always below the win floor)
    var bt = S.saved.times && S.saved.times[G.diff];
    S.gameOver(score, {
      title: "Frostbitten",
      kicker: d.name + " · " + fmtTime(G.elapsed),
      customBest: true,
      best: typeof bt === "number" ? fmtTime(bt) + " (" + d.name + ")" : "no clear yet",
      stats: { difficulty: G.diff, won: false, seconds: Math.round(G.elapsed * 10) / 10, revealed: G.revealed },
      lines: [["Cells cleared", G.revealed + " / " + (G.rows * G.cols - G.mineCount)], ["Time", fmtTime(G.elapsed)]],
      buttons: overButtons(),
      delay: 1200
    });
  }
  function overButtons() {
    return [
      { label: "Play again", primary: true, id: "bv-restart", onClick: function () { newGame(lastDiff); } },
      { label: "Change difficulty", id: "sw-menu", onClick: showMenu }
    ];
  }

  // ---------- layout ----------
  function computeLayout() {
    var W = S.W, H = S.H;
    var rows = G ? G.rows : 9, cols = G ? G.cols : 9;
    layout.rot = H > W && cols > rows;
    layout.dCols = layout.rot ? rows : cols;
    layout.dRows = layout.rot ? cols : rows;
    layout.areaW = W - SIDE * 2;
    layout.areaH = H - TOP - BOTTOM;
    var cs = Math.floor(Math.min(layout.areaW / layout.dCols, layout.areaH / layout.dRows));
    cs = Math.max(22, Math.min(46, cs));
    layout.cs = cs;
    layout.bw = cs * layout.dCols;
    layout.bh = cs * layout.dRows;
    layout.pannable = layout.bw > layout.areaW || layout.bh > layout.areaH;
    clampPan();
  }
  function clampPan() {
    var l = layout;
    if (l.bw <= l.areaW) { l.panX = 0; l.ox = SIDE + Math.floor((l.areaW - l.bw) / 2); }
    else { l.panX = Math.max(l.areaW - l.bw, Math.min(0, l.panX)); l.ox = SIDE + l.panX; }
    if (l.bh <= l.areaH) { l.panY = 0; l.oy = TOP + Math.floor((l.areaH - l.bh) / 2); }
    else { l.panY = Math.max(l.areaH - l.bh, Math.min(0, l.panY)); l.oy = TOP + l.panY; }
  }
  function centerPan() {
    layout.panX = (layout.areaW - layout.bw) / 2;
    layout.panY = (layout.areaH - layout.bh) / 2;
    clampPan();
  }
  function toDisp(r, c) { return layout.rot ? { x: r, y: c } : { x: c, y: r }; }
  function fromDisp(x, y) { return layout.rot ? { r: x, c: y } : { r: y, c: x }; }
  function cellRect(r, c) {
    var d = toDisp(r, c);
    return { x: layout.ox + d.x * layout.cs, y: layout.oy + d.y * layout.cs, s: layout.cs };
  }
  function cellAt(px, py) {
    if (!G) return null;
    if (py < TOP || py > S.H - BOTTOM) return null;
    var dx = Math.floor((px - layout.ox) / layout.cs), dy = Math.floor((py - layout.oy) / layout.cs);
    if (dx < 0 || dy < 0 || dx >= layout.dCols || dy >= layout.dRows) return null;
    var p = fromDisp(dx, dy);
    return inB(p.r, p.c) ? p : null;
  }
  function ensureVisible(r, c) {
    if (!layout.pannable) return;
    var rc = cellRect(r, c), cs = layout.cs;
    if (rc.x < SIDE) layout.panX += SIDE - rc.x;
    if (rc.x + cs > SIDE + layout.areaW) layout.panX -= rc.x + cs - SIDE - layout.areaW;
    if (rc.y < TOP) layout.panY += TOP - rc.y;
    if (rc.y + cs > TOP + layout.areaH) layout.panY -= rc.y + cs - TOP - layout.areaH;
    clampPan();
  }

  // ---------- input ----------
  var ptr = null, longTimer = 0;
  S.canvas.addEventListener("pointerdown", function (e) {
    if (S.state !== "playing" || !G) return;
    if (ptr && ptr.id !== e.pointerId) return; // ignore extra fingers
    S.focus();
    try { S.canvas.setPointerCapture(e.pointerId); } catch (err) {}
    ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, button: e.button, buttons: e.buttons, type: e.pointerType, moved: false, long: false };
    kbActive = false;
    if (e.pointerType !== "mouse") {
      clearTimeout(longTimer);
      var p0 = ptr;
      longTimer = setTimeout(function () {
        if (ptr !== p0 || p0.moved) return;
        var cell = cellAt(p0.sx, p0.sy);
        if (cell) {
          p0.long = true;
          var target = G.cells[idx(cell.r, cell.c)];
          act(cell.r, cell.c, target.open ? "chord" : "flag");
          if (navigator.vibrate) { try { navigator.vibrate(18); } catch (err) {} }
        }
      }, 400);
    }
    e.preventDefault();
  });
  S.canvas.addEventListener("pointermove", function (e) {
    hover = cellAt(e.clientX, e.clientY);
    if (!ptr || ptr.id !== e.pointerId) return;
    var dx = e.clientX - ptr.x, dy = e.clientY - ptr.y;
    if (!ptr.moved && Math.hypot(e.clientX - ptr.sx, e.clientY - ptr.sy) > 9) { ptr.moved = true; clearTimeout(longTimer); }
    if (ptr.moved && layout.pannable) { layout.panX += dx; layout.panY += dy; clampPan(); }
    ptr.x = e.clientX; ptr.y = e.clientY;
  });
  function endPtr(e, cancelled) {
    if (!ptr || ptr.id !== e.pointerId) return;
    clearTimeout(longTimer);
    var p = ptr; ptr = null;
    if (cancelled || p.long || (p.moved && layout.pannable)) return;
    var cell = cellAt(p.sx, p.sy);
    if (!cell) return;
    if (p.type === "mouse") {
      if (p.button === 2) act(cell.r, cell.c, "flag");
      else if (p.button === 1 || p.buttons === 3) act(cell.r, cell.c, "chord");
      else act(cell.r, cell.c, "tap");
    } else act(cell.r, cell.c, "tap");
    G.cursor = { r: cell.r, c: cell.c };
  }
  S.canvas.addEventListener("pointerup", function (e) { endPtr(e, false); });
  S.canvas.addEventListener("pointercancel", function (e) { endPtr(e, true); });
  S.canvas.addEventListener("pointerleave", function () { hover = null; });
  S.canvas.addEventListener("wheel", function (e) {
    if (!layout.pannable) return;
    layout.panX -= e.shiftKey ? e.deltaY : e.deltaX;
    layout.panY -= e.shiftKey ? 0 : e.deltaY;
    clampPan();
    e.preventDefault();
  }, { passive: false });

  window.addEventListener("keydown", function (e) {
    if (S.state !== "playing" || !G) return;
    var k = e.key;
    var d = toDisp(G.cursor.r, G.cursor.c);
    var moved = false;
    if (k === "ArrowLeft") { d.x--; moved = true; }
    else if (k === "ArrowRight") { d.x++; moved = true; }
    else if (k === "ArrowUp") { d.y--; moved = true; }
    else if (k === "ArrowDown") { d.y++; moved = true; }
    if (moved) {
      kbActive = true;
      d.x = Math.max(0, Math.min(layout.dCols - 1, d.x));
      d.y = Math.max(0, Math.min(layout.dRows - 1, d.y));
      var p = fromDisp(d.x, d.y);
      G.cursor = { r: p.r, c: p.c };
      ensureVisible(p.r, p.c);
      e.preventDefault();
      return;
    }
    if (k === " " || k === "Enter") {
      kbActive = true;
      var cell = G.cells[idx(G.cursor.r, G.cursor.c)];
      act(G.cursor.r, G.cursor.c, cell.open ? "chord" : (G.flagMode ? "flag" : "reveal"));
      e.preventDefault();
    } else if (k === "f" || k === "F") {
      kbActive = true;
      act(G.cursor.r, G.cursor.c, "flag");
      e.preventDefault();
    } else if (k === "n" || k === "N") {
      newGame(lastDiff);
    }
  });

  // ---------- loop ----------
  function update(dt) {
    if (G && G.started && !G.over) G.elapsed = Math.min(999, G.elapsed + dt);
  }

  function rr(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function mk(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  var GLOW = (function () {
    var c = mk(32, 32), x = c.getContext("2d"), g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(200,245,255,1)"); g.addColorStop(0.3, "rgba(127,227,240,0.5)"); g.addColorStop(1, "rgba(127,227,240,0)");
    x.fillStyle = g; x.fillRect(0, 0, 32, 32); return c;
  })();

  // Tile sprites, cached per tile size: 4 variants of a frosted ice block (closed), its hover
  // state, and 4 variants of the recessed frozen ground left behind (open).
  var tiles = null, tilesKey = "";
  function tileSet(s, rad) {
    var d = S.dpr || 1, key = Math.round(s * d) + ":" + rad.toFixed(2);
    if (tiles && tilesKey === key) return tiles;
    tilesKey = key;
    tiles = { closed: [], hover: [], open: [] };
    for (var v = 0; v < 4; v++) {
      tiles.closed.push(paintClosed(s, rad, d, v, false));
      tiles.hover.push(paintClosed(s, rad, d, v, true));
      tiles.open.push(paintOpen(s, rad, d, v));
    }
    return tiles;
  }
  function paintClosed(s, rad, d, v, hot) {
    var c = mk(s * d, s * d), x = c.getContext("2d"), rnd = makeRng(91 + v * 17);
    x.scale(d, d);
    var g = x.createLinearGradient(0, 0, s * 0.4, s);
    g.addColorStop(0, hot ? "#5d7f96" : "#486a80"); g.addColorStop(0.5, hot ? "#37566b" : "#2a4558"); g.addColorStop(1, hot ? "#22384a" : "#1a2c3a");
    x.fillStyle = g; rr(x, 0, 0, s, s, rad); x.fill();
    x.save(); rr(x, 0, 0, s, s, rad); x.clip();
    // milky core and fracture lines frozen inside
    var cg = x.createRadialGradient(s * (0.4 + rnd() * 0.3), s * (0.45 + rnd() * 0.3), 0, s * 0.5, s * 0.55, s * 0.7);
    cg.addColorStop(0, "rgba(210,240,250,0.16)"); cg.addColorStop(1, "rgba(210,240,250,0)");
    x.fillStyle = cg; x.fillRect(0, 0, s, s);
    if (s >= 18) {
      for (var i = 0; i < 3; i++) {
        var px = rnd() * s, py = rnd() * s, a = rnd() * 6.283;
        x.strokeStyle = "rgba(220,248,255," + (0.08 + rnd() * 0.12) + ")"; x.lineWidth = 0.6 + rnd() * 0.6;
        x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * s * 0.3, py + Math.sin(a) * s * 0.3);
        x.lineTo(px + Math.cos(a + 0.6) * s * 0.45, py + Math.sin(a + 0.6) * s * 0.45); x.stroke();
      }
      for (var b = 0; b < 4; b++) { x.fillStyle = "rgba(235,250,255," + (0.12 + rnd() * 0.2) + ")"; x.beginPath(); x.arc(rnd() * s, rnd() * s, 0.5 + rnd() * s * 0.03, 0, 6.283); x.fill(); }
    }
    // frost dusting on the top face, lit top-left facet, dark bottom lip
    var fr = x.createLinearGradient(0, 0, 0, s * 0.35);
    fr.addColorStop(0, "rgba(235,250,255,0.3)"); fr.addColorStop(1, "rgba(235,250,255,0)");
    x.fillStyle = fr; x.fillRect(0, 0, s, s * 0.35);
    x.fillStyle = "rgba(255,255,255,0.1)";
    x.beginPath(); x.moveTo(0, 0); x.lineTo(s * 0.62, 0); x.lineTo(0, s * 0.62); x.closePath(); x.fill();
    x.fillStyle = "rgba(0,10,20,0.3)"; x.fillRect(0, s - Math.max(2, s * 0.1), s, s);
    x.restore();
    var eg = x.createLinearGradient(0, 0, 0, s);
    eg.addColorStop(0, "rgba(220,248,255,0.55)"); eg.addColorStop(0.5, "rgba(220,248,255,0.08)"); eg.addColorStop(1, "rgba(0,0,0,0.35)");
    x.strokeStyle = eg; x.lineWidth = 1; rr(x, 0.5, 0.5, s - 1, s - 1, rad); x.stroke();
    return c;
  }
  function paintOpen(s, rad, d, v) {
    var c = mk(s * d, s * d), x = c.getContext("2d"), rnd = makeRng(311 + v * 29);
    x.scale(d, d);
    var g = x.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, "#0c1116"); g.addColorStop(1, "#151c24");
    x.fillStyle = g; rr(x, 0, 0, s, s, rad); x.fill();
    x.save(); rr(x, 0, 0, s, s, rad); x.clip();
    // packed snow grains and a little rime
    for (var i = 0; i < Math.min(40, s * 1.2); i++) { x.fillStyle = "rgba(190,225,240," + (rnd() * 0.07) + ")"; x.fillRect(rnd() * s, rnd() * s, 1, 1); }
    // inner shadow under the surrounding ice
    var lw = s * 0.22;
    x.shadowColor = "rgba(0,0,0,0.85)"; x.shadowBlur = s * 0.12; x.shadowOffsetY = s * 0.05;
    x.strokeStyle = "#000"; x.lineWidth = lw; rr(x, -lw / 2, -lw / 2, s + lw, s + lw, rad + lw / 2); x.stroke();
    x.restore();
    var lg = x.createLinearGradient(0, 0, 0, s);
    lg.addColorStop(0, "rgba(150,220,235,0)"); lg.addColorStop(0.8, "rgba(150,220,235,0)"); lg.addColorStop(1, "rgba(150,220,235,0.16)");
    x.strokeStyle = lg; x.lineWidth = 1; rr(x, 0.5, 0.5, s - 1, s - 1, rad); x.stroke();
    return c;
  }

  function drawCore(ctx, cx, cy, s, t) {
    // a frost core: a dark crystal with six ice spikes, glowing from within
    var R = s * 0.3;
    ctx.save();
    ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.6;
    ctx.drawImage(GLOW, cx - R * 2.2, cy - R * 2.2, R * 4.4, R * 4.4);
    ctx.restore();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t);
    ctx.lineCap = "round";
    for (var i = 0; i < 6; i++) {
      var a = i * Math.PI / 3, sg = ctx.createLinearGradient(Math.cos(a) * R * 0.6, Math.sin(a) * R * 0.6, Math.cos(a) * R * 1.4, Math.sin(a) * R * 1.4);
      sg.addColorStop(0, "#7fe3f0"); sg.addColorStop(1, "#f2fdff");
      ctx.strokeStyle = sg; ctx.lineWidth = Math.max(1.5, s * 0.07);
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * R * 0.6, Math.sin(a) * R * 0.6); ctx.lineTo(Math.cos(a) * R * 1.38, Math.sin(a) * R * 1.38); ctx.stroke();
    }
    var bg = ctx.createRadialGradient(-R * 0.3, -R * 0.3, 0, 0, 0, R);
    bg.addColorStop(0, "#2d5868"); bg.addColorStop(1, "#071116");
    ctx.fillStyle = bg;
    ctx.beginPath();
    for (var j = 0; j < 6; j++) { var b = j * Math.PI / 3 + Math.PI / 6; ctx.lineTo(Math.cos(b) * R, Math.sin(b) * R); }
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#bff3fa"; ctx.lineWidth = Math.max(1, s * 0.04); ctx.stroke();
    ctx.fillStyle = "#c9f6fc";
    ctx.beginPath(); ctx.arc(-R * 0.22, -R * 0.22, R * 0.24, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function drawFlag(ctx, x, y, s) {
    var px = x + s * 0.36, top = y + s * 0.2, bot = y + s * 0.8, wave = Math.sin(S.time * 4 + x * 0.1) * s * 0.02;
    // snow mound at the base
    var mg = ctx.createLinearGradient(0, bot - s * 0.08, 0, bot + s * 0.04);
    mg.addColorStop(0, "#f4fbff"); mg.addColorStop(1, "#9fb6c4");
    ctx.fillStyle = mg; ctx.beginPath(); ctx.ellipse(px, bot, s * 0.2, s * 0.07, 0, Math.PI, 0); ctx.fill();
    var pg = ctx.createLinearGradient(px - 1, 0, px + 1, 0);
    pg.addColorStop(0, "#f2f5f8"); pg.addColorStop(1, "#8b96a3");
    ctx.strokeStyle = pg; ctx.lineWidth = Math.max(1.5, s * 0.065); ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(px, top); ctx.lineTo(px, bot); ctx.stroke();
    var fg = ctx.createLinearGradient(px, top, px + s * 0.4, top + s * 0.3);
    fg.addColorStop(0, "#ff9a3d"); fg.addColorStop(0.6, "#ffb86b"); fg.addColorStop(1, "#d8701f");
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(px + 1, top);
    ctx.quadraticCurveTo(px + s * 0.2, top + s * 0.04 + wave, px + s * 0.4, top + s * 0.14);
    ctx.quadraticCurveTo(px + s * 0.2, top + s * 0.2 - wave, px + 1, top + s * 0.3);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "rgba(255,240,220,0.35)";
    ctx.beginPath(); ctx.moveTo(px + 1, top); ctx.quadraticCurveTo(px + s * 0.2, top + s * 0.04 + wave, px + s * 0.4, top + s * 0.14); ctx.lineTo(px + 1, top + s * 0.08); ctx.closePath(); ctx.fill();
  }

  // night sky over glacier ridges, cached per screen size
  var bgC = null, bgKey = "";
  function backdrop(W, H) {
    var d = S.dpr || 1, key = W + "x" + H + ":" + d;
    if (bgC && bgKey === key) return bgC;
    bgKey = key; bgC = mk(W * d, H * d);
    var x = bgC.getContext("2d"), rnd = makeRng(808);
    x.scale(d, d);
    var sky = x.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#060a10"); sky.addColorStop(0.6, "#0b141d"); sky.addColorStop(1, "#0a1016");
    x.fillStyle = sky; x.fillRect(0, 0, W, H);
    for (var i = 0; i < 140; i++) { var a = rnd() * rnd(); x.fillStyle = "rgba(220,240,255," + (0.12 + a * 0.55) + ")"; x.fillRect(rnd() * W, rnd() * H * 0.6, 1, 1); }
    for (var rI = 0; rI < 3; rI++) {
      var base = H * (0.66 + rI * 0.1), amp = H * (0.16 - rI * 0.035), k = rI / 3;
      x.beginPath(); x.moveTo(0, H);
      var px = 0; x.lineTo(0, base - amp * rnd());
      while (px < W) { px += 30 + rnd() * 70; x.lineTo(px, base - amp * (0.2 + rnd() * 0.8)); }
      x.lineTo(W, H); x.closePath();
      var mg = x.createLinearGradient(0, base - amp, 0, H);
      mg.addColorStop(0, "rgb(" + Math.round(58 - 20 * k) + "," + Math.round(84 - 25 * k) + "," + Math.round(102 - 25 * k) + ")");
      mg.addColorStop(0.35, "rgb(" + Math.round(18 + 6 * k) + "," + Math.round(28 + 6 * k) + "," + Math.round(38 + 6 * k) + ")");
      mg.addColorStop(1, "#090e13");
      x.fillStyle = mg; x.fill();
    }
    var vg = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.55)");
    x.fillStyle = vg; x.fillRect(0, 0, W, H);
    return bgC;
  }

  function render(ctx, W, H) {
    ctx.drawImage(backdrop(W, H), 0, 0, W, H);

    if (!G) { drawMenuArt(ctx, W, H); return; }

    // board frame: a frosted slab
    var l = layout, cs = l.cs;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, TOP - 4, W, H - TOP - BOTTOM + 8);
    ctx.clip();
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.6)"; ctx.shadowBlur = 22; ctx.shadowOffsetY = 10;
    var fg = ctx.createLinearGradient(l.ox, l.oy, l.ox + l.bw, l.oy + l.bh);
    fg.addColorStop(0, "#22323f"); fg.addColorStop(1, "#0f161d");
    ctx.fillStyle = fg;
    rr(ctx, l.ox - 6, l.oy - 6, l.bw + 12, l.bh + 12, 10);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(190,240,250,0.25)"; ctx.lineWidth = 1; ctx.stroke();

    var gap = cs >= 28 ? 2 : 1;
    var rad = Math.max(2, cs * 0.14);
    var font = "800 " + Math.round(cs * 0.56) + "px system-ui, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    var t = S.time, ts = tileSet(cs - gap, rad);
    for (var r = 0; r < G.rows; r++) {
      for (var c = 0; c < G.cols; c++) {
        var rc = cellRect(r, c);
        if (rc.x > W || rc.y > H || rc.x + cs < 0 || rc.y + cs < 0) continue;
        var cell = G.cells[r * G.cols + c], vI = (r * 7 + c * 13) & 3;
        var x = rc.x + gap / 2, y = rc.y + gap / 2, s = cs - gap;
        var showOpen = cell.open && t >= cell.openAt;
        var lostMine = G.over && !G.won && cell.mine && t >= cell.openAt;
        if (showOpen || lostMine) {
          var k = Math.min(1, (t - cell.openAt) / 0.18);
          ctx.drawImage(ts.open[vI], x, y, s, s);
          if (G.exploded === r * G.cols + c) { ctx.fillStyle = "rgba(170,50,40,0.55)"; rr(ctx, x, y, s, s, rad); ctx.fill(); }
          if (k < 1) {
            // the ice block shatters away: flash plus the old block shrinking out
            ctx.globalAlpha = 1 - k; var sh = s * (1 - k * 0.4);
            ctx.drawImage(ts.closed[vI], x + (s - sh) / 2, y + (s - sh) / 2, sh, sh);
            ctx.globalAlpha = 1;
            ctx.fillStyle = "rgba(200,245,255," + (0.3 * (1 - k)) + ")"; rr(ctx, x, y, s, s, rad); ctx.fill();
          }
          if (cell.mine) {
            if (cell.flag) { drawFlag(ctx, x, y, s); }
            else drawCore(ctx, x + s / 2, y + s / 2, s, G.exploded === r * G.cols + c ? t * 2 : 0);
          } else if (cell.adj > 0) {
            ctx.font = font;
            ctx.fillStyle = "rgba(0,0,0,0.6)";
            ctx.fillText(String(cell.adj), x + s / 2 + 1, y + s / 2 + 2);
            ctx.fillStyle = NUM_COLORS[cell.adj];
            ctx.fillText(String(cell.adj), x + s / 2, y + s / 2 + 1);
          }
        } else {
          var isHover = hover && hover.r === r && hover.c === c && !G.over;
          ctx.drawImage(isHover ? ts.hover[vI] : ts.closed[vI], x, y, s, s);
          if (G.won) {
            var shimmer = 0.5 + 0.5 * Math.sin(t * 6 - (r + c) * 0.4);
            ctx.fillStyle = "rgba(191,243,250," + (shimmer * 0.22) + ")"; rr(ctx, x, y, s, s, rad); ctx.fill();
          }
          if (cell.flag) {
            drawFlag(ctx, x, y, s);
            if (G.over && !G.won && !cell.mine) {
              ctx.strokeStyle = "#ff8a8a"; ctx.lineWidth = 2;
              ctx.beginPath(); ctx.moveTo(x + s * 0.2, y + s * 0.2); ctx.lineTo(x + s * 0.8, y + s * 0.8);
              ctx.moveTo(x + s * 0.8, y + s * 0.2); ctx.lineTo(x + s * 0.2, y + s * 0.8); ctx.stroke();
            }
          }
        }
      }
    }
    // keyboard cursor
    if (kbActive && !G.over) {
      var cr = cellRect(G.cursor.r, G.cursor.c);
      ctx.strokeStyle = "#7fe3f0"; ctx.lineWidth = 2;
      rr(ctx, cr.x + 1, cr.y + 1, cs - 2, cs - 2, rad + 1); ctx.stroke();
    }
    ctx.restore();

    drawHud(ctx, W);
  }

  function drawHud(ctx, W) {
    var d = DIFFS[G.diff];
    ctx.fillStyle = "#14171c";
    ctx.fillRect(0, 0, W, TOP - 8);
    ctx.fillStyle = "#262c35";
    ctx.fillRect(0, TOP - 9, W, 1);
    ctx.textBaseline = "middle"; ctx.textAlign = "left";
    var cy = (TOP - 8) / 2;
    // mine counter
    drawCore(ctx, 26, cy, 26, 0);
    ctx.font = "700 20px system-ui, sans-serif";
    ctx.fillStyle = "#e8ecf1";
    ctx.fillText(String(G.mineCount - G.flags), 44, cy + 1);
    // timer
    var tx = 104;
    ctx.strokeStyle = "#ffb86b"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(tx, cy, 8, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(tx, cy); ctx.lineTo(tx, cy - 5); ctx.moveTo(tx, cy); ctx.lineTo(tx + 4, cy); ctx.stroke();
    ctx.fillStyle = "#e8ecf1";
    ctx.fillText(String(Math.floor(G.elapsed)).padStart(3, "0"), tx + 15, cy + 1);
    // difficulty label
    if (W > 330) {
      ctx.font = "600 12px system-ui, sans-serif";
      ctx.fillStyle = "#8a93a0";
      ctx.textAlign = W > 560 ? "center" : "left";
      var label = d.name.toUpperCase() + (W > 560 ? "  ·  " + d.cols + "×" + d.rows : "");
      ctx.fillText(label, W > 560 ? W / 2 : 168, cy + 1);
    }
  }

  function drawMenuArt(ctx, W, H) {
    // decorative tile field behind the menu
    var s = 34, t = S.time;
    ctx.save();
    ctx.globalAlpha = 0.5;
    for (var y = 0; y < H / s + 1; y++) for (var x = 0; x < W / s + 1; x++) {
      var v = Math.sin(x * 0.7 + y * 1.3 + t * 0.6) * 0.5 + 0.5;
      ctx.fillStyle = v > 0.92 ? "#24303c" : "#161b22";
      rr(ctx, x * s + 2, y * s + 2, s - 4, s - 4, 5);
      ctx.fill();
    }
    ctx.restore();
  }

  // ---------- menu ----------
  function bestLabel(k) {
    var t = S.saved.times && S.saved.times[k];
    return typeof t === "number" ? "Best " + fmtTime(t) : "No clear yet";
  }
  function showMenu() {
    S.state = "menu";
    G = null;
    showBar(false);
    S.showOverlay({
      kicker: "BlizzardVerse · Puzzle",
      title: "Frostbite Sweeper",
      body:
        "<p>Clear the frozen field without cracking a frost core. Numbers tell how many cores touch that tile.</p>" +
        "<ul><li><b>Click / tap</b> to reveal. Your first reveal is always safe and opens an area.</li>" +
        "<li><b>Right-click</b>, <b>long-press</b> or <b>Flag mode</b> to flag.</li>" +
        "<li>Click a number whose flags are complete to <b>chord</b> its neighbours.</li>" +
        "<li>Keys: <kbd>←↑→↓</kbd> move · <kbd>Space</kbd> reveal · <kbd>F</kbd> flag · <kbd>N</kbd> new</li></ul>",
      buttons: ["beginner", "intermediate", "expert"].map(function (k, i) {
        var d = DIFFS[k];
        return {
          label: d.name + "<small>" + d.cols + "×" + d.rows + " · " + d.mines + " cores</small><small>" + bestLabel(k) + "</small>",
          primary: i === 0, id: "sw-" + k,
          onClick: function () { newGame(k); }
        };
      })
    });
  }

  // ---------- test hooks ----------
  window.__BV_TEST__ = {
    get state() {
      return {
        mode: S.state,
        difficulty: G ? G.diff : null,
        rows: G ? G.rows : 0, cols: G ? G.cols : 0,
        mines: G ? G.mineCount : 0,
        placed: G ? G.placed : false,
        revealed: G ? G.revealed : 0,
        flags: G ? G.flags : 0,
        flagMode: G ? G.flagMode : false,
        over: G ? G.over : false,
        won: G ? G.won : false,
        elapsed: G ? G.elapsed : 0,
        cursor: G ? { r: G.cursor.r, c: G.cursor.c } : null,
        rotated: layout.rot,
        score: S.score
      };
    },
    seed: function (n) { rng = makeRng(n); },
    start: function (diff) { newGame(diff || "beginner"); },
    /** Place mines exactly at [[r,c],...]; disables random placement for this board. */
    setMines: function (list) {
      if (!G) newGame(lastDiff);
      G.cells.forEach(function (c) { c.mine = false; c.open = false; c.flag = false; });
      G.revealed = 0; G.flags = 0;
      list.forEach(function (p) { G.cells[idx(p[0], p[1])].mine = true; });
      G.mineCount = list.length;
      G.placed = true;
      computeAdj();
    },
    cell: function (r, c) { var x = G.cells[idx(r, c)]; return { mine: x.mine, adj: x.adj, open: x.open, flag: x.flag }; },
    /** Client (CSS px, iframe-relative) centre of a logical cell; pans it into view first. */
    cellCenter: function (r, c) { ensureVisible(r, c); var rc = cellRect(r, c); return { x: rc.x + rc.s / 2, y: rc.y + rc.s / 2 }; },
    forceWin: function () {
      if (!G.placed) placeMines(0, 0);
      G.started = true;
      G.cells.forEach(function (c) { if (!c.mine && !c.open) { c.open = true; c.flag = false; G.revealed++; } });
      checkWin();
    }
  };

  S.start();
  showMenu();
})();
