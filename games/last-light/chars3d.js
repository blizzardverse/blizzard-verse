/* Last Light — characters for the 3D renderer.
   Each body is one skinned mesh built in code (lofted torso and limbs, a sculpted head, hands with
   fingers, footwear and gear), bound to a 21-bone skeleton and textured from painted atlases
   (colour, normal, roughness/metal, glow). Animation is procedural: a foot-planting gait with
   strafing and stepping on the spot, IK arms and legs, rifle handling with recoil and a full
   magazine change, zombie attacks, hit reactions and falls. Units are metres; each rig's body
   group is scaled to world units. */
(function () {
  "use strict";

  window.LastLightChars = function (E) {
    var T = E.T, scene = E.scene, M = E.M, api = E.api;
    var cnv = E.cnv, noise = E.noise, blot = E.blot, speckle = E.speckle, hash = E.hash;
    var PI = Math.PI, TAU = PI * 2, A = 512;

    // ---------- math ----------
    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
    function lerp(a, b, t) { return a + (b - a) * t; }
    function sstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
    function gauss(x, m, s) { var d = (x - m) / s; return Math.exp(-d * d); }
    function wrapA(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }
    function frac(x) { return x - Math.floor(x); }
    function V(x, y, z) { return new T.Vector3(x || 0, y || 0, z || 0); }
    var XA = V(1, 0, 0), ZA = V(0, 0, 1), FWD = V(0, 0, 1), ONE = V(1, 1, 1), IDENT = new T.Matrix4();
    var _fx = V(), _fy = V(), _fz = V(), _fm = new T.Matrix4();
    /** Rotation whose +Y runs along dir and whose +Z leans toward ref. */
    function frameQ(dir, ref, out) {
      _fy.copy(dir).normalize();
      _fz.copy(ref).addScaledVector(_fy, -ref.dot(_fy));
      if (_fz.lengthSq() < 1e-7) { _fz.set(0, 1, 0).addScaledVector(_fy, -_fy.y); if (_fz.lengthSq() < 1e-7) _fz.set(1, 0, 0); }
      _fz.normalize(); _fx.crossVectors(_fy, _fz);
      _fm.makeBasis(_fx, _fy, _fz);
      return out.setFromRotationMatrix(_fm);
    }
    var _ia = V(), _ib = V();
    /** Two-bone IK: places the middle joint (elbow/knee) toward `pole`. */
    function ik(A0, Tg, L1, L2, pole, mid, end) {
      _ia.subVectors(Tg, A0); var dist = _ia.length();
      if (dist < 1e-5) { _ia.set(0, -1, 0); dist = 1e-5; } else _ia.multiplyScalar(1 / dist);
      dist = clamp(dist, Math.abs(L1 - L2) + 0.02, (L1 + L2) * 0.999);
      end.copy(A0).addScaledVector(_ia, dist);
      var x = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, L1 * L1 - x * x));
      _ib.copy(pole).addScaledVector(_ia, -pole.dot(_ia)); if (_ib.lengthSq() < 1e-8) _ib.set(0, 0, 1); _ib.normalize();
      mid.copy(A0).addScaledVector(_ia, x).addScaledVector(_ib, h);
    }

    // ---------- skeleton ----------
    // Side index 0 is the right side (-X), 1 the left (+X). Body space: +Z forward, +Y up.
    var HIPS = 0, SPINE = 1, CHEST = 2, NECK = 3, HEAD = 4, JAW = 5, SAC = 6, NB = 21, SD = [-1, 1];
    function CLAV(i) { return 7 + i * 4; } function UARM(i) { return 8 + i * 4; } function FARM(i) { return 9 + i * 4; } function HAND(i) { return 10 + i * 4; }
    function THIGH(i) { return 15 + i * 3; } function SHIN(i) { return 16 + i * 3; } function FOOT(i) { return 17 + i * 3; }
    var L_UA = 0.29, L_FA = 0.255, L_TH = 0.425, L_SH = 0.42, ANK = 0.085;
    var HC = V(0, 0.085, 0.024); // head centre relative to the head bone (forward of the neck, as on a real skull)

    var BODY = {
      player: { g: 1.03, sh: 1.05, hip: 1.0, arm: 1.07, leg: 1.04, belly: 0, neck: 1.14, hand: 1.0, head: 1.05, feet: "boot", curl: 1.15 },
      shambler: { g: 1.0, sh: 0.97, hip: 1.03, arm: 0.97, leg: 1.0, belly: 0.6, neck: 1.08, hand: 1.0, head: 1.05, feet: "shoe", curl: 0.5, tails: true, hair: true },
      runner: { g: 0.87, sh: 0.95, hip: 0.95, arm: 0.88, leg: 0.9, belly: -0.4, neck: 1.0, hand: 0.95, head: 1.03, feet: "sneaker", curl: 0.45, hair: true },
      brute: { g: 1.42, sh: 1.26, hip: 1.2, arm: 1.5, leg: 1.38, belly: 1.1, neck: 1.6, hand: 1.32, head: 1.1, feet: "boot", curl: 0.85, armour: true },
      spitter: { g: 0.88, sh: 0.92, hip: 0.95, arm: 0.84, leg: 0.88, belly: 0.2, neck: 1.0, hand: 0.95, head: 1.04, feet: "bare", curl: 0.55, sac: true, hair: true }
    };
    var SIZE = { player: 1.0, shambler: 1.0, runner: 0.97, brute: 1.17, spitter: 0.97 };
    var HEAD_H = { player: 104, shambler: 100, runner: 92, brute: 118, spitter: 86 };

    function bindJoints(b) {
      var J = { hips: V(0, 0.97, 0), spine: V(0, 1.08, 0), chest: V(0, 1.24, 0), neck: V(0, 1.47, 0), head: V(0, 1.575, 0), clav: [], sh: [], el: [], wr: [], hp: [], kn: [], an: [] };
      for (var i = 0; i < 2; i++) {
        var s = SD[i];
        J.clav.push(V(s * 0.022, 1.445, 0.015));
        J.sh.push(V(s * 0.188 * b.sh, 1.425, 0));
        var d1 = V(s * 0.5, -0.86, 0.05).normalize();
        J.el.push(J.sh[i].clone().addScaledVector(d1, L_UA));
        var d2 = d1.clone().add(V(0, 0, 0.2)).normalize();
        J.wr.push(J.el[i].clone().addScaledVector(d2, L_FA));
        J.hp.push(V(s * 0.09 * b.hip, 0.93, 0));
        J.kn.push(V(s * 0.088 * b.hip, 0.93 - L_TH, 0.01));
        J.an.push(V(s * 0.088 * b.hip, ANK, 0));
      }
      return J;
    }
    function armRef(s, out) { return out.set(-s * 0.3, 0.2, 1).normalize(); } // front of the arm (opposite the elbow)
    function bindFrames(J) {
      var P = [], Q = [], d = V(), ref = V(), k;
      for (k = 0; k < NB; k++) { P.push(V()); Q.push(new T.Quaternion()); }
      P[HIPS].copy(J.hips); P[SPINE].copy(J.spine); P[CHEST].copy(J.chest); P[NECK].copy(J.neck); P[HEAD].copy(J.head);
      P[JAW].set(0, J.head.y + 0.03, 0.01); P[SAC].set(0, J.neck.y + 0.06, 0.05);
      for (var i = 0; i < 2; i++) {
        armRef(SD[i], ref);
        P[CLAV(i)].copy(J.clav[i]); frameQ(d.subVectors(J.sh[i], J.clav[i]), FWD, Q[CLAV(i)]);
        P[UARM(i)].copy(J.sh[i]); frameQ(d.subVectors(J.el[i], J.sh[i]), ref, Q[UARM(i)]);
        P[FARM(i)].copy(J.el[i]); frameQ(d.subVectors(J.wr[i], J.el[i]), ref, Q[FARM(i)]);
        P[HAND(i)].copy(J.wr[i]); Q[HAND(i)].copy(Q[FARM(i)]);
        P[THIGH(i)].copy(J.hp[i]); frameQ(d.subVectors(J.kn[i], J.hp[i]), FWD, Q[THIGH(i)]);
        P[SHIN(i)].copy(J.kn[i]); frameQ(d.subVectors(J.an[i], J.kn[i]), FWD, Q[SHIN(i)]);
        P[FOOT(i)].copy(J.an[i]);
      }
      var Mx = [], Inv = [];
      for (k = 0; k < NB; k++) { var m = new T.Matrix4().compose(P[k], Q[k], ONE); Mx.push(m); Inv.push(m.clone().invert()); }
      return { P: P, Q: Q, M: Mx, inv: Inv };
    }

    // ---------- skin weights ----------
    /** W(bone, weight, ...) → [4 bone indices, 4 normalised weights]. */
    function W() {
      var a = arguments, acc = {}, keys = [], i;
      for (i = 0; i < a.length; i += 2) { if (!(a[i + 1] > 1e-4)) continue; if (acc[a[i]] === undefined) { acc[a[i]] = 0; keys.push(a[i]); } acc[a[i]] += a[i + 1]; }
      keys.sort(function (x, y) { return acc[y] - acc[x]; });
      var out = [0, 0, 0, 0, 0, 0, 0, 0], tot = 0;
      for (i = 0; i < 4 && i < keys.length; i++) { out[i] = +keys[i]; out[4 + i] = acc[keys[i]]; tot += acc[keys[i]]; }
      if (tot <= 0) { out[4] = 1; tot = 1; }
      for (i = 4; i < 8; i++) out[i] /= tot;
      return out;
    }
    function WL(a, b, t) { return W(a[0], a[4] * (1 - t), a[1], a[5] * (1 - t), a[2], a[6] * (1 - t), a[3], a[7] * (1 - t), b[0], b[4] * t, b[1], b[5] * t, b[2], b[6] * t, b[3], b[7] * t); }
    function wCurve(keys) {
      return function (x) {
        if (x <= keys[0][0]) return keys[0][1];
        for (var i = 1; i < keys.length; i++) if (x <= keys[i][0]) return WL(keys[i - 1][1], keys[i][1], (x - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]));
        return keys[keys.length - 1][1];
      };
    }

    // ---------- atlas regions (512 px; v runs down the image, textures use flipY = false) ----------
    function RG(x0, y0, x1, y1) { var gt = 2.5; return { x0: x0, y0: y0, x1: x1, y1: y1, u0: (x0 + gt) / A, v0: (y0 + gt) / A, u1: (x1 - gt) / A, v1: (y1 - gt) / A }; }
    function sub(rg, a, b, c, d) { var w = rg.x1 - rg.x0, h = rg.y1 - rg.y0; return RG(rg.x0 + w * a, rg.y0 + h * b, rg.x0 + w * c, rg.y0 + h * d); }
    var REG = {
      face: RG(0, 0, 256, 224), neck: RG(0, 224, 256, 256),
      torso: RG(256, 0, 512, 160), arm: [RG(256, 160, 384, 256), RG(384, 160, 512, 256)],
      hips: RG(0, 256, 256, 300), leg: [RG(0, 300, 128, 512), RG(128, 300, 256, 512)],
      hand: RG(256, 256, 384, 384), shoe: RG(384, 256, 512, 384), hair: RG(256, 384, 384, 512),
      gA: RG(384, 384, 448, 448), gB: RG(448, 384, 512, 448), gC: RG(384, 448, 448, 512), gD: RG(448, 448, 512, 512)
    };
    REG.handF = sub(REG.hand, 0, 0, 0.5, 1); REG.handP = sub(REG.hand, 0.5, 0, 1, 1);
    REG.shaft = sub(REG.shoe, 0, 0, 1, 0.36); REG.foot = sub(REG.shoe, 0, 0.36, 1, 1);
    REG.ear = [sub(REG.face, 0.215, 0.42, 0.285, 0.58), sub(REG.face, 0.715, 0.42, 0.785, 0.58)];
    function PX(rg, u, v) { return [lerp(rg.u0, rg.u1, u) * A, lerp(rg.v0, rg.v1, v) * A]; }

    // ---------- geometry builder ----------
    function Geo(skinned) { this.p = []; this.uv = []; this.si = []; this.sw = []; this.ix = []; this.n = 0; this.sk = skinned !== false; }
    var W0 = W(0, 1);
    Geo.prototype.vert = function (p, u, v, w) {
      this.p.push(p.x, p.y, p.z); this.uv.push(u, v);
      if (this.sk) { w = w || W0; this.si.push(w[0], w[1], w[2], w[3]); this.sw.push(w[4], w[5], w[6], w[7]); }
      return this.n++;
    };
    Geo.prototype.tri = function (a, b, c) { this.ix.push(a, b, c); };
    /** Triangle wound to face away from (cx, cy, cz). */
    Geo.prototype.triOut = function (a, b, c, cx, cy, cz) {
      var P = this.p, ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
      var ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az, vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      var mx = (ax + P[b * 3] + P[c * 3]) / 3 - cx, my = (ay + P[b * 3 + 1] + P[c * 3 + 1]) / 3 - cy, mz = (az + P[b * 3 + 2] + P[c * 3 + 2]) / 3 - cz;
      if (nx * mx + ny * my + nz * mz < 0) this.ix.push(a, c, b); else this.ix.push(a, b, c);
    };
    Geo.prototype.build = function () {
      var g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
      g.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2));
      if (this.sk) { g.setAttribute("skinIndex", new T.Uint16BufferAttribute(this.si, 4)); g.setAttribute("skinWeight", new T.Float32BufferAttribute(this.sw, 4)); }
      g.setIndex(this.ix); g.computeVertexNormals(); smoothSeams(g);
      return g;
    };
    /** Average normals of coincident vertices so UV seams and part joins shade smoothly. */
    function smoothSeams(g) {
      var p = g.attributes.position.array, n = g.attributes.normal.array, map = {}, i, k;
      for (i = 0; i < p.length / 3; i++) { k = Math.round(p[i * 3] * 2e4) + "," + Math.round(p[i * 3 + 1] * 2e4) + "," + Math.round(p[i * 3 + 2] * 2e4); (map[k] || (map[k] = [])).push(i); }
      for (k in map) {
        var L = map[k]; if (L.length < 2) continue;
        var x = 0, y = 0, z = 0, j;
        for (j = 0; j < L.length; j++) { x += n[L[j] * 3]; y += n[L[j] * 3 + 1]; z += n[L[j] * 3 + 2]; }
        var l = Math.hypot(x, y, z) || 1;
        for (j = 0; j < L.length; j++) { n[L[j] * 3] = x / l; n[L[j] * 3 + 1] = y / l; n[L[j] * 3 + 2] = z / l; }
      }
    }
    function sup(c, s, e) { return e === 2 ? 1 : Math.pow(Math.pow(Math.abs(c), e) + Math.pow(Math.abs(s), e), -1 / e); }
    function sgp(v, e) { return v < 0 ? -Math.pow(-v, e) : Math.pow(v, e); }
    var _lp = V();
    /** Lofted tube through rings { c, x, z, rx, rz, e, f (front scale), bk (back scale), off(θ), w, v }. The tube runs along z × x. */
    function loft(G, rings, N, reg, o) {
      o = o || {};
      var all = rings;
      if (o.cap0) all = capRings(rings[0], -1, o.cap0).concat(all);
      if (o.cap1) all = all.concat(capRings(rings[rings.length - 1], 1, o.cap1));
      var base = G.n, i, j;
      for (i = 0; i < all.length; i++) {
        var R = all[i], rg = R.reg || reg;
        for (j = 0; j <= N; j++) {
          var th = j / N * TAU + (o.th0 || 0), c = Math.cos(th), s = Math.sin(th), k = sup(c, s, R.e || 2);
          var off = R.off ? R.off(th) : 0, rx = R.rx * k + off, rz = R.rz * k * (s > 0 ? (R.f || 1) : (R.bk || 1)) + off;
          _lp.copy(R.c).addScaledVector(R.x, c * rx).addScaledVector(R.z, s * rz);
          G.vert(_lp, lerp(rg.u0, rg.u1, j / N), lerp(rg.v0, rg.v1, R.v), typeof R.w === "function" ? R.w(_lp, th) : R.w);
        }
      }
      for (i = 0; i < all.length - 1; i++) for (j = 0; j < N; j++) {
        var a = base + i * (N + 1) + j, b = a + 1, c2 = a + N + 1, d = c2 + 1;
        G.tri(a, c2, b); G.tri(b, c2, d);
      }
    }
    function capRings(R, dir, len) {
      var d = V().crossVectors(R.z, R.x).normalize(), out = [];
      [0.5, 0.95, 1.3, PI / 2].forEach(function (a) {
        var k = Math.cos(a);
        out.push({ c: R.c.clone().addScaledVector(d, Math.sin(a) * len * dir), x: R.x, z: R.z, rx: R.rx * k + 1e-4, rz: R.rz * k + 1e-4, e: R.e, f: R.f, bk: R.bk, w: R.w, v: R.v, reg: R.reg });
      });
      return dir < 0 ? out.reverse() : out;
    }
    /** Rings along a joint chain at arc-length stations; ring frames follow the chain (blended at joints) with +Z toward ref. */
    function chainRings(pts, ref, stations) {
      var segs = [], tot = 0, i;
      for (i = 0; i < pts.length - 1; i++) { var dv = V().subVectors(pts[i + 1], pts[i]), l = dv.length(); segs.push({ a: pts[i], d: dv.normalize(), l: l, s0: tot }); tot += l; }
      return stations.map(function (st) {
        var s = st.s, k = 0;
        while (k < segs.length - 1 && s > segs[k].s0 + segs[k].l) k++;
        var sg = segs[k], c = sg.a.clone().addScaledVector(sg.d, s - sg.s0), dir = sg.d.clone(), bl = 0.045;
        if (k > 0 && s - sg.s0 < bl) dir.lerp(segs[k - 1].d, 0.5 * (1 - Math.max(0, s - sg.s0) / bl)).normalize();
        if (k < segs.length - 1 && sg.s0 + sg.l - s < bl) dir.lerp(segs[k + 1].d, 0.5 * (1 - Math.max(0, sg.s0 + sg.l - s) / bl)).normalize();
        var q = frameQ(dir, ref, new T.Quaternion()), r = {};
        for (var key in st) r[key] = st[key];
        r.c = c; r.x = V(1, 0, 0).applyQuaternion(q); r.z = V(0, 0, 1).applyQuaternion(q);
        return r;
      });
    }
    function xfRings(rings, mx, sc) {
      return rings.map(function (r) {
        var o = {}; for (var k in r) o[k] = r[k];
        o.c = r.c.clone().applyMatrix4(mx); o.x = r.x.clone().transformDirection(mx); o.z = r.z.clone().transformDirection(mx);
        o.rx = r.rx * sc; o.rz = r.rz * sc; return o;
      });
    }
    /** Superellipsoid (exponent 2 = ellipsoid, higher = boxier) placed by matrix mx. */
    function blob(G, mx, hx, hy, hz, ex, reg, w, nu, nv, shape) {
      var base = G.n, p = V(), q = 2 / ex, i, j; nu = nu || 12; nv = nv || 8;
      var cen = V().applyMatrix4(mx);
      for (j = 0; j <= nv; j++) {
        var ph = j / nv * PI, cp = Math.cos(ph), sp = Math.sin(ph);
        for (i = 0; i <= nu; i++) {
          var th = i / nu * TAU - PI, ct = Math.cos(th), st = Math.sin(th);
          p.set(sgp(sp, q) * sgp(st, q) * hx, sgp(cp, q) * hy, sgp(sp, q) * sgp(ct, q) * hz);
          if (shape) shape(p, th, ph);
          p.applyMatrix4(mx);
          G.vert(p, lerp(reg.u0, reg.u1, i / nu), lerp(reg.v0, reg.v1, j / nv), typeof w === "function" ? w(p, th, ph) : w);
        }
      }
      for (j = 0; j < nv; j++) for (i = 0; i < nu; i++) {
        var a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
        G.triOut(a, c, b, cen.x, cen.y, cen.z); G.triOut(b, c, d, cen.x, cen.y, cen.z);
      }
    }
    function mat4(x, y, z, rx, ry, rz) { var m = new T.Matrix4().makeRotationFromEuler(new T.Euler(rx || 0, ry || 0, rz || 0, "YXZ")); m.setPosition(x, y, z); return m; }

    // ---------- body shape ----------
    //            y      rx     rz     zc     front back  exp
    var TORSO = [[0.86, 0.08, 0.062, -0.006, 1, 1, 2], [0.885, 0.136, 0.092, -0.01, 1, 1.2, 2.2], [0.925, 0.162, 0.103, -0.012, 1, 1.24, 2.4],
      [0.965, 0.171, 0.105, -0.01, 1, 1.16, 2.5], [1.005, 0.163, 0.1, -0.005, 1, 1.06, 2.5], [1.045, 0.151, 0.095, 0, 1.02, 1, 2.5],
      [1.09, 0.143, 0.094, 0.006, 1.05, 0.96, 2.4], [1.14, 0.146, 0.097, 0.01, 1.08, 0.95, 2.4], [1.2, 0.156, 0.104, 0.012, 1.08, 0.98, 2.5],
      [1.26, 0.166, 0.111, 0.012, 1.1, 1, 2.6], [1.32, 0.174, 0.115, 0.012, 1.1, 1, 2.7], [1.365, 0.179, 0.11, 0.005, 1.05, 1.02, 2.8],
      [1.4, 0.177, 0.098, -0.005, 1, 1.04, 3], [1.43, 0.152, 0.084, -0.012, 1, 1.05, 2.7], [1.46, 0.118, 0.074, -0.016, 1, 1.04, 2.4], [1.485, 0.08, 0.065, -0.014, 1, 1, 2.1], [1.505, 0.064, 0.06, -0.008, 1, 1, 2]];
    function torsoAt(b, y) {
      var i = 1; while (i < TORSO.length - 1 && TORSO[i][0] < y) i++;
      var a = TORSO[i - 1], c = TORSO[i], t = clamp((y - a[0]) / (c[0] - a[0]), 0, 1), row = [];
      for (var k = 0; k < 7; k++) row.push(lerp(a[k], c[k], t));
      var rx = row[1] * b.g, rz = row[2] * b.g, f = row[4], bk = row[5];
      if (y < 1.03) rx *= 0.5 + 0.5 * b.hip / b.g;
      if (y > 1.35) rx *= b.sh;
      if (y > 1.47) { var nk = sstep(1.47, 1.505, y); rx = lerp(rx, row[1] * b.neck, nk); rz = lerp(rz, row[2] * b.neck, nk); }
      var bel = gauss(y, 1.13, 0.075) * b.belly; f *= 1 + 0.16 * bel; rz *= 1 + 0.05 * bel; rx *= 1 + 0.035 * bel;
      return { rx: rx, rz: rz, zc: row[3] * b.g, f: f, bk: bk, e: row[6] };
    }
    var wTorsoY = wCurve([[0.86, W(HIPS, 1)], [0.98, W(HIPS, 0.85, SPINE, 0.15)], [1.06, W(HIPS, 0.35, SPINE, 0.65)], [1.14, W(SPINE, 0.9, CHEST, 0.1)],
      [1.22, W(SPINE, 0.4, CHEST, 0.6)], [1.3, W(CHEST, 1)], [1.46, W(CHEST, 1)], [1.505, W(CHEST, 0.45, NECK, 0.55)]]);
    function wTorso(p) {
      var w = wTorsoY(p.y), ax = Math.abs(p.x), i = p.x < 0 ? 0 : 1;
      var sh = sstep(0.08, 0.16, ax) * sstep(1.32, 1.4, p.y) * 0.6;
      if (sh > 0) w = WL(w, W(CLAV(i), 1), sh);
      var arm = sstep(0.14, 0.185, ax) * gauss(p.y, 1.36, 0.035) * 0.3;
      if (arm > 0) w = WL(w, W(UARM(i), 1), arm);
      var leg = sstep(0.95, 0.87, p.y) * sstep(0.01, 0.07, ax) * 0.45;
      if (leg > 0) w = WL(w, W(THIGH(i), 1), leg);
      return w;
    }
    var wNeck = wCurve([[1.46, W(CHEST, 0.6, NECK, 0.4)], [1.5, W(CHEST, 0.2, NECK, 0.8)], [1.54, W(NECK, 1)], [1.59, W(NECK, 0.6, HEAD, 0.4)], [1.63, W(NECK, 0.2, HEAD, 0.8)]]);
    function wArm(i) { return wCurve([[-0.07, W(CLAV(i), 0.55, UARM(i), 0.45)], [-0.02, W(CLAV(i), 0.3, UARM(i), 0.7)], [0.05, W(UARM(i), 1)], [0.245, W(UARM(i), 1)], [0.29, W(UARM(i), 0.5, FARM(i), 0.5)], [0.335, W(FARM(i), 1)], [0.5, W(FARM(i), 1)], [0.545, W(FARM(i), 0.6, HAND(i), 0.4)]]); }
    function wLeg(i) { return wCurve([[-0.09, W(HIPS, 0.6, THIGH(i), 0.4)], [-0.03, W(HIPS, 0.3, THIGH(i), 0.7)], [0.06, W(THIGH(i), 1)], [0.375, W(THIGH(i), 1)], [0.425, W(THIGH(i), 0.5, SHIN(i), 0.5)], [0.48, W(SHIN(i), 1)], [0.8, W(SHIN(i), 1)], [0.86, W(SHIN(i), 0.55, FOOT(i), 0.45)]]); }
    //           s      rx     rz     front back
    var ARM = [[-0.07, 0.035, 0.035, 1, 1], [-0.045, 0.051, 0.05, 1, 1], [-0.015, 0.058, 0.057, 1, 1], [0.025, 0.059, 0.056, 1, 1.02], [0.07, 0.054, 0.052, 1.03, 1],
      [0.12, 0.048, 0.049, 1.1, 1], [0.18, 0.045, 0.046, 1.08, 1], [0.24, 0.041, 0.041, 1, 1.03], [0.29, 0.038, 0.039, 1, 1.1],
      [0.33, 0.042, 0.042, 1, 1], [0.38, 0.043, 0.039, 1, 1], [0.45, 0.037, 0.032, 1, 1], [0.51, 0.03, 0.023, 1, 1], [0.545, 0.027, 0.02, 1, 1]];
    var LEG = [[-0.09, 0.07, 0.07, 1, 1], [-0.05, 0.088, 0.09, 1, 1.05], [0, 0.092, 0.094, 1, 1.06], [0.07, 0.088, 0.09, 1, 1.02], [0.15, 0.081, 0.083, 1.02, 1],
      [0.24, 0.073, 0.074, 1.03, 1], [0.32, 0.064, 0.066, 1, 1], [0.38, 0.056, 0.058, 1, 1], [0.425, 0.052, 0.056, 1.06, 1], [0.47, 0.05, 0.054, 1, 1.05],
      [0.53, 0.052, 0.058, 1, 1.18], [0.6, 0.05, 0.056, 1, 1.14], [0.68, 0.044, 0.047, 1, 1.05], [0.76, 0.037, 0.039, 1, 1], [0.82, 0.034, 0.036, 1, 1], [0.86, 0.032, 0.034, 1, 1]];
    //   z (from ankle), half width, top y, sole y  (foot space: ankle at the origin)
    var SHOES = {
      boot: [[-0.076, 0.03, 0.04, -0.083], [-0.064, 0.042, 0.085, -0.085], [-0.03, 0.048, 0.1, -0.085], [0.02, 0.051, 0.058, -0.085], [0.07, 0.053, 0.012, -0.085], [0.12, 0.052, -0.016, -0.085], [0.16, 0.047, -0.03, -0.084], [0.19, 0.037, -0.04, -0.08]],
      shoe: [[-0.07, 0.028, -0.01, -0.083], [-0.06, 0.039, 0.02, -0.085], [-0.03, 0.043, 0.035, -0.085], [0.02, 0.046, 0.028, -0.085], [0.07, 0.047, 0.0, -0.085], [0.12, 0.045, -0.024, -0.084], [0.16, 0.039, -0.04, -0.083], [0.185, 0.028, -0.05, -0.08]],
      sneaker: [[-0.072, 0.032, 0.0, -0.085], [-0.062, 0.042, 0.03, -0.087], [-0.03, 0.046, 0.045, -0.087], [0.02, 0.049, 0.035, -0.087], [0.07, 0.05, 0.005, -0.087], [0.12, 0.049, -0.02, -0.087], [0.16, 0.044, -0.034, -0.086], [0.19, 0.033, -0.045, -0.082]],
      bare: [[-0.062, 0.025, -0.01, -0.085], [-0.05, 0.032, 0.015, -0.085], [-0.02, 0.035, 0.028, -0.085], [0.03, 0.039, 0.01, -0.085], [0.08, 0.043, -0.03, -0.085], [0.13, 0.046, -0.052, -0.085], [0.162, 0.042, -0.062, -0.084], [0.178, 0.032, -0.068, -0.083]]
    };

    function headPt(th, ph, sc, out) {
      var st = Math.sin(th), ct = Math.cos(th), sp = Math.sin(ph), cp = Math.cos(ph);
      var x = sp * st, y = cp, z = sp * ct, rx = 0.075, ry = 0.112, rz = 0.096, low = Math.max(0, -y);
      rx *= 1 - 0.2 * low * low - 0.03 * low;
      if (z < 0) rz *= 1.03;
      var px = x * rx, py = y * ry, pz = z * rz;
      if (py < -0.094) py = -0.094 + (py + 0.094) * 0.3; // flat underside: a jawline instead of an egg
      if (z > 0) pz *= 0.93 + 0.1 * low;
      if (z < 0 && y < -0.2) pz *= 1 - 0.32 * sstep(-0.2, -0.85, y);
      var dn = 0.022 * gauss(th, 0, 0.11) * gauss(ph, 0.585 * PI, 0.045 * PI) + 0.011 * gauss(th, 0, 0.085) * gauss(ph, 0.515 * PI, 0.05 * PI)
        + 0.007 * gauss(th, 0, 0.55) * gauss(ph, 0.435 * PI, 0.03 * PI) - 0.009 * (gauss(th, 0.33, 0.12) + gauss(th, -0.33, 0.12)) * gauss(ph, 0.485 * PI, 0.035 * PI)
        + 0.005 * gauss(th, 0, 0.22) * gauss(ph, 0.665 * PI, 0.022 * PI) + 0.004 * gauss(th, 0, 0.2) * gauss(ph, 0.705 * PI, 0.02 * PI)
        + 0.009 * gauss(th, 0, 0.35) * gauss(ph, 0.785 * PI, 0.05 * PI);
      var rad = 0.006 * (gauss(th, 0.62, 0.2) + gauss(th, -0.62, 0.2)) * gauss(ph, 0.53 * PI, 0.05 * PI) + 0.006 * (gauss(th, 1.25, 0.25) + gauss(th, -1.25, 0.25)) * gauss(ph, 0.7 * PI, 0.08 * PI) + 0.011 * (gauss(th, 1.0, 0.32) + gauss(th, -1.0, 0.32)) * gauss(ph, 0.73 * PI, 0.07 * PI);
      return out.set((px + x * rad) * sc + HC.x, (py + y * rad) * sc + HC.y, (pz + dn + z * rad) * sc + HC.z);
    }
    function buildHead(G, F, b) {
      var mx = F.M[HEAD], nu = 40, nv = 28, base = G.n, p = V(), cen = HC.clone().applyMatrix4(mx), i, j, rg = REG.face;
      for (j = 0; j <= nv; j++) for (i = 0; i <= nu; i++) {
        var th = i / nu * TAU - PI, ph = j / nv * PI;
        headPt(th, ph, b.head, p); p.applyMatrix4(mx);
        var wj = sstep(0.63 * PI, 0.74 * PI, ph) * sstep(-0.2, 0.45, Math.cos(th)) * 0.85, wn = sstep(0.78 * PI, 0.95 * PI, ph) * 0.3;
        G.vert(p, lerp(rg.u0, rg.u1, i / nu), lerp(rg.v0, rg.v1, j / nv), W(HEAD, 1 - wj - wn, JAW, wj, NECK, wn));
      }
      for (j = 0; j < nv; j++) for (i = 0; i < nu; i++) {
        var a = base + j * (nu + 1) + i, b2 = a + 1, c = a + nu + 1, d = c + 1;
        G.triOut(a, c, b2, cen.x, cen.y, cen.z); G.triOut(b2, c, d, cen.x, cen.y, cen.z);
      }
      for (i = 0; i < 2; i++) { // ears
        var s = SD[i], em = mx.clone().multiply(mat4(s * 0.077 * b.head, HC.y - 0.004, HC.z - 0.014, 0.1, s * 0.4, s * -0.08));
        blob(G, em, 0.008, 0.03 * b.head, 0.019 * b.head, 2.2, REG.ear[i], W(HEAD, 1), 10, 7, function (q, th) { if (q.x * s > 0) q.x *= 0.6; });
      }
    }
    /** A shell over the scalp (hair or helmet): rings from the crown down to line(θ), offset outward by off(θ, t). */
    function scalpShell(G, F, b, line, off, reg, tuck) {
      var mx = F.M[HEAD], nu = 36, nv = 9, base = G.n, p = V(), q = V(), cen = HC.clone().applyMatrix4(mx), i, j;
      for (j = 0; j <= nv + 1; j++) for (i = 0; i <= nu; i++) {
        var th = i / nu * TAU - PI, t = Math.min(1, j / nv), ph = t * line(th);
        headPt(th, Math.max(0.02, ph), b.head, p);
        q.copy(p).sub(HC).normalize();
        var o = j > nv ? tuck : off(th, t);
        p.addScaledVector(q, o).applyMatrix4(mx);
        G.vert(p, lerp(reg.u0, reg.u1, i / nu), lerp(reg.v0, reg.v1, t), W(HEAD, 1));
      }
      for (j = 0; j <= nv; j++) for (i = 0; i < nu; i++) {
        var a = base + j * (nu + 1) + i, b2 = a + 1, c = a + nu + 1, d = c + 1;
        G.triOut(a, c, b2, cen.x, cen.y, cen.z); G.triOut(b2, c, d, cen.x, cen.y, cen.z);
      }
    }

    function buildHand(G, F, b, i) {
      var s = SD[i], sc = b.hand, mx = F.M[HAND(i)].clone().multiply(new T.Matrix4().makeScale(sc, sc, sc)), wH = W(HAND(i), 1), wW = W(HAND(i), 0.6, FARM(i), 0.4);
      var mxs = F.M[HAND(i)];
      function lm(x, y, z, rx, ry, rz) { return mxs.clone().multiply(new T.Matrix4().makeScale(sc, sc, sc)).multiply(mat4(x, y, z, rx, ry, rz)); }
      blob(G, lm(0, 0.052, 0), 0.0165, 0.047, 0.042, 3.2, REG.handP, function (p, th, ph) { return ph > 0.72 * PI ? wW : wH; }, 12, 8);
      blob(G, lm(s * 0.004, 0.032, 0.022), 0.015, 0.027, 0.017, 2, REG.handP, wH, 10, 6);
      var FING = [[0.03, [0.043, 0.026, 0.02], 0.0098], [0.01, [0.047, 0.029, 0.021], 0.0101], [-0.01, [0.044, 0.027, 0.02], 0.0094], [-0.028, [0.034, 0.021, 0.018], 0.0083]];
      var axis = V(0, 0, -s), qd = new T.Quaternion();
      FING.forEach(function (fd, k) {
        var z = fd[0], L = fd[1], rad = fd[2], c = b.curl * (1 + (k - 1.5) * 0.1);
        var p = V(0, 0.09 - Math.abs(z) * 0.25, z), d = V(0, 1, 0), pts = [p.clone().addScaledVector(d, -0.012), p.clone()], ang = [0.75, 1.0, 0.7];
        for (var j = 0; j < 3; j++) { qd.setFromAxisAngle(axis, c * ang[j]); d.applyQuaternion(qd); p.addScaledVector(d, L[j]); pts.push(p.clone()); }
        var tot = 0.012 + L[0] + L[1] + L[2], S = [0, 0.012, 0.012 + L[0] * 0.5, 0.012 + L[0], 0.012 + L[0] + L[1] * 0.5, 0.012 + L[0] + L[1], tot - 0.003];
        var R1 = [0.95, 1, 0.97, 0.92, 0.86, 0.82, 0.78];
        var st = S.map(function (sv, n) { return { s: sv, rx: rad * R1[n], rz: rad * R1[n] * 0.88, e: 2, w: wH, v: sv / tot }; });
        loft(G, xfRings(chainRings(pts, ZA, st), mx, sc), 7, REG.handF, { cap1: rad * 0.85 * sc });
      });
      var tb = V(s * 0.008, 0.026, 0.032), td = V(s * 0.3, 0.6, 0.72).normalize(), tp = [tb.clone().addScaledVector(td, -0.016), tb.clone()], bend = V(s * 0.8, 0.5, -0.1).normalize();
      td.lerp(bend, 0.25 * b.curl).normalize(); tb.addScaledVector(td, 0.04); tp.push(tb.clone());
      td.lerp(bend, 0.35 * b.curl).normalize(); tb.addScaledVector(td, 0.032); tp.push(tb.clone());
      var tst = [0, 0.016, 0.036, 0.056, 0.072, 0.085].map(function (sv, n) { var r0 = [0.0112, 0.0118, 0.0112, 0.0104, 0.0096, 0.009][n]; return { s: sv, rx: r0, rz: r0 * 0.85, e: 2, w: wH, v: sv / 0.088 }; });
      loft(G, xfRings(chainRings(tp, V(0, 0.3, -1).normalize(), tst), mx, sc), 7, REG.handF, { cap1: 0.0085 * sc });
    }
    function buildFoot(G, F, b, i) {
      var rows = SHOES[b.feet], mx = F.M[FOOT(i)], w = W(FOOT(i), 1), nx = V(-1, 0, 0), up = V(0, 1, 0), sc = 0.94 + 0.06 * b.leg;
      var rings = rows.map(function (r, n) {
        return { c: V(0, (r[2] + r[3]) / 2, r[0] * sc).applyMatrix4(mx), x: nx, z: up, rx: r[1] * sc, rz: (r[2] - r[3]) / 2, e: 2.7, w: w, v: n / (rows.length - 1) };
      });
      loft(G, rings, 18, REG.foot, { cap0: 0.012, cap1: 0.014 });
    }

    function buildBody(kind) {
      var b = BODY[kind], J = bindJoints(b), F = bindFrames(J), G = new Geo(true), isP = kind === "player", i;
      function ring(y, add, e) { var t = torsoAt(b, y); return { c: V(0, y, t.zc), x: XA, z: ZA, rx: t.rx + add, rz: t.rz + add, f: t.f, bk: t.bk, e: e || t.e, w: wTorso }; }
      // shirt (waist → collar, bottom first so faces point out) and trousers (crotch → waist)
      var yBot = b.tails ? 0.958 : 1.045, yTop = 1.505, shirt = [];
      function vS(y) { return (yTop - y) / (yTop - yBot); }
      if (b.tails) {
        var tk = ring(0.958, -0.006); tk.v = 1; shirt.push(tk);
        var hm = ring(0.966, 0.017); hm.v = vS(0.966); hm.off = function (th) { return 0.004 * Math.sin(th * 7 + 1.3) * Math.sin(th * 3.1 + 0.4); }; shirt.push(hm);
        var t1 = ring(1.0, 0.016); t1.v = vS(1.0); shirt.push(t1);
      }
      TORSO.forEach(function (row) { if (row[0] < 1.044) return; var R = ring(row[0], row[0] > 1.47 ? 0.002 : 0.004); R.v = vS(row[0]); shirt.push(R); });
      loft(G, shirt, 28, REG.torso, { cap1: 0.012 });
      var hips = [];
      TORSO.forEach(function (row) { if (row[0] > 1.046) return; var R = ring(row[0], 0.005); R.v = (1.045 - row[0]) / 0.185; hips.push(R); });
      loft(G, hips, 28, REG.hips, { cap0: 0.03 });
      // neck and head
      var neck = [];
      [1.46, 1.5, 1.54, 1.58, 1.61, 1.635].forEach(function (y) { var k = (y - 1.46) / 0.175; neck.push({ c: V(0, y, -0.016 + k * 0.012), x: XA, z: ZA, rx: 0.056 * b.neck * (1 - 0.06 * k), rz: 0.05 * b.neck, f: 1, bk: 1.06, e: 2, w: wNeck(y), v: 1 - k }); });
      loft(G, neck, 16, REG.neck, { cap1: 0.02 });
      buildHead(G, F, b);
      if (b.hair) scalpShell(G, F, b, function (th) { return (0.3 + 0.33 * Math.pow((1 - Math.cos(th)) / 2, 1.3) + 0.05 * Math.pow(Math.sin(th), 2) + 0.015 * Math.sin(th * 9)) * PI; },
        function (th, t) { return 0.004 + 0.009 * (1 - t) + 0.002 * Math.sin(th * 11 + t * 5); }, REG.hair, 0.0004);
      // arms, hands, legs, feet
      for (i = 0; i < 2; i++) {
        var s = SD[i], ref = armRef(s, V()), wA = wArm(i);
        var ast = ARM.map(function (a) { return { s: a[0], rx: a[1] * b.arm + 0.004, rz: a[2] * b.arm + 0.004, f: a[3], bk: a[4], e: 2, w: wA(a[0]), v: (a[0] + 0.07) / 0.615 }; });
        loft(G, chainRings([J.sh[i], J.el[i], J.wr[i]], ref, ast), 16, REG.arm[i], { cap0: 0.028 });
        buildHand(G, F, b, i);
        var boots = b.feet === "boot", sEnd = boots ? 0.68 : 0.835, wLg = wLeg(i);
        var lst = LEG.filter(function (a) { return a[0] <= sEnd + 1e-6; }).map(function (a) {
          return { s: a[0], rx: a[1] * b.leg + 0.007, rz: a[2] * b.leg + 0.007, f: 1 + (a[3] - 1) * 0.5, bk: 1 + (a[4] - 1) * 0.5, e: 2, w: wLg(a[0]), v: (a[0] + 0.09) / (sEnd + 0.1) };
        });
        var last = lst[lst.length - 1];
        if (boots) {
          lst.push({ s: 0.69, rx: last.rx + 0.012, rz: last.rz + 0.012, e: 2, w: wLg(0.69), v: (0.69 + 0.09) / (sEnd + 0.1) });
          lst.push({ s: 0.705, rx: last.rx - 0.006, rz: last.rz - 0.006, e: 2, w: wLg(0.705), v: 1 });
        } else if (b.feet !== "bare") {
          lst.push({ s: 0.845, rx: last.rx + 0.006, rz: last.rz + 0.006, e: 2, w: wLg(0.845), v: (0.845 + 0.09) / (sEnd + 0.1) });
          lst.push({ s: 0.852, rx: last.rx - 0.008, rz: last.rz - 0.008, e: 2, w: wLg(0.852), v: 1 });
        } else {
          lst.push({ s: 0.86, rx: 0.033 * b.leg, rz: 0.035 * b.leg, e: 2, w: wLg(0.86), v: 1 });
        }
        loft(G, chainRings([J.hp[i], J.kn[i], J.an[i]], FWD, lst), 18, REG.leg[i], { cap0: 0.04 });
        if (boots) {
          var bst = [0.6, 0.66, 0.72, 0.78, 0.83, 0.87].map(function (sv, n) {
            var a = LEG.filter(function (r) { return r[0] <= sv; }).pop();
            return { s: sv, rx: a[1] * b.leg + 0.01, rz: a[2] * b.leg + 0.011, e: 2, w: wLg(sv), v: n / 5 };
          });
          loft(G, chainRings([J.hp[i], J.kn[i], J.an[i]], FWD, bst), 16, REG.shaft);
        }
        buildFoot(G, F, b, i);
      }
      if (isP) buildPlayerGear(G, F, J, b);
      if (b.armour) buildArmour(G, F, J, b);
      if (b.sac) {
        blob(G, F.M[SAC].clone().multiply(mat4(0, -0.012, 0.026)), 0.052, 0.042, 0.048, 2, REG.gA, W(SAC, 1), 14, 10);
        [[0.11, 1.41, -0.085], [-0.09, 1.37, -0.095], [0.03, 1.3, -0.105]].forEach(function (pp, n) {
          var rr = 0.011 + n * 0.003; blob(G, mat4(pp[0] * b.g, pp[1], pp[2] * b.g), rr, rr * 0.8, rr, 2, REG.gA, wTorso, 8, 6);
        });
      }
      var geo = G.build();
      geo.boundingSphere = new T.Sphere(V(0, 0.9, 0), 1.3);
      return { geo: geo, J: J, F: F };
    }
    function vestRing(b, y, add, e, w) { var t = torsoAt(b, y); return { c: V(0, y, t.zc), x: XA, z: ZA, rx: t.rx + add, rz: t.rz + add * 1.15, f: 1 + (t.f - 1) * 0.4, bk: t.bk, e: e, w: w || wTorso }; }
    function buildPlayerGear(G, F, J, b) {
      // plate carrier, belt, pouches, pack, holster, knee pads and a helmet with a headset
      var vest = [[1.085, -0.004], [1.09, 0.024], [1.15, 0.026], [1.22, 0.027], [1.3, 0.029], [1.36, 0.028], [1.392, 0.02], [1.398, -0.004]];
      loft(G, vest.map(function (r, n) { var R = vestRing(b, r[0], r[1], 3.4); R.v = n / (vest.length - 1); return R; }), 28, REG.gA);
      var belt = [[1.016, -0.003], [1.02, 0.013], [1.064, 0.013], [1.068, -0.003]];
      loft(G, belt.map(function (r, n) { var R = vestRing(b, r[0], r[1], 2.6); R.v = n / 3; return R; }), 28, REG.gC);
      function front(y, add) { var t = torsoAt(b, y); return t.zc + t.rz * (1 + (t.f - 1) * 0.4) + add; }
      for (var k = 0; k < 3; k++) {
        var px = (k - 1) * 0.075, pz = front(1.17, 0.026) + 0.02;
        blob(G, mat4(px, 1.17, pz), 0.033, 0.058, 0.021, 5, REG.gA, wTorso, 10, 6);
        blob(G, mat4(px, 1.228, pz + 0.004, 0.25), 0.034, 0.008, 0.023, 4, REG.gA, wTorso, 8, 4);
      }
      blob(G, mat4(0, 1.3, front(1.3, 0.029) + 0.012), 0.07, 0.038, 0.013, 5, REG.gA, wTorso, 10, 6);
      var sx = torsoAt(b, 1.2).rx;
      blob(G, mat4(sx + 0.03, 1.2, -0.02), 0.022, 0.062, 0.03, 5, REG.gC, wTorso, 8, 6);
      blob(G, mat4(sx + 0.035, 1.27, -0.02), 0.004, 0.06, 0.004, 2, REG.gC, wTorso, 4, 4); // antenna stub
      blob(G, mat4(-sx - 0.028, 1.17, -0.04), 0.03, 0.05, 0.04, 4, REG.gA, wTorso, 8, 6);
      var bz = torsoAt(b, 1.24), back = bz.zc - bz.rz * bz.bk - 0.028;
      blob(G, mat4(0, 1.24, back - 0.065), 0.14, 0.19, 0.065, 4, REG.gA, W(CHEST, 0.85, SPINE, 0.15), 14, 10);
      blob(G, mat4(0, 1.42, back - 0.07, -0.2), 0.12, 0.03, 0.05, 3, REG.gA, W(CHEST, 1), 10, 6);
      blob(G, mat4(0, 1.044, front(1.044, 0.013) + 0.006), 0.024, 0.02, 0.006, 4, REG.gC, wTorso, 6, 4);
      blob(G, mat4(0.135 * b.hip, 0.985, -0.085), 0.045, 0.05, 0.03, 4, REG.gA, W(HIPS, 1), 8, 6);
      for (var i = 0; i < 2; i++) {
        var s = SD[i], zf = front(1.395, 0.02), zb = -(torsoAt(b, 1.395).rz * 1.04 + 0.02);
        var sp = [V(s * 0.1, 1.39, zf), V(s * 0.118, 1.458, zf * 0.55), V(s * 0.122, 1.485, 0), V(s * 0.118, 1.458, zb * 0.55), V(s * 0.1, 1.39, zb)];
        var stt = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.29].map(function (sv, n) { return { s: sv, rx: 0.009, rz: 0.028, e: 4, w: function (p) { return WL(wTorso(p), W(CLAV(i), 1), 0.4 * sstep(1.4, 1.46, p.y)); }, v: n / 6 }; });
        loft(G, chainRings(sp, XA, stt), 8, REG.gA);
        blob(G, F.M[SHIN(i)].clone().multiply(mat4(0, 0.012, 0.062 * b.leg)), 0.047, 0.055, 0.02, 3, REG.gC, W(SHIN(i), 0.6, THIGH(i), 0.4), 10, 6);
      }
      blob(G, F.M[THIGH(0)].clone().multiply(mat4(0.095 * b.leg, 0.14, 0.01)), 0.022, 0.075, 0.045, 4, REG.gC, W(THIGH(0), 1), 8, 6);
      // helmet: shell, rim, NVG mount, rails, battery pouch and ear cups
      scalpShell(G, F, b, function (th) { var c = Math.cos(th); return (0.37 + 0.15 * Math.pow(Math.sin(th), 2) * (c > 0 ? 1 : 0.5) + (c < 0 ? 0.26 * -c : 0)) * PI; },
        function (th, t) { return 0.022 + 0.009 * (1 - t); }, REG.gB, 0.004);
      var hm = F.M[HEAD];
      blob(G, hm.clone().multiply(mat4(0, HC.y + 0.075, HC.z + 0.106, -0.5)), 0.022, 0.017, 0.01, 5, REG.gC, W(HEAD, 1), 8, 6);
      blob(G, hm.clone().multiply(mat4(0, HC.y + 0.012, HC.z - 0.118, 0.3)), 0.034, 0.022, 0.012, 4, REG.gA, W(HEAD, 1), 8, 6);
      for (i = 0; i < 2; i++) {
        var s2 = SD[i];
        blob(G, hm.clone().multiply(mat4(s2 * 0.1, HC.y + 0.03, HC.z - 0.005, 0, 0, s2 * -0.25)), 0.006, 0.012, 0.055, 6, REG.gC, W(HEAD, 1), 6, 4);
        blob(G, hm.clone().multiply(mat4(s2 * 0.083, HC.y - 0.006, HC.z - 0.012)), 0.019, 0.033, 0.029, 3, REG.gC, W(HEAD, 1), 10, 8);
        blob(G, hm.clone().multiply(mat4(s2 * 0.09, HC.y + 0.04, HC.z - 0.01)), 0.006, 0.04, 0.008, 3, REG.gC, W(HEAD, 1), 6, 6);
      }
    }
    function buildArmour(G, F, J, b) {
      var plate = [[1.115, -0.004], [1.12, 0.03], [1.2, 0.034], [1.3, 0.036], [1.38, 0.034], [1.41, 0.022], [1.415, -0.004]];
      loft(G, plate.map(function (r, n) { var R = vestRing(b, r[0], r[1], 3.0); R.v = n / (plate.length - 1); return R; }), 28, REG.gA);
      var belt = [[1.02, -0.003], [1.024, 0.014], [1.07, 0.014], [1.074, -0.003]];
      loft(G, belt.map(function (r, n) { var R = vestRing(b, r[0], r[1], 2.6); R.v = n / 3; return R; }), 28, REG.gC);
      for (var i = 0; i < 2; i++) {
        var s = SD[i];
        blob(G, mat4(J.sh[i].x + s * 0.035, J.sh[i].y + 0.03, 0, 0, 0, s * -0.45), 0.08, 0.045, 0.085, 2.4, REG.gB, W(CLAV(i), 0.55, UARM(i), 0.45), 14, 8, function (p) { if (p.y < 0) p.y *= 0.3; });
        var fst = [0.36, 0.4, 0.46, 0.5].map(function (sv, n) { var a = ARM.filter(function (r) { return r[0] <= sv; }).pop(); return { s: sv, rx: a[1] * b.arm + (n === 0 || n === 3 ? 0.002 : 0.012), rz: a[2] * b.arm + (n === 0 || n === 3 ? 0.002 : 0.012), e: 3, w: W(FARM(i), 1), v: n / 3 }; });
        loft(G, chainRings([J.sh[i], J.el[i], J.wr[i]], armRef(s, V()), fst), 14, REG.gB);
        blob(G, F.M[SHIN(i)].clone().multiply(mat4(0, 0.015, 0.06 * b.leg)), 0.055, 0.065, 0.024, 3, REG.gB, W(SHIN(i), 0.6, THIGH(i), 0.4), 10, 6);
      }
    }

    // ---------- rifle (non-skinned, shares the player's material) ----------
    function cylZ(G, x, y, z0, z1, r0, r1, N, reg, caps, e) {
      var rings = [{ c: V(x, y, z0), x: V(-1, 0, 0), z: V(0, 1, 0), rx: r0, rz: r0, e: e || 2, v: 0 }, { c: V(x, y, z1), x: V(-1, 0, 0), z: V(0, 1, 0), rx: r1, rz: r1, e: e || 2, v: 1 }];
      loft(G, rings, N, reg, caps ? { cap0: r0 * 0.3, cap1: r1 * 0.3 } : null);
    }
    function buildRifle() {
      var G = new Geo(false), C = REG.gC, D = REG.gD;
      function bx(x, y, z, hx, hy, hz, e, reg, rx, nu, nv, shape) { blob(G, mat4(x, y, z, rx || 0), hx, hy, hz, e, reg, null, nu || 10, nv || 6, shape); }
      bx(0, -0.008, 0.085, 0.02, 0.055, 0.085, 4, D, 0, 12, 8, function (p) { var k = clamp((p.z + 0.085) / 0.17, 0, 1); p.y = p.y * lerp(1, 0.5, k) + k * 0.02; });
      bx(0, -0.01, 0.008, 0.021, 0.062, 0.009, 5, C);
      cylZ(G, 0, 0.028, 0.14, 0.28, 0.015, 0.015, 12, C, false);
      bx(0, 0.004, 0.37, 0.016, 0.028, 0.1, 6, C, 0, 10, 6);
      bx(0, 0.048, 0.375, 0.017, 0.02, 0.105, 6, C, 0, 10, 6);
      bx(0, 0.073, 0.42, 0.011, 0.006, 0.17, 8, C, 0, 8, 4);
      bx(0, -0.04, 0.415, 0.018, 0.035, 0.034, 6, C);
      bx(0, -0.062, 0.29, 0.014, 0.05, 0.021, 3, D, 0.35);
      bx(0, -0.046, 0.335, 0.004, 0.006, 0.03, 4, C);
      bx(0.0, 0.06, 0.268, 0.02, 0.006, 0.008, 5, C);
      cylZ(G, 0, 0.036, 0.47, 0.78, 0.027, 0.027, 8, D, true, 2);
      bx(0, 0.066, 0.62, 0.008, 0.005, 0.15, 8, C, 0, 6, 4);
      cylZ(G, 0, 0.036, 0.77, 0.865, 0.0095, 0.0095, 10, C, false);
      cylZ(G, 0, 0.036, 0.86, 0.918, 0.0135, 0.013, 10, C, true);
      bx(0, 0.0, 0.62, 0.01, 0.016, 0.02, 4, C);
      bx(0, 0.088, 0.75, 0.005, 0.016, 0.006, 4, C);
      bx(0, 0.09, 0.372, 0.012, 0.014, 0.032, 5, C);
      cylZ(G, 0, 0.112, 0.33, 0.415, 0.019, 0.019, 14, C, true);
      bx(0, 0.088, 0.3, 0.006, 0.016, 0.006, 4, C);
      cylZ(G, -0.031, 0.026, 0.66, 0.755, 0.013, 0.0135, 12, C, true);
      bx(-0.02, 0.03, 0.7, 0.008, 0.008, 0.02, 4, C);
      return G.build();
    }
    function buildMag() {
      var G = new Geo(false), pts = [V(0, 0.006, 0), V(0, -0.09, 0.008), V(0, -0.18, 0.032)];
      var st = [0, 0.05, 0.1, 0.15, 0.19].map(function (sv, n) { return { s: sv, rx: 0.0125, rz: 0.031, e: 6, v: n / 4 }; });
      loft(G, chainRings(pts, V(0, 0, -1), st), 12, REG.gC, { cap0: 0.004 });
      blob(G, mat4(0, -0.188, 0.036, 0.25), 0.015, 0.008, 0.036, 5, REG.gC, null, 8, 4);
      return G.build();
    }

    // ---------- looks ----------
    var VAR = {
      player: [{ style: "player", top: "#8a7d5e", pants: "#8a7d5e", shoes: "#6e5a40", skin: "#b88a6a", hair: "#2a2119", eye: "#4b3624", gear: "#4a4e37", helmet: "#6f6248" }],
      shambler: [
        { style: "office", top: "#d6d1c2", pants: "#3a3d43", shoes: "#141414", skin: "#8f9a86", hair: "#3a2c20", tie: "#5a1a22", sleeve: 0.56 },
        { style: "hoodie", top: "#3b4a3a", pants: "#34465c", shoes: "#7c7b78", skin: "#9aa08c", hair: "#1e1a16", sleeve: 1, jeans: true },
        { style: "hivis", top: "#5b5e5f", pants: "#5a4a36", shoes: "#4a3524", skin: "#87917f", hair: null, sleeve: 0.33, vest: "#d4a11e" },
        { style: "police", top: "#26303f", pants: "#1f2733", shoes: "#101010", skin: "#a09a88", hair: "#2e261d", sleeve: 1 },
        { style: "scrubs", top: "#3e7a78", pants: "#3e7a78", shoes: "#c9c7c0", skin: "#9aa08c", hair: "#8a6a3a", sleeve: 0.33, vneck: true },
        { style: "flannel", top: "#7a2a24", pants: "#2f3e55", shoes: "#4a3322", skin: "#7f8b7b", hair: "#4a4036", sleeve: 0.6, plaid: true, jeans: true, beard: true }
      ],
      runner: [
        { style: "tank", top: "#6d7073", pants: "#1b1c1f", shoes: "#c8c2b8", accent: "#c04a2a", skin: "#a39d8c", hair: "#2a221b", sleeve: 0 },
        { style: "tank", top: "#7c2a2a", pants: "#2a2d33", shoes: "#9da3a8", accent: "#2f6fb0", skin: "#9b9584", hair: null, sleeve: 0, shorts: true },
        { style: "track", top: "#23324d", pants: "#23324d", shoes: "#dad6cf", accent: "#d8d8d8", skin: "#a39d8c", hair: "#55504a", sleeve: 1, stripes: true },
        { style: "tank", top: "#3c4a2c", pants: "#121214", shoes: "#3b3e42", accent: "#d6c13a", skin: "#958f7e", hair: "#1e1a16", sleeve: 0 }
      ],
      brute: [
        { style: "riot", top: "#25282b", pants: "#1d1f22", shoes: "#121212", skin: "#7d7a72", hair: null, sleeve: 1, gear: "#1f2124", plate: "#4c5156" },
        { style: "overalls", top: "#4f6480", pants: "#4a607c", shoes: "#3a2a1e", skin: "#857f74", hair: null, sleeve: 0, gear: "#3d3428", plate: "#6a5a48", jeans: true },
        { style: "prison", top: "#b0602c", pants: "#b0602c", shoes: "#c9c4bb", skin: "#7a776d", hair: "#1e1a16", sleeve: 0.33, gear: "#26282b", plate: "#55595e" }
      ],
      spitter: [
        { style: "gown", top: "#8ea6b4", pants: null, shoes: null, skin: "#9aa577", hair: "#3a3a30", sleeve: 0.33, print: true },
        { style: "rags", top: "#4c5240", pants: "#3a3a32", shoes: null, skin: "#8e9a6a", hair: null, sleeve: 0.5 },
        { style: "gown", top: "#c4c1b2", pants: null, shoes: null, skin: "#a1a982", hair: "#55504a", sleeve: 0.33 }
      ]
    };

    // ---------- painting ----------
    function rgbS(hex) { var n = parseInt(hex.slice(1), 16); return (n >> 16) + "," + ((n >> 8) & 255) + "," + (n & 255); }
    function shade(hex, k) { var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, t = k < 0 ? 0 : 255, p = Math.abs(k); return "rgb(" + Math.round(r + (t - r) * p) + "," + Math.round(g + (t - g) * p) + "," + Math.round(b + (t - b) * p) + ")"; }
    function clipR(g, rg) { g.save(); g.beginPath(); g.rect(rg.x0, rg.y0, rg.x1 - rg.x0, rg.y1 - rg.y0); g.clip(); }
    function fillR(g, rg, col) { g.fillStyle = col; g.fillRect(rg.x0, rg.y0, rg.x1 - rg.x0, rg.y1 - rg.y0); }
    var GRAIN = (function () { var c = cnv(128, 128), g = c.getContext("2d"); speckle(g, 128, 128, makeRng(4242), 1500, 1); return c; })();
    /** Fine fibre/pore grain: one shared speckle tile laid over a region as a pattern (cheap). */
    function grainR(g, rg, r, a) {
      clipR(g, rg); g.globalAlpha = a; g.fillStyle = g.createPattern(GRAIN, "repeat");
      var ox = Math.floor(r() * 128), oy = Math.floor(r() * 128); g.translate(-ox, -oy);
      g.fillRect(rg.x0 + ox, rg.y0 + oy, rg.x1 - rg.x0, rg.y1 - rg.y0); g.restore();
    }
    function texR(g, rg, r, amt, cells) {
      clipR(g, rg); var w = rg.x1 - rg.x0, h = rg.y1 - rg.y0; g.translate(rg.x0, rg.y0);
      noise(g, w, h, r, cells || 5, 0.4 * amt); noise(g, w, h, r, 24, 0.25 * amt); noise(g, w, h, r, 90, 0.16 * amt);
      g.restore();
      grainR(g, rg, r, 0.09 * amt);
    }
    function stain(g, x, y, rad, r, col, a) { for (var i = 0; i < 6; i++) blot(g, x + (r() - 0.5) * rad, y + (r() - 0.5) * rad * 0.8, rad * (0.35 + r() * 0.5), col, (a * (0.5 + r() * 0.5)).toFixed(3)); }
    function bloodAt(g, x, y, rad, r, drip) {
      stain(g, x, y, rad, r, "62,7,9", 0.8); stain(g, x, y, rad * 0.55, r, "34,3,5", 0.7);
      for (var k = 0; k < (drip || 0); k++) {
        var dx = x + (r() - 0.5) * rad, dl = 6 + r() * rad * 1.6, dg = g.createLinearGradient(0, y, 0, y + dl);
        dg.addColorStop(0, "rgba(50,5,7,0.8)"); dg.addColorStop(1, "rgba(50,5,7,0)"); g.fillStyle = dg; g.fillRect(dx, y, 1 + r() * 1.5, dl);
      }
    }
    function folds(g, rg, r, n, a) {
      clipR(g, rg); var w = rg.x1 - rg.x0;
      for (var i = 0; i < n; i++) {
        var y = rg.y0 + r() * (rg.y1 - rg.y0), h = 2 + r() * 5, x = rg.x0 + r() * w * 0.7, gr = g.createLinearGradient(0, y - h, 0, y + h);
        gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.5, "rgba(0,0,0," + (a * (0.5 + r())).toFixed(3) + ")"); gr.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = gr; g.fillRect(x, y - h, w * (0.25 + r() * 0.6), h * 2);
        g.fillStyle = "rgba(255,255,255," + (a * 0.3).toFixed(3) + ")"; g.fillRect(x, y + h * 0.6, w * 0.3, 1);
      }
      g.restore();
    }
    function seamU(g, rg, u, a) { var x = PX(rg, u, 0)[0]; g.fillStyle = "rgba(0,0,0," + a + ")"; g.fillRect(x - 0.6, rg.y0, 1.3, rg.y1 - rg.y0); g.fillStyle = "rgba(255,255,255," + a * 0.35 + ")"; g.fillRect(x + 1, rg.y0, 0.8, rg.y1 - rg.y0); }
    function seamV(g, rg, v, a) { var y = PX(rg, 0, v)[1]; g.fillStyle = "rgba(0,0,0," + a + ")"; g.fillRect(rg.x0, y - 0.6, rg.x1 - rg.x0, 1.3); g.fillStyle = "rgba(255,255,255," + a * 0.35 + ")"; g.fillRect(rg.x0, y + 1, rg.x1 - rg.x0, 0.8); }
    function mottle(g, rg, r, amt) {
      clipR(g, rg); var w = rg.x1 - rg.x0, h = rg.y1 - rg.y0, i;
      for (i = 0; i < 8 * amt; i++) blot(g, rg.x0 + r() * w, rg.y0 + r() * h, 8 + r() * 22, r() < 0.5 ? "70,44,78" : "58,74,44", 0.22);
      g.lineWidth = 0.8;
      for (i = 0; i < 16 * amt; i++) {
        var x = rg.x0 + r() * w, y = rg.y0 + r() * h, a = r() * 6.28; g.strokeStyle = "rgba(52,30,72," + (0.2 + r() * 0.25).toFixed(3) + ")"; g.beginPath(); g.moveTo(x, y);
        for (var k = 0; k < 7; k++) { a += (r() - 0.5) * 1.3; x += Math.cos(a) * 4; y += Math.sin(a) * 4; g.lineTo(x, y); }
        g.stroke();
      }
      for (i = 0; i < 3 * amt; i++) { var sx = rg.x0 + r() * w, sy = rg.y0 + r() * h, sr = 2 + r() * 5; blot(g, sx, sy, sr * 2, "120,92,40", 0.3); blot(g, sx, sy, sr, "74,8,10", 0.85); }
      g.restore();
    }
    function skinArea(g, x, y, w, h, Vr, r, zom) { var rg = RG(x - 2.5, y - 2.5, x + w + 2.5, y + h + 2.5); fillR(g, rg, Vr.skin); texR(g, rg, r, 0.9); if (zom) mottle(g, rg, r, 0.5); }
    function camo(g, rg, r) {
      clipR(g, rg); var w = rg.x1 - rg.x0, h = rg.y1 - rg.y0;
      if ("filter" in g) g.filter = "blur(0.7px)";
      [["#6b6a45", 0.8], ["#5a4a33", 0.7], ["#a39673", 0.6], ["#3f4330", 0.5]].forEach(function (c) {
        for (var i = 0; i < w * h / 520 * c[1]; i++) {
          var x = rg.x0 + r() * w, y = rg.y0 + r() * h, s = 3 + r() * 7; g.fillStyle = c[0]; g.beginPath();
          for (var a = 0; a < 6.28; a += 0.7) { var rr = s * (0.55 + r() * 0.6); g.lineTo(x + Math.cos(a) * rr * 1.5, y + Math.sin(a) * rr); }
          g.fill();
        }
      });
      g.filter = "none"; g.restore();
    }
    function plaid(g, rg, base) {
      fillR(g, rg, base); clipR(g, rg); var w = rg.x1 - rg.x0, h = rg.y1 - rg.y0, x, y;
      g.globalAlpha = 0.5;
      for (x = rg.x0; x < rg.x1; x += 13) { g.fillStyle = "#141414"; g.fillRect(x, rg.y0, 5, h); g.fillStyle = "#c9b27a"; g.fillRect(x + 8, rg.y0, 1.2, h); }
      for (y = rg.y0; y < rg.y1; y += 13) { g.fillStyle = "#141414"; g.fillRect(rg.x0, y, w, 5); g.fillStyle = "#c9b27a"; g.fillRect(rg.x0, y + 8, w, 1.2); }
      g.globalAlpha = 1; g.restore();
    }
    function zombieWear(g, rg, r, n, skinV) {
      clipR(g, rg); var w = rg.x1 - rg.x0, h = rg.y1 - rg.y0, i;
      for (i = 0; i < n; i++) stain(g, rg.x0 + r() * w, rg.y0 + r() * h, 6 + r() * 16, r, "56,44,30", 0.35);
      for (i = 0; i < n * 0.8; i++) bloodAt(g, rg.x0 + r() * w, rg.y0 + r() * h * 0.8, 5 + r() * 14, r, 3);
      for (i = 0; i < n * 0.35; i++) { // tears showing skin
        var hx = rg.x0 + r() * w, hy = rg.y0 + r() * h, hr = 2.5 + r() * 5;
        g.fillStyle = "rgba(20,14,12,0.9)"; g.beginPath(); for (var a = 0; a < 6.28; a += 0.6) { var rr = hr * (0.6 + r() * 0.6) + 1.2; g.lineTo(hx + Math.cos(a) * rr * 1.3, hy + Math.sin(a) * rr); } g.fill();
        g.fillStyle = skinV; g.beginPath(); for (a = 0; a < 6.28; a += 0.6) { rr = hr * (0.5 + r() * 0.5); g.lineTo(hx + Math.cos(a) * rr * 1.3, hy + Math.sin(a) * rr); } g.fill();
      }
      g.restore();
    }

    function paintFace(g, kind, Vr, r) {
      var rg = REG.face, zom = kind !== "player", kx = (rg.u1 - rg.u0) * A / TAU, ky = (rg.v1 - rg.v0) * A / PI;
      function at(th, ph) { return PX(rg, (th + PI) / TAU, ph / PI); }
      clipR(g, rg);
      var p = at(0, 0.6 * PI);
      if (!zom) {
        [-1, 1].forEach(function (s) { var c = at(s * 0.6, 0.56 * PI); blot(g, c[0], c[1], 9, "170,80,70", 0.14); });
        var nt = at(0, 0.58 * PI); blot(g, nt[0], nt[1], 5, "160,70,60", 0.18);
        // stubble along the jaw and upper lip
        for (var i = 0; i < 1400; i++) {
          var th = (r() - 0.5) * 2.6, ph = (0.6 + r() * 0.24) * PI, q = at(th, ph);
          if (Math.abs(th) < 0.22 && ph < 0.71 * PI && ph > 0.655 * PI) continue;
          if (ph < 0.64 * PI && Math.abs(th) > 0.25 && Math.abs(th) < 0.9) continue;
          g.fillStyle = "rgba(40,30,24," + (0.1 + r() * 0.18).toFixed(3) + ")"; g.fillRect(q[0], q[1], 1, 1);
        }
      } else {
        mottle(g, rg, r, 0.6);
        [-1, 1].forEach(function (s) { var c = at(s * 0.55, 0.58 * PI); blot(g, c[0], c[1], 10, "60,40,60", 0.25); });
      }
      if (Vr.beard) for (var b2 = 0; b2 < 1600; b2++) { var tb = (r() - 0.5) * 2.4, pb = (0.64 + r() * 0.2) * PI, qb = at(tb, pb); if (Math.abs(tb) < 0.18 && pb < 0.71 * PI) continue; g.fillStyle = "rgba(" + rgbS(Vr.hair || "#3a2c20") + "," + (0.35 + r() * 0.4).toFixed(3) + ")"; g.fillRect(qb[0], qb[1], 1, 1.6); }
      [-1, 1].forEach(function (s) {
        var e = at(s * 0.33, 0.488 * PI);
        blot(g, e[0], e[1] + 1, 11, zom ? "36,14,34" : "70,40,34", zom ? 0.8 : 0.32);
        g.save(); g.translate(e[0], e[1]); g.scale(1, ky / kx * 0.55);
        g.fillStyle = zom ? "#cfc6a2" : "#e6e0d4"; g.beginPath(); g.ellipse(0, 0, 5.4, 4.2, 0, 0, TAU); g.fill();
        g.fillStyle = zom ? "rgba(214,205,160,0.9)" : Vr.eye || "#4a3426"; g.beginPath(); g.arc(-s * 0.4, 0, 2.6, 0, TAU); g.fill();
        g.fillStyle = zom ? "rgba(90,60,30,0.55)" : "#0b0908"; g.beginPath(); g.arc(-s * 0.4, 0, zom ? 0.8 : 1.25, 0, TAU); g.fill();
        if (!zom) { g.fillStyle = "rgba(255,255,255,0.8)"; g.fillRect(-s * 0.4 + 0.6, -1.2, 0.9, 0.9); }
        g.restore();
        g.strokeStyle = "rgba(28,16,12,0.85)"; g.lineWidth = 1.3; g.beginPath(); g.ellipse(e[0], e[1] + 0.6, 5.8, 3.4, 0, PI * 1.05, PI * 1.95); g.stroke();
        g.strokeStyle = zom ? "rgba(120,30,30,0.55)" : "rgba(120,70,60,0.35)"; g.lineWidth = 0.9; g.beginPath(); g.ellipse(e[0], e[1] - 0.4, 5.4, 3.2, 0, PI * 0.1, PI * 0.9); g.stroke();
        var b0 = at(s * 0.13, 0.447 * PI), b1 = at(s * 0.33, 0.432 * PI), b3 = at(s * 0.52, 0.444 * PI);
        g.strokeStyle = "rgba(" + rgbS(Vr.hair || (zom ? "#3a3530" : "#2a2119")) + "," + (zom ? 0.55 : 0.9) + ")"; g.lineWidth = zom ? 1.6 : 2.4; g.lineCap = "round";
        g.beginPath(); g.moveTo(b0[0], b0[1]); g.quadraticCurveTo(b1[0], b1[1] - 1.5, b3[0], b3[1]); g.stroke();
      });
      var nl = at(0, 0.53 * PI), ns = at(0, 0.6 * PI);
      var ng = g.createLinearGradient(nl[0] - 7, 0, nl[0] + 7, 0); ng.addColorStop(0, "rgba(0,0,0,0.16)"); ng.addColorStop(0.5, "rgba(255,255,255,0.06)"); ng.addColorStop(1, "rgba(0,0,0,0.16)");
      g.fillStyle = ng; g.fillRect(nl[0] - 7, nl[1], 14, ns[1] - nl[1]);
      [-1, 1].forEach(function (s) { var n0 = at(s * 0.055, 0.603 * PI); g.fillStyle = "rgba(40,18,14,0.75)"; g.beginPath(); g.ellipse(n0[0], n0[1], 1.5, 1.1, 0, 0, TAU); g.fill(); });
      var m0 = at(-0.2, 0.687 * PI), m1 = at(0.2, 0.687 * PI), mc = at(0, 0.687 * PI);
      if (zom) {
        g.fillStyle = "rgba(24,6,8,0.95)"; g.beginPath(); g.ellipse(mc[0], mc[1] + 1, 7.5, 3.6, 0, 0, TAU); g.fill();
        g.fillStyle = "rgba(196,184,138,0.9)"; for (var t = 0; t < 6; t++) { g.fillRect(mc[0] - 6 + t * 2.2, mc[1] - 1.8, 1.5, 1.6 + r()); g.fillRect(mc[0] - 5.5 + t * 2.1, mc[1] + 2.4, 1.4, 1.3); }
        bloodAt(g, mc[0], mc[1] + 4, 7, r, 6);
        for (var wd = 0; wd < 2; wd++) { var wq = at((r() - 0.5) * 2.2, (0.4 + r() * 0.3) * PI); bloodAt(g, wq[0], wq[1], 4 + r() * 4, r, 2); blot(g, wq[0], wq[1], 2, "220,200,170", 0.4); }
      } else {
        g.fillStyle = "rgba(150,82,72,0.55)"; g.beginPath(); g.ellipse(mc[0], mc[1] - 0.8, 6.2, 1.6, 0, 0, TAU); g.fill();
        g.fillStyle = "rgba(160,92,80,0.5)"; g.beginPath(); g.ellipse(mc[0], mc[1] + 1.6, 5.6, 1.9, 0, 0, TAU); g.fill();
        g.strokeStyle = "rgba(60,26,22,0.8)"; g.lineWidth = 1; g.beginPath(); g.moveTo(m0[0], m0[1]); g.quadraticCurveTo(mc[0], mc[1] + 0.8, m1[0], m1[1]); g.stroke();
      }
      [-1, 1].forEach(function (s) { var ea = at(s * 1.62, 0.5 * PI); blot(g, ea[0], ea[1], 7, "90,40,40", 0.25); });
      // scalp under hair / helmet, and darker shading under the jaw
      var top = at(0, 0.2 * PI), jaw = at(0, 0.82 * PI);
      g.fillStyle = Vr.hair && zom ? "rgba(" + rgbS(Vr.hair) + ",0.85)" : "rgba(0,0,0,0.12)"; g.fillRect(rg.x0, rg.y0, rg.x1 - rg.x0, top[1] - rg.y0);
      var jg = g.createLinearGradient(0, jaw[1] - 6, 0, rg.y1); jg.addColorStop(0, "rgba(0,0,0,0)"); jg.addColorStop(1, "rgba(0,0,0,0.35)"); g.fillStyle = jg; g.fillRect(rg.x0, jaw[1] - 6, rg.x1 - rg.x0, rg.y1 - jaw[1] + 6);
      g.restore();
      // ears share the face texture: paint their patches as skin with a darker inner bowl
      REG.ear.forEach(function (er) { var c = PX(er, 0.5, 0.5); blot(g, c[0], c[1], 6, "80,36,34", 0.35); });
    }
    function paintNeck(g, kind, Vr, r) {
      var rg = REG.neck, zom = kind !== "player";
      if (!zom) { // skin above a combat-shirt collar
        var cy = PX(rg, 0, 0.62)[1], cr = RG(rg.x0, cy, rg.x1, rg.y1);
        fillR(g, cr, "#6f6a58"); texR(g, cr, r, 1.1, 12);
        g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(rg.x0, cy, rg.x1 - rg.x0, 1.5);
        for (var x = rg.x0; x < rg.x1; x += 2) { g.fillStyle = "rgba(0,0,0,0.08)"; g.fillRect(x, cy, 1, rg.y1 - cy); }
        var sg = g.createLinearGradient(0, rg.y0, 0, cy); sg.addColorStop(0, "rgba(40,24,18,0.25)"); sg.addColorStop(1, "rgba(40,24,18,0)"); g.fillStyle = sg; g.fillRect(rg.x0, rg.y0, rg.x1 - rg.x0, cy - rg.y0);
        return;
      }
      var gr = g.createLinearGradient(0, rg.y0, 0, rg.y1); gr.addColorStop(0, "rgba(0,0,0,0.3)"); gr.addColorStop(0.4, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(rg.x0, rg.y0, rg.x1 - rg.x0, rg.y1 - rg.y0);
      var bx = PX(rg, r() < 0.5 ? 0.12 : 0.38, 0.45); clipR(g, rg); bloodAt(g, bx[0], bx[1], 9, r, 5); blot(g, bx[0], bx[1], 3, "230,200,190", 0.4); g.restore();
    }
    function paintTop(g, kind, Vr, r) {
      var T0 = REG.torso, arms = REG.arm, all = [T0, arms[0], arms[1]], zom = kind !== "player", st = Vr.style;
      all.forEach(function (rg) { if (Vr.plaid) plaid(g, rg, Vr.top); else fillR(g, rg, Vr.top); });
      if (st === "player") { fillR(g, T0, "#8b8573"); camo(g, arms[0], r); camo(g, arms[1], r); }
      all.forEach(function (rg) { texR(g, rg, r, st === "player" ? 0.6 : 0.8, 6); });
      if (Vr.print) all.forEach(function (rg) { clipR(g, rg); for (var y = rg.y0; y < rg.y1; y += 9) for (var x = rg.x0 + (y % 18 ? 4 : 0); x < rg.x1; x += 9) { g.fillStyle = "rgba(40,60,110,0.35)"; g.beginPath(); g.arc(x, y, 1.5, 0, TAU); g.fill(); } g.restore(); });
      if (Vr.stripes) arms.forEach(function (rg) { [0.47, 0.53].forEach(function (u) { var x = PX(rg, u, 0)[0]; g.fillStyle = Vr.accent; g.fillRect(x - 1.5, rg.y0, 3, rg.y1 - rg.y0); }); });
      seamU(g, T0, 0.002, 0.35); seamU(g, T0, 0.5, 0.35);
      arms.forEach(function (rg) { seamU(g, rg, 0.002, 0.3); seamV(g, rg, 0.12, 0.25); folds(g, rg, r, 6, 0.16); });
      folds(g, T0, r, 12, 0.14);
      var hem = Vr.style === "office" || Vr.style === "flannel" || Vr.style === "police";
      // front details (u = 0.25 is the chest; u grows toward the character's right)
      var fc = PX(T0, 0.25, 0);
      if (st === "office" || st === "police" || st === "flannel") {
        g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(fc[0] - 2.5, T0.y0, 1, T0.y1 - T0.y0); g.fillRect(fc[0] + 2.5, T0.y0, 1, T0.y1 - T0.y0);
        for (var by = T0.y0 + 12; by < T0.y1 - 4; by += 15) { g.fillStyle = "rgba(240,235,220,0.8)"; g.beginPath(); g.arc(fc[0], by, 1.3, 0, TAU); g.fill(); }
        var pk = PX(T0, 0.19, 0.22); g.strokeStyle = "rgba(0,0,0,0.3)"; g.lineWidth = 1; g.strokeRect(pk[0] - 7, pk[1] - 6, 14, 14); g.fillStyle = "rgba(0,0,0,0.12)"; g.fillRect(pk[0] - 7, pk[1] - 6, 14, 3);
      }
      if (st === "office") { g.fillStyle = Vr.tie; g.beginPath(); g.moveTo(fc[0] - 3, T0.y0 + 3); g.lineTo(fc[0] + 3, T0.y0 + 3); g.lineTo(fc[0] + 5, T0.y0 + 90); g.lineTo(fc[0], T0.y0 + 97); g.lineTo(fc[0] - 5, T0.y0 + 90); g.closePath(); g.fill(); texR(g, RG(fc[0] - 6, T0.y0, fc[0] + 6, T0.y0 + 98), r, 0.6); }
      if (st === "police") { var bd = PX(T0, 0.19, 0.16); g.fillStyle = "#c9a54a"; g.beginPath(); g.arc(bd[0], bd[1], 3.2, 0, TAU); g.fill(); arms.forEach(function (rg, i) { var pc = PX(rg, i ? 0.5 : 0.0, 0.2); g.fillStyle = "#8c7a3c"; g.fillRect(pc[0] - (i ? 6 : 0), pc[1] - 6, i ? 12 : 6, 12); }); }
      if (st === "hoodie") { var kp = PX(T0, 0.25, 0.72); g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(kp[0] - 26, kp[1] - 12, 52, 2); g.fillRect(kp[0] - 26, kp[1] - 12, 2, 26); g.fillRect(kp[0] + 24, kp[1] - 12, 2, 26); g.fillStyle = "rgba(220,220,210,0.7)"; g.fillRect(fc[0] - 6, T0.y0 + 4, 1.4, 28); g.fillRect(fc[0] + 5, T0.y0 + 4, 1.4, 24); var hb = PX(T0, 0.75, 0); g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(hb[0] - 40, T0.y0, 80, 16); }
      if (st === "hivis") { [0.42, 0.62].forEach(function (v) { var y = PX(T0, 0, v)[1]; g.fillStyle = Vr.vest; g.fillRect(T0.x0, y - 14, T0.x1 - T0.x0, 28); g.fillStyle = "#c9cdd0"; g.fillRect(T0.x0, y - 4, T0.x1 - T0.x0, 8); }); var y0 = PX(T0, 0, 0.12)[1]; g.fillStyle = Vr.vest; [0.17, 0.33, 0.67, 0.83].forEach(function (u) { g.fillRect(PX(T0, u, 0)[0] - 7, T0.y0, 14, y0 + 80 - T0.y0); }); texR(g, T0, r, 0.4); }
      if (Vr.vneck || st === "gown") { g.fillStyle = Vr.skin; g.beginPath(); g.moveTo(fc[0] - 16, T0.y0); g.lineTo(fc[0] + 16, T0.y0); g.lineTo(fc[0], T0.y0 + (Vr.vneck ? 26 : 12)); g.closePath(); g.fill(); }
      if (st === "tank") { // bare shoulders and arm holes
        [0.0, 0.5, 1.0].forEach(function (u) { var x = PX(T0, u, 0)[0]; skinArea(g, x - 22, T0.y0, 44, 30, Vr, r, zom); g.fillStyle = Vr.top; g.beginPath(); g.ellipse(x, T0.y0 + 32, 22, 12, 0, PI, TAU); g.fill(); });
        skinArea(g, fc[0] - 18, T0.y0, 36, 10, Vr, r, zom); var bk = PX(T0, 0.75, 0); skinArea(g, bk[0] - 14, T0.y0, 28, 6, Vr, r, zom);
        g.fillStyle = Vr.accent; g.fillRect(T0.x0, PX(T0, 0, 0.22)[1], T0.x1 - T0.x0, 2);
      }
      // sleeves end at Vr.sleeve (0 = bare arm); skin below, with a hem
      arms.forEach(function (rg) {
        var cut = Vr.sleeve === undefined ? 1 : Vr.sleeve;
        if (st === "player") { var cy = PX(rg, 0, 0.93)[1]; g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(rg.x0, cy, rg.x1 - rg.x0, 2); return; }
        if (cut >= 1) { var cf = PX(rg, 0, 0.9)[1]; g.fillStyle = "rgba(0,0,0,0.22)"; g.fillRect(rg.x0, cf, rg.x1 - rg.x0, 1.5); return; }
        var y = PX(rg, 0, cut)[1];
        skinArea(g, rg.x0, y, rg.x1 - rg.x0, rg.y1 - y + 3, Vr, r, zom);
        if (cut > 0) {
          if (st === "office" || st === "flannel") { g.fillStyle = Vr.plaid ? shade(Vr.top, -0.2) : shade(Vr.top, -0.12); g.fillRect(rg.x0, y - 7, rg.x1 - rg.x0, 8); g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(rg.x0, y, rg.x1 - rg.x0, 1.5); }
          else { g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(rg.x0, y - 1, rg.x1 - rg.x0, 2); }
          if (zom) for (var tx = rg.x0; tx < rg.x1; tx += 3) { g.fillStyle = Vr.top; g.fillRect(tx, y - 1, 2.5, r() * 5); }
        }
      });
      if (hem) seamV(g, T0, 0.97, 0.3);
      if (zom) { zombieWear(g, T0, r, 9, Vr.skin); arms.forEach(function (rg) { zombieWear(g, rg, r, 3, Vr.skin); }); var ch = PX(T0, 0.22, 0.1); clipR(g, T0); bloodAt(g, ch[0], ch[1], 16, r, 8); g.restore(); }
      else { clipR(g, T0); stain(g, PX(T0, 0.3, 0.8)[0], PX(T0, 0.3, 0.8)[1], 12, r, "60,50,40", 0.2); g.restore(); }
    }
    function paintPants(g, kind, Vr, r) {
      var H = REG.hips, L = REG.leg, all = [H, L[0], L[1]], zom = kind !== "player", st = Vr.style;
      if (!Vr.pants) { all.forEach(function (rg) { fillR(g, rg, Vr.skin); texR(g, rg, r, 0.9); mottle(g, rg, r, 0.6); }); fillR(g, H, Vr.top); texR(g, H, r, 0.8); return; }
      all.forEach(function (rg) { fillR(g, rg, Vr.pants); });
      if (st === "player") all.forEach(function (rg) { camo(g, rg, r); });
      all.forEach(function (rg) {
        texR(g, rg, r, Vr.jeans ? 1 : 0.7, 6);
        if (Vr.jeans) { clipR(g, rg); g.strokeStyle = "rgba(255,255,255,0.05)"; g.lineWidth = 1; for (var i = rg.x0 - 80; i < rg.x1; i += 3) { g.beginPath(); g.moveTo(i, rg.y0); g.lineTo(i + 80, rg.y1); g.stroke(); } g.restore(); }
      });
      L.forEach(function (rg, i) {
        seamU(g, rg, 0.002, 0.35); seamU(g, rg, 0.5, 0.35); folds(g, rg, r, 9, 0.16);
        var kn = PX(rg, 0.25, 0.55);
        if (Vr.jeans) { blot(g, kn[0], kn[1], 14, "220,226,236", 0.18); var th = PX(rg, 0.25, 0.25); blot(g, th[0], th[1], 18, "220,226,236", 0.14); }
        if (st === "player") { var cp = PX(rg, i ? 0.5 : 0.0, 0.33); g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(cp[0] - 9, cp[1] - 10, 18, 22); g.fillStyle = "rgba(255,255,255,0.08)"; g.fillRect(cp[0] - 9, cp[1] - 10, 18, 3); }
        if (Vr.shorts) { var sy = PX(rg, 0, 0.4)[1]; skinArea(g, rg.x0, sy, rg.x1 - rg.x0, rg.y1 - sy + 3, Vr, r, zom); g.fillStyle = Vr.accent; g.fillRect(rg.x0, sy - 2, rg.x1 - rg.x0, 2); }
        if (Vr.stripes) { var sx = PX(rg, i ? 0.5 : 0.0, 0)[0]; g.fillStyle = Vr.accent; g.fillRect(sx - 1.5, rg.y0, 3, rg.y1 - rg.y0); }
        seamV(g, rg, 0.96, 0.3);
        if (zom) zombieWear(g, rg, r, 4, Vr.skin);
      });
      var fl = PX(H, 0.25, 0); g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(fl[0] - 0.6, H.y0, 1.2, (H.y1 - H.y0) * 0.6);
      if (Vr.jeans || st === "office" || st === "police") { g.fillStyle = "#1a1816"; g.fillRect(H.x0, H.y0, H.x1 - H.x0, 6); g.fillStyle = "#9a8a5a"; g.fillRect(fl[0] - 3, H.y0 + 1, 6, 4); }
      if (zom) zombieWear(g, H, r, 2, Vr.skin);
    }
    function paintHands(g, kind, Vr, r) {
      var rg = REG.hand, zom = kind !== "player";
      if (!zom) {
        fillR(g, rg, "#2a2b2c"); texR(g, rg, r, 1.2, 10);
        var f = REG.handF; for (var v = 0.25; v < 1; v += 0.3) seamV(g, f, v, 0.3);
        var pp = REG.handP, c = PX(pp, 0.5, 0.3); g.fillStyle = "rgba(110,100,80,0.55)"; g.fillRect(c[0] - 14, c[1] - 6, 28, 12);
        return;
      }
      mottle(g, rg, r, 0.8);
      var F2 = REG.handF, y = PX(F2, 0, 0.8)[1]; g.fillStyle = "rgba(40,14,10,0.6)"; g.fillRect(F2.x0, y, F2.x1 - F2.x0, F2.y1 - y);
      for (var k = 0; k < 5; k++) { var q = PX(F2, r(), 0.35 + r() * 0.3); g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(F2.x0, q[1], F2.x1 - F2.x0, 1); }
      clipR(g, rg); for (var j = 0; j < 3; j++) { var bq = PX(rg, r(), r()); bloodAt(g, bq[0], bq[1], 6 + r() * 6, r, 2); } g.restore();
    }
    function paintShoes(g, kind, Vr, r) {
      var S0 = REG.shoe, F2 = REG.foot, sh = REG.shaft, zom = kind !== "player";
      if (!Vr.shoes) { fillR(g, S0, Vr.skin); texR(g, S0, r, 0.9); mottle(g, S0, r, 0.6); clipR(g, F2); stain(g, PX(F2, 0.75, 0.5)[0], PX(F2, 0.75, 0.5)[1], 30, r, "40,30,20", 0.7); var tq = PX(F2, 0.25, 0.97); g.fillStyle = "rgba(30,20,15,0.6)"; g.fillRect(F2.x0, tq[1] - 3, F2.x1 - F2.x0, 6); g.restore(); return; }
      fillR(g, S0, Vr.shoes); texR(g, S0, r, 1, 8);
      var boot = BODY[kind].feet === "boot", sneaker = BODY[kind].feet === "sneaker";
      // sole: the underside (u ≈ 0.75) and a band around the bottom edge
      var s0 = PX(F2, 0.55, 0)[0], s1 = PX(F2, 0.95, 0)[0];
      g.fillStyle = sneaker ? "#d9d5cc" : boot ? "#1a1816" : "#0e0d0c"; g.fillRect(s0, F2.y0, s1 - s0, F2.y1 - F2.y0);
      g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(s0 - 1, F2.y0, 1.5, F2.y1 - F2.y0); g.fillRect(s1, F2.y0, 1.5, F2.y1 - F2.y0);
      var top = PX(F2, 0.25, 0);
      if (boot || sneaker) { // laces up the top of the foot (and the boot shaft)
        g.strokeStyle = boot ? "rgba(30,24,18,0.9)" : "rgba(240,240,236,0.85)"; g.lineWidth = 1.1;
        for (var y = F2.y0 + 2; y < PX(F2, 0, 0.62)[1]; y += 5) { g.beginPath(); g.moveTo(top[0] - 6, y); g.lineTo(top[0] + 6, y + 4); g.moveTo(top[0] + 6, y); g.lineTo(top[0] - 6, y + 4); g.stroke(); }
        if (boot) for (var y2 = sh.y0 + 2; y2 < sh.y1; y2 += 5) { var tx = PX(sh, 0.25, 0)[0]; g.beginPath(); g.moveTo(tx - 6, y2); g.lineTo(tx + 6, y2 + 4); g.moveTo(tx + 6, y2); g.lineTo(tx - 6, y2 + 4); g.stroke(); }
      }
      if (sneaker) { g.fillStyle = Vr.accent || "#888"; [0.07, 0.43].forEach(function (u) { var q = PX(F2, u, 0.45); g.beginPath(); g.ellipse(q[0], q[1], 9, 4, 0.3, 0, TAU); g.fill(); }); }
      var toe = PX(F2, 0, 0.82)[1]; g.fillStyle = "rgba(0,0,0,0.22)"; g.fillRect(F2.x0, toe, F2.x1 - F2.x0, F2.y1 - toe);
      g.fillStyle = "rgba(255,255,255,0.08)"; g.fillRect(top[0] - 14, toe + 2, 28, 3);
      clipR(g, S0); for (var k = 0; k < 6; k++) stain(g, S0.x0 + r() * (S0.x1 - S0.x0), S0.y0 + r() * (S0.y1 - S0.y0), 6 + r() * 10, r, zom ? "60,48,32" : "90,80,60", 0.35); g.restore();
    }
    function paintHair(g, kind, Vr, r) {
      var rg = REG.hair;
      if (!Vr.hair) { fillR(g, rg, Vr.skin); texR(g, rg, r, 0.9); mottle(g, rg, r, 0.4); clipR(g, rg); for (var i = 0; i < 900; i++) { g.fillStyle = "rgba(30,26,22,0.25)"; g.fillRect(rg.x0 + r() * (rg.x1 - rg.x0), rg.y0 + r() * (rg.y1 - rg.y0), 1, 1); } g.restore(); return; }
      fillR(g, rg, Vr.hair); clipR(g, rg);
      for (var k = 0; k < 900; k++) { var x = rg.x0 + r() * (rg.x1 - rg.x0), y = rg.y0 + r() * (rg.y1 - rg.y0) * 0.9; g.strokeStyle = r() < 0.45 ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.35)"; g.lineWidth = 0.6 + r(); g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 6, y + 6 + r() * 14); g.stroke(); }
      var e = g.createLinearGradient(0, rg.y1 - 18, 0, rg.y1); e.addColorStop(0, "rgba(0,0,0,0)"); e.addColorStop(1, "rgba(0,0,0,0.4)"); g.fillStyle = e; g.fillRect(rg.x0, rg.y1 - 18, rg.x1 - rg.x0, 18);
      if (kind !== "player") for (var j = 0; j < 3; j++) bloodAt(g, rg.x0 + r() * (rg.x1 - rg.x0), rg.y0 + r() * (rg.y1 - rg.y0), 6 + r() * 8, r, 2);
      g.restore();
    }
    function paintGear(g, kind, Vr, r) {
      var gA = REG.gA, gB = REG.gB, gC = REG.gC, gD = REG.gD;
      fillR(g, gC, "#1c1d1f"); texR(g, gC, r, 0.8, 8);
      fillR(g, gD, "#8b7a5c"); texR(g, gD, r, 0.7, 8);
      if (kind === "player") {
        fillR(g, gA, Vr.gear); texR(g, gA, r, 0.9, 8);
        for (var y = gA.y0 + 4; y < gA.y1; y += 7) { g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(gA.x0, y, gA.x1 - gA.x0, 3.5); g.fillStyle = "rgba(255,255,255,0.06)"; g.fillRect(gA.x0, y, gA.x1 - gA.x0, 0.8); for (var x = gA.x0; x < gA.x1; x += 6) { g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(x, y, 1, 3.5); } }
        fillR(g, gB, Vr.helmet); texR(g, gB, r, 1.2, 10); clipR(g, gB); g.fillStyle = "rgba(40,36,28,0.55)"; g.fillRect(PX(gB, 0.4, 0)[0], PX(gB, 0, 0.3)[1], 14, 8); g.fillRect(PX(gB, 0.05, 0)[0], PX(gB, 0, 0.45)[1], 10, 6); g.restore();
      } else if (kind === "brute") {
        fillR(g, gA, Vr.gear); texR(g, gA, r, 0.8, 8); clipR(g, gA); for (var k = 0; k < 30; k++) { g.strokeStyle = "rgba(255,255,255," + (0.05 + r() * 0.1).toFixed(3) + ")"; g.lineWidth = 0.6; var sx = gA.x0 + r() * 64, sy = gA.y0 + r() * 64; g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + (r() - 0.5) * 16, sy + (r() - 0.5) * 6); g.stroke(); } g.restore();
        zombieWear(g, gA, r, 2, Vr.skin);
        fillR(g, gB, Vr.plate); texR(g, gB, r, 1, 8); clipR(g, gB); for (var j = 0; j < 8; j++) stain(g, gB.x0 + r() * 64, gB.y0 + r() * 64, 5 + r() * 8, r, "120,60,24", 0.5); g.restore(); bloodAt(g, PX(gB, 0.5, 0.5)[0], PX(gB, 0.5, 0.5)[1], 9, r, 3);
      } else if (kind === "spitter") {
        fillR(g, gA, "#7f8c4c"); texR(g, gA, r, 1, 8); clipR(g, gA);
        for (var v = 0; v < 14; v++) { var vx = gA.x0 + r() * 64, vy = gA.y0 + r() * 64, a = r() * 6.28; g.strokeStyle = "rgba(60,80,20,0.6)"; g.lineWidth = 1; g.beginPath(); g.moveTo(vx, vy); for (var q = 0; q < 6; q++) { a += (r() - 0.5) * 1.2; vx += Math.cos(a) * 4; vy += Math.sin(a) * 4; g.lineTo(vx, vy); } g.stroke(); }
        g.restore();
      }
    }
    function paintAtlas(kind, Vr, seed) {
      var c = cnv(A, A), g = c.getContext("2d"), r = makeRng(seed), zom = kind !== "player";
      g.fillStyle = "#6b6b6b"; g.fillRect(0, 0, A, A);
      [REG.face, REG.neck, REG.hand].forEach(function (rg) { fillR(g, rg, Vr.skin); texR(g, rg, r, 0.9); });
      if (zom) mottle(g, REG.neck, r, 0.5);
      paintFace(g, kind, Vr, r); paintNeck(g, kind, Vr, r); paintTop(g, kind, Vr, r); paintPants(g, kind, Vr, r);
      paintHands(g, kind, Vr, r); paintShoes(g, kind, Vr, r); paintHair(g, kind, Vr, r); paintGear(g, kind, Vr, r);
      return c;
    }
    var WEAVE = (function () { var c = cnv(4, 4), g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 1, 1); g.fillRect(2, 2, 1, 1); return c; })();
    var NRM = {};
    /** Normal map (fabric weave, folds, pores, hair, treads, webbing) shared by every zombie, and one for the player. */
    function normalAtlas(kind) {
      var grp = kind === "player" ? "player" : "zombie";
      if (NRM[grp]) return NRM[grp];
      var h = cnv(A, A), g = h.getContext("2d"), r = makeRng(hash("d" + grp));
      kind = grp;
      g.fillStyle = "#808080"; g.fillRect(0, 0, A, A);
      function weave(rg, step, a) { clipR(g, rg); g.globalAlpha = a; g.fillStyle = g.createPattern(WEAVE, "repeat"); g.fillRect(rg.x0, rg.y0, rg.x1 - rg.x0, rg.y1 - rg.y0); g.restore(); }
      function bands(rg, n, a) { clipR(g, rg); for (var i = 0; i < n; i++) { var y = rg.y0 + r() * (rg.y1 - rg.y0), hh = 2 + r() * 4, gr = g.createLinearGradient(0, y - hh, 0, y + hh); gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.5, "rgba(255,255,255," + a + ")"); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(rg.x0 + r() * 40, y - hh, (rg.x1 - rg.x0) * (0.3 + r() * 0.6), hh * 2); } g.restore(); }
      [REG.torso, REG.arm[0], REG.arm[1], REG.hips, REG.leg[0], REG.leg[1]].forEach(function (rg) { weave(rg, 2, 0.12); bands(rg, 14, 0.22); clipR(g, rg); g.translate(rg.x0, rg.y0); noise(g, rg.x1 - rg.x0, rg.y1 - rg.y0, r, 12, 0.15); g.restore(); });
      [REG.face, REG.neck, REG.hand].forEach(function (rg) { grainR(g, rg, r, 0.5); });
      if (kind !== "player") { clipR(g, REG.face); for (var w = 0; w < 4; w++) { var y = PX(REG.face, 0, 0.38 + w * 0.02)[1]; g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(PX(REG.face, 0.42, 0)[0], y, 44, 1.2); } g.restore(); }
      clipR(g, REG.hair); for (var k = 0; k < 700; k++) { var hx = REG.hair.x0 + r() * 128, hy = REG.hair.y0 + r() * 128; g.strokeStyle = r() < 0.5 ? "rgba(255,255,255,0.3)" : "rgba(0,0,0,0.3)"; g.lineWidth = 0.7; g.beginPath(); g.moveTo(hx, hy); g.lineTo(hx + (r() - 0.5) * 4, hy + 10); g.stroke(); } g.restore();
      clipR(g, REG.shoe); g.translate(REG.shoe.x0, REG.shoe.y0); noise(g, 128, 128, r, 30, 0.3); g.restore();
      var s0 = PX(REG.foot, 0.55, 0)[0], s1 = PX(REG.foot, 0.95, 0)[0]; for (var ty = REG.foot.y0; ty < REG.foot.y1; ty += 4) { g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(s0, ty, s1 - s0, 2); }
      if (kind === "player") { var gA = REG.gA; for (var my = gA.y0 + 4; my < gA.y1; my += 7) { g.fillStyle = "rgba(255,255,255,0.35)"; g.fillRect(gA.x0, my, 64, 3.5); for (var mx = gA.x0; mx < gA.x1; mx += 6) { g.fillStyle = "rgba(0,0,0,0.4)"; g.fillRect(mx, my, 1, 3.5); } } }
      else { clipR(g, REG.gA); for (var b = 0; b < 30; b++) blot(g, REG.gA.x0 + r() * 64, REG.gA.y0 + r() * 64, 3 + r() * 6, "255,255,255", 0.3); g.restore(); }
      grainR(g, REG.gB, r, 0.9); grainR(g, REG.gD, r, 0.7);
      return (NRM[grp] = atlasTex(heightToNormal(h, 2.2), false));
    }
    /** Roughness (G) and metalness (B) for a kind. */
    function ormAtlas(kind) {
      var o = cnv(A, A), og = o.getContext("2d");
      function orm(rg, rough, metal) { og.fillStyle = "rgb(255," + Math.round(rough * 255) + "," + Math.round(metal * 255) + ")"; og.fillRect(rg.x0, rg.y0, rg.x1 - rg.x0, rg.y1 - rg.y0); }
      orm({ x0: 0, y0: 0, x1: A, y1: A }, 0.9, 0);
      orm(REG.face, 0.52, 0); orm(REG.neck, kind === "player" ? 0.9 : 0.58, 0); orm(REG.hand, kind === "player" ? 0.75 : 0.58, 0);
      orm(REG.shoe, 0.62, 0); orm(REG.hair, 0.6, 0);
      orm(REG.gA, kind === "spitter" ? 0.22 : kind === "brute" ? 0.5 : 0.86, 0); orm(REG.gB, kind === "brute" ? 0.42 : 0.78, kind === "brute" ? 0.55 : 0);
      orm(REG.gC, 0.48, 0.35); orm(REG.gD, 0.72, 0);
      [-1, 1].forEach(function (s) { var e = PX(REG.face, (s * 0.33 + PI) / TAU, 0.488); og.fillStyle = "rgb(255,30,0)"; og.beginPath(); og.ellipse(e[0], e[1], 5, 2.5, 0, 0, TAU); og.fill(); });
      var lip = PX(REG.face, 0.5, 0.687); og.fillStyle = "rgb(255,90,0)"; og.beginPath(); og.ellipse(lip[0], lip[1], 7, 3, 0, 0, TAU); og.fill();
      return o;
    }
    function heightToNormal(hc, k) {
      var w = hc.width, h = hc.height, src = hc.getContext("2d").getImageData(0, 0, w, h).data, out = cnv(w, h), og = out.getContext("2d"), id = og.createImageData(w, h), d = id.data;
      for (var y = 0; y < h; y++) {
        var yu = y > 0 ? y - 1 : y, yd = y < h - 1 ? y + 1 : y;
        for (var x = 0; x < w; x++) {
          var xl = x > 0 ? x - 1 : x, xr = x < w - 1 ? x + 1 : x;
          var dx = (src[(y * w + xr) * 4] - src[(y * w + xl) * 4]) / 255 * k, dy = (src[(yd * w + x) * 4] - src[(yu * w + x) * 4]) / 255 * k;
          var l = Math.sqrt(dx * dx + dy * dy + 1), i = (y * w + x) * 4;
          d[i] = (-dx / l * 0.5 + 0.5) * 255; d[i + 1] = (-dy / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
        }
      }
      og.putImageData(id, 0, 0); return out;
    }
    function glowAtlas(kind) {
      if (kind === "player") { var b = cnv(4, 4), bg = b.getContext("2d"); bg.fillStyle = "#000"; bg.fillRect(0, 0, 4, 4); return b; } // same shader as everyone else
      var c = cnv(256, 256), g = c.getContext("2d"), col = kind === "spitter" ? "150,255,90" : kind === "brute" ? "255,110,60" : "255,170,90";
      g.fillStyle = "#000"; g.fillRect(0, 0, 256, 256);
      [-1, 1].forEach(function (s) { var e = PX(REG.face, (s * 0.33 + PI) / TAU, 0.488); blot(g, e[0] / 2 - s * 0.2, e[1] / 2, 2.4, col, 0.9); });
      if (kind === "spitter") { g.fillStyle = "rgb(38,66,16)"; g.fillRect(REG.gA.x0 / 2, REG.gA.y0 / 2, 32, 32); }
      return c;
    }
    function atlasTex(c, srgb) { var t = new T.CanvasTexture(c); t.flipY = false; t.anisotropy = E.aniso; if (srgb) t.colorSpace = T.SRGBColorSpace; return t; }

    // ---------- materials ----------
    function charShader(sh) {
      sh.uniforms.uFlash = this.userData.flash;
      sh.fragmentShader = "uniform vec3 uFlash;\n" + sh.fragmentShader.replace("#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\n\tfloat llRim = 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) );\n\ttotalEmissiveRadiance += uFlash + vec3( 0.03, 0.04, 0.06 ) * llRim * llRim * llRim;");
    }
    function charMat(K, map) {
      var m = new T.MeshStandardMaterial({ map: map, normalMap: K.nrm, roughnessMap: K.orm, metalnessMap: K.orm, roughness: 1, metalness: 1,
        emissiveMap: K.glow, emissive: new T.Color(K.glow ? 0xffffff : 0x000000), emissiveIntensity: K.glow ? 1 : 0 });
      m.normalScale.set(0.9, 0.9);
      m.userData.flash = { value: new T.Color(0, 0, 0) };
      m.onBeforeCompile = charShader;
      m.customProgramCacheKey = function () { return "llchar"; };
      return m;
    }
    var KD = {}, ATLAS = {};
    function kindData(kind) {
      if (KD[kind]) return KD[kind];
      var body = buildBody(kind), nrm = normalAtlas(kind), gl = glowAtlas(kind);
      return (KD[kind] = { geo: body.geo, F: body.F, J: body.J, nrm: nrm, orm: atlasTex(ormAtlas(kind), false), glow: gl ? atlasTex(gl, true) : null });
    }
    function atlasFor(kind, vi) { var key = kind + vi; return ATLAS[key] || (ATLAS[key] = atlasTex(paintAtlas(kind, VAR[kind][vi], hash(key) + 7), true)); }

    // ---------- rigs ----------
    var blobGeo = new T.PlaneGeometry(1, 1), blobMat = new T.MeshBasicMaterial({ map: E.blobTex, transparent: true, depthWrite: false, opacity: 0.6, polygonOffset: true, polygonOffsetFactor: -3 });
    function makeRig(kind) {
      var K = kindData(kind), root = new T.Group(), body = new T.Group(), size = SIZE[kind];
      root.add(body); body.scale.setScalar(M * size);
      var bones = [];
      for (var k = 0; k < NB; k++) { var bn = new T.Bone(); bn.position.copy(K.F.P[k]); bn.quaternion.copy(K.F.Q[k]); body.add(bn); bones.push(bn); }
      var mat = charMat(K, atlasFor(kind, 0));
      var mesh = new T.SkinnedMesh(K.geo, mat); mesh.castShadow = true; mesh.receiveShadow = true;
      body.add(mesh); mesh.bind(new T.Skeleton(bones, K.F.inv), IDENT);
      mesh.boundingSphere = new T.Sphere(V(0, 0.9, 0), 1.3);
      var blobM = new T.Mesh(blobGeo, blobMat);
      blobM.rotation.x = -PI / 2; blobM.position.y = 0.6; blobM.scale.setScalar(0.9 * M * size * Math.min(1.4, BODY[kind].g)); root.add(blobM);
      var R = { kind: kind, b: BODY[kind], size: size, root: root, body: body, mesh: mesh, mat: mat, bones: bones, blob: blobM, K: K,
        P: [], Q: [], J: { hips: V(), spine: V(), chest: V(), neck: V(), head: V(), clav: [V(), V()], sh: [V(), V()], el: [V(), V()], wr: [V(), V()], hp: [V(), V()], kn: [V(), V()], an: [V(), V()] },
        q: { hips: new T.Quaternion(), spine: new T.Quaternion(), chest: new T.Quaternion(), neck: new T.Quaternion(), head: new T.Quaternion() },
        st: null, seed: 0, ang: 0 };
      for (k = 0; k < NB; k++) { R.P.push(K.F.P[k].clone()); R.Q.push(K.F.Q[k].clone()); }
      resetState(R);
      scene.add(root);
      return R;
    }
    function resetState(R) {
      R.st = { ph: Math.random(), spd: 0, amp: 0, mx: 0, mz: 1, idleYaw: 0, turning: 0, turnPh: 0, turnFrom: 0, pyaw: 0, hx: 0, hv: 0, hr: 0, lastHit: 0, dead: false, deathT: 0, settled: false,
        rk: 0, rkv: 0, ry: 0, ryv: 0, hu: 0, huv: 0, shots: undefined, hurtPrev: 0, rlTot: 0, swing: [0, 0] };
      R.lx = undefined; R.la = undefined;
    }

    // ---------- pose solving ----------
    var _e = new T.Euler(0, 0, 0, "YXZ"), _q1 = new T.Quaternion(), _v1 = V(), _v2 = V(), _v3 = V(), _v4 = V(), _ref = V(), _ref2 = V();
    function mkHand() { return { p: V(), pole: V(0, 0, -1), dir: V(0, -1, 0), thumb: V(0, 0, 1), free: true, droop: 0 }; }
    var D = { foot: [{ p: V(), yaw: 0, pitch: 0, roll: 0 }, { p: V(), yaw: 0, pitch: 0, roll: 0 }], knee: [V(0, 0, 1), V(0, 0, 1)], hand: [mkHand(), mkHand()], shrug: [0, 0], prot: [0, 0], footOff: [0, 0], swing: [0, 0] };
    function resetD() {
      D.pelX = 0; D.pelY = 0.97; D.pelZ = 0; D.pelYaw = 0; D.pelOsc = 0; D.pelPitch = 0; D.pelRoll = 0; D.spYaw = 0; D.spPitch = 0; D.spRoll = 0;
      D.chYaw = 0; D.chPitch = 0; D.chRoll = 0; D.hdYaw = 0; D.hdPitch = 0; D.hdRoll = 0; D.jaw = 0; D.sac = 1; D.stanceYaw = 0; D.wide = 0;
      D.shrug[0] = D.shrug[1] = 0; D.prot[0] = D.prot[1] = 0; D.footOff[0] = D.footOff[1] = 0;
      return D;
    }
    function torso(R) {
      var J = R.J, q = R.q, b = R.b;
      _e.set(D.pelPitch, D.pelYaw, D.pelRoll); q.hips.setFromEuler(_e);
      J.hips.set(D.pelX, D.pelY, D.pelZ);
      _e.set(D.spPitch, (D.pelYaw + D.chYaw) / 2 + D.spYaw - 0.3 * D.pelOsc, D.pelRoll * 0.4 + D.spRoll); q.spine.setFromEuler(_e);
      J.spine.copy(J.hips).add(_v1.set(0, 0.11, 0).applyQuaternion(q.hips));
      _e.set(D.chPitch, D.chYaw - 0.6 * D.pelOsc, D.chRoll - D.pelRoll * 0.3); q.chest.setFromEuler(_e);
      J.chest.copy(J.spine).add(_v1.set(0, 0.16, 0).applyQuaternion(q.spine));
      _e.set(D.hdPitch, D.hdYaw, D.hdRoll); q.head.setFromEuler(_e);
      q.neck.copy(q.chest).slerp(q.head, 0.45);
      J.neck.copy(J.chest).add(_v1.set(0, 0.23, 0).applyQuaternion(q.chest));
      J.head.copy(J.neck).add(_v1.set(0, 0.105, 0).applyQuaternion(q.neck));
      for (var i = 0; i < 2; i++) {
        var s = SD[i];
        J.clav[i].copy(J.chest).add(_v1.set(s * 0.022, 0.205, 0.015).applyQuaternion(q.chest));
        J.sh[i].copy(J.chest).add(_v1.set(s * 0.188 * b.sh, 0.185 + D.shrug[i], D.prot[i]).applyQuaternion(q.chest));
        J.hp[i].copy(J.hips).add(_v1.set(s * 0.09 * b.hip, -0.04, 0).applyQuaternion(q.hips));
      }
    }
    /** Hand target relative to the shoulder in chest space (cx, cy, cz) or body space. */
    function handRel(R, i, x, y, z, chestSpace, px, py, pz, droop) {
      var H = D.hand[i]; _v1.set(x, y, z); if (chestSpace) _v1.applyQuaternion(R.q.chest);
      H.p.copy(R.J.sh[i]).add(_v1); H.pole.set(px, py, pz).normalize(); H.free = true; H.droop = droop || 0;
    }
    function handGrip(i, pos, dir, thumb, pole) { var H = D.hand[i]; H.p.copy(pos); H.dir.copy(dir).normalize(); H.thumb.copy(thumb).normalize(); H.pole.copy(pole).normalize(); H.free = false; }
    function limbs(R) {
      var J = R.J, q = R.q, P = R.P, Q = R.Q, i;
      P[HIPS].copy(J.hips); Q[HIPS].copy(q.hips); P[SPINE].copy(J.spine); Q[SPINE].copy(q.spine); P[CHEST].copy(J.chest); Q[CHEST].copy(q.chest);
      P[NECK].copy(J.neck); Q[NECK].copy(q.neck); P[HEAD].copy(J.head); Q[HEAD].copy(q.head);
      P[JAW].copy(J.head).add(_v1.set(0, 0.03, 0.01).applyQuaternion(q.head)); Q[JAW].copy(q.head).multiply(_q1.setFromAxisAngle(XA, D.jaw));
      P[SAC].copy(J.neck).add(_v1.set(0, 0.06, 0.05).applyQuaternion(q.neck)); Q[SAC].copy(q.neck);
      var chF = _v3.set(0, 0, 1).applyQuaternion(q.chest);
      for (i = 0; i < 2; i++) {
        var s = SD[i], H = D.hand[i];
        P[CLAV(i)].copy(J.clav[i]); frameQ(_v1.subVectors(J.sh[i], J.clav[i]), chF, Q[CLAV(i)]);
        ik(J.sh[i], H.p, L_UA, L_FA, H.pole, J.el[i], J.wr[i]);
        _ref.copy(H.pole).negate();
        P[UARM(i)].copy(J.sh[i]); frameQ(_v1.subVectors(J.el[i], J.sh[i]), _ref, Q[UARM(i)]);
        _v2.subVectors(J.wr[i], J.el[i]).normalize();
        if (H.free) {
          var fwd = clamp(_v2.z, 0, 1);
          H.dir.copy(_v2); if (H.droop) { H.dir.y -= H.droop; H.dir.normalize(); }
          H.thumb.set(-s * fwd, 0.25 * fwd, 1 - fwd).normalize();
        }
        frameQ(H.dir, H.thumb, Q[HAND(i)]);
        _ref2.copy(_ref).addScaledVector(_v2, -_ref.dot(_v2)).normalize();
        _v4.copy(H.thumb).addScaledVector(_v2, -H.thumb.dot(_v2)); if (_v4.lengthSq() > 1e-6) _ref2.add(_v4.normalize());
        P[FARM(i)].copy(J.el[i]); frameQ(_v2, _ref2, Q[FARM(i)]);
        P[HAND(i)].copy(J.wr[i]);
        var Fo = D.foot[i];
        ik(J.hp[i], Fo.p, L_TH, L_SH, D.knee[i], J.kn[i], J.an[i]);
        P[THIGH(i)].copy(J.hp[i]); frameQ(_v1.subVectors(J.kn[i], J.hp[i]), D.knee[i], Q[THIGH(i)]);
        P[SHIN(i)].copy(J.kn[i]); frameQ(_v1.subVectors(J.an[i], J.kn[i]), D.knee[i], Q[SHIN(i)]);
        P[FOOT(i)].copy(J.an[i]); _e.set(Fo.pitch, Fo.yaw, Fo.roll); Q[FOOT(i)].setFromEuler(_e);
      }
    }
    function apply(R) {
      for (var k = 0; k < NB; k++) { R.bones[k].position.copy(R.P[k]); R.bones[k].quaternion.copy(R.Q[k]); }
      R.bones[SAC].scale.setScalar(D.sac);
    }

    // ---------- gait ----------
    var GAIT = {
      player: { a: 0.9, b: 0.25, wD: 0.62, rD: 0.36, wL: 0.1, rL: 0.17, width: 0.1, toe: 0.12, run: [2.0, 3.2], off: -0.04 },
      shambler: { a: 0.7, b: 0.35, wD: 0.66, rD: 0.4, wL: 0.06, rL: 0.12, width: 0.1, toe: 0.16, run: [2.6, 3.6], off: 0 },
      runner: { a: 1.25, b: 0.15, wD: 0.38, rD: 0.36, wL: 0.21, rL: 0.24, width: 0.075, toe: 0.08, run: [0.5, 1.2], off: -0.05 },
      brute: { a: 0.9, b: 0.4, wD: 0.66, rD: 0.42, wL: 0.13, rL: 0.16, width: 0.14, toe: 0.22, run: [2.6, 3.6], off: 0 },
      spitter: { a: 0.65, b: 0.35, wD: 0.63, rD: 0.4, wL: 0.07, rL: 0.12, width: 0.1, toe: 0.14, run: [2.6, 3.6], off: 0.02 }
    };
    var GP = {};
    function gaitParams(kind, v) {
      var g = GAIT[kind], rn = sstep(g.run[0], g.run[1], v);
      GP.runness = rn; GP.duty = lerp(g.wD, g.rD, rn); GP.cyc = g.a + g.b * v; GP.lift = lerp(g.wL, g.rL, rn); GP.width = g.width; GP.toe = g.toe;
      GP.strike = lerp(0.28, 0.06, rn); GP.push = lerp(0.42, 0.85, rn); GP.peak = lerp(0.45, 0.3, rn); GP.off = g.off * rn;
      GP.yawAmp = lerp(0.12, 0.18, rn); GP.sway = lerp(0.024, 0.008, rn); GP.rollAmp = lerp(0.06, 0.03, rn); GP.bob = lerp(-0.012, 0.035, rn);
      GP.limp = 0; GP.limpSide = 0; GP.crouch = 0;
      return GP;
    }
    function warp(w, m) { return w < m ? 0.5 * w / m : 0.5 + 0.5 * (w - m) / (1 - m); }
    function gait(R, Pp, dt) {
      var st = R.st, b = R.b, v = st.spd, amp = st.amp, i;
      st.ph = (st.ph + v * dt / Pp.cyc) % 1;
      if (amp < 0.25) {
        if (!st.turning && Math.abs(st.idleYaw) > 0.55) { st.turning = 1; st.turnFrom = st.idleYaw; st.turnPh = 0; }
        if (st.turning) { st.turnPh = Math.min(1, st.turnPh + dt * 2.4); st.idleYaw = st.turnFrom * (1 - sstep(0, 1, st.turnPh)); if (st.turnPh >= 1) st.turning = 0; }
      } else { st.idleYaw *= Math.max(0, 1 - dt * 5); st.turning = 0; }
      var ang = Math.atan2(st.mx, st.mz), back = Math.abs(ang) > 1.95, mv = clamp(back ? wrapA(ang - PI) : ang, -0.8, 0.8) * 0.7;
      var py = lerp(st.idleYaw + D.stanceYaw, mv, amp), cy = Math.cos(py), sy = Math.sin(py);
      var half = Pp.duty * Pp.cyc / 2 * amp, sw = 0, low = 0, dd = [0, 0];
      for (i = 0; i < 2; i++) {
        var s = SD[i], u = (st.ph + i * 0.5) % 1, Fo = D.foot[i], d, h = 0, pitch, w = 0;
        var bad = Pp.limp > 0 && i === Pp.limpSide ? Pp.limp : 0;
        if (u < Pp.duty) {
          var k = u / Pp.duty; d = half * (1 - 2 * k);
          pitch = k < 0.2 ? -Pp.strike * (1 - k / 0.2) : Pp.push * sstep(0.55, 1, k);
          w = Math.sin(PI * k);
        } else {
          var k2 = (u - Pp.duty) / (1 - Pp.duty); d = half * (2 * sstep(0, 1, k2) - 1);
          h = Pp.lift * Math.sin(PI * warp(k2, Pp.peak)) * (1 - 0.7 * bad);
          pitch = k2 < 0.4 ? Pp.push * (1 - k2 / 0.4) : -Pp.strike * sstep(0.55, 1, k2);
          if (bad) { pitch += bad * 0.6 * Math.sin(PI * k2); d *= 1 - 0.35 * bad; }
        }
        d += Pp.off * amp + D.footOff[i] * (1 - amp);
        h *= amp; pitch *= amp;
        if (st.turning) { var tp = st.turnPh * 2 - i; if (tp > 0 && tp < 1) h += 0.05 * Math.sin(PI * tp); }
        sw += s * w * amp; dd[i] = d; low += w * amp;
        var lat = s * (Pp.width * b.hip + D.wide), fyaw = py + s * Pp.toe;
        var along = st.mx * Math.sin(fyaw) + st.mz * Math.cos(fyaw);
        if (amp > 0.05) pitch *= clamp(along * 1.4, -1, 1);
        var ay = ANK + h, bk = 0;
        if (pitch > 0) { ay += 0.135 * Math.sin(pitch); bk = 0.135 * (1 - Math.cos(pitch)); } else if (pitch < 0) { ay += 0.065 * Math.sin(-pitch); bk = -0.065 * (1 - Math.cos(pitch)); }
        Fo.p.set(lat * cy + st.mx * d - Math.sin(fyaw) * bk, ay, -lat * sy + st.mz * d - Math.cos(fyaw) * bk);
        Fo.yaw = fyaw; Fo.pitch = pitch; Fo.roll = 0;
        D.knee[i].set(Math.sin(fyaw) + s * 0.12, 0, Math.cos(fyaw)).normalize();
        st.swing[i] = clamp(-d / (half + 0.03), -1, 1) * amp;
      }
      D.pelOsc = -Pp.yawAmp * amp * (dd[1] - dd[0]) / (2 * half + 0.03);
      D.pelYaw = py + D.pelOsc;
      D.pelX = sw * Pp.sway * b.hip; D.pelRoll = sw * Pp.rollAmp;
      D.pelY = 0.97 - Pp.crouch - Pp.bob * low;
      var Lm = (L_TH + L_SH) * 0.993;
      for (i = 0; i < 2; i++) {
        var hx = D.pelX + SD[i] * 0.09 * b.hip * Math.cos(D.pelYaw), hz = D.pelZ - SD[i] * 0.09 * b.hip * Math.sin(D.pelYaw), fp = D.foot[i].p;
        var hor = (fp.x - hx) * (fp.x - hx) + (fp.z - hz) * (fp.z - hz);
        if (hor < Lm * Lm) { var maxY = fp.y + Math.sqrt(Lm * Lm - hor) + 0.04; if (D.pelY > maxY) D.pelY = maxY; }
      }
    }
    function track(R, x, y, ang, dt) {
      var st = R.st;
      if (R.lx === undefined) { R.lx = x; R.ly = y; R.la = ang; return; }
      var dx = x - R.lx, dy = y - R.ly, d = Math.hypot(dx, dy); R.lx = x; R.ly = y;
      var dA = wrapA(ang - R.la); R.la = ang;
      if (!(dt > 0)) return;
      if (d > 40) d = dx = dy = 0;
      var v = d / dt / (M * R.size);
      st.spd += (v - st.spd) * Math.min(1, dt * 8);
      if (d > 1e-3) {
        var c = Math.cos(ang), s = Math.sin(ang), f = (dx * c + dy * s) / d, rt = (-dx * s + dy * c) / d, k = Math.min(1, dt * 10);
        st.mx += (-rt - st.mx) * k; st.mz += (f - st.mz) * k; var l = Math.hypot(st.mx, st.mz) || 1; st.mx /= l; st.mz /= l;
      }
      st.amp += (clamp((st.spd - 0.08) / 0.35, 0, 1) - st.amp) * Math.min(1, dt * 7);
      st.idleYaw = clamp(st.idleYaw + dA, -1.3, 1.3);
    }
    function springs(st, dt) {
      var n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n;
      for (var i = 0; i < n; i++) {
        st.hv += (-140 * st.hx - 14 * st.hv) * h; st.hx += st.hv * h;
        st.rkv += (-520 * st.rk - 23 * st.rkv) * h; st.rk += st.rkv * h;
        st.ryv += (-300 * st.ry - 18 * st.ryv) * h; st.ry += st.ryv * h;
        st.huv += (-160 * st.hu - 15 * st.huv) * h; st.hu += st.huv * h;
      }
    }

    // ---------- pools ----------
    var pools = {}, active = [], frame = 0;
    function takeRig(kind) {
      var p = pools[kind] || (pools[kind] = []), R = p.pop() || makeRig(kind);
      R.root.visible = true; resetState(R); active.push(R); return R;
    }
    function sweep() {
      for (var i = active.length - 1; i >= 0; i--) {
        var R = active[i];
        if (R.stamp === frame) continue;
        R.root.visible = false; if (R.owner) R.owner.__r = null; R.owner = null;
        pools[R.kind].push(R); active.splice(i, 1);
      }
    }
    function variantOf(kind, look, id) {
      if (!look) return 0;
      if (look.v3 === undefined || look.v3k !== kind) { look.v3 = ((id || 1) * 2654435761 >>> 0) % VAR[kind].length; look.v3k = kind; }
      return look.v3;
    }
    function rigFor(o, kind, look) {
      var R = o.__r;
      if (!R || R.owner !== o) {
        R = takeRig(kind); R.owner = o; o.__r = R;
        R.mat.map = atlasFor(kind, variantOf(kind, look, o.id || Math.round(o.x * 7 + o.y)));
        R.seed = frac(((o.id || Math.round(o.x + o.y * 3)) * 0.6180339887) + 0.13);
        R.ang = o.angle || 0;
      }
      R.stamp = frame; return R;
    }

    // ---------- zombies ----------
    function zombieArms(R, kind, t, strike, hit, amp) {
      var sd = R.seed, sw = R.st.swing, i, s;
      for (i = 0; i < 2; i++) {
        s = SD[i];
        var sway = Math.sin(t * 1.3 + sd * 9 + i * 2.1) * 0.05;
        if (kind === "runner") {
          if (strike > 0.05) handRel(R, i, -s * 0.06, 0.05 * strike, 0.5 * strike + 0.1, true, s * 0.4, -1, -0.2, 0.2);
          else handRel(R, i, s * 0.04, -0.3 + 0.08 * Math.max(0, sw[i]), 0.08 + 0.3 * sw[i] * Math.max(0.4, amp), true, s * 0.3, -0.25, -1);
        } else if (kind === "brute") {
          if (strike > 0.02) {
            var up = R.st.atkA < 0.2 ? sstep(0, 0.2, R.st.atkA) : 1 - sstep(0.2, 0.42, R.st.atkA), dn = sstep(0.2, 0.42, R.st.atkA) * (1 - sstep(0.6, 1, R.st.atkA));
            handRel(R, i, lerp(s * 0.16, -s * 0.06, up + dn), lerp(-0.5, 0.42, up) - 0.3 * dn, lerp(0.1, 0.1, up) + 0.45 * dn, true, s * 0.5, up > 0.5 ? 1 : -1, -0.3);
          } else handRel(R, i, s * 0.17, -0.5 + Math.abs(sway), 0.1 + 0.15 * sw[i], false, s * 0.6, 0, -1);
        } else if (kind === "spitter") {
          handRel(R, i, s * 0.03, -0.42 + sway, 0.12 + 0.08 * sw[i] + strike * 0.3, true, s * 0.4, -0.3, -1, 0.5);
        } else {
          var reach = R.seed < 0.55 || i === (R.seed < 0.8 ? 1 : 0);
          if (strike > 0.05 || reach) handRel(R, i, -s * 0.04, -0.12 + sway + 0.12 * strike, 0.46 + 0.16 * strike, true, s * 0.5, -1, -0.25, 0.9 - 0.6 * strike);
          else handRel(R, i, s * 0.05, -0.53, 0.05 + 0.16 * sw[i] * amp, false, s * 0.15, 0.1, -1);
        }
        if (hit > 0.02) { D.hand[i].p.y += hit * 0.15; D.hand[i].p.z -= hit * 0.12; }
      }
    }
    function animZombie(z, dt, t) {
      var kind = z.type, R = rigFor(z, kind, api.lookOf(z)), st = R.st, sd = R.seed;
      var da = wrapA(z.angle - R.ang); R.ang += da * Math.min(1, dt * 7 + (dt ? 0 : 1));
      track(R, z.x, z.y, R.ang, dt);
      if (z.frozen) { st.spd = 0; st.amp = 0; }
      if (z.hitT > st.lastHit + 0.001) { st.hv += kind === "brute" ? 3 : 6; st.hr = (Math.random() - 0.5) * 2; }
      st.lastHit = z.hitT;
      springs(st, dt);
      var hit = Math.max(0, st.hx), amp = st.amp;
      st.atkA = z.atkT > 0 ? 1 - z.atkT / 0.85 : 1;
      var strike = st.atkA < 0.45 ? Math.sin(PI * st.atkA / 0.45) : 0;
      resetD();
      var P = gaitParams(kind, st.spd), sway = Math.sin(t * 1.1 + sd * 7) * 0.05;
      if (kind === "runner") {
        D.pelPitch = 0.06 + 0.1 * amp; D.spPitch = 0.2 + 0.1 * amp; D.chPitch = 0.3 + 0.12 * amp; P.crouch = 0.04;
        D.hdPitch = -0.08 + Math.sin(t * 9 + sd) * 0.03; D.hdRoll = Math.sin(t * 3 + sd * 5) * 0.12; D.jaw = 0.3 + 0.12 * Math.sin(t * 11 + sd * 3);
      } else if (kind === "brute") {
        D.pelPitch = 0.05; D.spPitch = 0.08; D.chPitch = 0.14; D.shrug[0] = D.shrug[1] = 0.025; D.wide = 0.03; P.crouch = 0.03;
        D.chRoll = Math.sin(st.ph * TAU) * 0.07 * amp; D.hdPitch = 0.12; D.hdYaw = Math.sin(t * 0.6 + sd * 4) * 0.1; D.jaw = 0.08;
        if (strike > 0.02) { var a2 = st.atkA; D.chPitch += -0.3 * (a2 < 0.2 ? sstep(0, 0.2, a2) : 1 - sstep(0.2, 0.3, a2)) + 0.6 * sstep(0.2, 0.4, a2) * (1 - sstep(0.6, 1, a2)); D.spPitch += 0.2 * sstep(0.2, 0.4, a2) * (1 - sstep(0.6, 1, a2)); D.jaw += 0.3 * strike; }
      } else if (kind === "spitter") {
        var wind = z.spitT < 0.45 ? sstep(0.45, 0.05, z.spitT) : 0, since = 2.4 - z.spitT, rel = since >= 0 && since < 0.4 ? 1 - since / 0.4 : 0;
        D.pelPitch = 0.12; D.spPitch = 0.28; D.chPitch = 0.42 - 0.3 * wind + 0.15 * rel; P.crouch = 0.07;
        D.hdPitch = -0.2 - 0.45 * wind + 0.45 * rel + sway; D.hdRoll = Math.sin(t * 0.8 + sd * 6) * 0.15; D.jaw = 0.12 + 0.12 * wind + 0.6 * rel;
        D.sac = 1 + 0.08 * Math.sin(t * 5 + sd * 9) + 0.45 * wind - 0.3 * rel; D.prot[0] = D.prot[1] = 0.03;
      } else {
        P.limp = 0.55; P.limpSide = sd < 0.5 ? 0 : 1;
        D.pelPitch = 0.06; D.spPitch = 0.1; D.chPitch = 0.16 + sway; D.chRoll = Math.sin(st.ph * TAU) * 0.06 * amp + (sd - 0.5) * 0.15;
        D.hdPitch = 0.05 + Math.sin(t * 1.3 + sd * 5) * 0.08; D.hdRoll = 0.14 * Math.sin(sd * 19) + Math.sin(t * 0.9 + sd * 3) * 0.06; D.hdYaw = Math.sin(t * 0.7 + sd * 11) * 0.15;
        D.jaw = 0.14 + 0.1 * Math.sin(t * 2 + sd * 7);
      }
      D.chPitch += strike * 0.35 - hit * 0.5; D.spPitch += strike * 0.12 - hit * 0.2; D.hdPitch += strike * 0.2 - hit * 0.6; D.jaw += strike * 0.4 + hit * 0.3;
      D.chYaw += st.hr * hit * 0.5; D.chRoll += st.hr * hit * 0.3;
      gait(R, P, dt);
      torso(R);
      zombieArms(R, kind, t, strike, hit, amp);
      limbs(R); apply(R);
      R.root.position.set(z.x, 0, z.y); R.root.rotation.set(0, PI / 2 - R.ang, 0); R.blob.visible = true;
      var k = z.hitT > 0 ? z.hitT / 0.08 : 0; R.mat.userData.flash.value.setRGB(k * 0.55, k * 0.06, k * 0.04);
      R.mat.emissiveIntensity = kind === "spitter" ? 0.8 + 0.4 * Math.sin(t * 4 + sd * 5) : 0.9;
    }

    // ---------- falls ----------
    function deathPose(R, tau) {
      var sd = R.seed, r1 = frac(sd * 7.13), r2 = frac(sd * 3.71), r3 = frac(sd * 5.29), i;
      var g = clamp((tau - 0.04) / 0.62, 0, 1); g *= g;
      var settle = sstep(0.45, 1.0, tau), flail = sstep(0, 0.12, tau) * (1 - settle), buckle = Math.sin(PI * Math.min(1, tau / 0.7)) * (1 - settle);
      resetD();
      D.pelY = 0.97 - 0.2 * buckle; D.pelPitch = -0.15 * buckle; D.chPitch = -0.4 * flail - 0.05 * settle; D.spPitch = -0.15 * flail;
      D.chRoll = (r1 - 0.5) * 0.3 * settle; D.chYaw = (r2 - 0.5) * 0.5 * settle;
      D.hdYaw = (r1 < 0.5 ? -1 : 1) * (0.5 + 0.4 * r3) * settle; D.hdPitch = -0.5 * flail - 0.12 * settle; D.hdRoll = (r2 - 0.5) * 0.4 * settle; D.jaw = 0.1 + 0.25 * settle;
      for (i = 0; i < 2; i++) {
        var s = SD[i], Fo = D.foot[i], bent = (r2 > 0.5) === (i === 1);
        var sx = s * (0.11 + 0.05 * (i ? r1 : r3)) * R.b.hip;
        Fo.p.set(lerp(s * 0.1, bent ? s * 0.17 : sx * 1.3, settle), ANK + (bent ? 0.28 * settle : 0) + 0.1 * buckle, bent ? -0.06 * settle : 0);
        Fo.yaw = s * lerp(0.1, bent ? 0.3 : 0.75, settle); Fo.pitch = bent ? 1.45 * settle : 0.2 * buckle; Fo.roll = 0;
        D.knee[i].set(bent ? s * 0.3 : s * 0.15, 0, 1).normalize();
      }
      torso(R);
      for (i = 0; i < 2; i++) {
        s = SD[i];
        var across = r3 > 0.7 && i === 0;
        var fx = s * 0.22, fy = 0.28, fz = 0.25;
        var lx = across ? -s * 0.3 : s * (0.4 + 0.12 * (i ? r2 : r1)), ly = across ? -0.15 : 0.08 + 0.25 * (i ? r3 : r2), lz = across ? 0.12 : -0.06;
        var H = D.hand[i];
        H.p.set(lerp(fx, lx, settle), lerp(fy, ly, settle), lerp(fz, lz, settle)).add(R.J.sh[i]);
        H.pole.set(s * 0.3, -0.3, across ? 1 : -1).normalize(); H.free = true; H.droop = 0;
      }
      limbs(R); apply(R);
      return g;
    }
    function lay(R, x, y, face, g, tau, sink) {
      var bounce = tau > 0.66 ? Math.exp(-(tau - 0.66) * 9) * Math.sin((tau - 0.66) * 22) * 0.06 : 0;
      R.root.position.set(x, 0.11 * R.b.g * M * R.size * g - (sink || 0), y);
      R.root.rotation.set(-(PI / 2) * g + bounce, PI / 2 - face + (R.seed - 0.5) * 0.4 * g, 0, "YXZ");
    }
    var CTYPE = { 13: "runner", 25: "brute", 15: "spitter" };
    function animCorpse(c, dt) {
      var kind = c.type || CTYPE[c.r] || "shambler", R = rigFor(c, kind, c.look), st = R.st;
      if (!st.dead) { st.dead = true; st.deathT = Math.max(0, 14 - c.t); st.settled = false; }
      st.deathT += dt;
      var g = 1;
      if (!st.settled || !st.posed) { g = deathPose(R, st.deathT); st.posed = true; if (st.deathT > 1.3) st.settled = true; }
      lay(R, c.x, c.y, c.a + PI, g, st.deathT, c.t < 1.5 ? (1.5 - c.t) * 14 : 0);
      R.blob.visible = false; R.mat.userData.flash.value.setRGB(0, 0, 0);
    }

    // ---------- player ----------
    var player = makeRig("player");
    player.root.visible = false;
    var rifle = new T.Group(), rifleMesh = new T.Mesh(buildRifle(), player.mat), magGeo = buildMag();
    rifleMesh.castShadow = true; rifle.add(rifleMesh); player.body.add(rifle);
    var mag = new T.Mesh(magGeo, player.mat); mag.castShadow = true; player.body.add(mag);
    var lens = new T.Mesh(new T.CircleGeometry(0.0115, 14), new T.MeshBasicMaterial({ color: 0xfff6e0, toneMapped: false })); lens.position.set(-0.031, 0.026, 0.757); rifle.add(lens);
    player.muzzle = new T.Object3D(); player.muzzle.position.set(0, 0.036, 0.93); rifle.add(player.muzzle);
    player.lightPt = new T.Object3D(); player.lightPt.position.set(-0.031, 0.026, 0.77); rifle.add(player.lightPt);
    player.aimPt = new T.Object3D(); player.aimPt.position.set(-0.031, 0.026, 1.8); rifle.add(player.aimPt);
    var MAG_SEAT = V(0, -0.03, 0.415), MAG_OUT = V(0.03, -0.23, 0.415);
    var drops = [];
    for (var di = 0; di < 4; di++) { var dm = new T.Mesh(magGeo, player.mat); dm.visible = false; dm.castShadow = true; dm.scale.setScalar(M); scene.add(dm); drops.push({ m: dm, t: 0, v: V(), w: V() }); }

    var gq = new T.Quaternion(), gp = V(), _gq = new T.Quaternion(), _hq = new T.Quaternion(), _mp = V(), _gv = V(), _g0 = V(), _g1 = V(), _g2 = V(), _g3 = V();
    function G2B(x, y, z, out) { return out.set(x, y, z).applyQuaternion(gq).add(gp); }
    function gDir(x, y, z, out) { return out.set(x, y, z).applyQuaternion(gq); }
    function cDir(R, x, y, z, out) { return out.set(x, y, z).applyQuaternion(R.q.chest); }
    // Grips in gun space: c = centre of the gripped part, dir = hand axis (wrist → knuckles), th = index/thumb side,
    // ox = distance from the palm's centre line to the part's centre.
    var GRIP_R = { c: V(0, -0.064, 0.29), dir: V(0, -0.34, 0.94), th: V(0, 0.94, 0.34), ox: 0.03 };
    var GRIP_L = { c: V(0, 0.036, 0.56), dir: V(-0.659, -0.207, 0.724), th: V(0.691, 0.218, 0.691), ox: 0.04 };
    function mkPose() { return { p: V(), dir: V(), th: V() }; }
    var PA = mkPose(), PB = mkPose(), PC = mkPose(), PO = mkPose();
    /** Wrist position and hand axes that close hand i around a part centred at c (body space). */
    function gripAt(i, c, dir, th, ox, out) {
      frameQ(dir, th, _hq);
      out.dir.copy(dir).normalize(); out.th.copy(th).normalize();
      out.p.copy(c).sub(_gv.set(SD[i] * ox, 0.082, 0).applyQuaternion(_hq));
      return out;
    }
    function gripGun(i, g0, out) { return gripAt(i, G2B(g0.c.x, g0.c.y, g0.c.z, _g1), gDir(g0.dir.x, g0.dir.y, g0.dir.z, _g2), gDir(g0.th.x, g0.th.y, g0.th.z, _g3), g0.ox, out); }
    /** Support hand around the magazine (m = the magazine's seat offset in gun space). */
    function magGrip(m, out) { return gripAt(1, G2B(m.x, m.y - 0.09, m.z + 0.015, _g1), gDir(0, -0.3, 0.95, _g2), gDir(0, 0.95, 0.3, _g3), 0.028, out); }
    function pouchGrip(R, out) { return gripAt(1, cDir(R, 0.075, -0.03, 0.19, _g1).add(R.J.chest), cDir(R, 0, -1, 0.15, _g2), cDir(R, -1, 0, 0, _g3), 0.025, out); }
    function boltGrip(out) { return gripAt(1, G2B(0.024, 0.02, 0.33, _g1), gDir(0, 0.2, 0.98, _g2), gDir(0, 0.98, -0.2, _g3), 0.03, out); }
    function rummage(t, out) { return gripAt(1, _g1.set(0.06 + 0.07 * Math.sin(t * 6.3), 0.16 + 0.04 * Math.abs(Math.sin(t * 8.7)), 0.45 + 0.05 * Math.cos(t * 5.1)), _g2.set(0, -0.6, 0.8), _g3.set(-1, 0, 0), 0.02, out); }
    function mixPose(a, b, t, out) { out.p.lerpVectors(a.p, b.p, t); out.dir.lerpVectors(a.dir, b.dir, t).normalize(); out.th.lerpVectors(a.th, b.th, t).normalize(); return out; }
    function kf(x, keys) { if (x <= keys[0][0]) return keys[0][1]; for (var i = 1; i < keys.length; i++) if (x <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], sstep(keys[i - 1][0], keys[i][0], x)); return keys[keys.length - 1][1]; }
    function dropMag(pos) {
      var d = drops[0];
      for (var i = 0; i < drops.length; i++) { if (!drops[i].m.visible) { d = drops[i]; break; } if (drops[i].t > d.t) d = drops[i]; }
      player.body.updateMatrixWorld(true);
      d.m.position.copy(pos).applyMatrix4(player.body.matrixWorld);
      d.m.quaternion.copy(player.body.getWorldQuaternion(_gq)).multiply(gq);
      d.m.visible = true; d.t = 0; d.v.set((Math.random() - 0.5) * 40, -40, (Math.random() - 0.5) * 40); d.w.set(Math.random() * 8 - 4, Math.random() * 4 - 2, Math.random() * 8 - 4);
    }
    var _de = new T.Euler();
    function stepDrops(dt) {
      drops.forEach(function (d) {
        if (!d.m.visible) return;
        d.t += dt; if (d.t > 12) { d.m.visible = false; return; }
        if (d.m.position.y > 1.2) {
          d.v.y -= 9.8 * M * dt; d.m.position.addScaledVector(d.v, dt);
          d.m.quaternion.multiply(_q1.setFromEuler(_de.set(d.w.x * dt, d.w.y * dt, d.w.z * dt)));
          if (d.m.position.y <= 1.2) { d.m.position.y = 1.2; _de.setFromQuaternion(d.m.quaternion, "YXZ"); d.m.quaternion.setFromEuler(_de.set(0, _de.y, PI / 2, "YXZ")); }
        }
      });
    }
    var gunDrop = { on: false, t: 0, y0: 0 };
    function animPlayer(G, p, dt, t, ctx) {
      var R = player, st = R.st, P;
      R.root.visible = true; R.stamp = frame;
      stepDrops(dt);
      if (G.over) {
        if (!st.dead) {
          st.dead = true; st.deathT = 0; st.settled = false; st.posed = false;
          scene.attach(rifle); scene.attach(mag); gunDrop.on = true; gunDrop.t = 0; gunDrop.y0 = rifle.position.y;
        }
        st.deathT += dt;
        var g = 1;
        if (!st.settled || !st.posed) { g = deathPose(R, st.deathT); st.posed = true; if (st.deathT > 1.3) st.settled = true; }
        lay(R, p.x, p.y, p.angle, g, st.deathT, 0);
        if (gunDrop.on) { // the rifle falls from the hands and lands on its side
          gunDrop.t += dt;
          var k = Math.min(1, gunDrop.t * 2.5);
          rifle.position.y = Math.max(2.2, gunDrop.y0 - 0.5 * 9.8 * M * gunDrop.t * gunDrop.t);
          _de.setFromQuaternion(rifle.quaternion, "YXZ"); rifle.quaternion.setFromEuler(_de.set(lerp(_de.x, 0, k), _de.y, lerp(_de.z, PI / 2, k), "YXZ"));
          mag.quaternion.copy(rifle.quaternion); mag.position.copy(rifle.position).add(_g0.copy(MAG_SEAT).multiplyScalar(M).applyQuaternion(rifle.quaternion));
          if (rifle.position.y <= 2.2 && k >= 1) gunDrop.on = false;
        }
        R.root.updateMatrixWorld(true);
        return;
      }
      if (st.dead) { st.dead = false; st.posed = false; R.body.attach(rifle); R.body.attach(mag); rifle.scale.setScalar(1); mag.scale.setScalar(1); R.lx = undefined; }
      track(R, p.x, p.y, p.angle, dt);
      R.root.position.set(p.x, 0, p.y); R.root.rotation.set(0, PI / 2 - p.angle, 0); R.blob.visible = true;
      // recoil, flinch
      if (st.shots === undefined) st.shots = G.shots;
      if (G.shots > st.shots) { st.rkv += 0.75; st.ryv += (Math.random() - 0.5) * 1.6; }
      st.shots = G.shots;
      if (p.hurt > st.hurtPrev + 0.05) st.huv += 5;
      st.hurtPrev = p.hurt || 0;
      springs(st, dt);
      var amp = st.amp, reload = G.reloadT > 0 && !G.scavenge, scav = G.reloadT > 0 && G.scavenge;
      if (G.reloadT > 0) { if (!st.rlOn) { st.rlOn = true; st.rlTot = Math.max(G.reloadT, 0.1); st.dropped = false; } } else st.rlOn = false;
      var rp = reload ? clamp(1 - G.reloadT / st.rlTot, 0, 1) : 0, sp = scav ? clamp(1 - G.reloadT / st.rlTot, 0, 1) : 0;
      var kneel = scav ? sstep(0, 0.12, sp) * (1 - sstep(0.86, 1, sp)) * (1 - amp) : 0, low = scav ? sstep(0, 0.1, sp) * (1 - sstep(0.88, 1, sp)) : 0;
      var inR = reload ? sstep(0, 0.1, rp) * (1 - sstep(0.85, 1, rp)) : 0, hu = st.hu;
      // legs: a bladed stance (left foot forward), tactical walk/jog that keeps the hips toward the movement
      resetD();
      P = gaitParams("player", st.spd); P.crouch = 0.04 + 0.03 * P.runness + 0.02 * inR;
      D.stanceYaw = -0.3; D.footOff[0] = -0.1; D.footOff[1] = 0.11;
      gait(R, P, dt);
      // upper body: chest turned to bring the rifle on line, cheek on the stock, head following the aim
      var aimP = clamp(ctx.gunPitch || 0, -0.4, 0.35);
      D.pelPitch = 0.05; D.spPitch = 0.06; D.pelZ = -0.02;
      D.chPitch = 0.12 + aimP * 0.25 - st.rk * 3 - hu * 0.35 + 0.08 * inR; D.chYaw = -0.42 + 0.1 * inR;
      D.hdYaw = -0.04 + 0.12 * inR; D.hdPitch = aimP * 0.75 + 0.12 - hu * 0.4 + 0.3 * inR + 0.4 * low; D.hdRoll = 0.14 * (1 - inR);
      if (kneel > 0) {
        D.pelY = lerp(D.pelY, 0.56, kneel); D.pelPitch += 0.25 * kneel; D.spPitch += 0.3 * kneel; D.chPitch += 0.35 * kneel; D.chYaw = lerp(D.chYaw, -0.15, kneel);
        var F0 = D.foot[0], F1 = D.foot[1];
        F0.p.lerp(_g0.set(-0.13, ANK + 0.05, -0.32), kneel); F0.pitch = lerp(F0.pitch, 1.15, kneel);
        F1.p.lerp(_g0.set(0.12, ANK, 0.3), kneel); F1.pitch = lerp(F1.pitch, 0, kneel);
      }
      torso(R);
      // rifle: butt in the right shoulder pocket, along the aim; recoil kicks it back and the muzzle up
      var bob = Math.sin(st.ph * TAU * 2) * 0.008 * amp, breathe = Math.sin(t * 1.7) * 0.004;
      var roll = 0.03 + kf(rp, [[0, 0], [0.1, 0.5], [0.72, 0.5], [0.86, 0.1], [1, 0]]) - 0.4 * low;
      var pitch = aimP - st.rk * 4.5 + breathe + kf(rp, [[0, 0], [0.1, 0.28], [0.72, 0.28], [0.88, 0]]) + 0.9 * low;
      gq.setFromEuler(_e.set(pitch, st.ry * 0.5 + Math.sin(t * 0.9) * 0.006 - 0.25 * low, roll));
      gp.copy(R.J.sh[0]).add(cDir(R, 0.075, 0.01, 0.07, _g0));
      gp.add(_g0.set(0.04 * inR, bob - 0.05 * inR, -st.rk - 0.07 * inR));
      if (low > 0) gp.lerp(_g0.copy(R.J.sh[0]).add(cDir(R, -0.05, -0.33, 0.2, _g1)), low);
      rifle.position.copy(gp); rifle.quaternion.copy(gq);
      // right hand on the pistol grip
      var rg = gripGun(0, GRIP_R, PA);
      handGrip(0, rg.p, rg.dir, rg.th, _g0.set(-0.9, -1, -0.35));
      // support hand: handguard, or the magazine change / scavenging
      var hg = gripGun(1, GRIP_L, PB), left = hg, magShown = true;
      _mp.copy(MAG_SEAT);
      if (reload) {
        var pull = sstep(0.08, 0.26, rp);
        if (rp < 0.28) _mp.lerpVectors(MAG_SEAT, MAG_OUT, pull);
        else if (rp < 0.42) magShown = false;
        else if (rp < 0.66) { // fresh magazine: pouch → under the well → seated
          var ins = sstep(0.44, 0.6, rp), seat = sstep(0.6, 0.66, rp);
          cDir(R, 0.075, -0.05, 0.19, _g0).add(R.J.chest);
          G2B(MAG_SEAT.x, MAG_SEAT.y - 0.12 * (1 - seat), MAG_SEAT.z + 0.01 * (1 - seat), _g1);
          _mp.lerpVectors(_g0, _g1, ins).sub(gp).applyQuaternion(_gq.copy(gq).invert());
        }
        if (rp >= 0.28 && !st.dropped) { st.dropped = true; dropMag(G2B(MAG_OUT.x, MAG_OUT.y, MAG_OUT.z, _g0)); }
        if (rp < 0.08) left = mixPose(hg, magGrip(MAG_SEAT, PC), sstep(0, 0.08, rp), PO);
        else if (rp < 0.28) left = magGrip(_mp, PO);
        else if (rp < 0.42) { magGrip(MAG_OUT, PC); left = mixPose(PC, pouchGrip(R, PO), sstep(0.28, 0.4, rp), PO); }
        else if (rp < 0.66) left = magGrip(_mp, PO);
        else if (rp < 0.72) { left = magGrip(MAG_SEAT, PO); left.p.addScaledVector(gDir(0, 1, 0, _g0), 0.025 * Math.sin(PI * sstep(0.66, 0.72, rp))); }
        else if (rp < 0.86) {
          magGrip(MAG_SEAT, PC); left = mixPose(PC, boltGrip(PO), sstep(0.72, 0.8, rp), PO);
          if (rp > 0.8) left.p.addScaledVector(gDir(-1, 0, 0, _g0), 0.012 * Math.sin(PI * sstep(0.8, 0.86, rp)));
        } else { boltGrip(PC); left = mixPose(PC, hg, sstep(0.86, 0.98, rp), PO); }
      } else if (low > 0) left = mixPose(hg, rummage(t, PC), low, PO);
      handGrip(1, left.p, left.dir, left.th, _g0.set(1, -1, -0.2));
      mag.visible = magShown;
      G2B(_mp.x, _mp.y, _mp.z, mag.position); mag.quaternion.copy(gq);
      limbs(R); apply(R);
      R.root.updateMatrixWorld(true);
    }

    // ---------- warm-up: build every look a little at a time so nothing stalls mid-fight ----------
    var warmQ = [];
    // bodies and the shared normal map now (no GPU readback later, while shaders compile); variant paint jobs later
    ["shambler", "runner", "brute", "spitter"].forEach(function (k) { kindData(k); atlasFor(k, 0); for (var v = 1; v < VAR[k].length; v++) warmQ.push([k, v]); });
    function warmStep() {
      if (!warmQ.length) return;
      var w = warmQ.shift(); atlasFor(w[0], w[1]); // paint one more outfit variant per frame
    }

    // ---------- API ----------
    return {
      player: player,
      beginFrame: function () { frame++; },
      endFrame: sweep,
      animZombie: animZombie,
      animCorpse: animCorpse,
      animPlayer: animPlayer,
      hidePlayer: function () { player.root.visible = false; drops.forEach(function (d) { d.m.visible = false; }); },
      headHeight: function (type) { return HEAD_H[type] || 100; },
      /** Light direction for the flashlight: along the rifle with a slight downward tilt. */
      beamTarget: function (out) { player.aimPt.getWorldPosition(out); return out; },
      setShadows: function (on) { player.mesh.castShadow = on; rifleMesh.castShadow = on; active.forEach(function (R) { R.mesh.castShadow = on; }); E.shadowsOn = on; },
      warmStep: warmStep
    };
  };
})();
