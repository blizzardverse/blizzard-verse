import { THREE, G, LK, fuse } from "@engine";
/* What the hero carries, and what the player aims with. */
export type GunName = "pistol" | "shotgun" | "repeater";
export interface Gun { name: string; mag: number; rate: number; dmg: number; /** Bullets per shot. */ n: number; spread: number; reload: number; range: number; /** Where the barrel ends, from the hero's middle. */ tip: number }
export const GUNS: Record<GunName, Gun> = {
  pistol: { name: "Pistol", mag: 12, rate: 0.23, dmg: 17, n: 1, spread: 0.03, reload: 1, range: 26, tip: 1.06 },
  shotgun: { name: "Shotgun", mag: 6, rate: 0.72, dmg: 15, n: 8, spread: 0.17, reload: 1.5, range: 13, tip: 1.45 },
  repeater: { name: "Repeater", mag: 36, rate: 0.085, dmg: 13, n: 1, spread: 0.065, reload: 1.4, range: 24, tip: 1.4 },
};
type V3 = [number, number, number];
const steel = "#56607e", dark = "#252b40", wood = "#9a5a30", brass = "#d8a44a", LENS = "#fff2c4", X: V3 = [Math.PI / 2, 0, 0];
/** The torch clipped under every barrel; its beam is drawn by the game. */
const torch = (y: number, z: number) => [{ geo: G.cyl(0.042, 0.036, 0.2, 12, dark, LK.metal), at: [0, y, z] as V3, rot: X }, { geo: G.cyl(0.05, 0.05, 0.05, 12, steel, LK.metal), at: [0, y, z + 0.1] as V3, rot: X }, { geo: G.cyl(0.04, 0.04, 0.02, 12, LENS, LK.lamp), at: [0, y, z + 0.13] as V3, rot: X }];
export const gunModels = (): Record<GunName, THREE.BufferGeometry> => ({
  pistol: fuse([
    { geo: G.box(0.094, 0.1, 0.52, steel, LK.metal, 0.02), at: [0, 0.095, 0.2] }, { geo: G.box(0.1, 0.05, 0.2, dark, LK.metal, 0.015), at: [0, 0.1, 0.03] }, { geo: G.box(0.076, 0.07, 0.4, dark, LK.soft, 0.015), at: [0, 0.02, 0.16] }, { geo: G.cyl(0.024, 0.024, 0.05, 10, "#11141f", LK.matte), at: [0, 0.1, 0.47], rot: X },
    { geo: G.box(0.082, 0.27, 0.125, wood, LK.soft, 0.03), at: [0, -0.12, -0.03], rot: [0.24, 0, 0] }, { geo: G.tor(0.05, 0.012, 6, 12, dark, LK.metal), at: [0, -0.04, 0.1], rot: [0, Math.PI / 2, 0] }, { geo: G.box(0.018, 0.03, 0.03, brass, LK.gold), at: [0, 0.16, 0.42] }, { geo: G.box(0.05, 0.03, 0.03, brass, LK.gold), at: [0, 0.16, -0.02] }, ...torch(-0.035, 0.34),
  ]),
  shotgun: fuse([
    ...[-0.048, 0.048].flatMap((x) => [{ geo: G.cyl(0.046, 0.05, 0.95, 14, steel, LK.metal), at: [x, 0.09, 0.44] as V3, rot: X }, { geo: G.cyl(0.052, 0.052, 0.05, 14, brass, LK.gold), at: [x, 0.09, 0.88] as V3, rot: X }, { geo: G.cyl(0.03, 0.03, 0.02, 10, "#0d1018", LK.matte), at: [x, 0.09, 0.91] as V3, rot: X }]),
    { geo: G.box(0.17, 0.17, 0.26, dark, LK.metal, 0.03), at: [0, 0.055, -0.08] }, { geo: G.box(0.13, 0.09, 0.4, wood, LK.soft, 0.035), at: [0, 0, 0.3] }, { geo: G.box(0.1, 0.13, 0.36, wood, LK.soft, 0.04), at: [0, -0.03, -0.34], rot: [0.2, 0, 0] }, { geo: G.box(0.105, 0.2, 0.09, "#7a4524", LK.soft, 0.03), at: [0, -0.075, -0.52], rot: [0.2, 0, 0] }, { geo: G.tor(0.05, 0.012, 6, 12, brass, LK.gold), at: [0, -0.06, -0.1], rot: [0, Math.PI / 2, 0] }, { geo: G.box(0.03, 0.02, 0.16, brass, LK.gold), at: [0, 0.15, -0.1] }, ...torch(-0.06, 0.62),
  ]),
  repeater: fuse([
    { geo: G.box(0.13, 0.17, 0.62, dark, LK.metal, 0.035), at: [0, 0.06, 0.08] }, { geo: G.box(0.1, 0.05, 0.56, steel, LK.metal, 0.015), at: [0, 0.165, 0.12] }, { geo: G.cyl(0.056, 0.056, 0.4, 14, steel, LK.metal), at: [0, 0.075, 0.58], rot: X }, { geo: G.cyl(0.032, 0.032, 0.16, 12, "#0d1018", LK.metal), at: [0, 0.075, 0.84], rot: X }, ...[0.45, 0.56, 0.67].map((z) => ({ geo: G.tor(0.058, 0.012, 6, 14, "#5ff0ff", LK.lamp), at: [0, 0.075, z] as V3 })),
    { geo: G.cyl(0.155, 0.155, 0.1, 20, steel, LK.metal), at: [0, -0.14, 0.18], rot: X }, { geo: G.tor(0.12, 0.018, 8, 24, "#5ff0ff", LK.lamp), at: [0, -0.14, 0.24] }, { geo: G.box(0.08, 0.2, 0.1, dark, LK.soft, 0.03), at: [0, -0.1, -0.12], rot: [0.26, 0, 0] }, { geo: G.box(0.05, 0.05, 0.3, steel, LK.metal), at: [0, 0.08, -0.34] }, { geo: G.box(0.07, 0.2, 0.05, dark, LK.soft, 0.02), at: [0, 0.02, -0.5] }, ...torch(-0.03, 0.62),
  ]),
});

