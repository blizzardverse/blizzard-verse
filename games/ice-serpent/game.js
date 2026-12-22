/* Ice Serpent — original grid snake game for BlizzardVerse. */
(function () {
  "use strict";
  var S = window.Shell, C = S.C, ctx = S.ctx;
  var KEY = "ice-serpent";
  var N = 18;
  var DIRS = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
  var OPP = { U: "D", D: "U", L: "R", R: "L" };

  var ACH = [
    { id: "first-bite", name: "First Bite", eaten: 1 },
    { id: "length-25", name: "Long Winter", length: 25 },
    { id: "score-300", name: "Frost Feast", score: 300 },
    { id: "score-800", name: "Serpent Sage", score: 800 }
  ];
  S.defineAchievements(ACH);

  var mode = "start"; // start | run | dead | over
  var g = null;
  var best = 0;
  var L = {};
  var particles = [];
  var shake = 0;

  /* ---------- d-pad (touch) ---------- */
  var ARROW = function (rot) {
    return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style="transform:rotate(' + rot + 'deg)"><path d="M12 6l7 9H5z" fill="currentColor"/></svg>';
  };
  var dpad = document.createElement("div");
  dpad.className = "bv-dpad";
  dpad.hidden = true;
  [["up", "U", 0, "Up"], ["left", "L", -90, "Left"], ["down", "D", 180, "Down"], ["right", "R", 90, "Right"]].forEach(function (b) {
    var el = document.createElement("button");
    el.type = "button";
    el.className = b[0];
    el.setAttribute("aria-label", b[3]);
    el.dataset.dir = b[1];
    el.innerHTML = ARROW(b[2]);
    el.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      e.stopPropagation();
      el.classList.add("on");
      setTimeout(function () { el.classList.remove("on"); }, 120);
      turn(b[1]);
    });
    dpad.appendChild(el);
  });
  document.body.appendChild(dpad);
  S.onTouchMode(function () { dpad.hidden = false; relayout(); });

  /* ---------- layout ---------- */
  function relayout() {
    var W = S.W, H = S.H;
    var hud = 64, bottom = dpad.hidden ? 20 : 140;
    var avail = Math.max(120, Math.min(W - 24, H - hud - bottom - 8));
    var cell = Math.max(6, Math.floor(avail / N));
    L.cell = cell;
    L.B = cell * N;
    L.bx = Math.round((W - L.B) / 2);
    L.by = Math.round(hud + Math.max(0, (H - hud - bottom - L.B) / 2));
  }
  S.onResize(relayout);

  /* ---------- game ---------- */
  function placeFood() {
    var free = [];
    var occ = {};
    for (var i = 0; i < g.snake.length; i++) occ[g.snake[i].x + "," + g.snake[i].y] = 1;
    if (g.gem) occ[g.gem.x + "," + g.gem.y] = 1;
    if (g.food) occ[g.food.x + "," + g.food.y] = 1;
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) if (!occ[x + "," + y]) free.push({ x: x, y: y });
    if (!free.length) return null;
    return free[Math.floor(g.rng() * free.length)];
  }

  function newRun(seed, quiet) {
    seed = (seed == null ? S.randomSeed() : Number(seed)) >>> 0;
    var mid = Math.floor(N / 2);
    g = {
      seed: seed, rng: S.mulberry32(seed),
      snake: [{ x: 6, y: mid }, { x: 5, y: mid }, { x: 4, y: mid }, { x: 3, y: mid }],
      prevTail: { x: 3, y: mid }, prevHead: { x: 5, y: mid },
      dir: "R", queue: [], food: null, gem: null, score: 0, eaten: 0, growth: 0,
      interval: 0.135, acc: -0.55, time: 0, deadT: 0, startBest: best, ticks: 0
    };
    g.prevHead = { x: 6, y: mid };
    g.food = placeFood();
    particles = [];
    mode = "run";
    if (quiet) return;
    S.paused = false;
    S.hideOverlay();
    if (window.BV) BV.score(0);
    S.tone(440, 0.08, { type: "triangle", vol: 0.08 });
    S.tone(660, 0.12, { type: "triangle", vol: 0.08, delay: 0.08 });
  }

  function turn(d) {
    if (mode !== "run" || S.paused) return;
    var last = g.queue.length ? g.queue[g.queue.length - 1] : g.dir;
    if (d === last || d === OPP[last]) return;
    if (g.queue.length < 3) g.queue.push(d);
  }

  function tick() {
    if (g.queue.length) g.dir = g.queue.shift();
    var dv = DIRS[g.dir];
    var head = g.snake[0];
    // No walls: leaving one edge brings the serpent back in on the opposite edge.
    var nx = (head.x + dv[0] + N) % N, ny = (head.y + dv[1] + N) % N;
    var eatFood = g.food && g.food.x === nx && g.food.y === ny;
    var eatGem = g.gem && g.gem.x === nx && g.gem.y === ny;
    var grows = eatFood || eatGem || g.growth > 0;
    var bodyLen = grows ? g.snake.length : g.snake.length - 1;
    for (var i = 0; i < bodyLen; i++) {
      if (g.snake[i].x === nx && g.snake[i].y === ny) return die("self");
    }
    var oldTail = g.snake[g.snake.length - 1];
    g.prevHead = { x: head.x, y: head.y };
    g.snake.unshift({ x: nx, y: ny });
    if (grows) {
      if (!eatFood && !eatGem) g.growth--;
      g.prevTail = { x: oldTail.x, y: oldTail.y };
    } else {
      g.snake.pop();
      g.prevTail = { x: oldTail.x, y: oldTail.y };
    }
    g.ticks++;
    if (eatFood) {
      g.score += 10;
      g.eaten++;
      g.food = placeFood();
      g.interval = Math.max(0.058, 0.135 - g.eaten * 0.0028);
      burst(nx, ny, C.warm, 10);
      var step = [0, 2, 4, 7, 9, 12][g.eaten % 6];
      S.tone(392 * Math.pow(2, step / 12), 0.1, { type: "triangle", vol: 0.12 });
      if (!g.gem && g.eaten >= 3 && g.rng() < 0.22) {
        var spot = placeFood();
        if (spot) g.gem = { x: spot.x, y: spot.y, ttl: 7, max: 7 };
      }
    }
    if (eatGem) {
      g.score += 30;
      g.growth += 2;
      g.gem = null;
      burst(nx, ny, C.ice, 16);
      S.tone(880, 0.09, { type: "sine", vol: 0.1 });
      S.tone(1320, 0.14, { type: "sine", vol: 0.1, delay: 0.07 });
    }
    if (eatFood || eatGem) {
      if (window.BV) BV.score(g.score);
      if (g.score > best) best = g.score;
      checkAch();
    }
    if (!g.food) return die("full");
  }

  function checkAch() {
    for (var i = 0; i < ACH.length; i++) {
      var a = ACH[i];
      if ((a.eaten && g.eaten >= a.eaten) || (a.length && g.snake.length >= a.length) || (a.score && g.score >= a.score)) {
        if (S.unlock(a.id)) save();
      }
    }
  }

  function die(reason) {
    mode = "dead";
    g.deadT = 0;
    g.reason = reason;
    shake = 0.3;
    var h = g.snake[0];
    burst(h.x, h.y, C.danger, 18);
    S.noise(0.35, { freq: 1800, sweep: 200, q: 0.8, vol: 0.18 });
    S.tone(220, 0.4, { type: "sawtooth", vol: 0.05, slide: 0.5 });
    if (g.score > best) best = g.score;
    if (window.BV) {
      BV.gameOver(g.score, { durationMs: Math.round(g.time * 1000), stats: { length: g.snake.length, eaten: g.eaten, cause: reason } });
    }
    save();
  }

  function save() { S.persist(KEY, { v: 1, best: best, unlocked: S.unlocked }); }

  function showGameOver() {
    mode = "over";
    S.showOverlay({
      kicker: g.reason === "wall" ? "Hit the ice wall" : g.reason === "full" ? "Board conquered" : "Tangled up",
      title: g.score.toLocaleString("en-US"),
      badge: g.score > g.startBest && g.score > 0 ? "New best score" : "",
      stats: [["Length", String(g.snake.length)], ["Berries", String(g.eaten)], ["Best", best.toLocaleString("en-US")]],
      button: "Play again",
      hint: "Enter to play again",
      onButton: function () { newRun(); }
    });
  }

  function burst(cx, cy, col, n) {
    var px = L.bx + (cx + 0.5) * L.cell, py = L.by + (cy + 0.5) * L.cell;
    for (var i = 0; i < n; i++) {
      var a = Math.random() * 6.283, sp = 40 + Math.random() * 160;
      particles.push({ x: px, y: py, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 0.35 + Math.random() * 0.3, col: col, s: 2 + Math.random() * 2 });
    }
  }

  /* ---------- input ---------- */
  var KEYMAP = { ArrowUp: "U", ArrowDown: "D", ArrowLeft: "L", ArrowRight: "R", w: "U", s: "D", a: "L", d: "R", W: "U", S: "D", A: "L", D: "R" };
  window.addEventListener("keydown", function (e) {
    if (S.overlayVisible) return;
    if (e.key === "p" || e.key === "P" || e.key === "Escape") {
      if (mode === "run") { if (S.paused) S.resume(); else S.pause(); }
      return;
    }
    var d = KEYMAP[e.key];
    if (d) { e.preventDefault(); turn(d); }
  });
  S.gestures(S.canvas, { threshold: 18, swipe: function (d) { turn(d); } });

  /* ---------- loop ---------- */
  function update(dt) {
    if (shake > 0) shake = Math.max(0, shake - dt);
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.93; p.vy *= 0.93;
      if (p.life > p.max) particles.splice(i, 1);
    }
    if (!g) return;
    if (mode === "dead") {
      g.deadT += dt;
      if (g.deadT > 0.85) showGameOver();
      return;
    }
    if (mode !== "run") return;
    g.time += dt;
    if (g.gem) { g.gem.ttl -= dt; if (g.gem.ttl <= 0) g.gem = null; }
    g.acc += dt;
    var guard = 0;
    while (g.acc >= g.interval && mode === "run" && guard++ < 4) {
      g.acc -= g.interval;
      tick();
    }
  }

  function cellCenter(p) { return { x: L.bx + (p.x + 0.5) * L.cell, y: L.by + (p.y + 0.5) * L.cell }; }

  /* ---------- graphics ---------- */
  // 0 = low, 1 = medium, 2 = high (S.quality from the host). Gameplay is identical at every level.
  function Q() { return S.quality === "low" ? 0 : S.quality === "medium" ? 1 : 2; }
  function mk(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  function noise(w, h, r) {
    var c = mk(w, h), x = c.getContext("2d"), id = x.createImageData(c.width, c.height), d = id.data;
    for (var i = 0; i < d.length; i += 4) { var v = r() * 255; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
    x.putImageData(id, 0, 0);
    return c;
  }
  function rr(c, x, y, w, h, r) {
    c.beginPath(); c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function hexRgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function mixRgb(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function css(c, k) { // k > 0 toward white, k < 0 toward black
    var t = k < 0 ? 0 : 255, p = Math.abs(k || 0);
    return "rgb(" + Math.round(c[0] + (t - c[0]) * p) + "," + Math.round(c[1] + (t - c[1]) * p) + "," + Math.round(c[2] + (t - c[2]) * p) + ")";
  }
  function mixColor(a, b, t) { return css(mixRgb(hexRgb(a), hexRgb(b), t), 0); }
  function wrapD(d) { return d > N / 2 ? d - N : d < -N / 2 ? d + N : d; }

  // the frozen board, pre-rendered for the current size
  var boardC = null, boardKey = "", BM = 18;
  function ensureBoard() {
    var key = L.B + "x" + S.dpr;
    if (boardC && boardKey === key) return;
    boardKey = key;
    var B = L.B, cell = L.cell, d = S.dpr, r = S.mulberry32(77), size = B + BM * 2;
    boardC = mk(size * d, size * d);
    var b = boardC.getContext("2d");
    b.scale(d, d); b.translate(BM, BM);
    // packed-snow rim
    b.save(); b.shadowColor = "rgba(0,0,0,0.55)"; b.shadowBlur = 18; b.shadowOffsetY = 8;
    rr(b, -12, -12, B + 24, B + 24, 18);
    var rim = b.createLinearGradient(-12, -12, B + 12, B + 12); rim.addColorStop(0, "#e4eef5"); rim.addColorStop(0.5, "#b4c6d3"); rim.addColorStop(1, "#7f95a6");
    b.fillStyle = rim; b.fill(); b.restore();
    b.save(); rr(b, -12, -12, B + 24, B + 24, 18); b.clip();
    b.globalAlpha = 0.35; b.globalCompositeOperation = "multiply"; b.drawImage(noise(64, 64, r), -12, -12, B + 24, B + 24);
    b.restore();
    // ice
    b.save(); rr(b, 0, 0, B, B, 8); b.clip();
    var ice = b.createLinearGradient(0, 0, B * 0.3, B); ice.addColorStop(0, "#14455a"); ice.addColorStop(0.5, "#0d3243"); ice.addColorStop(1, "#08202c");
    b.fillStyle = ice; b.fillRect(0, 0, B, B);
    b.imageSmoothingEnabled = true;
    b.globalCompositeOperation = "screen";
    b.globalAlpha = 0.22; b.drawImage(noise(8, 8, r), 0, 0, B, B);
    b.globalAlpha = 0.12; b.drawImage(noise(36, 36, r), 0, 0, B, B);
    b.globalAlpha = 1; b.globalCompositeOperation = "source-over";
    // deep cracks (a light edge and a dark edge)
    for (var k = 0; k < 16; k++) {
      var x = r() * B, y = r() * B, a = r() * 6.283, n = 5 + r() * 14, path = [[x, y]];
      for (var s = 0; s < n; s++) { a += (r() - 0.5) * 1.2; x += Math.cos(a) * (cell * 0.35 + r() * cell * 0.6); y += Math.sin(a) * (cell * 0.35 + r() * cell * 0.6); path.push([x, y]); }
      [["rgba(0,18,28,0.55)", 1, 1.4], ["rgba(215,245,255,0.22)", 0, 0.9]].forEach(function (st) {
        b.strokeStyle = st[0]; b.lineWidth = st[2]; b.beginPath();
        path.forEach(function (p, i) { if (i) b.lineTo(p[0] + st[1], p[1] + st[1]); else b.moveTo(p[0] + st[1], p[1] + st[1]); });
        b.stroke();
      });
    }
    // trapped air bubbles
    for (var q = 0; q < 70; q++) {
      var bx = r() * B, by = r() * B, br = 0.8 + r() * cell * 0.12;
      b.strokeStyle = "rgba(220,248,255," + (0.1 + r() * 0.2).toFixed(3) + ")"; b.lineWidth = 0.8;
      b.beginPath(); b.arc(bx, by, br, 0, 6.283); b.stroke();
      b.fillStyle = "rgba(255,255,255,0.35)"; b.fillRect(bx - br * 0.4, by - br * 0.5, 1, 1);
    }
    // frost creeping in from the edges
    [[0, 0, 0, 34], [0, B, 0, B - 34], [0, 0, 34, 0], [B, 0, B - 34, 0]].forEach(function (e) {
      var fg = b.createLinearGradient(e[0], e[1], e[2], e[3]); fg.addColorStop(0, "rgba(210,240,255,0.22)"); fg.addColorStop(1, "rgba(210,240,255,0)");
      b.fillStyle = fg; b.fillRect(0, 0, B, B);
    });
    // the cell grid, kept faint so the board still reads as a grid
    b.strokeStyle = "rgba(170,225,245,0.05)"; b.lineWidth = 1; b.beginPath();
    for (var gl = 1; gl < N; gl++) { b.moveTo(gl * cell + 0.5, 0); b.lineTo(gl * cell + 0.5, B); b.moveTo(0, gl * cell + 0.5); b.lineTo(B, gl * cell + 0.5); }
    b.stroke();
    b.fillStyle = "rgba(200,240,255,0.14)";
    for (var gy = 1; gy < N; gy++) for (var gx = 1; gx < N; gx++) b.fillRect(gx * cell - 0.75, gy * cell - 0.75, 1.5, 1.5);
    b.restore();
    // inner bevel
    b.strokeStyle = "rgba(0,0,0,0.5)"; b.lineWidth = 2; rr(b, 0, 0, B, B, 8); b.stroke();
    b.strokeStyle = "rgba(255,255,255,0.18)"; b.lineWidth = 1; rr(b, 1.5, 1.5, B - 3, B - 3, 7); b.stroke();
  }

  // snake body "beads": shaded spheres with a scale texture, cached per size + colour step
  var sprCache = {}, sprCount = 0;
  var LIVE_A = hexRgb("#9af2ff"), LIVE_B = hexRgb("#1a566a"), DEAD_A = hexRgb("#a7b2bf"), DEAD_B = hexRgb("#3b4652"), FLASH = hexRgb("#ff9a9a");
  function bead(w, ci, tone) {
    var px = Math.max(4, Math.ceil(w * S.dpr)), key = px + ":" + ci + ":" + tone;
    if (sprCache[key]) return sprCache[key];
    if (sprCount > 400) { sprCache = {}; sprCount = 0; }
    var c = mk(px + 2, px + 2), g2 = c.getContext("2d"), R = px / 2, m = px / 2 + 1, t = ci / 15;
    var base = tone === "flash" ? FLASH : tone === "dead" ? mixRgb(DEAD_A, DEAD_B, t) : mixRgb(LIVE_A, LIVE_B, t);
    var gr = g2.createRadialGradient(m - R * 0.35, m - R * 0.4, R * 0.08, m, m, R);
    gr.addColorStop(0, css(base, 0.6)); gr.addColorStop(0.4, css(base, 0)); gr.addColorStop(1, css(base, -0.6));
    g2.fillStyle = gr; g2.beginPath(); g2.arc(m, m, R, 0, 6.283); g2.fill();
    g2.save(); g2.clip();
    g2.strokeStyle = "rgba(0,22,32,0.28)"; g2.lineWidth = Math.max(0.6, px * 0.035);
    var sc = px / 4.2;
    for (var y = -1; y < 6; y++) for (var x = -1; x < 6; x++) { g2.beginPath(); g2.arc(x * sc + (y % 2 ? sc / 2 : 0), y * sc * 0.8, sc * 0.55, 0.25, Math.PI - 0.25); g2.stroke(); }
    g2.restore();
    sprCount++;
    return (sprCache[key] = c);
  }

  // unwrapped body path in board pixels: it may run past an edge; copies drawn at ±B fill in the wrap
  function snakePath() {
    var n = g.snake.length, cell = L.cell;
    var a = mode === "run" ? S.clamp(g.acc / g.interval, 0, 1) : 1;
    if (g.acc < 0) a = 1;
    var cells = [{ x: g.snake[0].x, y: g.snake[0].y }];
    for (var i = 1; i < n; i++) {
      var pv = cells[i - 1];
      cells.push({ x: pv.x + wrapD(g.snake[i].x - g.snake[i - 1].x), y: pv.y + wrapD(g.snake[i].y - g.snake[i - 1].y) });
    }
    var h = cells[0], last = cells[n - 1];
    var head = { x: h.x + wrapD(g.prevHead.x - g.snake[0].x) * (1 - a), y: h.y + wrapD(g.prevHead.y - g.snake[0].y) * (1 - a) };
    var tail = { x: last.x + wrapD(g.prevTail.x - g.snake[n - 1].x) * (1 - a), y: last.y + wrapD(g.prevTail.y - g.snake[n - 1].y) * (1 - a) };
    var pts = [head];
    for (var j = 1; j < n; j++) pts.push(cells[j]);
    pts.push(tail);
    return pts.map(function (p) { return { x: (p.x + 0.5) * cell, y: (p.y + 0.5) * cell }; });
  }
  function strokePath(pts) { ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (var j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y); }

  function drawSnakeCopy(pts, q, dead, flash) {
    var cell = L.cell, w = cell * 0.78, tone = flash ? "flash" : dead ? "dead" : "live";
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    // soft contact shadow on the ice
    ctx.save(); ctx.translate(cell * 0.08, cell * 0.14);
    if (q === 2) { ctx.strokeStyle = "rgba(0,8,14,0.18)"; ctx.lineWidth = w * 1.25; strokePath(pts); ctx.stroke(); }
    ctx.strokeStyle = "rgba(0,8,14,0.3)"; ctx.lineWidth = w * 0.95; strokePath(pts); ctx.stroke();
    ctx.restore();
    if (q === 0) { // low: shaded strokes only
      ctx.strokeStyle = "#0c1418"; ctx.lineWidth = w + 3; strokePath(pts); ctx.stroke();
      for (var k = pts.length - 1; k >= 1; k--) {
        var t0 = (k - 1) / Math.max(1, pts.length - 2);
        ctx.strokeStyle = flash ? "#ff9a9a" : dead ? mixColor("#9aa6b4", "#3b4652", t0) : mixColor("#8ff0ff", "#226577", t0);
        ctx.lineWidth = w * (1 - t0 * 0.35);
        ctx.beginPath(); ctx.moveTo(pts[k].x, pts[k].y); ctx.lineTo(pts[k - 1].x, pts[k - 1].y); ctx.stroke();
      }
    } else { // medium/high: a tube of shaded beads, tail first so the head sits on top
      var lens = [0], total = 0;
      for (var i = 1; i < pts.length; i++) { total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); lens.push(total); }
      var step = cell * (q === 2 ? 0.16 : 0.3), seg = pts.length - 1;
      for (var dpos = total; dpos >= 0; dpos -= step) {
        while (seg > 1 && lens[seg - 1] > dpos) seg--;
        var s0 = lens[seg - 1], s1 = lens[seg], f = s1 > s0 ? (dpos - s0) / (s1 - s0) : 0;
        var x = pts[seg - 1].x + (pts[seg].x - pts[seg - 1].x) * f, y = pts[seg - 1].y + (pts[seg].y - pts[seg - 1].y) * f;
        var t = total ? dpos / total : 0, bw = w * (1 - t * 0.4);
        // darker bands across the back every so often, like markings
        var band = Math.floor(dpos / (cell * 0.9)) % 3 === 0 && t > 0.08 ? 3 : 0;
        ctx.drawImage(bead(bw, Math.min(15, Math.round(t * 12) + band), tone), x - bw / 2 - 1, y - bw / 2 - 1, bw + 2, bw + 2);
      }
      if (q === 2 && !dead) { // a wet highlight running along the spine
        ctx.strokeStyle = "rgba(235,252,255,0.25)"; ctx.lineWidth = Math.max(1, w * 0.12);
        ctx.save(); ctx.translate(-w * 0.14, -w * 0.16); strokePath(pts.slice(0, Math.max(2, Math.floor(pts.length * 0.85)))); ctx.stroke(); ctx.restore();
      }
    }
    drawHead(pts[0], w, dead, flash);
  }
  function drawHead(hp, w, dead, flash) {
    var dv = DIRS[g.dir], ang = Math.atan2(dv[1], dv[0]);
    ctx.save(); ctx.translate(hp.x, hp.y); ctx.rotate(ang);
    var hl = w * 0.72, hw = w * 0.6;
    var base = flash ? FLASH : dead ? DEAD_A : hexRgb("#a8f4ff");
    ctx.beginPath(); // head: wider at the back, rounded snout
    ctx.moveTo(-hl * 0.55, -hw * 0.95);
    ctx.bezierCurveTo(hl * 0.4, -hw * 1.05, hl * 1.05, -hw * 0.55, hl * 1.08, 0);
    ctx.bezierCurveTo(hl * 1.05, hw * 0.55, hl * 0.4, hw * 1.05, -hl * 0.55, hw * 0.95);
    ctx.quadraticCurveTo(-hl * 0.9, 0, -hl * 0.55, -hw * 0.95);
    var hg = ctx.createRadialGradient(-hl * 0.1, -hw * 0.45, 1, 0, 0, hl * 1.2);
    hg.addColorStop(0, css(base, 0.5)); hg.addColorStop(0.5, css(base, -0.05)); hg.addColorStop(1, css(base, -0.55));
    ctx.fillStyle = hg; ctx.fill();
    ctx.strokeStyle = "rgba(0,25,35,0.35)"; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = "rgba(0,30,42,0.5)"; // nostrils
    ctx.beginPath(); ctx.arc(hl * 0.88, -hw * 0.18, Math.max(0.7, w * 0.035), 0, 6.283); ctx.arc(hl * 0.88, hw * 0.18, Math.max(0.7, w * 0.035), 0, 6.283); ctx.fill();
    [-1, 1].forEach(function (s) { // glossy eyes with slit pupils
      var ex = hl * 0.38, ey = s * hw * 0.52, er = Math.max(1.6, w * 0.15);
      ctx.fillStyle = dead ? "#55606b" : "#f2c14e"; ctx.beginPath(); ctx.ellipse(ex, ey, er * 1.1, er, 0, 0, 6.283); ctx.fill();
      ctx.fillStyle = "#0b0d10"; ctx.beginPath();
      if (dead) { ctx.lineWidth = 1.2; ctx.strokeStyle = "#0b0d10"; ctx.moveTo(ex - er * 0.6, ey - er * 0.6); ctx.lineTo(ex + er * 0.6, ey + er * 0.6); ctx.moveTo(ex + er * 0.6, ey - er * 0.6); ctx.lineTo(ex - er * 0.6, ey + er * 0.6); ctx.stroke(); }
      else { ctx.ellipse(ex + er * 0.1, ey, er * 0.28, er * 0.85, 0, 0, 6.283); ctx.fill(); ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.beginPath(); ctx.arc(ex - er * 0.35, ey - er * 0.35, er * 0.25, 0, 6.283); ctx.fill(); }
    });
    if (!dead && Math.sin(S.time * 6) > 0.55) { // forked tongue
      var tl = w * (0.45 + 0.15 * Math.sin(S.time * 40));
      ctx.strokeStyle = "#e0505e"; ctx.lineWidth = Math.max(1.1, w * 0.06); ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(hl * 1.05, 0); ctx.lineTo(hl * 1.05 + tl, 0);
      ctx.moveTo(hl * 1.05 + tl, 0); ctx.lineTo(hl * 1.05 + tl + w * 0.14, -w * 0.09);
      ctx.moveTo(hl * 1.05 + tl, 0); ctx.lineTo(hl * 1.05 + tl + w * 0.14, w * 0.09); ctx.stroke();
    }
    ctx.restore();
  }

  function drawSnake(q) {
    var pts = snakePath(), B = L.B;
    var dead = mode === "dead" || mode === "over", flash = mode === "dead" && Math.sin(g.deadT * 30) > 0;
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, pad = L.cell * 1.5;
    pts.forEach(function (p) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); });
    ctx.save();
    ctx.translate(L.bx, L.by);
    rr(ctx, 0, 0, B, B, 8); ctx.clip();
    // the board wraps: draw the snake again one board away wherever it pokes past an edge
    for (var oy = -B; oy <= B; oy += B) for (var ox = -B; ox <= B; ox += B) {
      if (maxX + ox + pad < 0 || minX + ox - pad > B || maxY + oy + pad < 0 || minY + oy - pad > B) continue;
      ctx.save(); ctx.translate(ox, oy); drawSnakeCopy(pts, q, dead, flash); ctx.restore();
    }
    ctx.restore();
  }

  function glowAt(x, y, rad, rgb, a) {
    var gr = ctx.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, "rgba(" + rgb + "," + a + ")"); gr.addColorStop(1, "rgba(" + rgb + ",0)");
    ctx.fillStyle = gr; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  function drawFood(q) {
    var cell = L.cell;
    if (g.food) {
      var c = cellCenter(g.food), pulse = 1 + Math.sin(S.time * 5) * 0.05, r = cell * 0.31 * pulse;
      if (q > 0) { ctx.save(); ctx.globalCompositeOperation = "lighter"; glowAt(c.x, c.y + r * 0.3, cell * 1.15, "255,130,60", 0.22 + 0.06 * Math.sin(S.time * 3)); ctx.restore(); }
      ctx.fillStyle = "rgba(0,8,14,0.4)"; ctx.beginPath(); ctx.ellipse(c.x + r * 0.25, c.y + r * 0.75, r * 0.95, r * 0.4, 0, 0, 6.283); ctx.fill();
      var bg = ctx.createRadialGradient(c.x - r * 0.35, c.y - r * 0.35, r * 0.1, c.x, c.y, r * 1.05);
      bg.addColorStop(0, "#ffd3a4"); bg.addColorStop(0.35, "#ff7f3c"); bg.addColorStop(0.8, "#c43d1e"); bg.addColorStop(1, "#7d2210");
      ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, 6.283); ctx.fill();
      if (q === 2) { ctx.fillStyle = "rgba(120,30,10,0.35)"; for (var sd = 0; sd < 6; sd++) { var sa = sd * 1.05 + 0.3; ctx.beginPath(); ctx.arc(c.x + Math.cos(sa) * r * 0.55, c.y + Math.sin(sa) * r * 0.55, Math.max(0.6, r * 0.06), 0, 6.283); ctx.fill(); } }
      ctx.strokeStyle = "#4a2c14"; ctx.lineWidth = Math.max(1, r * 0.13); ctx.lineCap = "round"; // stem + leaf
      ctx.beginPath(); ctx.moveTo(c.x, c.y - r * 0.85); ctx.quadraticCurveTo(c.x + r * 0.1, c.y - r * 1.25, c.x + r * 0.3, c.y - r * 1.35); ctx.stroke();
      ctx.save(); ctx.translate(c.x + r * 0.55, c.y - r * 1.15); ctx.rotate(-0.5 + Math.sin(S.time * 2) * 0.08);
      var lg = ctx.createLinearGradient(-r * 0.5, 0, r * 0.5, 0); lg.addColorStop(0, "#3f8f4a"); lg.addColorStop(1, "#8fd694");
      ctx.fillStyle = lg; ctx.beginPath(); ctx.ellipse(0, 0, r * 0.52, r * 0.22, 0, 0, 6.283); ctx.fill();
      ctx.strokeStyle = "rgba(20,60,25,0.6)"; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(-r * 0.45, 0); ctx.lineTo(r * 0.45, 0); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = "rgba(255,255,255,0.8)"; ctx.beginPath(); ctx.ellipse(c.x - r * 0.38, c.y - r * 0.38, r * 0.22, r * 0.13, -0.7, 0, 6.283); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.35)"; ctx.beginPath(); ctx.arc(c.x + r * 0.42, c.y + r * 0.32, r * 0.08, 0, 6.283); ctx.fill();
    }
    if (g.gem) {
      var gc = cellCenter(g.gem), k = g.gem.ttl / g.gem.max, s = cell * 0.36;
      var blink = g.gem.ttl < 2 && Math.sin(S.time * 18) < 0;
      ctx.strokeStyle = "rgba(127,227,240,0.55)"; ctx.lineWidth = 2; ctx.lineCap = "round";
      ctx.beginPath(); ctx.arc(gc.x, gc.y, cell * 0.48, -Math.PI / 2, -Math.PI / 2 + k * 6.283); ctx.stroke();
      if (!blink) {
        if (q > 0) { ctx.save(); ctx.globalCompositeOperation = "lighter"; glowAt(gc.x, gc.y, cell * 1.1, "120,220,255", 0.3); ctx.restore(); }
        ctx.save(); ctx.translate(gc.x, gc.y); ctx.rotate(Math.sin(S.time * 2) * 0.25);
        var pts = [[0, -s], [s * 0.72, -s * 0.35], [s * 0.6, s * 0.55], [0, s], [-s * 0.6, s * 0.55], [-s * 0.72, -s * 0.35]];
        var shades = ["#e6fbff", "#a9ecf8", "#5cc6e0", "#2f8fae", "#4fb3d1", "#c6f4ff"];
        for (var i = 0; i < 6; i++) { // facets
          var a1 = pts[i], a2 = pts[(i + 1) % 6];
          ctx.fillStyle = shades[i]; ctx.beginPath(); ctx.moveTo(0, -s * 0.05); ctx.lineTo(a1[0], a1[1]); ctx.lineTo(a2[0], a2[1]); ctx.closePath(); ctx.fill();
        }
        ctx.strokeStyle = "rgba(255,255,255,0.75)"; ctx.lineWidth = 1; ctx.beginPath();
        pts.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }); ctx.closePath(); ctx.stroke();
        ctx.restore();
        if (q === 2) { // rotating glint
          var gl = Math.max(0, Math.sin(S.time * 3)), gx = gc.x - s * 0.35, gy = gc.y - s * 0.45, sl = s * 0.7 * gl;
          if (sl > 0.5) { ctx.strokeStyle = "rgba(255,255,255," + (0.9 * gl).toFixed(3) + ")"; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(gx - sl, gy); ctx.lineTo(gx + sl, gy); ctx.moveTo(gx, gy - sl); ctx.lineTo(gx, gy + sl); ctx.stroke(); }
        }
      }
    }
  }

  // falling snow (medium/high)
  var flakes = [];
  function drawSnow(dt, q) {
    var want = q === 2 ? 140 : q === 1 ? 60 : 0;
    while (flakes.length < want) flakes.push({ x: Math.random() * S.W, y: Math.random() * S.H, z: 0.3 + Math.random() * 0.7, ph: Math.random() * 6.283 });
    if (flakes.length > want) flakes.length = want;
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.y += (14 + f.z * 34) * dt; f.x += Math.sin(S.time * 0.8 + f.ph) * 8 * dt * f.z;
      if (f.y > S.H + 4) { f.y = -4; f.x = Math.random() * S.W; }
      ctx.fillStyle = "rgba(235,246,255," + (0.25 + f.z * 0.5).toFixed(3) + ")";
      ctx.beginPath(); ctx.arc(f.x, f.y, 0.6 + f.z * 1.5, 0, 6.283); ctx.fill();
    }
  }

  function drawHud() {
    var x = L.bx, y = L.by - 18, right = L.bx + L.B;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillStyle = C.ice; ctx.font = S.font(11, 800);
    ctx.fillText("SCORE", x, y - 26);
    ctx.fillStyle = C.text; ctx.font = S.font(26, 800);
    ctx.fillText(g ? g.score.toLocaleString("en-US") : "0", x, y);
    ctx.textAlign = "right";
    ctx.fillStyle = C.dim; ctx.font = S.font(11, 800);
    ctx.fillText("BEST", right, y - 26);
    ctx.fillStyle = C.warm; ctx.font = S.font(20, 800);
    ctx.fillText(best.toLocaleString("en-US"), right, y);
    if (g) {
      ctx.textAlign = "center"; ctx.fillStyle = C.dim; ctx.font = S.font(12, 600);
      ctx.fillText("Length " + g.snake.length + "  ·  Speed x" + (0.135 / g.interval).toFixed(1), (x + right) / 2, y - 2);
    }
  }

  var lastT = 0;
  function render(dt) {
    var q = Q();
    if (typeof dt !== "number") { var now = performance.now(); dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0; lastT = now; }
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    var bgG = ctx.createLinearGradient(0, 0, 0, S.H);
    bgG.addColorStop(0, "#0b1620"); bgG.addColorStop(1, "#06090d");
    ctx.fillStyle = bgG; ctx.fillRect(0, 0, S.W, S.H);
    var vg = ctx.createRadialGradient(S.W / 2, S.H / 2, 20, S.W / 2, S.H / 2, Math.max(S.W, S.H) * 0.7);
    vg.addColorStop(0, "rgba(127,227,240,0.07)"); vg.addColorStop(1, "rgba(127,227,240,0)");
    ctx.fillStyle = vg; ctx.fillRect(0, 0, S.W, S.H);
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake * 24, (Math.random() - 0.5) * shake * 24);
    ensureBoard();
    ctx.drawImage(boardC, L.bx - BM, L.by - BM, L.B + BM * 2, L.B + BM * 2);
    if (q === 2) { // a slow sheen sweeping over the ice
      var sx = ((S.time * 0.12) % 1.6 - 0.3) * L.B;
      ctx.save(); rr(ctx, L.bx, L.by, L.B, L.B, 8); ctx.clip(); ctx.globalCompositeOperation = "screen";
      var sg = ctx.createLinearGradient(L.bx + sx - L.B * 0.25, L.by, L.bx + sx + L.B * 0.25, L.by + L.B);
      sg.addColorStop(0, "rgba(180,235,255,0)"); sg.addColorStop(0.5, "rgba(180,235,255,0.06)"); sg.addColorStop(1, "rgba(180,235,255,0)");
      ctx.fillStyle = sg; ctx.fillRect(L.bx, L.by, L.B, L.B); ctx.restore();
    }
    if (q > 0) { // the edges shimmer: they are open, not walls
      var e = 0.1 + 0.05 * Math.sin(S.time * 2.4), ew = Math.max(6, L.cell * 0.4);
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      [[L.bx, L.by, L.bx, L.by + ew], [L.bx, L.by + L.B, L.bx, L.by + L.B - ew], [L.bx, L.by, L.bx + ew, L.by], [L.bx + L.B, L.by, L.bx + L.B - ew, L.by]].forEach(function (k) {
        var eg = ctx.createLinearGradient(k[0], k[1], k[2], k[3]); eg.addColorStop(0, "rgba(127,227,240," + e.toFixed(3) + ")"); eg.addColorStop(1, "rgba(127,227,240,0)");
        ctx.fillStyle = eg; ctx.fillRect(L.bx, L.by, L.B, L.B);
      });
      ctx.restore();
    }
    if (g) { drawFood(q); drawSnake(q); }
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i], k2 = 1 - p.life / p.max;
      ctx.globalAlpha = k2;
      if (q > 0) { ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(p.x, p.y, p.s * 0.6 * (0.5 + k2), 0, 6.283); ctx.fill(); }
      else { ctx.fillStyle = p.col; ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s); }
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    if (q > 0) drawSnow(S.paused ? 0 : dt, q);
    drawHud();
    if (mode === "run" && g && g.acc < 0) {
      ctx.textAlign = "center"; ctx.fillStyle = C.text; ctx.font = S.font(16, 700);
      ctx.fillText("Ready…", L.bx + L.B / 2, L.by + L.B * 0.3);
    }
  }

  /* ---------- pause + boot ---------- */
  S.addPauseButton();
  S.onPauseChange = function (p) {
    if (mode !== "run") return;
    if (p) S.showOverlay({ kicker: "Ice Serpent", title: "Paused", button: "Resume", hint: "P or Enter to resume", onButton: function () { S.resume(); }, compact: true });
    else S.hideOverlay();
  };

  // attract-mode serpent shown behind the start card
  newRun(1234, true);
  mode = "start";
  S.showOverlay({
    kicker: "BlizzardVerse",
    title: "Ice Serpent",
    text: "Glide across the frozen lake, gobble warm berries and grow longer. Grab the blue frost gems before they melt. The edges wrap around: slide off one side and you come back on the other. Just don't bite your own tail.",
    button: "Play",
    hint: "Arrows / WASD to steer · swipe or d-pad on touch",
    onButton: function () { newRun(); }
  });
  S.connect({
    key: KEY,
    onInit: function (saved) { if (typeof saved.best === "number" && saved.best > best) best = Math.floor(saved.best); },
    onRestart: function () { newRun(); },
    onQuality: function () { boardKey = ""; }
  });
  S.loop(update, render);

  window.__BV_TEST__ = {
    get state() {
      return {
        mode: mode, running: mode === "run", over: mode === "dead" || mode === "over",
        score: g.score, length: g.snake.length, dir: g.queue.length ? g.queue[g.queue.length - 1] : g.dir,
        heading: g.dir, snake: g.snake.map(function (p) { return { x: p.x, y: p.y }; }),
        food: g.food ? { x: g.food.x, y: g.food.y } : null, best: best, dpad: !dpad.hidden
      };
    },
    newGame: function (seed) { newRun(seed); }
  };
})();
