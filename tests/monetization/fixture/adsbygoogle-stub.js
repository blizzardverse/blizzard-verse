/*
 * TEST-ONLY stand-in for https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js,
 * served by Playwright route interception (never shipped, never referenced by the app).
 * Implements the documented adBreak/adConfig queue semantics with a scripted outcome:
 * window.name / ?stub=viewed|dismissed|nofill.
 */
(function () {
  var mode = new URLSearchParams(location.search).get("stub") || "viewed";
  var q = window.adsbygoogle || [];
  window.__stubCalls = [];
  function handle(o) {
    window.__stubCalls.push(o && o.type ? "adBreak:" + o.type + ":" + o.name : o && (o.preloadAdBreaks || o.sound) ? "adConfig" : "unit");
    if (!o || !o.type) return;
    function done(status) { setTimeout(function () { if (o.adBreakDone) o.adBreakDone({ breakType: o.type, breakName: o.name, breakStatus: status }); }, 30); }
    if (mode === "nofill") { done(o.type === "reward" ? "noAdPreloaded" : "notReady"); return; }
    function play(after) {
      if (o.beforeAd) o.beforeAd();
      setTimeout(function () { after(); if (o.afterAd) o.afterAd(); done(mode === "dismissed" ? "dismissed" : "viewed"); }, 400);
    }
    if (o.type === "reward") {
      if (o.beforeReward) o.beforeReward(function showAdFn() { play(function () { if (mode === "dismissed") { if (o.adDismissed) o.adDismissed(); } else if (o.adViewed) o.adViewed(); }); });
    } else play(function () {});
  }
  var items = Array.prototype.slice.call(q);
  q.push = function (o) { handle(o); return 0; };
  window.adsbygoogle = q;
  items.forEach(handle);
})();