const CSS = `.ll-x{position:absolute;left:50%;top:50%;width:0;height:0;opacity:0;transition:opacity .2s;--o:7px;--c:#fff}.ll-x.on{opacity:1}.ll-x i{position:absolute;background:var(--c);box-shadow:0 0 0 1px rgb(0 0 0/.45);border-radius:2px;transition:background-color .08s}
.ll-x i:nth-child(1){left:-1px;top:-1px;width:3px;height:3px}.ll-x i:nth-child(2){left:-1px;width:3px;height:9px;top:calc(-9px - var(--o))}.ll-x i:nth-child(3){left:-1px;width:3px;height:9px;top:var(--o)}.ll-x i:nth-child(4){top:-1px;height:3px;width:9px;left:calc(-9px - var(--o))}.ll-x i:nth-child(5){top:-1px;height:3px;width:9px;left:var(--o)}
.ll-x b{position:absolute;left:-13px;top:-13px;width:26px;height:26px;opacity:0;background:linear-gradient(45deg,transparent 46%,var(--h,#fff) 46% 54%,transparent 54%),linear-gradient(-45deg,transparent 46%,var(--h,#fff) 46% 54%,transparent 54%);-webkit-mask:radial-gradient(circle,transparent 6px,#000 6.5px);mask:radial-gradient(circle,transparent 6px,#000 6.5px)}
.ll-w{position:absolute;left:50%;top:50%;width:26px;height:20px;margin:-10px 0 0 -13px;opacity:0;clip-path:polygon(50% 0,100% 100%,50% 70%,0 100%);background:#ff5148}`;
export interface Sight { set(o: { on: boolean; spread: number; hot: boolean }): void; hit(kill: boolean): void; /** Skeletons outside the picture: angle on the screen, and how near (0 to 1). */ warn(list: { a: number; k: number }[], radius: number): void; tick(dt: number): void }
/** Crosshair, hit marks and warnings for the view from behind. */
export function makeSight(root: HTMLElement): Sight {
  const st = document.createElement("style"); st.textContent = CSS; document.head.append(st); const x = document.createElement("div"); x.className = "ll-x"; x.innerHTML = "<i></i><i></i><i></i><i></i><i></i><b></b>"; const wrap = document.createElement("div"); wrap.style.cssText = "position:absolute;inset:0"; wrap.append(x); const mark = x.querySelector("b")!, arrows = Array.from({ length: 6 }, () => { const e = document.createElement("i"); e.className = "ll-w"; wrap.append(e); return e; }); root.prepend(wrap); let h = 0;
  return {
    set(o) { x.classList.toggle("on", o.on); x.style.setProperty("--o", `${o.spread.toFixed(1)}px`); x.style.setProperty("--c", o.hot ? "#ff6a5a" : "#fff"); },
    hit(kill) { h = 1; mark.style.setProperty("--h", kill ? "#ff5148" : "#fff"); },
    warn(list, radius) { arrows.forEach((e, i) => { const q = list[i]; if (!q) { e.style.opacity = "0"; return; } e.style.opacity = String(0.25 + q.k * 0.75); e.style.transform = `translate(${(Math.sin(q.a) * radius).toFixed(1)}px,${(-Math.cos(q.a) * radius).toFixed(1)}px) rotate(${q.a.toFixed(3)}rad) scale(${(0.7 + q.k * 0.6).toFixed(2)})`; }); },
    tick(dt) { h = Math.max(0, h - dt * 5); mark.style.opacity = String(h); mark.style.transform = `scale(${1.35 - h * 0.35})`; },
  };
}
