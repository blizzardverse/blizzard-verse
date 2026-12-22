/* Last Light — 3D renderer (three.js) for the isometric and third-person views.
   The simulation in game.js is unchanged: world x/y map to three.js x/z and height is y.
   Characters are procedural rigs (two-bone IK limbs) built from primitives with painted
   canvas textures, so the package needs no model files. 1 metre = 58 world units. */
(function () {
  "use strict";

  window.LastLight3D = function (api) {
    var T = window.THREE;
    if (!T || !T.WebGLRenderer) return null;
    var S = api.S, WW = api.WW, WH = api.WH, obstacles = api.obstacles, lamps = api.lamps, art = api.art;
    var M = 58, GUN_H = 76;

    var cv = document.createElement("canvas");
    cv.setAttribute("aria-hidden", "true");
    cv.style.cssText = "position:fixed;left:0;top:0;width:100%;height:100%;display:block;pointer-events:none;opacity:0;transition:opacity 0.6s ease;";
    var renderer;
    try {
      // failIfMajorPerformanceCaveat: no software WebGL — those machines get the 2D renderer instead.
      renderer = new T.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: "high-performance", stencil: false, failIfMajorPerformanceCaveat: true });
      var gl = renderer.getContext();
      if (!gl) return null;
      var info = gl.getExtension("WEBGL_debug_renderer_info"), name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
      if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)) { renderer.dispose(); return null; }
    } catch (e) { return null; }
    document.body.insertBefore(cv, S.canvas);
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.45;
    renderer.shadowMap.type = T.PCFShadowMap;
    var ANISO = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    // ---------- small helpers ----------
    function cnv(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
    function tex(c, srgb, rep) {
      var t = new T.CanvasTexture(c);
      if (srgb !== false) t.colorSpace = T.SRGBColorSpace;
      t.anisotropy = ANISO;
      if (rep) t.wrapS = t.wrapT = T.RepeatWrapping;
      return t;
    }
    function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
    function rgb(hex) { var n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
    function mix(hex, amt) { var c = rgb(hex), t = amt < 0 ? 0 : 255, p = Math.abs(amt); return "rgb(" + Math.round(c[0] + (t - c[0]) * p) + "," + Math.round(c[1] + (t - c[1]) * p) + "," + Math.round(c[2] + (t - c[2]) * p) + ")"; }
    /** Smooth value noise: a tiny random field scaled up, blended over the canvas. */
    function noise(g, w, h, r, cells, alpha, comp, lo, hi) {
      var cw = Math.max(1, cells), ch = Math.max(1, Math.round(cells * h / w)), n = cnv(cw, ch), x = n.getContext("2d"), id = x.createImageData(cw, ch), d = id.data;
      lo = lo === undefined ? 0 : lo; hi = hi === undefined ? 255 : hi;
      for (var i = 0; i < d.length; i += 4) { var v = lo + r() * (hi - lo); d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
      x.putImageData(id, 0, 0);
      g.save(); g.globalAlpha = alpha; g.globalCompositeOperation = comp || "overlay"; g.imageSmoothingEnabled = true; g.drawImage(n, 0, 0, w, h); g.restore();
    }
    function speckle(g, w, h, r, n, a) {
      for (var i = 0; i < n; i++) { g.fillStyle = r() < 0.5 ? "rgba(255,255,255," + (a * r()).toFixed(3) + ")" : "rgba(0,0,0," + (a * r()).toFixed(3) + ")"; g.fillRect(r() * w, r() * h, 1 + (r() < 0.2), 1); }
    }
    function blot(g, x, y, rad, col, a) {
      var gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, "rgba(" + col + "," + a + ")"); gr.addColorStop(1, "rgba(" + col + ",0)");
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    function std(o) { return new T.MeshStandardMaterial(o); }
    var GEO = {};
    var UP = new T.Vector3(0, 1, 0), _a = new T.Vector3(), _b = new T.Vector3(), _c = new T.Vector3(), _f = new T.Vector3(), _h = new T.Vector3(), _pole = new T.Vector3(), KNEE = new T.Vector3(0.1, 0, 1);
    function geo(key, make) { return GEO[key] || (GEO[key] = make()); }

    // ---------- shared sprite textures ----------
    var glowTex = (function () {
      var c = cnv(128, 128), g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.18, "rgba(255,255,255,0.55)"); gr.addColorStop(0.5, "rgba(255,255,255,0.12)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return tex(c);
    })();
    var blobTex = (function () {
      var c = cnv(128, 128), g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, "rgba(0,0,0,0.75)"); gr.addColorStop(0.55, "rgba(0,0,0,0.4)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return tex(c);
    })();
    var boxShadowTex = (function () {
      var c = cnv(128, 128), g = c.getContext("2d");
      g.shadowColor = "rgba(0,0,0,0.85)"; g.shadowBlur = 18; g.fillStyle = "rgba(0,0,0,0.85)"; g.fillRect(22, 22, 84, 84);
      return tex(c);
    })();
    var smokeTex = (function () {
      var c = cnv(128, 128), g = c.getContext("2d"), r = makeRng(77);
      for (var i = 0; i < 14; i++) blot(g, 34 + r() * 60, 34 + r() * 60, 18 + r() * 26, "255,255,255", 0.22);
      g.globalCompositeOperation = "destination-in";
      var gr = g.createRadialGradient(64, 64, 10, 64, 64, 64); gr.addColorStop(0, "rgba(0,0,0,1)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return tex(c);
    })();
    var flashTex = (function () {
      var c = cnv(128, 128), g = c.getContext("2d");
      g.translate(64, 64);
      blot(g, 0, 0, 40, "255,200,120", 0.9);
      g.fillStyle = "rgba(255,236,190,0.95)";
      for (var i = 0; i < 6; i++) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(-5, 0); g.lineTo(0, -62); g.lineTo(5, 0); g.fill(); }
      blot(g, 0, 0, 16, "255,255,240", 1);
      return tex(c);
    })();
    var gradTex = (function () { // vertical fade for light shafts (alpha map: bright at the top)
      var c = cnv(4, 128), g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 0, 128);
      gr.addColorStop(0, "#fff"); gr.addColorStop(0.35, "#777"); gr.addColorStop(1, "#000");
      g.fillStyle = gr; g.fillRect(0, 0, 4, 128); var t = tex(c, false); return t;
    })();

    // ---------- material textures ----------
    var TX = {};
    function concreteTex(seed, stripes) {
      var key = "k" + seed + stripes; if (TX[key]) return TX[key];
      var s = 256, c = cnv(s, s), g = c.getContext("2d"), r = makeRng(seed);
      g.fillStyle = "#8a877e"; g.fillRect(0, 0, s, s);
      noise(g, s, s, r, 6, 0.5); noise(g, s, s, r, 30, 0.35); noise(g, s, s, r, 128, 0.25);
      for (var i = 0; i < 30; i++) blot(g, r() * s, r() * s, 10 + r() * 30, "40,36,30", 0.25);
      for (var j = 0; j < 16; j++) { var x = r() * s, dg = g.createLinearGradient(0, 0, 0, s); dg.addColorStop(0, "rgba(30,26,20,0.35)"); dg.addColorStop(1, "rgba(30,26,20,0)"); g.fillStyle = dg; g.fillRect(x, 0, 2 + r() * 5, s * (0.3 + r() * 0.6)); }
      if (stripes) { for (var k = 0; k < 40; k++) blot(g, r() * s, 140 + r() * 116, 4 + r() * 14, "18,16,14", 0.35); } // tyre scuffs low on the barrier
      speckle(g, s, s, r, 5000, 0.2);
      return (TX[key] = tex(c, true, true));
    }
    function woodTex() {
      if (TX.wood) return TX.wood;
      var s = 256, c = cnv(s, s), g = c.getContext("2d"), r = makeRng(66);
      g.fillStyle = "#6e5638"; g.fillRect(0, 0, s, s);
      for (var y = 0; y < s; y += 32) {
        g.fillStyle = mix("#6e5638", (r() - 0.5) * 0.3); g.fillRect(0, y, s, 31);
        for (var k = 0; k < 40; k++) { g.strokeStyle = "rgba(40,26,12," + (0.1 + r() * 0.2).toFixed(3) + ")"; g.lineWidth = 0.7; var yy = y + r() * 31; g.beginPath(); g.moveTo(0, yy); g.bezierCurveTo(80, yy + (r() - 0.5) * 6, 170, yy + (r() - 0.5) * 6, s, yy); g.stroke(); }
        g.fillStyle = "rgba(10,6,2,0.7)"; g.fillRect(0, y + 31, s, 1);
        g.fillStyle = "rgba(20,14,8,0.8)"; g.beginPath(); g.arc(18, y + 16, 2, 0, 7); g.arc(s - 18, y + 16, 2, 0, 7); g.fill();
      }
      g.strokeStyle = "rgba(30,20,10,0.8)"; g.lineWidth = 10; g.strokeRect(5, 5, s - 10, s - 10);
      g.strokeStyle = "rgba(120,96,64,0.5)"; g.lineWidth = 8; g.beginPath(); g.moveTo(8, 8); g.lineTo(s - 8, s - 8); g.stroke();
      g.fillStyle = "rgba(20,14,8,0.55)"; g.font = "bold 26px sans-serif"; g.fillText("FRAGILE", 70, 140);
      noise(g, s, s, r, 20, 0.25);
      return (TX.wood = tex(c, true, true));
    }
    function containerTex(hex, seed) {
      var key = "ct" + hex; if (TX[key]) return TX[key];
      var s = 256, c = cnv(s, s), g = c.getContext("2d"), r = makeRng(seed);
      g.fillStyle = hex; g.fillRect(0, 0, s, s);
      for (var x = 0; x < s; x += 16) { // corrugation
        var gr = g.createLinearGradient(x, 0, x + 16, 0);
        gr.addColorStop(0, "rgba(0,0,0,0.35)"); gr.addColorStop(0.3, "rgba(255,255,255,0.12)"); gr.addColorStop(0.6, "rgba(0,0,0,0.05)"); gr.addColorStop(1, "rgba(0,0,0,0.35)");
        g.fillStyle = gr; g.fillRect(x, 0, 16, s);
      }
      noise(g, s, s, r, 8, 0.4);
      for (var i = 0; i < 26; i++) { var rx = r() * s, dl = 20 + r() * 120, dg = g.createLinearGradient(0, 0, 0, dl); dg.addColorStop(0, "rgba(120,58,20,0.75)"); dg.addColorStop(1, "rgba(120,58,20,0)"); g.fillStyle = dg; g.fillRect(rx, 0, 2 + r() * 4, dl); }
      for (var j = 0; j < 14; j++) blot(g, r() * s, r() * s, 6 + r() * 20, "110,52,18", 0.6);
      g.fillStyle = "rgba(230,230,220,0.55)"; g.font = "bold 18px monospace"; g.fillText("NTXU 418" + Math.floor(r() * 90 + 10), 24, 40);
      speckle(g, s, s, r, 3000, 0.15);
      return (TX[key] = tex(c, true, true));
    }
    function dirtTex() {
      if (TX.dirt) return TX.dirt;
      var s = 256, c = cnv(s, s), g = c.getContext("2d"), r = makeRng(5);
      g.fillStyle = "#777"; g.fillRect(0, 0, s, s);
      noise(g, s, s, r, 6, 0.6, "source-over", 60, 200); noise(g, s, s, r, 40, 0.4, "overlay");
      for (var i = 0; i < 40; i++) blot(g, r() * s, r() * s, 6 + r() * 30, "230,230,230", 0.4);
      var t = tex(c, false, true); return (TX.dirt = t);
    }
    function windowsTex() {
      if (TX.win) return TX.win;
      var w = 256, h = 512, c = cnv(w, h), g = c.getContext("2d"), r = makeRng(404);
      g.fillStyle = "#000"; g.fillRect(0, 0, w, h);
      for (var y = 0; y < 16; y++) for (var x = 0; x < 8; x++) {
        var lit = r() < 0.06, col = lit ? (r() < 0.7 ? "255,190,120" : "170,200,255") : "18,20,26";
        g.fillStyle = "rgba(" + col + "," + (lit ? 0.55 + r() * 0.45 : 1) + ")"; g.fillRect(x * 32 + 9, y * 32 + 9, 14, 16);
        if (lit && r() < 0.5) { g.fillStyle = "rgba(0,0,0,0.5)"; g.fillRect(x * 32 + 7, y * 32 + 8, 9, 18); }
      }
      return (TX.win = tex(c, true, true));
    }
    function labelTex(kind) {
      var key = "l" + kind; if (TX[key]) return TX[key];
      var s = 128, c = cnv(s, s), g = c.getContext("2d"), r = makeRng(kind === "health" ? 3 : 4);
      if (kind === "health") {
        g.fillStyle = "#d8d6cf"; g.fillRect(0, 0, s, s); noise(g, s, s, r, 16, 0.25);
        g.fillStyle = "#b3201c"; g.fillRect(50, 26, 28, 76); g.fillRect(26, 50, 76, 28);
      } else {
        g.fillStyle = "#4b5233"; g.fillRect(0, 0, s, s); noise(g, s, s, r, 16, 0.35);
        g.fillStyle = "#d7b24a"; g.fillRect(0, 14, s, 10); g.fillRect(0, s - 24, s, 10);
        g.fillStyle = "rgba(235,225,190,0.9)"; g.font = "bold 22px monospace"; g.textAlign = "center"; g.fillText("AMMO", 64, 62); g.font = "bold 13px monospace"; g.fillText("5.56 MM  x30", 64, 84);
      }
      speckle(g, s, s, r, 900, 0.2);
      return (TX[key] = tex(c));
    }

    // ---------- scene, camera, lights ----------
    var scene = new T.Scene();
    scene.background = new T.Color(0x04060b);
    scene.fog = new T.FogExp2(0x080b13, 0.0004);
    var camera = new T.PerspectiveCamera(38, 1, 4, 14000);
    var hemi = new T.HemisphereLight(0x6a7ca0, 0x101114, 0.8); scene.add(hemi);
    var MOON_DIR = new T.Vector3(-0.45, 0.75, -0.5).normalize();
    var moon = new T.DirectionalLight(0x9db2e0, 0.45); scene.add(moon); scene.add(moon.target);
    moon.shadow.camera.left = moon.shadow.camera.bottom = -950; moon.shadow.camera.right = moon.shadow.camera.top = 950;
    moon.shadow.camera.near = 100; moon.shadow.camera.far = 5000; moon.shadow.bias = -0.0006; moon.shadow.normalBias = 1.5;
    var flash = new T.SpotLight(0xfff0da, 0, 1500, 0.42, 0.6, 1); scene.add(flash); scene.add(flash.target);
    flash.shadow.camera.near = 8; flash.shadow.camera.far = 1500; flash.shadow.bias = -0.0005; flash.shadow.normalBias = 1.2; flash.shadow.radius = 3;
    var muzzle = new T.PointLight(0xffa850, 0, 700, 2); scene.add(muzzle);
    var aura = new T.PointLight(0x9fb4dc, 0, 330, 2); scene.add(aura);
    // flashlight footprint on the ground and a faint shaft through the rain (cheap, and readable from far away)
    var beamPool = (function () {
      var w = 256, h = 128, c = cnv(w, h), g = c.getContext("2d");
      g.save(); g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, 0); g.lineTo(w, h); g.closePath(); g.clip();
      var gr = g.createRadialGradient(0, h / 2, 0, 0, h / 2, w);
      gr.addColorStop(0, "rgba(255,255,255,0.0)"); gr.addColorStop(0.12, "rgba(255,255,255,0.75)"); gr.addColorStop(0.5, "rgba(255,255,255,0.45)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, w, h); g.restore();
      g.globalCompositeOperation = "destination-in";
      var vg = g.createLinearGradient(0, 0, 0, h); vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(0.3, "rgba(0,0,0,1)"); vg.addColorStop(0.7, "rgba(0,0,0,1)"); vg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = vg; g.fillRect(0, 0, w, h);
      var gm = new T.PlaneGeometry(1, 1); gm.translate(0.5, 0, 0); gm.rotateX(-Math.PI / 2);
      var m = new T.Mesh(gm, new T.MeshBasicMaterial({ map: tex(c), color: 0xfff0d8, transparent: true, opacity: 0.16, blending: T.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6 }));
      m.scale.set(560, 1, 330); scene.add(m); return m;
    })();
    var beamShaft = (function () {
      var gm = new T.CylinderGeometry(2, 120, 1, 24, 1, true); gm.translate(0, -0.5, 0); gm.rotateX(-Math.PI / 2); // apex at origin, opening along +Z
      var m = new T.Mesh(gm, new T.MeshBasicMaterial({ color: 0xfff0d8, transparent: true, opacity: 0.05, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, alphaMap: gradTex }));
      m.scale.set(1, 1, 520); scene.add(m); return m;
    })();

    // ---------- ground, walls, skyline ----------
    var groundCanvas = api.buildGround(true);
    var groundMap = tex(groundCanvas);
    var bump = (function () { var s = 256, c = cnv(s, s), g = c.getContext("2d"), r = makeRng(12); g.fillStyle = "#808080"; g.fillRect(0, 0, s, s); noise(g, s, s, r, 32, 0.6, "source-over"); noise(g, s, s, r, 96, 0.4, "source-over"); speckle(g, s, s, r, 5000, 0.25); var t = tex(c, false, true); t.repeat.set(WW / 140, WH / 140); return t; })();
    var rough = (function () { // wet where the asphalt is dark: puddles, oil and the road shine
      var w = 600, h = 400, c = cnv(w, h), g = c.getContext("2d", { willReadFrequently: true }), r = makeRng(21);
      g.drawImage(groundCanvas, 0, 0, w, h);
      var id = g.getImageData(0, 0, w, h), d = id.data;
      for (var i = 0; i < d.length; i += 4) { var l = (d[i] + d[i + 1] + d[i + 2]) / 765, v = Math.max(40, Math.min(235, 60 + l * 520)); d[i] = d[i + 1] = d[i + 2] = v; }
      g.putImageData(id, 0, 0);
      for (var k = 0; k < 60; k++) blot(g, r() * w, r() * h, 8 + r() * 30, "20,20,20", 0.6);
      return tex(c, false);
    })();
    var groundMat = std({ map: groundMap, bumpMap: bump, bumpScale: 0.45, roughnessMap: rough, roughness: 1, metalness: 0 });
    var ground = new T.Mesh(new T.PlaneGeometry(WW, WH), groundMat);
    ground.rotation.x = -Math.PI / 2; ground.position.set(WW / 2, 0, WH / 2); ground.receiveShadow = true; scene.add(ground);
    var outer = (function () { var s = 128, c = cnv(s, s), g = c.getContext("2d"), r = makeRng(2); g.fillStyle = "#17181a"; g.fillRect(0, 0, s, s); noise(g, s, s, r, 16, 0.5); speckle(g, s, s, r, 2000, 0.3); var t = tex(c, true, true); t.repeat.set(60, 60); return t; })();
    var outerG = new T.Mesh(new T.PlaneGeometry(16000, 16000), std({ map: outer, roughness: 0.9 }));
    outerG.rotation.x = -Math.PI / 2; outerG.position.set(WW / 2, -0.6, WH / 2); outerG.receiveShadow = true; scene.add(outerG);

    var wallMat = std({ map: concreteTex(31, false), roughness: 0.95 });
    [[WW / 2, 7, WW, 14], [WW / 2, WH - 7, WW, 14], [7, WH / 2, 14, WH], [WW - 7, WH / 2, 14, WH]].forEach(function (w) {
      var m = wallMat.clone(); m.map = wallMat.map.clone(); m.map.repeat.set(Math.max(w[2], w[3]) / 220, 0.4); m.map.needsUpdate = true;
      var b = new T.Mesh(new T.BoxGeometry(w[2], 72, w[3]), m); b.position.set(w[0], 36, w[1]); b.castShadow = b.receiveShadow = true; scene.add(b);
      var cap = new T.Mesh(new T.BoxGeometry(w[2] + 6, 6, w[3] + 6), std({ color: 0x6b6862, roughness: 0.9 })); cap.position.set(w[0], 75, w[1]); scene.add(cap);
    });
    // fence posts with sagging wire along the wall tops
    (function () {
      var postG = new T.CylinderGeometry(1.6, 1.6, 90, 6), postM = std({ color: 0x4a4c4f, metalness: 0.6, roughness: 0.5 }), n = 0, pts = [];
      for (var x = 40; x < WW; x += 160) { pts.push([x, 7]); pts.push([x, WH - 7]); }
      for (var y = 40; y < WH; y += 160) { pts.push([7, y]); pts.push([WW - 7, y]); }
      var inst = new T.InstancedMesh(postG, postM, pts.length), dm = new T.Object3D();
      pts.forEach(function (p) { dm.position.set(p[0], 78 + 45, p[1]); dm.rotation.z = (Math.sin(p[0] * 0.1 + p[1]) * 0.05); dm.updateMatrix(); inst.setMatrixAt(n++, dm.matrix); });
      inst.castShadow = true; scene.add(inst);
      var wire = new T.LineBasicMaterial({ color: 0x3e4247, transparent: true, opacity: 0.8 }), lines = [];
      [[0, 7, WW, 7], [0, WH - 7, WW, WH - 7], [7, 0, 7, WH], [WW - 7, 0, WW - 7, WH]].forEach(function (s) {
        for (var k = 0; k < 3; k++) { var h = 100 + k * 24; lines.push(new T.Vector3(s[0], h, s[1]), new T.Vector3(s[2], h, s[3])); }
      });
      scene.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(lines), wire));
    })();
    // skyline: dark blocks with a few lit windows, beyond the walls
    (function () {
      var r = makeRng(808), win = windowsTex(), roof = std({ color: 0x0c0d10, roughness: 1 });
      function block(x, z, w, d, h) {
        var t = win.clone(); t.repeat.set(Math.max(1, Math.round(w / 260)), Math.max(1, Math.round(h / 520))); t.needsUpdate = true;
        var side = std({ color: 0x1d2027, roughness: 0.9, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.7 });
        var b = new T.Mesh(new T.BoxGeometry(w, h, d), [side, side, roof, roof, side, side]); b.position.set(x, h / 2, z); scene.add(b);
      }
      for (var x = -700; x < WW + 700; x += 260 + r() * 300) { block(x, -380 - r() * 300, 220 + r() * 260, 260, 300 + r() * 1100); block(x + 120, WH + 380 + r() * 300, 220 + r() * 260, 260, 300 + r() * 1100); }
      for (var z = 0; z < WH; z += 280 + r() * 300) { block(-420 - r() * 300, z, 260, 220 + r() * 260, 300 + r() * 1000); block(WW + 420 + r() * 300, z + 120, 260, 220 + r() * 260, 300 + r() * 1000); }
    })();
    // sky dome, stars and the moon
    var sky = (function () {
      var c = cnv(4, 256), g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, "#020309"); gr.addColorStop(0.42, "#070a16"); gr.addColorStop(0.5, "#1b1a22"); gr.addColorStop(0.56, "#0a0b10"); gr.addColorStop(1, "#050608");
      g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
      var m = new T.Mesh(new T.SphereGeometry(11000, 32, 16), new T.MeshBasicMaterial({ map: tex(c), side: T.BackSide, fog: false, depthWrite: false }));
      m.renderOrder = -10; scene.add(m); return m;
    })();
    var stars = (function () {
      var r = makeRng(99), p = [];
      for (var i = 0; i < 900; i++) { var a = r() * 6.28, e = 0.08 + Math.pow(r(), 0.7) * 1.4; p.push(Math.cos(a) * Math.cos(e) * 10000, Math.sin(e) * 10000, Math.sin(a) * Math.cos(e) * 10000); }
      var gm = new T.BufferGeometry(); gm.setAttribute("position", new T.Float32BufferAttribute(p, 3));
      var s = new T.Points(gm, new T.PointsMaterial({ color: 0xcfd8ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8, depthWrite: false }));
      s.renderOrder = -9; scene.add(s); return s;
    })();
    var moonSpr = (function () {
      var c = cnv(256, 256), g = c.getContext("2d"), r = makeRng(7);
      blot(g, 128, 128, 128, "160,180,230", 0.35);
      g.fillStyle = "#dfe3ea"; g.beginPath(); g.arc(128, 128, 44, 0, 7); g.fill();
      for (var i = 0; i < 12; i++) blot(g, 100 + r() * 56, 100 + r() * 56, 5 + r() * 12, "120,126,140", 0.5);
      var s = new T.Sprite(new T.SpriteMaterial({ map: tex(c), fog: false, depthWrite: false, transparent: true }));
      s.scale.set(1500, 1500, 1); s.renderOrder = -8; scene.add(s); return s;
    })();

    // ---------- obstacles ----------
    var paintRough = (function () { var t = dirtTex().clone(); t.repeat.set(0.012, 0.012); t.needsUpdate = true; return t; })();
    var tyreM = std({ color: 0x141416, roughness: 0.92 }), rimM = std({ color: 0x8b8f94, metalness: 0.85, roughness: 0.35 });
    var glassM = std({ color: 0x0d1218, metalness: 0.2, roughness: 0.08, envMapIntensity: 1 });
    var trimM = std({ color: 0x18191b, roughness: 0.6 });
    var headM = new T.MeshStandardMaterial({ color: 0xcfd6dc, emissive: 0x4a4436, roughness: 0.15 });
    var tailM = new T.MeshStandardMaterial({ color: 0x5a0d0d, emissive: 0x2a0303, roughness: 0.2 });
    function shadowPlane(parent, w, d, a) {
      var p = new T.Mesh(new T.PlaneGeometry(w, d), new T.MeshBasicMaterial({ map: boxShadowTex, transparent: true, opacity: a, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      p.rotation.x = -Math.PI / 2; p.position.y = 0.5; p.userData.noShadow = true; parent.add(p);
    }
    function extrudeX(shape, depth, bevel) { // extrude a side profile across Z, centred
      var g = new T.ExtrudeGeometry(shape, { depth: Math.max(1, depth - 2 * bevel), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 10 });
      g.translate(0, 0, -(depth - 2 * bevel) / 2); return g;
    }
    function profile(pts, L, H) { var s = new T.Shape(); pts.forEach(function (p, i) { if (i) s.lineTo(p[0] * L, p[1] * H); else s.moveTo(p[0] * L, p[1] * H); }); return s; }
    function buildCar(gp, L, Wd, r) {
      var paint = std({ color: new T.Color(api.carPaint[r.int(api.carPaint.length)]), metalness: 0.55, roughness: 0.4, roughnessMap: paintRough });
      var k = M, wr = 0.34 * k, xf = 0.32 * L;
      var body = new T.Shape();
      body.moveTo(-0.5 * L, 0.3 * k); body.lineTo(-0.5 * L, 0.78 * k); body.lineTo(-0.47 * L, 0.88 * k); body.lineTo(-0.33 * L, 0.93 * k); body.lineTo(0.3 * L, 0.96 * k);
      body.lineTo(0.46 * L, 0.86 * k); body.lineTo(0.5 * L, 0.72 * k); body.lineTo(0.5 * L, 0.3 * k);
      body.lineTo(xf + wr * 1.12, 0.3 * k); body.absarc(xf, 0.34 * k, wr * 1.12, 0, Math.PI, false);
      body.lineTo(-xf + wr * 1.12, 0.3 * k); body.absarc(-xf, 0.34 * k, wr * 1.12, 0, Math.PI, false);
      body.lineTo(-0.5 * L, 0.3 * k);
      var bm = new T.Mesh(extrudeX(body, Wd * 0.94, 0.06 * k), paint); gp.add(bm);
      var gh = profile([[-0.31, 0.92], [-0.19, 1.36], [0.13, 1.37], [0.29, 0.95]], L, k);
      var glass = new T.Mesh(extrudeX(gh, Wd * 0.84, 0.02 * k), glassM); gp.add(glass);
      var roof = profile([[-0.205, 1.34], [-0.185, 1.42], [0.125, 1.43], [0.15, 1.35]], L, k);
      gp.add(new T.Mesh(extrudeX(roof, Wd * 0.86, 0.03 * k), paint));
      var pillar = new T.Mesh(new T.BoxGeometry(0.07 * k, 0.44 * k, Wd * 0.85), paint); pillar.position.set(-0.03 * L, 1.15 * k, 0); gp.add(pillar);
      var tg = geo("tyre", function () { return new T.CylinderGeometry(1, 1, 1, 22).rotateX(Math.PI / 2); });
      [[xf, 1], [xf, -1], [-xf, 1], [-xf, -1]].forEach(function (w, i) {
        var flat = i === 2 && r() < 0.5, ty = new T.Mesh(tg, tyreM); ty.scale.set(wr, flat ? wr * 0.8 : wr, Math.min(0.24 * k, Wd * 0.16)); ty.position.set(w[0], flat ? wr * 0.8 : wr, w[1] * (Wd * 0.47 - 0.12 * k)); gp.add(ty);
        var rim = new T.Mesh(tg, rimM); rim.scale.set(wr * 0.58, wr * 0.58, Math.min(0.24 * k, Wd * 0.16) * 1.04); rim.position.copy(ty.position); gp.add(rim);
      });
      [1, -1].forEach(function (sd) {
        var hl = new T.Mesh(new T.BoxGeometry(0.04 * k, 0.09 * k, Wd * 0.2), headM); hl.position.set(0.497 * L, 0.74 * k, sd * Wd * 0.3); gp.add(hl);
        var tl = new T.Mesh(new T.BoxGeometry(0.04 * k, 0.1 * k, Wd * 0.18), tailM); tl.position.set(-0.497 * L, 0.76 * k, sd * Wd * 0.31); gp.add(tl);
        var mir = new T.Mesh(new T.BoxGeometry(0.06 * k, 0.07 * k, 0.12 * k), paint); mir.position.set(0.24 * L, 1.0 * k, sd * (Wd * 0.47 + 0.05 * k)); gp.add(mir);
      });
      [0.5, -0.5].forEach(function (e) { var b = new T.Mesh(new T.BoxGeometry(0.06 * k, 0.16 * k, Wd * 0.96), trimM); b.position.set(e * L, 0.4 * k, 0); gp.add(b); });
      return 1.45 * k;
    }
    function buildDumpster(gp, L, Wd, r) {
      var col = [0x2f4a33, 0x2b3f5a, 0x5a3a22][r.int(3)], m = std({ color: col, metalness: 0.5, roughness: 0.55, roughnessMap: paintRough });
      var H = 1.25 * M, body = new T.Mesh(new T.BoxGeometry(L * 0.96, H, Wd * 0.94), m); body.position.y = H / 2 + 6; gp.add(body);
      var lid = new T.Mesh(new T.BoxGeometry(L * 0.98, 4, Wd * 0.98), std({ color: 0x1a1c1e, roughness: 0.7 })); lid.position.set(0, H + 8, 0); lid.rotation.z = r() < 0.5 ? 0 : 0.12; gp.add(lid);
      [-1, 1].forEach(function (s) { var w = new T.Mesh(geo("castor", function () { return new T.CylinderGeometry(4, 4, 3, 10); }), trimM); w.position.set(s * L * 0.4, 4, Wd * 0.4); gp.add(w); });
      return H + 10;
    }
    function buildBarrier(gp, L, Wd, r) {
      var H = 0.81 * M, m = std({ map: concreteTex(17, true), roughness: 0.92 });
      m.map = m.map.clone(); m.map.repeat.set(1 / 130, 1 / 130); m.map.needsUpdate = true;
      var hw = Wd / 2, sh = profile([[-1, 0], [-1, 0.08], [-0.62, 0.3], [-0.3, 1], [0.3, 1], [0.62, 0.3], [1, 0.08], [1, 0]], hw, H);
      var n = Math.max(1, Math.round(L / 125)), seg = L / n;
      for (var i = 0; i < n; i++) {
        var gm = new T.ExtrudeGeometry(sh, { depth: seg - 4, bevelEnabled: true, bevelThickness: 1.2, bevelSize: 1.2, bevelSegments: 2 });
        gm.translate(0, 0, -(seg - 4) / 2); gm.rotateY(Math.PI / 2);
        var b = new T.Mesh(gm, m); b.position.x = -L / 2 + seg * (i + 0.5); b.rotation.y = (r() - 0.5) * 0.04; gp.add(b);
      }
      return H;
    }
    function buildPlanter(gp, L, Wd, r) {
      var cm = std({ map: concreteTex(23, false), roughness: 0.95 }), H = 0.7 * M;
      var box = new T.Mesh(new T.BoxGeometry(L, H, Wd), cm); box.position.y = H / 2; gp.add(box);
      var soil = new T.Mesh(new T.BoxGeometry(L - 10, 2, Wd - 10), std({ color: 0x241b12, roughness: 1 })); soil.position.y = H; gp.add(soil);
      var bg = geo("bush", function () { return new T.IcosahedronGeometry(1, 1); });
      var leaf = [std({ color: 0x1f3320, roughness: 0.9, flatShading: true }), std({ color: 0x2c3b1e, roughness: 0.9, flatShading: true }), std({ color: 0x3a3a22, roughness: 0.9, flatShading: true })];
      var n = 3 + r.int(4);
      for (var i = 0; i < n; i++) {
        var s = 14 + r() * 18, b = new T.Mesh(bg, leaf[r.int(3)]);
        b.scale.set(s * (0.9 + r() * 0.4), s * (0.7 + r() * 0.6), s * (0.9 + r() * 0.4));
        b.position.set((r() - 0.5) * (L - 30), H + s * 0.55, (r() - 0.5) * (Wd - 30)); b.rotation.set(r() * 3, r() * 3, r() * 3); gp.add(b);
      }
      if (r() < 0.6) { // a dead sapling
        var bark = std({ color: 0x2e241b, roughness: 1 }), tr = new T.Mesh(new T.CylinderGeometry(2.5, 4, 170, 7), bark); tr.position.set(0, H + 85, 0); gp.add(tr);
        for (var j = 0; j < 5; j++) { var br = new T.Mesh(new T.CylinderGeometry(0.8, 1.8, 60, 5), bark); br.position.set(0, H + 110 + j * 14, 0); br.rotation.set((r() - 0.5) * 1.8, r() * 6, 0.6 + r() * 0.6); br.translateY(28); gp.add(br); }
      }
      return H;
    }
    function buildCrates(gp, L, Wd, r) {
      var nx = Math.max(1, Math.round(L / 58)), nz = Math.max(1, Math.round(Wd / 58)), cw = L / nx, cd = Wd / nz, top = 0;
      var wm = std({ map: woodTex(), roughness: 0.85 });
      for (var i = 0; i < nx; i++) for (var j = 0; j < nz; j++) {
        var h = 40 + r() * 22, b = new T.Mesh(new T.BoxGeometry(cw - 4, h, cd - 4), wm);
        b.position.set(-L / 2 + cw * (i + 0.5), h / 2, -Wd / 2 + cd * (j + 0.5)); b.rotation.y = (r() - 0.5) * 0.08; gp.add(b); top = Math.max(top, h);
        if (r() < 0.45) { var h2 = 30 + r() * 18, s2 = 0.7 + r() * 0.2, b2 = new T.Mesh(new T.BoxGeometry((cw - 4) * s2, h2, (cd - 4) * s2), wm); b2.position.set(b.position.x + (r() - 0.5) * 6, h + h2 / 2, b.position.z + (r() - 0.5) * 6); b2.rotation.y = (r() - 0.5) * 0.5; gp.add(b2); top = Math.max(top, h + h2); }
      }
      var pal = new T.Mesh(new T.BoxGeometry(L, 5, Wd), std({ color: 0x4a3b28, roughness: 0.95 })); pal.position.y = -1; gp.add(pal);
      return top;
    }
    function buildContainer(gp, L, Wd, r) {
      var hex = ["#7a3424", "#2b4a6b", "#3d5a3a", "#8a5226", "#5c5f63"][r.int(5)], H = 2.55 * M;
      var t = containerTex(hex, r.int(1e6)).clone(); t.repeat.set(L / 260, 1); t.needsUpdate = true;
      var t2 = t.clone(); t2.repeat.set(Wd / 260, 1); t2.needsUpdate = true;
      var side = std({ map: t, metalness: 0.45, roughness: 0.6 }), end = std({ map: t2, metalness: 0.45, roughness: 0.6 }), top = std({ color: new T.Color(hex).multiplyScalar(0.6), metalness: 0.4, roughness: 0.75 });
      var b = new T.Mesh(new T.BoxGeometry(L, H, Wd), [end, end, top, top, side, side]); b.position.y = H / 2; gp.add(b);
      var frame = std({ color: new T.Color(hex).multiplyScalar(0.5), metalness: 0.5, roughness: 0.6 });
      [[L / 2, Wd / 2], [L / 2, -Wd / 2], [-L / 2, Wd / 2], [-L / 2, -Wd / 2]].forEach(function (p) { var post = new T.Mesh(new T.BoxGeometry(7, H + 2, 7), frame); post.position.set(p[0] - Math.sign(p[0]) * 3, H / 2, p[1] - Math.sign(p[1]) * 3); gp.add(post); });
      for (var i = 0; i < 4; i++) { var bar = new T.Mesh(new T.CylinderGeometry(1.2, 1.2, H * 0.92, 6), rimM); bar.position.set(L / 2 + 1.5, H / 2, -Wd * 0.36 + i * Wd * 0.24); gp.add(bar); }
      return H;
    }
    obstacles.forEach(function (o) {
      var horiz = o.w >= o.h, L = Math.max(o.w, o.h), Wd = Math.min(o.w, o.h), r = makeRng(Math.round(o.x * 31 + o.y * 17) + 5);
      var gp = new T.Group(); gp.position.set(o.x + o.w / 2, 0, o.y + o.h / 2); if (!horiz) gp.rotation.y = Math.PI / 2;
      var type = o.art || "crates", h;
      if (type === "car") h = L < 135 ? buildDumpster(gp, L, Wd, r) : buildCar(gp, L, Wd, r);
      else if (type === "barrier") h = buildBarrier(gp, L, Wd, r);
      else if (type === "planter") h = buildPlanter(gp, L, Wd, r);
      else if (type === "container") h = buildContainer(gp, L, Wd, r);
      else h = buildCrates(gp, L, Wd, r);
      o.h3 = h;
      shadowPlane(gp, L + 34, Wd + 34, 0.75);
      gp.traverse(function (c) { if (c.isMesh && !c.userData.noShadow) { c.castShadow = true; c.receiveShadow = true; } });
      scene.add(gp);
    });

    // ---------- street lamps ----------
    var lampRig = [];
    (function () {
      var metal = std({ color: 0x2f3235, metalness: 0.7, roughness: 0.45 }), bulbM = new T.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false });
      var coneM = new T.MeshBasicMaterial({ color: 0xffb070, transparent: true, opacity: 0.075, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, alphaMap: gradTex });
      var poolM = new T.MeshBasicMaterial({ map: glowTex, color: 0xffa860, transparent: true, opacity: 0.2, blending: T.AdditiveBlending, depthWrite: false });
      lamps.forEach(function (l, i) {
        var bx = l.x - 40, bz = l.y + 30, H = 290;
        var pole = new T.Mesh(new T.CylinderGeometry(3, 5, H, 10), metal); pole.position.set(bx, H / 2, bz); pole.castShadow = true; scene.add(pole);
        var base = new T.Mesh(new T.CylinderGeometry(9, 11, 12, 12), metal); base.position.set(bx, 6, bz); scene.add(base);
        var arm = new T.Mesh(new T.CylinderGeometry(2, 2, 1, 8), metal), a = new T.Vector3(bx, H - 6, bz), b = new T.Vector3(l.x, H - 2, l.y);
        place(arm, a, b); arm.scale.y = a.distanceTo(b) + 6; scene.add(arm);
        var head = new T.Mesh(new T.BoxGeometry(34, 9, 18), metal); head.position.set(l.x, H - 4, l.y); head.rotation.y = -Math.atan2(l.y - bz, l.x - bx); scene.add(head);
        var bulb = new T.Mesh(new T.PlaneGeometry(26, 11), bulbM.clone()); bulb.rotation.x = Math.PI / 2; bulb.rotation.z = head.rotation.y; bulb.position.set(l.x, H - 9, l.y); scene.add(bulb);
        var glowS = new T.Sprite(new T.SpriteMaterial({ map: glowTex, color: 0xffb36b, blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55, fog: false }));
        glowS.position.set(l.x, H - 12, l.y); glowS.scale.set(150, 150, 1); scene.add(glowS);
        var cone = new T.Mesh(new T.CylinderGeometry(6, l.r * 1.25, H - 12, 28, 1, true), coneM); cone.position.set(l.x, (H - 12) / 2, l.y); scene.add(cone);
        var pool = new T.Mesh(new T.PlaneGeometry(l.r * 3.2, l.r * 3.2), poolM.clone()); pool.rotation.x = -Math.PI / 2; pool.position.set(l.x, 0.7, l.y); scene.add(pool);
        lampRig.push({ l: l, glow: glowS, cone: cone, pool: pool, bulb: bulb, flick: i === 2, f: 1 });
      });
    })();

    // A few real lights follow the lamps nearest the action; the rest keep their glow pools.
    // (The light count stays fixed, so shaders never recompile while playing.)
    var lampLights = [];
    for (var li = 0; li < 4; li++) { var sl = new T.SpotLight(0xffac5e, 0, 1000, 1.05, 0.85, 1.6); scene.add(sl); scene.add(sl.target); lampLights.push(sl); }
    function assignLampLights(fx, fz, n) {
      var order = lampRig.slice().sort(function (a, b) { return Math.hypot(a.l.x - fx, a.l.y - fz) - Math.hypot(b.l.x - fx, b.l.y - fz); });
      lampRig.forEach(function (L) { L.lit = false; });
      lampLights.forEach(function (sl, i) {
        var L = order[i];
        sl.visible = i < n && !!L;
        if (!sl.visible) return;
        L.lit = true; sl.position.set(L.l.x, 280, L.l.y); sl.target.position.set(L.l.x, 0, L.l.y); sl.intensity = 26000 * L.f;
      });
      lampRig.forEach(function (L) { L.pool.material.opacity = (L.lit ? 0.18 : 0.42) * L.f; });
    }

    // ---------- characters (skinned bodies and animation live in chars3d.js) ----------
    function place(mesh, A, B) {
      mesh.position.addVectors(A, B).multiplyScalar(0.5);
      _c.subVectors(B, A); var l = _c.length(); if (l < 1e-6) return;
      mesh.quaternion.setFromUnitVectors(UP, _c.multiplyScalar(1 / l));
    }
    var SPH_LO = new T.SphereGeometry(1, 10, 8), BOX = new T.BoxGeometry(1, 1, 1);
    var gunM = std({ color: 0x1d1f22, metalness: 0.75, roughness: 0.38 });
    var chars = window.LastLightChars({ T: T, scene: scene, M: M, api: api, cnv: cnv, noise: noise, blot: blot, speckle: speckle, hash: hash, aniso: ANISO, blobTex: blobTex });
    var player = chars.player;


    // ---------- dynamic effects ----------
    function SpritePool(blend) {
      var list = [], used = 0;
      return {
        get: function () {
          var s = list[used];
          if (!s) { s = new T.Sprite(new T.SpriteMaterial({ map: blend === "smoke" ? smokeTex : glowTex, blending: blend === "add" ? T.AdditiveBlending : T.NormalBlending, depthWrite: false, transparent: true, fog: blend !== "add" })); scene.add(s); list.push(s); }
          used++; s.visible = true; return s;
        },
        end: function () { for (var i = used; i < list.length; i++) list[i].visible = false; used = 0; }
      };
    }
    var glows = SpritePool("add"), smokes = SpritePool("smoke");
    function glowAt(x, h, y, size, hex, op) { var s = glows.get(); s.position.set(x, h, y); s.scale.set(size, size, 1); s.material.color.setHex(hex); s.material.opacity = op; s.material.rotation = 0; s.material.map = glowTex; return s; }
    function MeshPool(make) {
      var list = [], used = 0;
      return { get: function () { var o = list[used]; if (!o) { o = make(); scene.add(o); list.push(o); } used++; o.visible = true; return o; }, end: function () { for (var i = used; i < list.length; i++) list[i].visible = false; used = 0; } };
    }
    var tracerM = new T.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false });
    var tracers = MeshPool(function () { return new T.Mesh(BOX, tracerM); });
    var spitM = new T.MeshBasicMaterial({ color: 0xb8ff86, toneMapped: false });
    var spits = MeshPool(function () { return new T.Mesh(SPH_LO, spitM); });
    var pickupPools = {
      ammo: MeshPool(function () { var g = new T.Group(), m = std({ map: labelTex("ammo"), roughness: 0.6, metalness: 0.2 }); var b = new T.Mesh(BOX, m); b.scale.set(34, 18, 22); b.castShadow = true; g.add(b); var h = new T.Mesh(BOX, gunM); h.scale.set(14, 3, 4); h.position.y = 11; g.add(h); return g; }),
      health: MeshPool(function () { var g = new T.Group(), m = std({ map: labelTex("health"), roughness: 0.4 }); var b = new T.Mesh(BOX, m); b.scale.set(30, 20, 22); b.castShadow = true; g.add(b); return g; })
    };
    // one hidden object per pool, so the start-up shader compile already covers every effect material
    [glows, smokes, tracers, spits, pickupPools.ammo, pickupPools.health].forEach(function (pool) { pool.get(); pool.end(); });
    var MAXP = 700, partMesh = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), std({ roughness: 0.3, metalness: 0.1 }), MAXP);
    partMesh.instanceMatrix.setUsage(T.DynamicDrawUsage); partMesh.frustumCulled = false; partMesh.count = 0; scene.add(partMesh);
    partMesh.setColorAt(0, new T.Color(1, 1, 1)); // create the colour buffer now: adding it later swaps shader programs mid-fight
    var caseMesh = new T.InstancedMesh(new T.CylinderGeometry(0.9, 0.9, 5, 6), std({ color: 0xb8913f, metalness: 0.9, roughness: 0.3 }), 260);
    caseMesh.instanceMatrix.setUsage(T.DynamicDrawUsage); caseMesh.frustumCulled = false; caseMesh.count = 0; scene.add(caseMesh);
    var dummy = new T.Object3D(), CB = new T.Color(0.32, 0.015, 0.02), CD = new T.Color(0.45, 0.43, 0.4);
    // blood decals live on one transparent layer that is repainted when they change
    var DS = 0.5, dcv = cnv(WW * DS, WH * DS), dg = dcv.getContext("2d"), dtex = tex(dcv), decalSig = "", decalT = 0;
    var decalMesh = new T.Mesh(new T.PlaneGeometry(WW, WH), std({ map: dtex, color: 0x9c8a8a, transparent: true, roughness: 0.2, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    decalMesh.rotation.x = -Math.PI / 2; decalMesh.position.set(WW / 2, 0.35, WH / 2); decalMesh.receiveShadow = true; scene.add(decalMesh);
    function paintDecals(G) {
      dg.setTransform(1, 0, 0, 1, 0, 0); dg.clearRect(0, 0, dcv.width, dcv.height); dg.setTransform(DS, 0, 0, DS, 0, 0);
      [[G.decals, art.blood, 70], [G.drops, art.drops, 40]].forEach(function (L) {
        L[0].forEach(function (d) { dg.globalAlpha = Math.max(0.22, 0.9 - (G.time - d.born) / L[2]); dg.save(); dg.translate(d.x, d.y); dg.rotate(d.a); dg.drawImage(L[1][d.i], -d.s / 2, -d.s / 2, d.s, d.s); dg.restore(); });
      });
      dg.globalAlpha = 1; dtex.needsUpdate = true;
    }
    // rain and ground mist
    var RAIN_MAX = 1600, rainPos = new Float32Array(RAIN_MAX * 6), rainGeo = new T.BufferGeometry(), rainSeed = makeRng(31), rainOn = 0;
    rainGeo.setAttribute("position", new T.BufferAttribute(rainPos, 3).setUsage(T.DynamicDrawUsage));
    var rain = new T.LineSegments(rainGeo, new T.LineBasicMaterial({ color: 0x9aaccc, transparent: true, opacity: 0.32, depthWrite: false }));
    rain.frustumCulled = false; scene.add(rain);
    var rainDrops = []; for (var ri = 0; ri < RAIN_MAX; ri++) rainDrops.push({ x: (rainSeed() - 0.5) * 1800, y: rainSeed() * 900, z: (rainSeed() - 0.5) * 1800, v: 1300 + rainSeed() * 500 });
    var mist = []; (function () {
      var t = tex(art.fog), m = new T.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.09, depthWrite: false, color: 0x9fb0c8 }), r = makeRng(55);
      for (var i = 0; i < 10; i++) { var p = new T.Mesh(new T.PlaneGeometry(1, 1), m); p.rotation.x = -Math.PI / 2; var s = 500 + r() * 700; p.scale.set(s, s, 1); p.position.set(r() * WW, 18 + r() * 30, r() * WH); p.userData.v = 6 + r() * 10; scene.add(p); mist.push(p); }
    })();

    // ---------- image-based light: a tiny night street baked into an environment map ----------
    // Gives wet asphalt, car paint, the rifle and skin a soft reflection of lamps and sky.
    (function () {
      var pm = new T.PMREMGenerator(renderer), es = new T.Scene();
      es.background = new T.Color(0x04060a);
      function panel(x, y, z, w, h, hex, k) {
        var m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(hex).multiplyScalar(k), side: T.DoubleSide }));
        m.position.set(x, y, z); m.lookAt(0, 1, 0); es.add(m);
      }
      panel(0, 16, 0, 30, 30, 0x2a3550, 1);       // overcast night sky
      panel(-11, 9, -9, 5, 5, 0xb8c8ee, 2.2);     // moon glow
      panel(13, 5, 4, 3, 1.2, 0xffb070, 7);       // street lamps
      panel(-8, 5, 13, 3, 1.2, 0xffb070, 7);
      panel(4, 4, -14, 8, 6, 0x1a1c22, 1.5);      // lit facades
      panel(0, -8, 0, 40, 40, 0x0b0b0d, 1);       // street
      var rt = pm.fromScene(es, 0.03); pm.dispose();
      scene.environment = rt.texture; scene.environmentIntensity = 0.45;
    })();

    // ---------- post-processing ----------
    // high: MSAA HDR target → ambient occlusion (half res) → bloom → tone map → film grade
    // medium: MSAA HDR target → bloom → tone map → grade (no grain); low: straight to the screen
    var composer = null, grade = null, aoPass = null, bloomPass = null, composerQ = "";
    var GradeShader = {
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVig: { value: 0.42 }, uGrain: { value: 0.035 }, uCA: { value: 0.0012 }, uRes: { value: new T.Vector2(1, 1) } },
      vertexShader: "varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: [
        "uniform sampler2D tDiffuse; uniform float uTime, uVig, uGrain, uCA; uniform vec2 uRes; varying vec2 vUv;",
        "float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }",
        "void main() {",
        "  vec2 d = vUv - 0.5; vec2 o = d * dot(d, d) * uCA * 4.0;",
        "  vec3 c = vec3(texture2D(tDiffuse, vUv - o).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + o).b);",
        "  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));",
        "  c *= mix(vec3(0.93, 0.99, 1.08), vec3(1.05, 1.0, 0.93), smoothstep(0.06, 0.6, l));",
        "  c = mix(vec3(l), c, 0.9);",
        "  float v = smoothstep(1.15, 0.35, length(d * vec2(uRes.x / uRes.y, 1.0)));",
        "  c *= mix(1.0 - uVig, 1.0, v);",
        "  c += (h12(vUv * uRes + fract(uTime * 7.31) * 913.0) - 0.5) * uGrain;",
        "  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);",
        "}"].join("\n")
    };
    function buildComposer(q) {
      if (composer) { composer.dispose(); if (aoPass) aoPass.dispose(); if (bloomPass) bloomPass.dispose(); }
      composer = aoPass = bloomPass = grade = null; composerQ = q;
      if (q === "low" || !T.EffectComposer) return;
      composer = new T.EffectComposer(renderer, new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: q === "high" ? 4 : 2 }));
      composer.addPass(new T.RenderPass(scene, camera));
      if (q === "high" && T.GTAOPass) {
        aoPass = new T.GTAOPass(scene, camera, 2, 2);
        // only solid surfaces cast AO: skip sprites, light cones, rain, decals and anything transparent
        aoPass._overrideVisibility = function () {
          var cache = this._visibilityCache;
          this.scene.traverse(function (o) {
            if (!o.visible) return;
            if (o.isPoints || o.isLine || o.isSprite || o.userData.noAO || (o.material && !Array.isArray(o.material) && o.material.transparent)) { o.visible = false; cache.push(o); }
          });
        };
        var aoSize = aoPass.setSize; // run the AO at half resolution; the blend upsamples it
        aoPass.setSize = function (w, h) { aoSize.call(this, Math.max(1, Math.ceil(w / 2)), Math.max(1, Math.ceil(h / 2))); };
        aoPass.updateGtaoMaterial({ radius: 30, distanceExponent: 1.3, thickness: 16, scale: 1.15, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
        aoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 12 });
        aoPass.blendIntensity = 0.9;
        composer.addPass(aoPass);
      }
      bloomPass = new T.UnrealBloomPass(new T.Vector2(256, 256), q === "high" ? 0.6 : 0.5, 0.55, 0.7);
      composer.addPass(bloomPass);
      composer.addPass(new T.OutputPass());
      grade = new T.ShaderPass(GradeShader);
      grade.uniforms.uGrain.value = q === "high" ? 0.035 : 0;
      composer.addPass(grade);
    }

    // ---------- quality ----------
    var qNow = "", basePR = 1, dyn = 1, ema = 1 / 60, slowT = 0, fastT = 0;
    function setRes() {
      var pr = basePR * dyn;
      renderer.setPixelRatio(pr); renderer.setSize(S.W, S.H, false);
      if (composer) { composer.setPixelRatio(pr); composer.setSize(S.W, S.H); grade.uniforms.uRes.value.set(S.W * pr, S.H * pr); }
    }
    /** Adaptive resolution: drop render scale when frames run long, recover when there is headroom. */
    function adapt(dt) {
      if (!(dt > 0) || dt > 0.25) return;
      ema += (dt - ema) * 0.08;
      if (ema > 1 / 48) { slowT += dt; fastT = 0; } else if (ema < 1 / 57) { fastT += dt; slowT = 0; } else { slowT = fastT = 0; }
      if (slowT > 1.2 && dyn > 0.55) { dyn = Math.max(0.55, dyn - 0.1); slowT = 0; setRes(); }
      else if (fastT > 4 && dyn < 1) { dyn = Math.min(1, dyn + 0.1); fastT = 0; setRes(); }
    }
    function applyQuality() {
      var q = S.quality || "high"; qNow = q;
      var dpr = S.dpr || 1;
      basePR = q === "low" ? Math.min(dpr, 1) * 0.75 : q === "medium" ? Math.min(dpr, 1.15) : Math.min(dpr, 1.5);
      if (composerQ !== q) buildComposer(q);
      dyn = 1; setRes();
      renderer.shadowMap.enabled = q !== "low";
      flash.castShadow = q !== "low"; moon.castShadow = q === "high";
      var size = q === "high" ? 2048 : 1024;
      [flash, moon].forEach(function (l) { if (l.shadow.mapSize.x !== size) { l.shadow.mapSize.set(size, size); if (l.shadow.map) { l.shadow.map.dispose(); l.shadow.map = null; } } });
      lampRig.forEach(function (L) { L.cone.visible = q !== "low"; });
      lampLights.forEach(function (sl, i) { sl.visible = i < (q === "high" ? 4 : q === "medium" ? 3 : 0); });
      rainOn = q === "high" ? RAIN_MAX : q === "medium" ? 700 : 0;
      rain.visible = rainOn > 0; mist.forEach(function (p) { p.visible = q === "high"; });
      groundMat.bumpScale = q === "low" ? 0 : 0.45;
      scene.traverse(function (o) { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { m.needsUpdate = true; }); });
    }

    // ---------- camera ----------
    var view = "iso", yaw = 0, pitch = 0.12, locked = false, camPos = new T.Vector3(), camLook = new T.Vector3(), camInit = false, blend = 0;
    var cross = { x: 0, y: 0 }, aimPt = new T.Vector3(), _v = new T.Vector3(), menuT = 0, tpsDist = 185;
    var ray = new T.Raycaster(), ndc = new T.Vector2(), aimPlane = new T.Plane(new T.Vector3(0, 1, 0), -GUN_H), hit = new T.Vector3();
    function isoScale() { return Math.max(0.7, Math.min(1.35, Math.min(S.W, S.H) / 540)); }
    function blocked(px, pz, cx, cz) { // fraction of the pivot→camera segment that is clear of tall obstacles
      var best = 1, dx = cx - px, dz = cz - pz;
      obstacles.forEach(function (o) {
        if ((o.h3 || 0) < 95) return;
        var x0 = o.x - 10, x1 = o.x + o.w + 10, z0 = o.y - 10, z1 = o.y + o.h + 10, t0 = 0, t1 = 1;
        if (Math.abs(dx) < 1e-6) { if (px < x0 || px > x1) return; } else { var a = (x0 - px) / dx, b = (x1 - px) / dx; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
        if (Math.abs(dz) < 1e-6) { if (pz < z0 || pz > z1) return; } else { var c = (z0 - pz) / dz, e = (z1 - pz) / dz; t0 = Math.max(t0, Math.min(c, e)); t1 = Math.min(t1, Math.max(c, e)); }
        if (t0 <= t1 && t0 < best) best = Math.max(0.15, t0);
      });
      return best;
    }
    var CAM = {}, AIM = { x: 0, y: 0, h: GUN_H, d: 600 }, debugCamera = null;
    var WALLS = [[0, WW, 0, 14], [0, WW, WH - 14, WH], [0, 14, 0, WH], [WW - 14, WW, 0, WH]];
    /** Over-the-shoulder camera from yaw/pitch: position (x, y, z), view direction (dx, dy, dz), pivot distance. */
    function tpsCam(p, o) {
      var fx = Math.cos(yaw), fz = Math.sin(yaw), cp = Math.cos(pitch), spn = Math.sin(pitch);
      var px = p.x - fz * 42, pz = p.y + fx * 42;
      var free = blocked(px, pz, px - fx * cp * tpsDist, pz - fz * cp * tpsDist) * tpsDist;
      o.x = Math.max(22, Math.min(WW - 22, px - fx * cp * free)); o.z = Math.max(22, Math.min(WH - 22, pz - fz * cp * free)); o.y = 104 + spn * free + 8;
      o.dx = fx * cp; o.dy = -spn; o.dz = fz * cp; o.free = free;
      return o;
    }
    /** Distance along the camera ray to where it enters an axis-aligned box (Infinity if it misses). */
    function rayBox(c, x0, x1, y0, y1, z0, z1) {
      var t0 = 0, t1 = Infinity, k, o, d, a, b, s;
      for (k = 0; k < 3; k++) {
        o = k === 0 ? c.x : k === 1 ? c.y : c.z; d = k === 0 ? c.dx : k === 1 ? c.dy : c.dz;
        var lo = k === 0 ? x0 : k === 1 ? y0 : z0, hi = k === 0 ? x1 : k === 1 ? y1 : z1;
        if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return Infinity; continue; }
        a = (lo - o) / d; b = (hi - o) / d; if (a > b) { s = a; a = b; b = s; }
        if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return Infinity;
      }
      return t0;
    }
    function placeCamera(p, dt, shake) {
      var want = new T.Vector3(), look = new T.Vector3();
      if (view === "tps") {
        var c = tpsCam(p, CAM);
        want.set(c.x, c.y, c.z);
        look.set(c.x + c.dx * 100, c.y + c.dy * 100, c.z + c.dz * 100);
      } else {
        var s = isoScale(), vw = S.W / s * 0.9, aspect = S.W / S.H, D = (vw / 2) / (Math.tan(T.MathUtils.degToRad(camera.fov / 2)) * aspect), el = 0.98;
        D = Math.max(700, Math.min(2200, D));
        look.set(p.x, 20, p.y + 30);
        want.set(look.x, look.y + Math.sin(el) * D, look.z + Math.cos(el) * D);
      }
      if (!camInit || dt === 0 && !blend) { camPos.copy(want); camLook.copy(look); camInit = true; }
      var k = blend > 0 ? 1 - Math.exp(-dt * 7) : view === "tps" ? 1 : 1 - Math.exp(-dt * 9);
      if (blend > 0) blend = Math.max(0, blend - dt);
      camPos.lerp(want, k); camLook.lerp(look, k);
      camera.position.copy(camPos);
      if (shake) camera.position.add(_v.set((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake));
      camera.lookAt(camLook);
    }

    // ---------- per-frame ----------
    var menuZ = [{ id: 901, type: "shambler", x: 0, y: 0, angle: 0 }, { id: 902, type: "brute", x: 0, y: 0, angle: 0 }, { id: 903, type: "runner", x: 0, y: 0, angle: 0 }, { id: 904, type: "spitter", x: 0, y: 0, angle: 0 }];
    function render(dt, live) {
      if (!ready) { chars.warmStep(); return; } // shaders are still compiling in the background: paint outfits meanwhile
      chars.beginFrame();
      if (qNow !== S.quality) applyQuality();
      if (live) adapt(dt);
      var G = api.getG(), t = S.time, q = qNow;
      // lamps (with one tired, flickering tube)
      lampRig.forEach(function (L) {
        var f = 0.97 + 0.03 * Math.sin(t * 7 + L.l.ph);
        if (L.flick) { var n = Math.sin(t * 23) * Math.sin(t * 3.1); if (n > 0.85 || (Math.sin(t * 0.9) > 0.97)) f *= 0.15; }
        L.f = f; L.glow.material.opacity = 0.55 * f; L.cone.material.opacity = 0.07; L.bulb.material.color.setScalar(f);
      });
      chars.warmStep();
      var p = null;
      if (!G) {
        menuT += dt;
        var l = lamps[0], a = menuT * 0.07;
        menuZ.forEach(function (z, i) {
          var r = 170 + i * 45, za = i * 1.6 + menuT * 0.03 * (i % 2 ? 1 : -1);
          z.x = l.x + Math.cos(za) * r; z.y = l.y + Math.sin(za) * r; z.angle = za + Math.PI + (i % 2 ? -0.5 : 0.5);
          z.atkT = 0; z.hitT = 0; z.spitT = 1; z.frozen = false;
          chars.animZombie(z, dt, t);
        });
        chars.hidePlayer(); flash.intensity = 0; aura.intensity = 0; muzzle.intensity = 0; beamPool.visible = beamShaft.visible = false;
        camera.position.set(l.x + Math.cos(a) * 520, 210, l.y + Math.sin(a) * 520); camera.lookAt(l.x, 60, l.y); camInit = false;
        decalMesh.visible = false;
      } else {
        p = G.p; decalMesh.visible = true;
        G.zombies.forEach(function (z) { chars.animZombie(z, live, t); });
        for (var ci = G.corpses.length - 1, n = 0; ci >= 0 && n < 24; ci--, n++) chars.animCorpse(G.corpses[ci], live);
        // player: the rifle points at what the crosshair is on (TPS) or slightly down at the ground ahead (iso)
        var gunPitch = view === "tps" ? Math.atan2(83 - AIM.h, Math.max(40, AIM.d)) : 0.1;
        chars.animPlayer(G, p, G.over ? live || dt : live, t, { gunPitch: gunPitch });
        // flashlight: mounted on the rifle, so it follows the muzzle through recoil and reloads
        var flick = 1 + Math.sin(t * 13) * 0.012 + Math.sin(t * 31) * 0.008 + (Math.sin(t * 0.7) > 0.996 ? -0.25 : 0);
        player.lightPt.getWorldPosition(flash.position);
        chars.beamTarget(_f); _f.sub(flash.position).normalize();
        flash.target.position.copy(flash.position).addScaledVector(_f, 520);
        flash.intensity = G.over ? 0 : 1900 * flick;
        beamPool.visible = beamShaft.visible = !G.over;
        beamPool.position.set(p.x + Math.cos(p.angle) * 20, 0.8, p.y + Math.sin(p.angle) * 20); beamPool.rotation.y = -p.angle; beamPool.material.opacity = 0.16 * flick;
        beamShaft.position.copy(flash.position); beamShaft.lookAt(flash.target.position); beamShaft.visible = !G.over && qNow !== "low";
        aura.position.set(p.x, 130, p.y); aura.intensity = 2600;
        if (G.flash > 0) {
          var kf = G.flash / 0.06; player.muzzle.getWorldPosition(muzzle.position); muzzle.intensity = 110000 * kf;
          var fs = glowAt(muzzle.position.x, muzzle.position.y, muzzle.position.z, 16 + Math.random() * 18, 0xffd6a0, 0.95 * kf); fs.material.map = flashTex; fs.material.rotation = Math.random() * 6.28;
          glowAt(muzzle.position.x, muzzle.position.y, muzzle.position.z, 70, 0xff9a40, 0.3 * kf);
        } else muzzle.intensity = 0;
        if (!G.over) { player.lightPt.getWorldPosition(_v); glowAt(_v.x, _v.y, _v.z, 16, 0xfff2dc, 0.75); }
        // bullets, spit, pickups, fx
        G.bullets.forEach(function (b) {
          var tr = tracers.get(), len = 60, sp = Math.hypot(b.vx, b.vy) || 1;
          tr.position.set(b.x - b.vx / sp * len / 2, GUN_H, b.y - b.vy / sp * len / 2); tr.scale.set(len, 1.4, 1.4); tr.rotation.set(0, -Math.atan2(b.vy, b.vx), 0);
          glowAt(b.x, GUN_H, b.y, 14, 0xffc070, 0.6);
        });
        G.spits.forEach(function (s) { var o = spits.get(); o.position.set(s.x, 62, s.y); o.scale.setScalar(4.5); glowAt(s.x, 62, s.y, 46, 0x8cff50, 0.45); });
        G.pickups.forEach(function (pk) {
          if (pk.t < 4 && Math.floor(pk.t * 6) % 2) return;
          var o = pickupPools[pk.kind === "health" ? "health" : "ammo"].get(); o.position.set(pk.x, 13 + Math.sin(t * 3 + pk.bob) * 3, pk.y); o.rotation.y = t * 0.8 + pk.bob;
          glowAt(pk.x, 16, pk.y, 70, pk.kind === "health" ? 0xff6a6a : 0xffc070, 0.22 + 0.1 * Math.sin(t * 3 + pk.bob * 5));
        });
        G.fx.forEach(function (f) {
          if (f.kind === "spark") glowAt(f.x, GUN_H, f.y, 10 + 40 * (f.t / 0.15), 0xffb060, 0.8 * (f.t / 0.15));
          else if (f.kind === "hit") { var s = smokes.get(); s.position.set(f.x, 70, f.y); var k2 = f.t / 0.12; s.scale.setScalar(26 + (1 - k2) * 30); s.material.color.setRGB(0.3, 0.01, 0.015); s.material.opacity = 0.65 * k2; }
        });
        // particles
        var n2 = 0, nc = 0;
        for (var i = 0; i < G.parts.length; i++) {
          var o = G.parts[i];
          if ((o.k === "b" || o.k === "d") && n2 < MAXP) {
            var sc = o.k === "b" ? o.sz * 1.15 : o.sz * 0.9;
            dummy.position.set(o.x, 30 + o.z * 2.2, o.y); dummy.rotation.set(o.x * 0.1, o.y * 0.1, 0); dummy.scale.set(sc, sc * (o.k === "b" ? 1.4 : 1), sc); dummy.updateMatrix();
            partMesh.setMatrixAt(n2, dummy.matrix); partMesh.setColorAt(n2, o.k === "b" ? CB : CD); n2++;
          } else if (o.k === "c" && nc < 260) {
            dummy.position.set(o.x, 1 + o.z * 4, o.y); dummy.rotation.set(Math.PI / 2, o.rot || 0, o.z > 0 ? o.rot : 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
            caseMesh.setMatrixAt(nc++, dummy.matrix);
          } else if (o.k === "s") {
            var sm = smokes.get(); sm.position.set(o.x, GUN_H, o.y); sm.scale.setScalar(o.rad * 2.6); sm.material.color.setRGB(0.75, 0.75, 0.72); sm.material.opacity = 0.22 * Math.max(0, o.t / o.m);
          }
        }
        partMesh.count = n2; partMesh.instanceMatrix.needsUpdate = true; if (partMesh.instanceColor) partMesh.instanceColor.needsUpdate = true;
        caseMesh.count = nc; caseMesh.instanceMatrix.needsUpdate = true;
        // decals
        decalT -= dt;
        var last = G.drops.length ? G.drops[G.drops.length - 1].born : 0, lastD = G.decals.length ? G.decals[G.decals.length - 1].born : 0;
        var sig = G.decals.length + ":" + G.drops.length + ":" + last + ":" + lastD + ":" + Math.floor(G.time / 4);
        if (sig !== decalSig && decalT <= 0) { decalSig = sig; decalT = q === "low" ? 0.8 : q === "medium" ? 0.4 : 0.25; paintDecals(G); }
        placeCamera(p, dt, (G.shake || 0) * (view === "tps" ? 0.5 : 1));
      }
      chars.endFrame();
      tracers.end(); spits.end(); pickupPools.ammo.end(); pickupPools.health.end(); glows.end(); smokes.end();
      if (!G) { partMesh.count = 0; caseMesh.count = 0; }
      // environment that follows the camera
      sky.position.copy(camera.position); stars.position.copy(camera.position);
      moonSpr.position.copy(camera.position).addScaledVector(MOON_DIR, 9000);
      var focus = p ? _v.set(p.x, 0, p.y) : _v.set(lamps[0].x, 0, lamps[0].y);
      assignLampLights(focus.x, focus.z, q === "high" ? 4 : q === "medium" ? 3 : 0);
      moon.target.position.copy(focus); moon.position.copy(focus).addScaledVector(MOON_DIR, 2500);
      scene.fog.density = view === "tps" && G ? 0.00075 : 0.00032;
      if (rainOn) {
        var cx = camera.position.x, cz = camera.position.z, wind = 90, rdt = live || (G ? 0 : dt);
        for (var j = 0; j < RAIN_MAX; j++) {
          var dp = rainDrops[j], o6 = j * 6;
          if (j >= rainOn) { rainPos[o6 + 1] = rainPos[o6 + 4] = -100; continue; }
          dp.y -= dp.v * rdt; dp.x += wind * rdt;
          if (dp.y < 0) dp.y += 900;
          if (dp.x > 900) dp.x -= 1800;
          var wx = cx + dp.x, wz = cz + dp.z;
          rainPos[o6] = wx; rainPos[o6 + 1] = dp.y; rainPos[o6 + 2] = wz;
          rainPos[o6 + 3] = wx - wind * 0.022; rainPos[o6 + 4] = dp.y - 26; rainPos[o6 + 5] = wz;
        }
        rainGeo.attributes.position.needsUpdate = true;
      }
      if (q === "high") mist.forEach(function (m) { m.position.x += m.userData.v * (live || dt * 0.3); if (m.position.x - m.scale.x / 2 > WW) m.position.x = -m.scale.x / 2; });
      if (debugCamera) { var dc = debugCamera; camera.position.set(dc[0] + dc[3], dc[2] + dc[5], dc[1] + dc[4]); camera.lookAt(dc[0], dc[2], dc[1]); }
      if (composer) { grade.uniforms.uTime.value = t % 100; composer.render(dt); }
      else renderer.render(scene, camera);
      // Reveal only after a full frame has rendered, so the few remaining shadow/post shaders compile while hidden.
      if (!shown) { shown = true; requestAnimationFrame(function () { cv.style.opacity = "1"; }); }
      cross.x = S.W / 2; cross.y = S.H / 2; // the TPS camera looks down the screen centre, and the aim ray goes through it
    }

    function project(x, y, h) { _v.set(x, h, y).project(camera); return { x: (_v.x + 1) / 2 * S.W, y: (1 - _v.y) / 2 * S.H, vis: _v.z > -1 && _v.z < 1 }; }

    applyQuality();
    camera.aspect = S.W / Math.max(1, S.H); camera.updateProjectionMatrix();
    // Compile every shader up front, in parallel where the browser supports KHR_parallel_shader_compile,
    // instead of one by one on the first frame (a multi-second freeze); render() waits, then fades the view in.
    //  - With post-processing on, the scene is drawn into the composer's float buffer, where three.js picks
    //    different program variants (no tone mapping, linear output), so compile against that target.
    //  - The AO pass redraws the scene with one normal material: compile its skinned/instanced variants too.
    var ready = false, shown = false;
    function goLive() { ready = true; }
    function compileAll() {
      var prevRT = renderer.getRenderTarget(), jobs = [];
      if (composer) renderer.setRenderTarget(composer.readBuffer);
      try {
        jobs.push(renderer.compileAsync(scene, camera));
        if (aoPass && aoPass.normalMaterial) {
          var nm = aoPass.normalMaterial, swapped = [];
          scene.traverse(function (o) { if (o.isMesh && o.material && !o.userData.noAO) { swapped.push(o, o.material); o.material = nm; } });
          try { jobs.push(renderer.compileAsync(scene, camera)); }
          finally { for (var i = 0; i < swapped.length; i += 2) swapped[i].material = swapped[i + 1]; }
        }
      } finally { renderer.setRenderTarget(prevRT); }
      return Promise.all(jobs);
    }
    try { if (renderer.compileAsync) compileAll().then(goLive, goLive); else goLive(); } catch (e) { goLive(); }
    setTimeout(goLive, 8000);
    return {
      canvas: cv,
      render: render,
      project: project,
      resize: function () { applyQuality(); camera.aspect = S.W / Math.max(1, S.H); camera.updateProjectionMatrix(); },
      get view() { return view; },
      setView: function (v, angle) { view = v === "tps" ? "tps" : "iso"; if (view === "tps" && angle !== undefined) { yaw = angle; pitch = 0.12; } camera.fov = view === "tps" ? 60 : 38; camera.updateProjectionMatrix(); blend = 0.6; },
      get yaw() { return yaw; },
      get locked() { return locked; },
      set locked(v) { locked = !!v; },
      cross: cross,
      turn: function (dy, dp) { yaw += dy; pitch = Math.max(-0.15, Math.min(0.55, pitch + (dp || 0))); },
      /** Mouse without pointer lock: the cursor's distance from centre steers the camera. */
      steer: function (sx, dt) { var o = (sx - S.W / 2) / (S.W / 2); if (Math.abs(o) > 0.18) yaw += (o - Math.sign(o) * 0.18) * 2.4 * dt; },
      /** Third person: cast the ray through the screen centre (where the crosshair is) and face what it hits
          (a zombie, a car, a wall or the ground), so the shot lands under the crosshair. */
      aimAngle: function (p) {
        var c = tpsCam(p, CAM), G = api.getG(), best = 5000, tmin = c.free * 0.8 + 20;
        if (G) G.zombies.forEach(function (z) {
          var r = (z.r || 14) + 4, ox = c.x - z.x, oz = c.z - z.y, a = c.dx * c.dx + c.dz * c.dz, b = ox * c.dx + oz * c.dz, cc = ox * ox + oz * oz - r * r, disc = b * b - a * cc;
          if (disc < 0 || a < 1e-9) return;
          var sq = Math.sqrt(disc), top = chars.headHeight(z.type) + 15;
          [(-b - sq) / a, (-b + sq) / a].forEach(function (t) { if (t > tmin && t < best) { var h = c.y + c.dy * t; if (h >= 0 && h <= top) best = t; } });
        });
        obstacles.forEach(function (o) { var t = rayBox(c, o.x, o.x + o.w, 0, o.h3 || 60, o.y, o.y + o.h); if (t > tmin && t < best) best = t; });
        WALLS.forEach(function (w) { var t = rayBox(c, w[0], w[1], 0, 78, w[2], w[3]); if (t > tmin && t < best) best = t; });
        if (c.dy < -1e-4) { var tg = -c.y / c.dy; if (tg > tmin && tg < best) best = tg; }
        var hx = c.x + c.dx * best, hz = c.z + c.dz * best, hh = c.y + c.dy * best, d = Math.hypot(hx - p.x, hz - p.y);
        if (d < 70) { var fl = Math.hypot(c.dx, c.dz) || 1; hx = p.x + c.dx / fl * 600; hz = p.y + c.dz / fl * 600; hh = GUN_H; d = 600; }
        AIM.x = hx; AIM.y = hz; AIM.h = hh; AIM.d = d; aimPt.set(hx, hh, hz);
        return Math.atan2(hz - p.y, hx - p.x);
      },
      /** True when the WebGL post chain already applies vignette and grain. */
      get post() { return !!composer; },
      /** Point under the cursor at gun height (isometric aiming). */
      pick: function (sx, sy) {
        ndc.set(sx / S.W * 2 - 1, -(sy / S.H * 2 - 1)); ray.setFromCamera(ndc, camera);
        if (ray.ray.intersectPlane(aimPlane, hit)) return { x: hit.x, y: hit.z };
        var d = ray.ray.direction; return { x: camera.position.x + d.x * 2000, y: camera.position.z + d.z * 2000 };
      },
      headHeight: chars.headHeight,
      /** Test hook: point the camera at a world spot (x, y) from a given offset, for close-up screenshots. */
      debugCam: function (x, y, h, ox, oy, oh) { debugCamera = x === undefined ? null : [x, y, h, ox, oy, oh]; }
    };
  };
})();
