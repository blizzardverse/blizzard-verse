import type { Page } from "@playwright/test";

export interface A11yReport {
  h1Count: number;
  lang: string | null;
  unlabelledControls: string[];
  unnamedButtons: string[];
  unnamedLinks: string[];
  imagesWithoutAlt: string[];
}

/**
 * Lightweight accessibility smoke (no axe dependency): single h1, document
 * language, labelled form controls, named buttons/links, img alt present.
 * Elements inside aria-hidden subtrees (e.g. the honeypot) are ignored.
 */
export function a11yReport(page: Page): Promise<A11yReport> {
  return page.evaluate(() => {
    const hidden = (el: Element) => !!el.closest('[aria-hidden="true"], [hidden], dialog:not([open])');
    const describe = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.getAttribute("name") ? `[name=${el.getAttribute("name")}]` : ""}: ${(el as HTMLElement).outerHTML.slice(0, 120)}`;
    const labelledBy = (el: Element) =>
      (el.getAttribute("aria-labelledby") ?? "")
        .split(/\s+/)
        .filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
        .join(" ")
        .trim();
    const name = (el: Element) =>
      (el.getAttribute("aria-label") ?? "").trim() ||
      labelledBy(el) ||
      ((el as HTMLElement).innerText ?? "").trim() ||
      (el.getAttribute("title") ?? "").trim() ||
      [...el.querySelectorAll("img[alt]")].map((i) => i.getAttribute("alt") ?? "").join(" ").trim();

    const controls = [...document.querySelectorAll("input, select, textarea")].filter((el) => {
      const type = el.getAttribute("type");
      return type !== "hidden" && !hidden(el);
    });
    const unlabelledControls = controls
      .filter((el) => {
        const labels = (el as HTMLInputElement).labels;
        const viaLabel = labels ? [...labels].some((l) => (l.textContent ?? "").trim().length > 0) : false;
        return !viaLabel && !(el.getAttribute("aria-label") ?? "").trim() && !labelledBy(el) && !(el.getAttribute("title") ?? "").trim();
      })
      .map(describe);
    const unnamedButtons = [...document.querySelectorAll("button, [role=button]")].filter((el) => !hidden(el) && !name(el)).map(describe);
    const unnamedLinks = [...document.querySelectorAll("a[href]")].filter((el) => !hidden(el) && !name(el)).map(describe);
    const imagesWithoutAlt = [...document.querySelectorAll("img:not([alt])")].filter((el) => !hidden(el)).map(describe);
    return {
      h1Count: [...document.querySelectorAll("h1")].filter((h) => !h.closest("dialog:not([open])")).length,
      lang: document.documentElement.getAttribute("lang"),
      unlabelledControls,
      unnamedButtons,
      unnamedLinks,
      imagesWithoutAlt,
    };
  });
}

export async function horizontalOverflow(page: Page): Promise<{ scrollWidth: number; clientWidth: number; offenders: string[] }> {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const vw = doc.clientWidth;
    const offenders = [...document.querySelectorAll("body *")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.right <= vw + 1) return false;
        // Elements inside a horizontally scrollable container are fine.
        for (let p = el.parentElement; p; p = p.parentElement) {
          const s = getComputedStyle(p);
          if (s.overflowX === "auto" || s.overflowX === "scroll" || s.overflowX === "hidden" || s.overflowX === "clip") return false;
        }
        return true;
      })
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).slice(0, 80)}`);
    return { scrollWidth: doc.scrollWidth, clientWidth: vw, offenders };
  });
}

export async function focusInfo(page: Page): Promise<{ tag: string; text: string; inDialog: boolean; focusVisible: boolean; indicator: boolean }> {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return { tag: "BODY", text: "", inDialog: false, focusVisible: false, indicator: false };
    const s = getComputedStyle(el);
    const a = getComputedStyle(el, "::after");
    const outline = (st: CSSStyleDeclaration) => st.outlineStyle !== "none" && parseFloat(st.outlineWidth) > 0;
    return {
      tag: el.tagName,
      text: ((el as HTMLElement).innerText || el.getAttribute("aria-label") || "").trim().slice(0, 60),
      inDialog: !!el.closest("dialog[open]"),
      focusVisible: el.matches(":focus-visible"),
      indicator: outline(s) || s.boxShadow !== "none" || outline(a),
    };
  });
}
