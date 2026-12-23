/* Snow Tap: the sample package. Every SDK call a game needs, in the order a real game uses it. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var s = { mode: "menu", round: 0, caught: 0, missed: 0, score: 0, best: 0, continued: false, startedAt: 0, muted: false };
  var flakes = [], timer = 0, audio = null;

  function beep(f) {
    if (s.muted) return;
    try {
      audio = audio || new AudioContext();
      var o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = f; g.gain.setValueAtTime(0.08, audio.currentTime); g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.18);
      o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.2);
    } catch (e) { /* no sound before the first tap */ }
  }
  function draw() { $("score").textContent = String(s.score); $("info").textContent = s.mode === "menu" ? (s.best ? "Best " + s.best : "") : "Round " + s.round + ", melted " + s.missed + " of 3"; }
  function panel(title, label) { $("title").textContent = title; $("go").textContent = label; $("panel").hidden = false; }
  function clear() { clearTimeout(timer); flakes.forEach(function (f) { clearTimeout(f.t); f.el.remove(); }); flakes = []; }

  function spawn() {
    if (s.mode !== "play") return;
    var life = Math.max(700, 2200 - s.round * 180), el = document.createElement("button");
    el.type = "button"; el.textContent = "\u2744"; el.setAttribute("aria-label", "Snowflake");
    el.style.left = 12 + Math.random() * 76 + "%"; el.style.top = 18 + Math.random() * 68 + "%"; el.style.animationDuration = life + "ms";
    var f = { el: el, t: setTimeout(function () { drop(f); }, life) };
    el.addEventListener("pointerdown", function (e) { e.preventDefault(); take(f); });
    $("field").append(el); flakes.push(f);
    timer = setTimeout(spawn, Math.max(320, 900 - s.round * 70));
  }
  function remove(f) { clearTimeout(f.t); f.el.remove(); flakes = flakes.filter(function (x) { return x !== f; }); }
  function take(f) { if (s.mode !== "play") return; remove(f); caught(); }
  function drop(f) { remove(f); missed(); }

  function caught() {
    s.caught++; s.score += 10; beep(520 + s.caught * 24); BV.score(s.score); draw();
    if (s.caught < 10) return;
    // A round is over: a real transition, so an ad break may be asked for here.
    clear(); s.mode = "between"; BV.achievement("round-1");
    BV.requestBreak({ type: "next", name: "round-" + (s.round + 1) }, function () { nextRound(); });
  }
  function missed() {
    if (s.mode !== "play") return;
    s.missed++; beep(180); draw();
    if (s.missed < 3) return;
    clear(); s.mode = "offer";
    if (s.continued || !BV.canRequestReward("extra-life")) { finish(); return; }
    BV.requestReward({ name: "extra-life", label: "Get one extra life" }).then(function (r) {
      if (!r.granted) { finish(); return; }
      s.continued = true; s.missed = 2; s.mode = "play"; draw(); spawn();
    });
  }
  function nextRound() { s.round++; s.caught = 0; s.mode = "play"; $("panel").hidden = true; draw(); spawn(); }
  function start() { clear(); s.round = 0; s.score = 0; s.missed = 0; s.continued = false; s.startedAt = Date.now(); BV.event("start"); nextRound(); }
  function finish() {
    s.mode = "over"; s.best = Math.max(s.best, s.score); BV.save({ best: s.best }); draw(); panel("Melted", "Play again");
    BV.gameOver(s.score, { durationMs: Date.now() - s.startedAt, stats: s.continued ? { rounds: s.round, continued: 1 } : { rounds: s.round } });
  }
  function pause() { if (s.mode !== "play") return; clear(); s.mode = "paused"; panel("Paused", "Resume"); }
  function resume() { if (s.mode !== "paused") return; s.mode = "play"; $("panel").hidden = true; spawn(); }

  $("go").addEventListener("click", function () { if (s.mode === "paused") resume(); else start(); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) pause(); });
  BV.on("init", function (p) { s.muted = p.muted; if (p.saved && typeof p.saved.best === "number") s.best = p.saved.best; draw(); });
  BV.on("mute", function (p) { s.muted = p.muted; });
  BV.on("restart", start); BV.on("pause", pause); BV.on("resume", resume);
  window.__BV_TEST__ = { get state() { return Object.assign({}, s); }, catchOne: caught, miss: missed, finishRound: function () { var r = s.round; while (s.mode === "play" && s.round === r) caught(); } };
  draw(); BV.ready({ restart: true, mute: true, save: true });
})();
