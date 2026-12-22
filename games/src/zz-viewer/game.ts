import { run, loadKit, loadActor, THREE, Actor } from "@engine";
const q = new URLSearchParams(location.search);
run({ slug: "v", title: "v", accent: "#fff", bg: "#345", music: "chill", touch: [], keys: [], async build(g) {
  g.gfx.setWorld({ top: "#3f8fe0", mid: "#bfe3f5", bot: "#8f9aa8", sun: { dir: [0.5, 0.75, 0.45], color: "#fff0d8", power: 3.2 }, hemi: { sky: "#cfe6ff", ground: "#8a7f78", power: 1 }, fog: { near: 80, far: 260 }, rim: "#bfe0ff", rimPower: 0.25 });
  const list: THREE.Object3D[] = []; const cols = +(q.get("cols") ?? 6), sp = +(q.get("sp") ?? 10);
  if (q.get("kit")) { const k = await loadKit(q.get("kit")!); for (const n of k.names(new RegExp(q.get("re") ?? "."))) { const m = k.mesh(n); list.push(m); } }
  const acts: Actor[] = []; for (const c of (q.get("chars") ?? "").split(",").filter(Boolean)) { const a = await loadActor(c); a.play(q.get("clip") ?? "Idle"); a.root.scale.setScalar(+(q.get("s") ?? 1)); acts.push(a); list.push(a.root); }
  const rows = Math.ceil(list.length / cols); list.forEach((o, i) => { o.position.set((i % cols - (cols - 1) / 2) * sp, 0, (Math.floor(i / cols) - (rows - 1) / 2) * sp); g.scene.add(o); });
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), (await import("@engine")).uber({ color: "#b9c0c8", rough: 0.9 })); fl.rotation.x = -Math.PI / 2; fl.receiveShadow = true; g.scene.add(fl);
  const d = +(q.get("d") ?? 40), a = +(q.get("a") ?? 0.6); g.camera.position.set(Math.sin(a) * d * 0.5, d * 0.55, d * 0.9); g.camera.lookAt(0, +(q.get("ly") ?? 2), 0); g.gfx.track(new THREE.Vector3(), +(q.get("sh") ?? d * 0.7));
  return { reset() {}, update() {}, idle(dt) { for (const x of acts) x.update(dt); } };
} });
