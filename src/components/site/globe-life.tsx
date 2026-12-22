"use client";
import { useEffect } from "react";
import { motionAllowed, powerful } from "./power";

/**
 * Brings snow globes to life with one listener for the whole page: a hovered globe plays its
 * moving cover, on touch screens the globe nearest the middle does. Nothing is loaded before that.
 * It also names the clicked globe so the browser can grow it into the game page.
 */
export function GlobeLife() {
  useEffect(() => {
    let live: { world: HTMLElement; video: HTMLVideoElement } | null = null;
    let timer = 0;
    const stop = () => {
      window.clearTimeout(timer);
      if (!live) return;
      const { video } = live;
      live = null;
      video.classList.remove("on");
      window.setTimeout(() => { video.pause(); video.removeAttribute("src"); video.load(); video.remove(); }, 260);
    };
    const play = (globe: Element | null, wait: number) => {
      const world = globe?.querySelector<HTMLElement>("[data-clip]") ?? null;
      if (live && live.world === world) return;
      stop();
      if (!world || !powerful() || !motionAllowed()) return;
      timer = window.setTimeout(() => {
        const video = document.createElement("video");
        Object.assign(video, { muted: true, loop: true, playsInline: true, disableRemotePlayback: true, src: world.dataset.clip });
        video.setAttribute("aria-hidden", "true");
        video.addEventListener("playing", () => video.classList.add("on"), { once: true });
        world.insertBefore(video, world.querySelector(".globe-snow"));
        live = { world, video };
        video.play().catch(() => undefined);
      }, wait);
    };

    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const g = (e.target as Element).closest?.(".globe") ?? null;
      if (g || live) play(g, 60);
    };
    const focus = (e: FocusEvent) => { const g = (e.target as Element).closest?.(".globe"); if (g) play(g, 60); };
    const click = (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      const el = (e.target as Element).closest?.("[data-world]");
      const world = el?.querySelector<HTMLElement>(".globe-world, [data-morph]");
      if (!world) return;
      for (const old of document.querySelectorAll<HTMLElement>("[data-go]")) { old.removeAttribute("data-go"); }
      world.setAttribute("data-go", "");
    };

    // Touch: when scrolling settles, wake the globe closest to the middle of the screen.
    const coarse = window.matchMedia("(hover: none)");
    let settle = 0;
    const scroll = () => {
      if (!coarse.matches) return;
      window.clearTimeout(settle);
      settle = window.setTimeout(() => {
        const mid = window.innerHeight * 0.46, cx = window.innerWidth / 2;
        let best: Element | null = null, bd = 230;
        for (const g of document.querySelectorAll(".shelf .globe, .hive .globe")) {
          const r = g.getBoundingClientRect();
          if (r.bottom < 60 || r.top > window.innerHeight) continue;
          const d = Math.hypot((r.top + r.height * 0.42 - mid) * 1, (r.left + r.width / 2 - cx) * 0.35);
          if (d < bd) { bd = d; best = g; }
        }
        play(best, 0);
      }, 260);
    };

    document.addEventListener("pointerover", over, { passive: true });
    document.addEventListener("focusin", focus);
    document.addEventListener("click", click, true);
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      stop();
      window.clearTimeout(settle);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("click", click, true);
      window.removeEventListener("scroll", scroll);
    };
  }, []);
  return null;
}
