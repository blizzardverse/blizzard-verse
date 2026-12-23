/**
 * The first script in a game's frame. It tells the page around it that the frame is alive. If a
 * file is missing or a download hangs, it fetches the files again past the browser's own copies
 * and starts the frame over, so nobody ever has to refresh the page.
 */
(function () {
  var MOST = 3, files = (document.currentScript.getAttribute("data-files") || "").split(" ").filter(Boolean), q = new URLSearchParams(location.search), tries = Number(q.get("r")) || 0, over = false, late = 0;
  function say(type, payload) { if (window.parent !== window) try { window.parent.postMessage({ bv: 1, type: type, payload: payload }, "*"); } catch (e) { /* no page around us */ } }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function again() {
    if (over) return; over = true; clearTimeout(late);
    if (tries >= MOST) { say("failed", { why: "files" }); document.body.insertAdjacentHTML("beforeend", '<p style="position:fixed;inset:0;margin:0;display:grid;place-content:center;padding:24px;text-align:center;color:#fff;font:600 17px/1.5 system-ui">This game\'s files didn\'t arrive.<br>Check your connection, then reload.</p>'); return; }
    var fresh = files.map(function (f) { return fetch(f, { cache: "reload" }).then(function (r) { return r.arrayBuffer(); }); });
    Promise.race([Promise.all(fresh).catch(function () {}), wait(6000)]).then(function () { return wait(tries * 800); }).then(function () { q.set("r", String(tries + 1)); location.replace(location.pathname + "?" + q); });
  }
  /** The game's code runs. From here on it looks after its own downloads. */
  window.__bvStarted = function () { over = true; clearTimeout(late); };
  window.addEventListener("error", function (e) { if (e.target && e.target.tagName === "SCRIPT") again(); }, true);
  late = setTimeout(again, 20000 + tries * 15000);
  say("progress", { value: 0.04 });
})();
