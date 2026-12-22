/* Frostline Defense — original tower defense for BlizzardVerse. */
(function () {
  "use strict";

  var COLS = 16, ROWS = 10, TOPH = 52, MAX_WAVE = 20;
  var WAYPOINTS = [[-1, 1], [3, 1], [3, 6], [7, 6], [7, 2], [11, 2], [11, 8], [14, 8], [14, 4], [16, 4]]
    .map(function (p) { return { x: p[0] + 0.5, y: p[1] + 0.5 }; });

  var TOWERS = {
    frost: {
      name: "Frost Spire", short: "Frost", key: "1", cost: 60, upg: [55, 95],
      range: [2.0, 2.4, 2.8], rate: [1.0, 0.9, 0.8], dmg: [3, 5, 8], slow: [0.35, 0.45, 0.55],
      desc: "Pulses cold that slows everything nearby."
    },
    bolt: {
      name: "Bolt Prism", short: "Bolt", key: "2", cost: 50, upg: [45, 85],
      range: [2.6, 2.9, 3.3], rate: [0.6, 0.5, 0.4], dmg: [14, 24, 38],
      desc: "Fast single-target lightning."
    },
    mortar: {
      name: "Ember Mortar", short: "Mortar", key: "3", cost: 90, upg: [70, 120],
      range: [3.4, 3.8, 4.2], rate: [2.0, 1.8, 1.6], dmg: [26, 42, 64], splash: [1.0, 1.15, 1.3],
      desc: "Slow lobbed shells that splash and crack armor."
    }
  };
  var ENEMIES = {
    drifter: { name: "Drifter", hp: 34, spd: 1.05, armor: 0, gold: 5, pts: 10, r: 0.27, leak: 1, color: "#e58f6a" },
    skitter: { name: "Skitter", hp: 20, spd: 2.0, armor: 0, gold: 4, pts: 12, r: 0.2, leak: 1, color: "#ffd27a" },
    plated: { name: "Plated", hp: 80, spd: 0.75, armor: 5, gold: 9, pts: 20, r: 0.31, leak: 2, color: "#a9b4c2" },
    brute: { name: "Thaw Brute", hp: 700, spd: 0.5, armor: 4, gold: 80, pts: 200, r: 0.44, leak: 5, color: "#ff6b6b" }
  };

  // ---------- path geometry ----------
  var SEGS = [], PATH_LEN = 0, PATH_CELLS = {};
  (function () {
    for (var i = 0; i < WAYPOINTS.length - 1; i++) {
      var a = WAYPOINTS[i], b = WAYPOINTS[i + 1];
      var len = Math.hypot(b.x - a.x, b.y - a.y);
      SEGS.push({ a: a, b: b, len: len, start: PATH_LEN });
      PATH_LEN += len;
      var steps = Math.round(len);
      for (var s = 0; s <= steps; s++) {
        var x = Math.floor(a.x + (b.x - a.x) * s / steps), y = Math.floor(a.y + (b.y - a.y) * s / steps);
        PATH_CELLS[x + "," + y] = true;
      }
    }
  })();
  function pathPos(d) {
    for (var i = 0; i < SEGS.length; i++) {
      var s = SEGS[i];
      if (d <= s.start + s.len || i === SEGS.length - 1) {
        var t = Math.max(0, Math.min(1, (d - s.start) / s.len));
        return { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t };
      }
    }
    return WAYPOINTS[WAYPOINTS.length - 1];
  }

  var rng = makeRng(Date.now() & 0xffffffff);
  var G = null;
  var L = { rot: false, ts: 40, ox: 0, oy: 0 };
  var hoverTile = null, cursor = { x: 5, y: 4 }, kbCursor = false;
  var decor = [];

  var S = createShell({
    slug: "frostline-defense",
    title: "Frostline Defense",
    onResize: layout,
    onRestart: function () { newGame(); },
    onInit: function () { if (S.state === "menu") showMenu(); },
    onEscape: function () {
      if (G && (G.placing || G.selected)) { G.placing = null; G.selected = null; refreshPanel(); return true; }
      return false;
    },
    update: function (dt) { step(dt * (G ? G.speed : 1)); },
    render: render
  });

  // ---------- panel (DOM) ----------
  var panel = document.createElement("div");
  panel.className = "td-panel";
  panel.innerHTML =
    '<div class="td-towers">' + Object.keys(TOWERS).map(function (k) {
      var t = TOWERS[k];
      return '<button class="tool td-tower" data-type="' + k + '" title="' + t.name + " (" + t.key + ')"><canvas width="64" height="64"></canvas><span class="nm">' + t.short + '</span><span class="cost">' + t.cost + "g</span></button>";
    }).join("") + "</div>" +
    '<div class="td-sel" id="td-sel"></div>' +
    '<div class="td-ctrl"><button class="tool primary" id="td-wave">Start wave 1</button><button class="tool" id="td-speed" title="Game speed (F)">1×</button></div>';
  document.body.appendChild(panel);
  var waveBtn = document.getElementById("td-wave"), speedBtn = document.getElementById("td-speed"), selBox = document.getElementById("td-sel");
  Array.prototype.forEach.call(panel.querySelectorAll(".td-tower"), function (b) {
    var c = b.querySelector("canvas"), cx = c.getContext("2d");
    cx.setTransform(2, 0, 0, 2, 0, 0);
    drawTower(cx, { type: b.dataset.type, level: 1, angle: -Math.PI / 4, flash: 0 }, 16, 16, 28);
    b.addEventListener("click", function () { choosePlacing(b.dataset.type); S.focus(); });
  });
  waveBtn.addEventListener("click", function () { startWave(); S.focus(); });
  speedBtn.addEventListener("click", function () { cycleSpeed(); S.focus(); });
  selBox.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.act === "upgrade") upgradeSelected();
    if (b.dataset.act === "sell") sellSelected();
    if (b.dataset.act === "close") { G.selected = null; refreshPanel(); }
    S.focus();
  });
  panel.addEventListener("pointerdown", function (e) { e.stopPropagation(); });

  function choosePlacing(type) {
    if (!G || S.state !== "playing") return;
    G.selected = null;
    G.placing = G.placing === type ? null : type;
    refreshPanel();
  }
  function cycleSpeed() {
    if (!G) return;
    G.speed = G.speed === 1 ? 2 : G.speed === 2 ? 3 : 1;
    refreshPanel();
  }
  var lastPanelKey = "";
  function refreshPanel(force) {
    if (!G) { panel.style.display = "none"; return; }
    panel.style.display = "";
    var sel = G.selected;
    var key = [G.gold, G.placing, sel ? sel.id + ":" + sel.level : "", G.waveActive, G.wave, G.speed, S.state].join("|");
    if (key === lastPanelKey && !force) return;
    lastPanelKey = key;
    Array.prototype.forEach.call(panel.querySelectorAll(".td-tower"), function (b) {
      var t = TOWERS[b.dataset.type];
      b.classList.toggle("on", G.placing === b.dataset.type);
      b.classList.toggle("poor", G.gold < t.cost);
      b.setAttribute("aria-pressed", G.placing === b.dataset.type ? "true" : "false");
    });
    panel.classList.toggle("has-sel", !!sel);
    if (sel) {
      var T = TOWERS[sel.type], lv = sel.level - 1;
      var up = sel.level < 3 ? T.upg[sel.level - 1] : 0;
      var stat = sel.type === "frost" ? "Slow " + Math.round(T.slow[lv] * 100) + "% · Dmg " + T.dmg[lv]
        : sel.type === "bolt" ? "Dmg " + T.dmg[lv] + " · " + (1 / T.rate[lv]).toFixed(1) + "/s"
        : "Dmg " + T.dmg[lv] + " · Splash " + T.splash[lv];
      selBox.innerHTML =
        '<div class="sel-head"><b>' + T.name + '</b><span class="lv">Lv ' + sel.level + '</span><button class="x" data-act="close" aria-label="Close">×</button></div>' +
        '<div class="sel-stat">' + stat + " · Range " + T.range[lv] + "</div>" +
        '<div class="sel-btns">' +
        (sel.level < 3 ? '<button class="tool" data-act="upgrade" id="td-upgrade"' + (G.gold < up ? " disabled" : "") + ">Upgrade <small>" + up + "g</small></button>" : '<button class="tool" disabled>Max level</button>') +
        '<button class="tool" data-act="sell" id="td-sell">Sell <small>+' + sellValue(sel) + "g</small></button></div>";
    } else selBox.innerHTML = "";
    if (G.wave >= MAX_WAVE && !G.waveActive) { waveBtn.disabled = true; waveBtn.textContent = "Final wave"; }
    else {
      waveBtn.disabled = G.waveActive;
      waveBtn.textContent = G.waveActive ? "Wave " + G.wave + " incoming" : "Start wave " + (G.wave + 1);
    }
    speedBtn.textContent = G.speed + "×";
    speedBtn.setAttribute("aria-label", "Game speed " + G.speed + "x");
  }

  // ---------- game ----------
  function newGame() {
    G = {
      gold: 160, lives: 20, wave: 0, waveActive: false, queue: [], spawnT: 0,
      enemies: [], towers: [], shots: [], fx: [], texts: [],
      score: 0, kills: 0, leaked: 0, speed: 1, placing: null, selected: null,
      nextId: 1, victory: false, over: false, banner: null, simTime: 0, built: 0
    };
    decor = [];
    var dr = makeRng(7);
    for (var y = 0; y < ROWS; y++) for (var x = 0; x < COLS; x++) {
      if (!PATH_CELLS[x + "," + y] && dr() < 0.22) decor.push({ x: x + dr.range(0.25, 0.75), y: y + dr.range(0.25, 0.75), k: dr.int(3), s: dr.range(0.12, 0.22) });
    }
    S.begin();
    S.setScore(0);
    lastPanelKey = "";
    refreshPanel(true);
    banner("Build defenses, then start wave 1", 3);
  }
  function banner(text, secs, warm) { if (G) G.banner = { text: text, t: secs || 2, max: secs || 2, warm: !!warm }; }

  function buildable(x, y) {
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return false;
    if (PATH_CELLS[x + "," + y]) return false;
    return !towerAt(x, y);
  }
  function towerAt(x, y) {
    for (var i = 0; i < G.towers.length; i++) if (G.towers[i].x === x && G.towers[i].y === y) return G.towers[i];
    return null;
  }
  function place(type, x, y) {
    var T = TOWERS[type];
    if (!T || !buildable(x, y)) return false;
    if (G.gold < T.cost) { S.tone(180, 0.12, { type: "square", vol: 0.05 }); banner("Not enough gold", 1.2, true); return false; }
    G.gold -= T.cost;
    var t = { id: G.nextId++, type: type, x: x, y: y, level: 1, cd: 0.2, angle: -Math.PI / 2, invested: T.cost, flash: 0, kills: 0 };
    G.towers.push(t);
    G.built++;
    S.tone(420, 0.08, { type: "triangle", vol: 0.1 }); S.tone(630, 0.1, { type: "triangle", vol: 0.08, delay: 0.06 });
    S.achieve("first-tower", "Groundbreaker");
    var types = {};
    G.towers.forEach(function (tw) { types[tw.type] = 1; });
    if (Object.keys(types).length === 3) S.achieve("full-arsenal", "Full Arsenal");
    refreshPanel();
    return true;
  }
  function sellValue(t) { return Math.floor(t.invested * 0.7); }
  function upgradeSelected() {
    var t = G && G.selected;
    if (!t || t.level >= 3) return;
    var cost = TOWERS[t.type].upg[t.level - 1];
    if (G.gold < cost) { S.tone(180, 0.12, { type: "square", vol: 0.05 }); return; }
    G.gold -= cost;
    t.invested += cost;
    t.level++;
    t.flash = 0.4;
    S.tone(520, 0.1, { type: "triangle", vol: 0.1 }); S.tone(780, 0.14, { type: "triangle", vol: 0.1, delay: 0.08 });
    if (t.level === 3) S.achieve("max-tower", "Peak Frost");
    refreshPanel();
  }
  function sellSelected() {
    var t = G && G.selected;
    if (!t) return;
    G.gold += sellValue(t);
    G.towers.splice(G.towers.indexOf(t), 1);
    G.selected = null;
    S.tone(300, 0.1, { type: "sine", vol: 0.08 });
    refreshPanel();
  }

  function hpMult(w) { return 1 + 0.17 * (w - 1) + 0.012 * (w - 1) * (w - 1); }
  function buildWave(w) {
    var list = [];
    var count = Math.min(40, 7 + w * 2);
    var gap = Math.max(0.38, 0.95 - w * 0.028);
    for (var i = 0; i < count; i++) {
      var type = "drifter";
      if (w >= 3 && i % 3 === 2) type = "skitter";
      if (w >= 5 && i % 4 === 3) type = "plated";
      if (w >= 10 && i % 5 === 1) type = "plated";
      if (w >= 13 && i % 6 === 4) type = "skitter";
      list.push({ type: type, gap: type === "skitter" ? gap * 0.6 : gap });
    }
    if (w % 5 === 0) {
      for (var b = 0; b < Math.max(1, Math.floor(w / 10)); b++) list.push({ type: "brute", gap: 2.0 });
    }
    return list;
  }
  function startWave() {
    if (!G || G.waveActive || G.over || G.wave >= MAX_WAVE || S.state !== "playing" || G.adPending) return;
    // Genuine level transition: moving on after a cleared wave (never before wave 1, never mid-wave).
    // The host decides whether an H5 interstitial actually runs (caps, eligibility, consent);
    // without a host or with ads off the callback runs synchronously.
    if (G.wave > 0 && window.BV && typeof BV.requestBreak === "function" && BV.canRequestBreak()) {
      var run = G;
      run.adPending = true;
      BV.requestBreak({ type: "next", name: "wave-" + (run.wave + 1) }, function () {
        run.adPending = false;
        if (G === run) beginWave();
      });
      return;
    }
    beginWave();
  }
  function beginWave() {
    if (!G || G.waveActive || G.over || G.wave >= MAX_WAVE || S.state !== "playing") return;
    G.wave++;
    G.waveActive = true;
    G.queue = buildWave(G.wave);
    G.spawnT = 0.3;
    var hasBoss = G.queue.some(function (q) { return q.type === "brute"; });
    banner(hasBoss ? "Wave " + G.wave + " — a Thaw Brute approaches" : "Wave " + G.wave, 2, hasBoss);
    S.tone(330, 0.18, { type: "triangle", vol: 0.1 }); S.tone(495, 0.22, { type: "triangle", vol: 0.1, delay: 0.12 });
    refreshPanel();
  }
  function spawn(type) {
    var E = ENEMIES[type], hp = Math.round(E.hp * hpMult(Math.max(1, G.wave)));
    var e = { id: G.nextId++, type: type, d: 0, hp: hp, maxHp: hp, slowT: 0, slowAmt: 0, hitT: 0, wob: rng() * 6.28, x: WAYPOINTS[0].x, y: WAYPOINTS[0].y };
    G.enemies.push(e);
    return e;
  }
  function damage(e, amount, pierce) {
    var E = ENEMIES[e.type];
    var armor = E.armor * (pierce ? 0.4 : 1);
    var dmg = Math.max(amount * 0.25, amount - armor);
    e.hp -= dmg;
    e.hitT = 0.12;
    if (e.hp <= 0 && !e.dead) {
      e.dead = true;
      G.gold += E.gold;
      G.score += E.pts;
      G.kills++;
      G.texts.push({ x: e.x, y: e.y, text: "+" + E.gold, t: 0.9 });
      for (var i = 0; i < 8; i++) G.fx.push({ kind: "spark", x: e.x, y: e.y, vx: Math.cos(i * 0.8) * (0.8 + rng()), vy: Math.sin(i * 0.8) * (0.8 + rng()), t: 0.45, color: E.color });
      if (e.type === "brute") { S.achieve("brute-breaker", "Brute Breaker"); S.noise(0.5, { freq: 500, vol: 0.2 }); }
      else S.tone(700 + rng() * 200, 0.05, { type: "sine", vol: 0.05 });
      if (G.kills >= 100) S.achieve("hundred-frozen", "Hundred Frozen");
      S.setScore(G.score);
      return true;
    }
    return false;
  }
  function inRange(t, e, r, minR) {
    var d = Math.hypot(e.x - (t.x + 0.5), e.y - (t.y + 0.5));
    return d <= r && d >= (minR || 0);
  }
  function step(dt) {
    if (!G || G.over) return;
    // substeps for stability at high speed
    var n = Math.ceil(dt / 0.034);
    for (var i = 0; i < n; i++) sim(dt / n);
    refreshPanel();
  }
  function sim(dt) {
    G.simTime += dt;
    // spawning
    if (G.waveActive && G.queue.length) {
      G.spawnT -= dt;
      if (G.spawnT <= 0) { var q = G.queue.shift(); spawn(q.type); G.spawnT = q.gap; }
    }
    // enemies
    for (var i = G.enemies.length - 1; i >= 0; i--) {
      var e = G.enemies[i];
      if (e.dead) { G.enemies.splice(i, 1); continue; }
      var E = ENEMIES[e.type];
      if (e.slowT > 0) e.slowT -= dt; else e.slowAmt = 0;
      if (e.hitT > 0) e.hitT -= dt;
      e.d += E.spd * (1 - e.slowAmt) * dt;
      var p = pathPos(e.d);
      e.x = p.x; e.y = p.y;
      if (e.d >= PATH_LEN) {
        G.enemies.splice(i, 1);
        G.lives = Math.max(0, G.lives - E.leak);
        G.leaked += E.leak;
        S.tone(140, 0.25, { type: "sawtooth", vol: 0.08, slide: 90 });
        G.fx.push({ kind: "leak", t: 0.5 });
        if (G.lives <= 0) { endGame(false); return; }
      }
    }
    // towers
    G.towers.forEach(function (t) {
      var T = TOWERS[t.type], lv = t.level - 1;
      t.cd -= dt;
      if (t.flash > 0) t.flash -= dt;
      var target = null, best = -1;
      for (var j = 0; j < G.enemies.length; j++) {
        var en = G.enemies[j];
        if (en.dead) continue;
        if (inRange(t, en, T.range[lv], t.type === "mortar" ? 0.9 : 0) && en.d > best) { best = en.d; target = en; }
      }
      if (target) t.angle = Math.atan2(target.y - (t.y + 0.5), target.x - (t.x + 0.5));
      if (t.cd > 0 || !target) return;
      t.cd = T.rate[lv];
      var cx = t.x + 0.5, cy = t.y + 0.5;
      if (t.type === "frost") {
        G.fx.push({ kind: "ring", x: cx, y: cy, r: T.range[lv], t: 0.45, max: 0.45 });
        G.enemies.forEach(function (en) {
          if (!en.dead && inRange(t, en, T.range[lv])) {
            en.slowAmt = Math.max(en.slowAmt, T.slow[lv]);
            en.slowT = 1.5;
            if (damage(en, T.dmg[lv])) t.kills++;
          }
        });
        S.noise(0.2, { freq: 3000, filter: "highpass", vol: 0.035 });
      } else if (t.type === "bolt") {
        G.shots.push({ kind: "bolt", x1: cx, y1: cy, x2: target.x, y2: target.y, t: 0.14, seed: rng() * 100 });
        if (damage(target, T.dmg[lv])) t.kills++;
        S.tone(1400 + rng() * 300, 0.05, { type: "square", vol: 0.025, slide: 700 });
      } else {
        // lead the target by flight time
        var flight = 0.7;
        var aim = pathPos(Math.min(PATH_LEN, target.d + ENEMIES[target.type].spd * (1 - target.slowAmt) * flight));
        G.shots.push({ kind: "shell", x1: cx, y1: cy, x2: aim.x, y2: aim.y, t: 0, max: flight, dmg: T.dmg[lv], splash: T.splash[lv], tower: t });
        S.tone(110, 0.12, { type: "sine", vol: 0.12, slide: 70 });
      }
    });
    // shells
    for (var s = G.shots.length - 1; s >= 0; s--) {
      var sh = G.shots[s];
      if (sh.kind === "bolt") { sh.t -= dt; if (sh.t <= 0) G.shots.splice(s, 1); continue; }
      sh.t += dt;
      if (sh.t >= sh.max) {
        G.shots.splice(s, 1);
        G.fx.push({ kind: "boom", x: sh.x2, y: sh.y2, r: sh.splash, t: 0.35, max: 0.35 });
        S.noise(0.25, { freq: 700, vol: 0.12 });
        G.enemies.forEach(function (en) {
          if (!en.dead && Math.hypot(en.x - sh.x2, en.y - sh.y2) <= sh.splash) { if (damage(en, sh.dmg, true)) sh.tower.kills++; }
        });
      }
    }
    // fx
    for (var f = G.fx.length - 1; f >= 0; f--) {
      var fx = G.fx[f];
      fx.t -= dt;
      if (fx.kind === "spark") { fx.x += fx.vx * dt; fx.y += fx.vy * dt; }
      if (fx.t <= 0) G.fx.splice(f, 1);
    }
    for (var k = G.texts.length - 1; k >= 0; k--) { G.texts[k].t -= dt; G.texts[k].y -= dt * 0.6; if (G.texts[k].t <= 0) G.texts.splice(k, 1); }
    if (G.banner) { G.banner.t -= dt; if (G.banner.t <= 0) G.banner = null; }
    // wave end
    if (G.waveActive && !G.queue.length && !G.enemies.length) {
      G.waveActive = false;
      var bonus = 25 + 4 * G.wave;
      G.gold += bonus;
      G.score += 100;
      S.setScore(G.score);
      if (G.wave >= 5) S.achieve("wave-5", "Holding the Line");
      if (G.wave >= 10) S.achieve("wave-10", "Deep Winter");
      if (G.wave >= MAX_WAVE) { endGame(true); return; }
      banner("Wave " + G.wave + " cleared  +" + bonus + "g", 2.2);
      S.tone(660, 0.12, { type: "triangle", vol: 0.1 }); S.tone(880, 0.18, { type: "triangle", vol: 0.1, delay: 0.1 });
    }
  }
  function endGame(victory) {
    if (G.over) return;
    G.over = true;
    G.victory = victory;
    G.placing = null; G.selected = null;
    if (victory) {
      G.score += G.lives * 50;
      S.achieve("victory", "Frostline Held");
      if (G.leaked === 0) S.achieve("flawless", "Unbroken Ice");
      [0, 4, 7, 12, 16].forEach(function (s2, i) { S.tone(392 * Math.pow(2, s2 / 12), 0.3, { type: "triangle", vol: 0.1, delay: i * 0.1 }); });
    } else {
      S.tone(220, 0.6, { type: "sawtooth", vol: 0.1, slide: 60 });
    }
    var wavesSurvived = victory ? G.wave : Math.max(0, G.wave - 1);
    refreshPanel(true);
    S.gameOver(G.score, {
      title: victory ? "Victory — the line holds" : "The frostline fell",
      stats: { victory: victory, wave: G.wave, wavesSurvived: wavesSurvived, kills: G.kills, livesLeft: G.lives, towers: G.towers.length },
      lines: [["Waves survived", wavesSurvived + " / " + MAX_WAVE], ["Enemies stopped", G.kills], ["Lives left", G.lives], ["Towers built", G.built]],
      delay: 500
    });
  }

  // ---------- layout ----------
  function layout() {
    var W = S.W, H = S.H;
    L.rot = W < H;
    panel.classList.toggle("portrait", L.rot);
    panel.classList.toggle("landscape", !L.rot);
    var dc = L.rot ? ROWS : COLS, dr = L.rot ? COLS : ROWS;
    var ax, ay, aw, ah;
    if (L.rot) {
      var ph = 150;
      ax = 4; ay = TOPH; aw = W - 8; ah = H - TOPH - ph - 6;
    } else {
      var pw = Math.max(180, Math.min(240, Math.round(W * 0.19)));
      panel.style.width = pw + "px";
      ax = 8; ay = TOPH; aw = W - pw - 16; ah = H - TOPH - 8;
    }
    if (L.rot) panel.style.width = "";
    L.ts = Math.max(12, Math.floor(Math.min(aw / dc, ah / dr)));
    L.ox = Math.round(ax + (aw - L.ts * dc) / 2);
    L.oy = Math.round(ay + (ah - L.ts * dr) / 2);
    L.mw = L.ts * dc; L.mh = L.ts * dr;
  }
  function toS(x, y) { return L.rot ? { x: L.ox + y * L.ts, y: L.oy + x * L.ts } : { x: L.ox + x * L.ts, y: L.oy + y * L.ts }; }
  function fromS(sx, sy) {
    var u = (sx - L.ox) / L.ts, v = (sy - L.oy) / L.ts;
    return L.rot ? { x: v, y: u } : { x: u, y: v };
  }
  function tileAt(sx, sy) {
    var p = fromS(sx, sy), x = Math.floor(p.x), y = Math.floor(p.y);
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return null;
    return { x: x, y: y };
  }

  // ---------- input ----------
  function clickTile(t) {
    if (!G || G.over || S.state !== "playing" || !t) return;
    var tw = towerAt(t.x, t.y);
    if (tw) { G.selected = G.selected === tw ? null : tw; G.placing = null; refreshPanel(); S.tone(880, 0.04, { vol: 0.05 }); return; }
    if (G.placing) { place(G.placing, t.x, t.y); return; }
    if (G.selected) { G.selected = null; refreshPanel(); }
  }
  var down = null;
  S.canvas.addEventListener("pointerdown", function (e) {
    S.focus();
    down = { x: e.clientX, y: e.clientY, id: e.pointerId };
    hoverTile = tileAt(e.clientX, e.clientY);
    kbCursor = false;
    e.preventDefault();
  });
  S.canvas.addEventListener("pointermove", function (e) {
    hoverTile = tileAt(e.clientX, e.clientY);
    if (e.pointerType === "mouse") kbCursor = false;
  });
  S.canvas.addEventListener("pointerup", function (e) {
    if (!down || down.id !== e.pointerId) return;
    var moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 14;
    down = null;
    if (!moved) clickTile(tileAt(e.clientX, e.clientY));
  });
  S.canvas.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") hoverTile = null; });
  window.addEventListener("keydown", function (e) {
    if (!G || S.state !== "playing") return;
    var k = e.key;
    if (k === "1" || k === "2" || k === "3") { choosePlacing(["frost", "bolt", "mortar"][+k - 1]); e.preventDefault(); return; }
    if (k === " ") { startWave(); e.preventDefault(); return; }
    if (k === "f" || k === "F") { cycleSpeed(); return; }
    if (k === "u" || k === "U") { upgradeSelected(); return; }
    if (k === "s" || k === "S") { sellSelected(); return; }
    var dx = 0, dy = 0;
    if (k === "ArrowLeft") dx = -1; else if (k === "ArrowRight") dx = 1; else if (k === "ArrowUp") dy = -1; else if (k === "ArrowDown") dy = 1;
    if (dx || dy) {
      if (L.rot) { var tmp = dx; dx = dy; dy = tmp; }
      if (!kbCursor && hoverTile) cursor = { x: hoverTile.x, y: hoverTile.y };
      kbCursor = true;
      cursor.x = Math.max(0, Math.min(COLS - 1, cursor.x + dx));
      cursor.y = Math.max(0, Math.min(ROWS - 1, cursor.y + dy));
      hoverTile = { x: cursor.x, y: cursor.y };
      e.preventDefault();
      return;
    }
    if (k === "Enter") { kbCursor = true; clickTile(hoverTile || cursor); e.preventDefault(); }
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
  function glowSprite(rgb) {
    var c = mk(64, 64), x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.18, "rgba(" + rgb + ",0.8)"); g.addColorStop(1, "rgba(" + rgb + ",0)");
    x.fillStyle = g; x.fillRect(0, 0, 64, 64); return c;
  }
  // created on first use: the shell renders a frame before this file has finished running
  var GLOWS = null;
  function glowOf(k) {
    if (!GLOWS) GLOWS = { ice: glowSprite("127,227,240"), fire: glowSprite("255,150,60"), bolt: glowSprite("190,230,255") };
    return GLOWS[k];
  }
  function glow(ctx, spr, x, y, r, a) {
    ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = a;
    ctx.drawImage(spr, x - r, y - r, r * 2, r * 2); ctx.restore();
  }

  /* --- the map: a moonlit snowfield with an icy road, pre-rendered per tile size --- */
  var mapC = null, mapKey = "";
  function mapCanvas() {
    var q = Q(), d = S.dpr || 1, ts = L.ts, key = ts + ":" + L.rot + ":" + d + ":" + q;
    if (mapC && mapKey === key) return mapC;
    mapKey = key;
    var pad = 8, w = L.mw + pad * 2, h = L.mh + pad * 2;
    mapC = mk(w * d, h * d);
    var x = mapC.getContext("2d"), rnd = makeRng(5150);
    x.scale(d, d); x.translate(pad, pad);
    function T(mx, my) { return L.rot ? { x: my * ts, y: mx * ts } : { x: mx * ts, y: my * ts }; }
    rr(x, -4, -4, L.mw + 8, L.mh + 8, 10);
    var base = x.createLinearGradient(0, 0, L.mw, L.mh);
    base.addColorStop(0, "#202c37"); base.addColorStop(1, "#151d26");
    x.fillStyle = base; x.fill();
    x.save(); rr(x, -4, -4, L.mw + 8, L.mh + 8, 10); x.clip();
    if (q > 0) {
      // wind-shaped drifts: big soft light and shadow patches
      for (var i = 0; i < 26; i++) {
        var px = rnd() * L.mw, py = rnd() * L.mh, pr = ts * (1 + rnd() * 2.5), light = rnd() < 0.6;
        var g = x.createRadialGradient(px, py, 0, px, py, pr);
        g.addColorStop(0, light ? "rgba(200,225,240,0.07)" : "rgba(0,0,0,0.12)"); g.addColorStop(1, "rgba(0,0,0,0)");
        x.fillStyle = g; x.fillRect(px - pr, py - pr, pr * 2, pr * 2);
      }
      for (var s = 0; s < (q > 1 ? 2200 : 900); s++) {
        x.fillStyle = "rgba(220,240,255," + (rnd() * 0.12) + ")";
        x.fillRect(rnd() * L.mw, rnd() * L.mh, 1, 1);
      }
    }
    // faint build grid, so tiles stay readable
    for (var gy = 0; gy < ROWS; gy++) for (var gx = 0; gx < COLS; gx++) {
      if (PATH_CELLS[gx + "," + gy]) continue;
      var tp = T(gx, gy);
      x.fillStyle = (gx + gy) % 2 ? "rgba(255,255,255,0.018)" : "rgba(0,0,0,0.05)";
      x.fillRect(tp.x, tp.y, ts, ts);
      x.strokeStyle = "rgba(160,200,220,0.05)"; x.lineWidth = 1; x.strokeRect(tp.x + 0.5, tp.y + 0.5, ts - 1, ts - 1);
    }
    // the road: snow banks, packed ice, a glassy centre, footprints
    function pathStroke(width, style) {
      x.beginPath();
      WAYPOINTS.forEach(function (wp, k) { var p = T(wp.x, wp.y); if (k) x.lineTo(p.x, p.y); else x.moveTo(p.x, p.y); });
      x.lineJoin = "round"; x.lineCap = "butt"; x.lineWidth = width; x.strokeStyle = style; x.stroke();
    }
    if (q > 0) { x.save(); x.shadowColor = "rgba(0,0,0,0.5)"; x.shadowBlur = ts * 0.3; pathStroke(ts * 1.02, "#3a4a58"); x.restore(); }
    pathStroke(ts * 1.02, "#3a4a58");
    pathStroke(ts * 0.9, "#4b5e6d");
    pathStroke(ts * 0.76, "#26323d");
    if (q > 0) {
      pathStroke(ts * 0.5, "rgba(120,180,205,0.10)");
      pathStroke(ts * 0.18, "rgba(200,240,255,0.06)");
      // footprints and sledge marks along every segment
      SEGS.forEach(function (sg) {
        var dx = (sg.b.x - sg.a.x) / sg.len, dy = (sg.b.y - sg.a.y) / sg.len;
        for (var u = 0.2, n = 0; u < sg.len; u += 0.3, n++) {
          var side = n % 2 ? 0.12 : -0.12, mx = sg.a.x + dx * u - dy * side, my = sg.a.y + dy * u + dx * side;
          var fp = T(mx, my), ang = L.rot ? Math.atan2(dx, dy) : Math.atan2(dy, dx);
          x.save(); x.translate(fp.x, fp.y); x.rotate(ang);
          x.fillStyle = "rgba(5,10,15,0.28)"; x.beginPath(); x.ellipse(0, 0, ts * 0.07, ts * 0.035, 0, 0, 7); x.fill();
          x.restore();
        }
      });
      // frozen puddles
      for (var pz = 0; pz < 6; pz++) {
        var sgp = SEGS[(pz * 3) % SEGS.length], up = rnd() * sgp.len, px2 = sgp.a.x + (sgp.b.x - sgp.a.x) / sgp.len * up, py2 = sgp.a.y + (sgp.b.y - sgp.a.y) / sgp.len * up;
        var pp = T(px2, py2), pg = x.createRadialGradient(pp.x - ts * 0.05, pp.y - ts * 0.05, 0, pp.x, pp.y, ts * 0.22);
        pg.addColorStop(0, "rgba(200,240,255,0.22)"); pg.addColorStop(1, "rgba(120,190,215,0.04)");
        x.fillStyle = pg; x.beginPath(); x.ellipse(pp.x, pp.y, ts * 0.22, ts * 0.13, rnd() * 3, 0, 7); x.fill();
      }
    }
    // cave mouth where they come from
    var en = T(0.2, 1.5), cg = x.createRadialGradient(en.x, en.y, 0, en.x, en.y, ts * 0.8);
    cg.addColorStop(0, "rgba(0,0,0,0.85)"); cg.addColorStop(0.6, "rgba(10,14,20,0.5)"); cg.addColorStop(1, "rgba(10,14,20,0)");
    x.fillStyle = cg; x.beginPath(); x.arc(en.x, en.y, ts * 0.8, 0, 7); x.fill();
    x.restore();
    var eg = x.createLinearGradient(0, 0, 0, L.mh);
    eg.addColorStop(0, "rgba(190,240,250,0.3)"); eg.addColorStop(1, "rgba(190,240,250,0.05)");
    x.strokeStyle = eg; x.lineWidth = 1.5; rr(x, -3.25, -3.25, L.mw + 6.5, L.mh + 6.5, 10); x.stroke();
    mapC.pad = pad;
    return mapC;
  }

  /* --- scenery sprites (pine, boulder, drift) --- */
  var decorC = {}, decorKey = "";
  function decorSprite(k, size) {
    var d = S.dpr || 1, key = L.ts + ":" + d + ":" + Q();
    if (key !== decorKey) { decorC = {}; decorKey = key; }
    var id = k + ":" + Math.round(size * 20);
    if (decorC[id]) return decorC[id];
    var R = size * L.ts * 1.7, half = Math.ceil(R * 2.2), c = mk(half * 2 * d, half * 2 * d), x = c.getContext("2d"), rnd = makeRng(k * 97 + Math.round(size * 1000));
    x.scale(d, d); x.translate(half, half);
    if (k === 1) {
      // pine seen from above at an angle: shadow, stacked boughs dusted with snow
      x.fillStyle = "rgba(0,0,0,0.35)"; x.beginPath(); x.ellipse(R * 0.5, R * 0.75, R * 1.0, R * 0.38, 0.2, 0, 7); x.fill();
      x.fillStyle = "#3b2a1d"; x.fillRect(-R * 0.08, R * 0.3, R * 0.16, R * 0.45);
      for (var t = 0; t < 4; t++) {
        var ty = R * (0.4 - t * 0.42), tw = R * (0.95 - t * 0.2), th = R * 0.75;
        var tg = x.createLinearGradient(-tw, 0, tw, 0);
        tg.addColorStop(0, "#2f5a44"); tg.addColorStop(0.5, "#1d3d2e"); tg.addColorStop(1, "#0f2219");
        x.fillStyle = tg;
        x.beginPath(); x.moveTo(0, ty - th); x.lineTo(tw, ty); x.quadraticCurveTo(0, ty + R * 0.12, -tw, ty); x.closePath(); x.fill();
        x.fillStyle = "rgba(230,242,250,0.85)";
        x.beginPath(); x.moveTo(0, ty - th); x.lineTo(-tw * 0.75, ty - R * 0.08); x.quadraticCurveTo(-tw * 0.2, ty - R * 0.18, tw * 0.15, ty - R * 0.12); x.closePath(); x.fill();
      }
    } else if (k === 2) {
      x.fillStyle = "rgba(0,0,0,0.35)"; x.beginPath(); x.ellipse(R * 0.25, R * 0.3, R * 0.75, R * 0.4, 0, 0, 7); x.fill();
      var rg = x.createRadialGradient(-R * 0.25, -R * 0.25, 0, 0, 0, R * 0.7);
      rg.addColorStop(0, "#6f7a84"); rg.addColorStop(1, "#262c33");
      x.fillStyle = rg; x.beginPath();
      for (var v = 0; v < 9; v++) { var a = v / 9 * 6.283, rad = R * (0.5 + rnd() * 0.18); x.lineTo(Math.cos(a) * rad, Math.sin(a) * rad * 0.85); }
      x.closePath(); x.fill();
      x.fillStyle = "rgba(235,245,252,0.9)"; x.beginPath(); x.ellipse(-R * 0.1, -R * 0.22, R * 0.36, R * 0.16, -0.3, 0, 7); x.fill();
    } else {
      var dg = x.createRadialGradient(-R * 0.3, -R * 0.2, 0, 0, 0, R * 1.3);
      dg.addColorStop(0, "rgba(235,245,252,0.55)"); dg.addColorStop(0.6, "rgba(170,195,215,0.25)"); dg.addColorStop(1, "rgba(170,195,215,0)");
      x.fillStyle = dg; x.beginPath(); x.ellipse(0, 0, R * 1.3, R * 0.6, 0, 0, 7); x.fill();
      x.fillStyle = "rgba(0,0,0,0.18)"; x.beginPath(); x.ellipse(R * 0.25, R * 0.25, R * 1.0, R * 0.25, 0, 0, 7); x.fill();
    }
    decorC[id] = { c: c, half: half };
    return decorC[id];
  }

  function towerBase(ctx, s, q, flash) {
    if (q > 0) {
      ctx.fillStyle = "rgba(0,0,0,0.4)"; rr(ctx, -s * 0.4 + s * 0.06, -s * 0.4 + s * 0.08, s * 0.84, s * 0.84, s * 0.16); ctx.fill();
      var bg = ctx.createLinearGradient(-s * 0.42, -s * 0.42, s * 0.42, s * 0.42);
      bg.addColorStop(0, "#56606c"); bg.addColorStop(0.5, "#2e353e"); bg.addColorStop(1, "#1a1f25");
      ctx.fillStyle = bg;
    } else ctx.fillStyle = "#1b2027";
    rr(ctx, -s * 0.42, -s * 0.42, s * 0.84, s * 0.84, s * 0.16); ctx.fill();
    if (q > 0) {
      // stone courses and a snow-dusted rim
      ctx.strokeStyle = "rgba(0,0,0,0.35)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-s * 0.42, 0); ctx.lineTo(s * 0.42, 0); ctx.moveTo(-s * 0.1, -s * 0.42); ctx.lineTo(-s * 0.1, 0); ctx.moveTo(s * 0.15, 0); ctx.lineTo(s * 0.15, s * 0.42); ctx.stroke();
      ctx.fillStyle = "rgba(235,245,252,0.55)"; rr(ctx, -s * 0.4, -s * 0.42, s * 0.8, s * 0.08, s * 0.04); ctx.fill();
    }
    ctx.strokeStyle = flash ? "#ffffff" : q > 0 ? "rgba(200,225,240,0.35)" : "#2f3742"; ctx.lineWidth = Math.max(1, s * 0.04);
    rr(ctx, -s * 0.42, -s * 0.42, s * 0.84, s * 0.84, s * 0.16); ctx.stroke();
  }
  function drawTower(ctx, t, cx, cy, s) {
    // s = tile size in px; cx,cy = center
    var lv = t.level, q = Q();
    ctx.save();
    ctx.translate(cx, cy);
    towerBase(ctx, s, q, t.flash > 0);
    if (t.type === "frost") {
      var R = s * (0.22 + lv * 0.03);
      if (q > 0) glow(ctx, glowOf("ice"), 0, 0, R * 2.4, 0.35 + 0.15 * Math.sin(S.time * 3 + cx));
      ctx.rotate(S.time * 0.4);
      for (var i = 0; i < 6; i++) {
        var a0 = i * Math.PI / 3, a1 = (i + 1) * Math.PI / 3;
        ctx.fillStyle = q > 0 ? (i % 2 ? "#9feef7" : "#5ccfe0") : "#7fe3f0";
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a0) * R, Math.sin(a0) * R); ctx.lineTo(Math.cos(a1) * R, Math.sin(a1) * R); ctx.closePath(); ctx.fill();
      }
      if (q > 0) {
        ctx.strokeStyle = "rgba(240,253,255,0.8)"; ctx.lineWidth = 1;
        ctx.beginPath(); for (var e = 0; e < 6; e++) { var ae = e * Math.PI / 3; ctx.lineTo(Math.cos(ae) * R, Math.sin(ae) * R); } ctx.closePath(); ctx.stroke();
      }
      var core = ctx.createRadialGradient(-R * 0.1, -R * 0.1, 0, 0, 0, R * 0.45);
      core.addColorStop(0, "#e9fcff"); core.addColorStop(1, "#0b2a30");
      ctx.fillStyle = q > 0 ? core : "#0b2a30";
      ctx.beginPath(); ctx.arc(0, 0, R * 0.42, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#dffaff";
      ctx.beginPath(); ctx.arc(-R * 0.3, -R * 0.35, R * 0.16, 0, Math.PI * 2); ctx.fill();
    } else if (t.type === "bolt") {
      ctx.rotate(t.angle);
      var tg = ctx.createRadialGradient(-s * 0.08, -s * 0.08, 0, 0, 0, s * 0.26);
      tg.addColorStop(0, "#8a98a8"); tg.addColorStop(1, "#1f2832");
      ctx.fillStyle = q > 0 ? tg : "#2a3542";
      ctx.beginPath(); ctx.arc(0, 0, s * 0.24, 0, Math.PI * 2); ctx.fill();
      if (q > 0) { ctx.strokeStyle = "rgba(0,0,0,0.5)"; ctx.lineWidth = 1; ctx.stroke(); }
      var pg = ctx.createLinearGradient(-s * 0.12, -s * 0.13, s * 0.3, s * 0.1);
      pg.addColorStop(0, "#ffffff"); pg.addColorStop(1, "#7fc8e8");
      ctx.fillStyle = q > 0 ? pg : "#cfefff";
      ctx.beginPath();
      ctx.moveTo(s * (0.3 + lv * 0.03), 0); ctx.lineTo(-s * 0.12, -s * 0.13); ctx.lineTo(-s * 0.05, 0); ctx.lineTo(-s * 0.12, s * 0.13);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#7fe3f0";
      ctx.beginPath(); ctx.arc(0, 0, s * 0.08, 0, Math.PI * 2); ctx.fill();
      if (q > 0) glow(ctx, glowOf("bolt"), s * (0.3 + lv * 0.03), 0, s * 0.18, 0.45 + 0.35 * Math.random());
    } else {
      var mg = ctx.createRadialGradient(-s * 0.08, -s * 0.08, 0, 0, 0, s * 0.3);
      mg.addColorStop(0, "#6a4a30"); mg.addColorStop(1, "#24170d");
      ctx.fillStyle = q > 0 ? mg : "#3a2a1c";
      ctx.beginPath(); ctx.arc(0, 0, s * 0.28, 0, Math.PI * 2); ctx.fill();
      ctx.rotate(t.angle);
      var bw = s * (0.36 + lv * 0.02), bh = s * (0.2 + lv * 0.024);
      var brg = ctx.createLinearGradient(0, -bh / 2, 0, bh / 2);
      brg.addColorStop(0, "#ffd29a"); brg.addColorStop(0.45, "#d98a3c"); brg.addColorStop(1, "#7a4a1c");
      ctx.fillStyle = q > 0 ? brg : "#ffb86b";
      rr(ctx, -s * 0.06, -bh / 2, bw, bh, s * 0.05); ctx.fill();
      ctx.fillStyle = "#1a120b"; ctx.beginPath(); ctx.ellipse(-s * 0.06 + bw, 0, s * 0.03, bh * 0.36, 0, 0, 7); ctx.fill();
      ctx.fillStyle = q > 0 ? "#b07440" : "#c9864a";
      ctx.beginPath(); ctx.arc(0, 0, s * 0.15, 0, Math.PI * 2); ctx.fill();
      if (q > 0) { ctx.fillStyle = "rgba(255,240,220,0.4)"; ctx.beginPath(); ctx.arc(-s * 0.04, -s * 0.05, s * 0.05, 0, 7); ctx.fill(); }
    }
    ctx.restore();
    // level pips
    for (var p = 0; p < lv; p++) {
      ctx.fillStyle = "#ffb86b";
      ctx.beginPath(); ctx.arc(cx - s * 0.3 + p * s * 0.13, cy + s * 0.31, Math.max(1.4, s * 0.045), 0, Math.PI * 2); ctx.fill();
    }
  }
  function shadeHex(hex, k) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, t = k < 0 ? 0 : 255, a = Math.abs(k);
    return "rgb(" + Math.round(r + (t - r) * a) + "," + Math.round(g + (t - g) * a) + "," + Math.round(b + (t - b) * a) + ")";
  }
  function drawEnemy(ctx, e, ts) {
    var E = ENEMIES[e.type], p = toS(e.x, e.y), r = E.r * ts, q = Q();
    var bob = Math.sin(S.time * 8 + e.wob) * r * 0.08;
    ctx.save();
    ctx.translate(p.x, p.y + bob);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath(); ctx.ellipse(r * 0.15, r * 0.85 - bob, r * 0.95, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    var col = e.hitT > 0 ? "#ffffff" : E.color;
    if (q > 0 && e.hitT <= 0) {
      var bg = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.05, 0, 0, r * 1.15);
      bg.addColorStop(0, shadeHex(E.color, 0.35)); bg.addColorStop(0.55, E.color); bg.addColorStop(1, shadeHex(E.color, -0.55));
      ctx.fillStyle = bg;
    } else ctx.fillStyle = col;
    ctx.strokeStyle = "rgba(0,0,0,0.55)"; ctx.lineWidth = 1;
    if (e.type === "skitter") {
      var seg = pathDir(e.d);
      ctx.rotate(Math.atan2(seg.y, seg.x));
      ctx.beginPath(); ctx.moveTo(r * 1.2, 0); ctx.lineTo(-r * 0.9, -r * 0.85); ctx.lineTo(-r * 0.5, 0); ctx.lineTo(-r * 0.9, r * 0.85); ctx.closePath(); ctx.fill();
      if (q > 0) ctx.stroke();
      // legs flicking
      if (q > 0) {
        ctx.strokeStyle = shadeHex(E.color, -0.5); ctx.lineWidth = Math.max(1, r * 0.12);
        for (var lg = -1; lg <= 1; lg += 2) { var ph = Math.sin(S.time * 24 + lg) * r * 0.2; ctx.beginPath(); ctx.moveTo(0, lg * r * 0.3); ctx.lineTo(-r * 0.3 + ph, lg * r * 1.0); ctx.stroke(); }
      }
    } else if (e.type === "plated") {
      ctx.beginPath();
      for (var i = 0; i < 6; i++) { var a = i * Math.PI / 3; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      ctx.closePath(); ctx.fill();
      if (q > 0) {
        ctx.stroke();
        ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 1;
        for (var pl = 0; pl < 6; pl++) { var ap = pl * Math.PI / 3; ctx.beginPath(); ctx.moveTo(Math.cos(ap) * r * 0.45, Math.sin(ap) * r * 0.45); ctx.lineTo(Math.cos(ap) * r, Math.sin(ap) * r); ctx.stroke(); }
      }
      ctx.fillStyle = e.hitT > 0 ? "#fff" : "#ff9b5a";
      ctx.beginPath(); ctx.arc(0, 0, r * 0.38, 0, Math.PI * 2); ctx.fill();
      if (q > 0) glow(ctx, glowOf("fire"), 0, 0, r * 0.7, 0.35);
    } else if (e.type === "brute") {
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      if (q > 0) ctx.stroke();
      for (var j = 0; j < 5; j++) {
        var b = -Math.PI / 2 + (j - 2) * 0.42;
        if (q > 0) {
          var hg = ctx.createLinearGradient(Math.cos(b) * r * 0.9, Math.sin(b) * r * 0.9, Math.cos(b) * r * 1.35, Math.sin(b) * r * 1.35);
          hg.addColorStop(0, "#5a1f1f"); hg.addColorStop(1, "#e8d2c0");
          ctx.fillStyle = hg;
        } else ctx.fillStyle = "#7a2b2b";
        ctx.beginPath(); ctx.moveTo(Math.cos(b - 0.15) * r * 0.9, Math.sin(b - 0.15) * r * 0.9);
        ctx.lineTo(Math.cos(b) * r * 1.35, Math.sin(b) * r * 1.35); ctx.lineTo(Math.cos(b + 0.15) * r * 0.9, Math.sin(b + 0.15) * r * 0.9); ctx.fill();
      }
      ctx.fillStyle = "#1a0d0d";
      ctx.beginPath(); ctx.arc(-r * 0.3, -r * 0.05, r * 0.14, 0, 7); ctx.arc(r * 0.3, -r * 0.05, r * 0.14, 0, 7); ctx.fill();
      if (q > 0) { glow(ctx, glowOf("fire"), -r * 0.3, -r * 0.05, r * 0.25, 0.7); glow(ctx, glowOf("fire"), r * 0.3, -r * 0.05, r * 0.25, 0.7); }
    } else {
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      if (q > 0) ctx.stroke();
      ctx.fillStyle = "#2a1610";
      ctx.beginPath(); ctx.arc(-r * 0.32, -r * 0.12, r * 0.15, 0, 7); ctx.arc(r * 0.32, -r * 0.12, r * 0.15, 0, 7); ctx.fill();
      if (q > 0) { ctx.fillStyle = "rgba(255,220,180,0.8)"; ctx.beginPath(); ctx.arc(-r * 0.36, -r * 0.16, r * 0.05, 0, 7); ctx.arc(r * 0.28, -r * 0.16, r * 0.05, 0, 7); ctx.fill(); }
    }
    ctx.restore();
    if (e.slowAmt > 0) {
      if (q > 0) {
        // rime creeping over slowed enemies
        ctx.fillStyle = "rgba(200,245,255,0.22)"; ctx.beginPath(); ctx.arc(p.x, p.y + bob, r * 1.1, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = "rgba(127,227,240,0.85)"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(p.x, p.y + bob, r * 1.25, 0, Math.PI * 2); ctx.stroke();
    }
    if (e.hp < e.maxHp) {
      var w = Math.max(16, r * 2.2), h = 3;
      ctx.fillStyle = "rgba(0,0,0,0.6)"; ctx.fillRect(p.x - w / 2, p.y - r * 1.5 - 4, w, h);
      ctx.fillStyle = e.hp / e.maxHp > 0.4 ? "#8fd694" : "#ffb86b";
      ctx.fillRect(p.x - w / 2, p.y - r * 1.5 - 4, w * Math.max(0, e.hp / e.maxHp), h);
    }
  }
  function pathDir(d) {
    for (var i = 0; i < SEGS.length; i++) {
      var s = SEGS[i];
      if (d <= s.start + s.len || i === SEGS.length - 1) {
        var dx = (s.b.x - s.a.x) / s.len, dy = (s.b.y - s.a.y) / s.len;
        return L.rot ? { x: dy, y: dx } : { x: dx, y: dy };
      }
    }
    return { x: 1, y: 0 };
  }

  var flakes = [];
  for (var fi = 0; fi < 60; fi++) flakes.push({ x: Math.random(), y: Math.random(), s: 0.02 + Math.random() * 0.04, r: 0.6 + Math.random() * 1.4, p: Math.random() * 6.28 });

  function render(ctx, W, H) {
    var q = Q();
    var bgr = ctx.createLinearGradient(0, 0, 0, H);
    bgr.addColorStop(0, "#080c12"); bgr.addColorStop(1, "#0b0f14");
    ctx.fillStyle = bgr;
    ctx.fillRect(0, 0, W, H);
    var ts = L.ts;
    var mc = mapCanvas();
    ctx.drawImage(mc, L.ox - mc.pad, L.oy - mc.pad, L.mw + mc.pad * 2, L.mh + mc.pad * 2);
    // scenery
    decor.forEach(function (d) {
      if (G && towerAt(Math.floor(d.x), Math.floor(d.y))) return;
      var p2 = toS(d.x, d.y), sp = decorSprite(d.k, d.s);
      ctx.drawImage(sp.c, p2.x - sp.half, p2.y - sp.half, sp.half * 2, sp.half * 2);
    });
    // exit gate: a glowing ice crystal
    var ex = toS(15.5, 4.5);
    if (q > 0) glow(ctx, glowOf("ice"), ex.x, ex.y, ts * 0.9, 0.45 + 0.15 * Math.sin(S.time * 2.4));
    var xg = ctx.createLinearGradient(ex.x - ts * 0.26, ex.y - ts * 0.38, ex.x + ts * 0.26, ex.y + ts * 0.38);
    xg.addColorStop(0, "#e9fcff"); xg.addColorStop(1, "#3aa6bc");
    ctx.fillStyle = xg;
    ctx.beginPath();
    ctx.moveTo(ex.x, ex.y - ts * 0.38); ctx.lineTo(ex.x + ts * 0.26, ex.y); ctx.lineTo(ex.x, ex.y + ts * 0.38); ctx.lineTo(ex.x - ts * 0.26, ex.y); ctx.closePath(); ctx.fill();
    var en = toS(0.2, 1.5);
    if (q > 0) glow(ctx, glowOf("fire"), en.x, en.y, ts * 0.35, 0.5 + 0.2 * Math.sin(S.time * 5));
    ctx.fillStyle = "#ffb86b";
    ctx.beginPath(); ctx.arc(en.x, en.y, ts * 0.1, 0, 7); ctx.fill();

    if (!G) { drawSnow(ctx, W, H, q); return; }

    // hover / placement ghost
    var ht = hoverTile;
    if (ht && !G.over && S.state === "playing") {
      var hp = toS(ht.x, ht.y);
      var ok = G.placing ? buildable(ht.x, ht.y) && G.gold >= TOWERS[G.placing].cost : !!towerAt(ht.x, ht.y);
      ctx.strokeStyle = G.placing ? (ok ? "rgba(127,227,240,0.9)" : "rgba(255,120,120,0.9)") : "rgba(232,236,241,0.35)";
      ctx.lineWidth = 2;
      rr(ctx, hp.x + 2, hp.y + 2, ts - 4, ts - 4, 6); ctx.stroke();
      if (G.placing && buildable(ht.x, ht.y)) {
        var c = toS(ht.x + 0.5, ht.y + 0.5);
        rangeCircle(ctx, c.x, c.y, TOWERS[G.placing].range[0] * ts, ok);
        ctx.globalAlpha = 0.55;
        drawTower(ctx, { type: G.placing, level: 1, angle: -Math.PI / 2, flash: 0 }, c.x, c.y, ts);
        ctx.globalAlpha = 1;
      }
    }
    if (G.selected) {
      var sc = toS(G.selected.x + 0.5, G.selected.y + 0.5);
      rangeCircle(ctx, sc.x, sc.y, TOWERS[G.selected.type].range[G.selected.level - 1] * ts, true);
    }
    // towers
    G.towers.forEach(function (t) { var c2 = toS(t.x + 0.5, t.y + 0.5); drawTower(ctx, t, c2.x, c2.y, ts); });
    if (G.selected) {
      var s2 = toS(G.selected.x, G.selected.y);
      ctx.strokeStyle = "#ffb86b"; ctx.lineWidth = 2; rr(ctx, s2.x + 1, s2.y + 1, ts - 2, ts - 2, 7); ctx.stroke();
    }
    // enemies (furthest last so they're on top)
    G.enemies.slice().sort(function (a, b) { return a.d - b.d; }).forEach(function (e) { drawEnemy(ctx, e, ts); });
    // shots
    G.shots.forEach(function (sh) {
      if (sh.kind === "bolt") {
        var a = toS(sh.x1, sh.y1), b = toS(sh.x2, sh.y2), al = Math.min(1, sh.t / 0.1);
        var r2 = makeRng(Math.floor(sh.seed * 1000)), pts = [[a.x, a.y]];
        for (var i = 1; i < 6; i++) { var f = i / 6; pts.push([a.x + (b.x - a.x) * f + (r2() - 0.5) * ts * 0.3, a.y + (b.y - a.y) * f + (r2() - 0.5) * ts * 0.3]); }
        pts.push([b.x, b.y]);
        var bolt = function (w, style) { ctx.strokeStyle = style; ctx.lineWidth = w; ctx.beginPath(); pts.forEach(function (pt, k) { if (k) ctx.lineTo(pt[0], pt[1]); else ctx.moveTo(pt[0], pt[1]); }); ctx.stroke(); };
        ctx.lineJoin = "round"; ctx.lineCap = "round";
        if (q > 0) {
          ctx.save(); ctx.globalCompositeOperation = "lighter";
          bolt(7, "rgba(120,200,255," + (0.18 * al) + ")"); bolt(3.5, "rgba(170,225,255," + (0.4 * al) + ")");
          ctx.restore();
          glow(ctx, glowOf("bolt"), b.x, b.y, ts * 0.4, 0.8 * al);
        }
        bolt(q > 0 ? 1.6 : 2, "rgba(240,252,255," + al + ")");
      } else {
        var f2 = sh.t / sh.max;
        var x2 = sh.x1 + (sh.x2 - sh.x1) * f2, y2 = sh.y1 + (sh.y2 - sh.y1) * f2;
        var g = toS(x2, y2);
        var lift = Math.sin(f2 * Math.PI) * ts * 1.1;
        ctx.fillStyle = "rgba(0,0,0,0.3)"; ctx.beginPath(); ctx.ellipse(g.x, g.y, ts * 0.12, ts * 0.06, 0, 0, 7); ctx.fill();
        if (q > 0) {
          glow(ctx, glowOf("fire"), g.x, g.y - lift, ts * 0.3, 0.6);
          var shg = ctx.createRadialGradient(g.x - ts * 0.03, g.y - lift - ts * 0.03, 0, g.x, g.y - lift, ts * 0.1);
          shg.addColorStop(0, "#fff0d0"); shg.addColorStop(1, "#c8601c");
          ctx.fillStyle = shg;
        } else ctx.fillStyle = "#ffb86b";
        ctx.beginPath(); ctx.arc(g.x, g.y - lift, ts * 0.1, 0, 7); ctx.fill();
      }
    });
    // fx
    G.fx.forEach(function (fx) {
      if (fx.kind === "ring") {
        var c3 = toS(fx.x, fx.y), k = 1 - fx.t / fx.max, rr3 = fx.r * ts * (0.3 + 0.7 * k);
        if (q > 0) {
          var rg = ctx.createRadialGradient(c3.x, c3.y, rr3 * 0.6, c3.x, c3.y, rr3);
          rg.addColorStop(0, "rgba(127,227,240,0)"); rg.addColorStop(1, "rgba(180,240,255," + (0.22 * (1 - k)) + ")");
          ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(c3.x, c3.y, rr3, 0, 7); ctx.fill();
        }
        ctx.strokeStyle = "rgba(127,227,240," + (0.5 * (1 - k)) + ")"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(c3.x, c3.y, rr3, 0, 7); ctx.stroke();
      } else if (fx.kind === "boom") {
        var c4 = toS(fx.x, fx.y), k2 = 1 - fx.t / fx.max, br = fx.r * ts * (0.4 + 0.6 * k2);
        if (q > 0) {
          glow(ctx, glowOf("fire"), c4.x, c4.y, br * 1.3, 0.9 * (1 - k2));
          ctx.fillStyle = "rgba(60,50,45," + (0.3 * k2 * (1 - k2) * 4) + ")";
          ctx.beginPath(); ctx.arc(c4.x, c4.y - k2 * ts * 0.3, br * 0.7, 0, 7); ctx.fill();
        } else {
          ctx.fillStyle = "rgba(255,184,107," + (0.35 * (1 - k2)) + ")";
          ctx.beginPath(); ctx.arc(c4.x, c4.y, br, 0, 7); ctx.fill();
        }
        ctx.strokeStyle = "rgba(255,210,150," + (0.8 * (1 - k2)) + ")"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(c4.x, c4.y, br, 0, 7); ctx.stroke();
      } else if (fx.kind === "spark") {
        var c5 = toS(fx.x, fx.y), sa = Math.max(0, fx.t / 0.45);
        if (q > 0) glow(ctx, glowOf("bolt"), c5.x, c5.y, 6, sa);
        ctx.fillStyle = fx.color; ctx.globalAlpha = sa;
        ctx.fillRect(c5.x - 2, c5.y - 2, 4, 4); ctx.globalAlpha = 1;
      } else if (fx.kind === "leak") {
        ctx.fillStyle = "rgba(255,90,90," + (fx.t * 0.25) + ")"; ctx.fillRect(0, 0, W, H);
      }
    });
    ctx.font = "700 " + Math.max(11, Math.round(ts * 0.3)) + "px system-ui, sans-serif";
    ctx.textAlign = "center";
    G.texts.forEach(function (t) { var c6 = toS(t.x, t.y); ctx.fillStyle = "rgba(255,210,122," + Math.min(1, t.t * 2) + ")"; ctx.fillText(t.text, c6.x, c6.y - ts * 0.4); });

    drawSnow(ctx, W, H, q);
    drawHud(ctx, W);
  }
  function drawSnow(ctx, W, H, q) {
    if (q === 0 || !flakes || !flakes.length) return;
    var n = Math.min(flakes.length, q > 1 ? 60 : 25);
    ctx.fillStyle = "rgba(230,242,250,0.6)";
    for (var i = 0; i < n; i++) {
      var f = flakes[i], y = ((f.y + S.time * f.s) % 1) * (H + 10) - 5, x = f.x * W + Math.sin(S.time * 0.8 + f.p) * 12;
      ctx.globalAlpha = 0.3 + f.r * 0.25;
      ctx.beginPath(); ctx.arc(x, y, f.r, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function rangeCircle(ctx, x, y, r, ok) {
    ctx.fillStyle = ok ? "rgba(127,227,240,0.07)" : "rgba(255,120,120,0.07)";
    ctx.strokeStyle = ok ? "rgba(127,227,240,0.45)" : "rgba(255,120,120,0.45)";
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
  }
  function drawHud(ctx, W) {
    ctx.fillStyle = "#14171c"; ctx.fillRect(0, 0, W, TOPH - 8);
    ctx.fillStyle = "#262c35"; ctx.fillRect(0, TOPH - 9, W, 1);
    var cy = (TOPH - 8) / 2 + 1, x = 14, small = W < 480;
    ctx.textBaseline = "middle"; ctx.textAlign = "left";
    ctx.font = "700 " + (small ? 15 : 17) + "px system-ui, sans-serif";
    // lives: ice crystal
    ctx.fillStyle = "#7fe3f0";
    ctx.beginPath(); ctx.moveTo(x + 7, cy - 9); ctx.lineTo(x + 14, cy); ctx.lineTo(x + 7, cy + 9); ctx.lineTo(x, cy); ctx.fill();
    ctx.fillStyle = "#e8ecf1"; ctx.fillText(String(G.lives), x + 19, cy);
    x += small ? 50 : 62;
    // gold
    ctx.fillStyle = "#ffb86b"; ctx.beginPath(); ctx.arc(x + 7, cy, 7, 0, 7); ctx.fill();
    ctx.fillStyle = "#14171c"; ctx.fillRect(x + 5.5, cy - 3.5, 3, 7);
    ctx.fillStyle = "#e8ecf1"; ctx.fillText(String(G.gold), x + 19, cy);
    x += small ? 62 : 80;
    ctx.fillStyle = "#8a93a0"; ctx.font = "600 " + (small ? 12 : 13) + "px system-ui, sans-serif";
    ctx.fillText("WAVE", x, cy);
    ctx.fillStyle = "#e8ecf1"; ctx.font = "700 " + (small ? 15 : 17) + "px system-ui, sans-serif";
    ctx.fillText(G.wave + "/" + MAX_WAVE, x + (small ? 38 : 42), cy);
    x += small ? 92 : 112;
    ctx.fillStyle = "#8a93a0"; ctx.font = "600 " + (small ? 12 : 13) + "px system-ui, sans-serif";
    ctx.fillText(small ? "PTS" : "SCORE", x, cy);
    ctx.fillStyle = "#7fe3f0"; ctx.font = "700 " + (small ? 15 : 17) + "px system-ui, sans-serif";
    ctx.fillText(String(G.score), x + (small ? 30 : 50), cy);
    if (G.banner) {
      var b = G.banner, a = Math.min(1, b.t * 2, (b.max - b.t) * 4 + 0.2);
      ctx.globalAlpha = Math.max(0, a);
      ctx.font = "700 " + (small ? 14 : 16) + "px system-ui, sans-serif";
      var tw = ctx.measureText(b.text).width + 28;
      var bx = L.ox + L.mw / 2, by = L.oy + 26;
      ctx.fillStyle = "rgba(20,23,28,0.92)"; rr(ctx, bx - tw / 2, by - 16, tw, 32, 10); ctx.fill();
      ctx.strokeStyle = b.warm ? "#ffb86b" : "#7fe3f0"; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = "#e8ecf1"; ctx.textAlign = "center"; ctx.fillText(b.text, bx, by + 1);
      ctx.globalAlpha = 1;
    }
  }

  // ---------- menu ----------
  function showMenu() {
    S.state = "menu";
    panel.style.display = "none";
    S.showOverlay({
      kicker: "BlizzardVerse · Strategy",
      title: "Frostline Defense",
      body:
        "<p>Creatures are marching on the crystal gate. Build towers beside the trail and hold for <b>20 waves</b>.</p>" +
        "<ul><li><b>Frost Spire</b> slows everything nearby · <b>Bolt Prism</b> zaps one target fast · <b>Ember Mortar</b> splashes and cracks armor.</li>" +
        "<li>Pick a tower, then click/tap an empty tile. Click a tower to <b>upgrade</b> or <b>sell</b>.</li>" +
        "<li>Watch for fast Skitters, armored Plated and the Thaw Brute every 5th wave.</li>" +
        "<li>Keys: <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> towers · <kbd>Space</kbd> next wave · <kbd>F</kbd> speed · <kbd>U</kbd>/<kbd>S</kbd> upgrade/sell</li></ul>" +
        (S.saved.best ? "<p>Best score: <b>" + S.saved.best + "</b></p>" : ""),
      buttons: [{ label: "Defend the line", primary: true, id: "td-play", onClick: newGame }]
    });
  }

  // ---------- test hooks ----------
  window.__BV_TEST__ = {
    get state() {
      return G ? {
        mode: S.state, gold: G.gold, lives: G.lives, wave: G.wave, waveActive: G.waveActive,
        enemies: G.enemies.length, queued: G.queue.length, score: G.score, kills: G.kills, speed: G.speed,
        placing: G.placing, selected: G.selected ? { x: G.selected.x, y: G.selected.y, level: G.selected.level } : null,
        towers: G.towers.map(function (t) { return { type: t.type, x: t.x, y: t.y, level: t.level }; }),
        over: G.over, victory: G.victory, rotated: L.rot
      } : { mode: S.state };
    },
    seed: function (n) { rng = makeRng(n); },
    start: function () { newGame(); },
    tileCenter: function (x, y) { return toS(x + 0.5, y + 0.5); },
    isPath: function (x, y) { return !!PATH_CELLS[x + "," + y]; },
    giveGold: function (n) { G.gold += n; refreshPanel(); },
    setLives: function (n) { G.lives = n; },
    setWave: function (n) { G.wave = n; refreshPanel(); },
    spawn: function (type) { spawn(type || "drifter"); G.waveActive = true; },
    /** Run the real simulation forward synchronously (seconds of game time). */
    fastForward: function (secs) { var n = Math.round(secs / 0.03); for (var i = 0; i < n && !G.over; i++) sim(0.03); refreshPanel(); },
    killAll: function () { G.queue = []; G.enemies.forEach(function (e) { damage(e, 1e9, true); }); },
    forceVictory: function () { G.wave = MAX_WAVE; G.waveActive = true; G.queue = []; G.enemies.forEach(function (e) { damage(e, 1e9, true); }); sim(0.01); sim(0.01); }
  };

  S.start();
  showMenu();
})();
