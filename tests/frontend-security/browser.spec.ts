import { expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Runs the REAL src/lib/security/sanitize-html.ts (bundled with DOMPurify by
 * esbuild, which ships with tsx) inside Chromium, against an XSS corpus.
 * A payload counts as neutralized when, after inserting the sanitized HTML into
 * a live document, no script ran (window.__xss stays 0), and the output has no
 * event handlers, javascript:/data: (non-raster) URLs, or forbidden elements.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");

type EsbuildModule = { build(o: Record<string, unknown>): Promise<{ outputFiles: Array<{ text: string }> }> };
let bundle = "";

test.beforeAll(async () => {
  const req = createRequire(createRequire(import.meta.url).resolve("tsx/package.json"));
  const esbuild = req("esbuild") as EsbuildModule;
  const out = await esbuild.build({
    stdin: {
      contents: 'import { sanitizeHtml, sanitizeHtmlForSink } from "./src/lib/security/sanitize-html"; (window as any).__bv = { sanitizeHtml, sanitizeHtmlForSink };',
      resolveDir: repoRoot,
      loader: "ts",
    },
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    alias: { "@": path.join(repoRoot, "src") },
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "silent",
  });
  bundle = out.outputFiles[0]?.text ?? "";
  expect(bundle.length).toBeGreaterThan(1000);
});

async function setup(page: Page, opts: { trustedTypes?: boolean } = {}) {
  // Served from a routed origin so the CSP is a real response header and our scripts are parser-inserted.
  const headers: Record<string, string> = { "content-type": "text/html" };
  if (opts.trustedTypes) headers["content-security-policy"] = "require-trusted-types-for 'script'; trusted-types dompurify";
  await page.route("https://bv.test/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/bundle.js") return route.fulfill({ contentType: "text/javascript", body: `window.__xss = 0;\n${bundle}` });
    return route.fulfill({ headers, body: '<!doctype html><html><head><script src="/bundle.js"></script></head><body><div id="out"></div></body></html>' });
  });
  await page.goto("https://bv.test/");
}

const CORPUS = [
  `<script>window.__xss++</script>`,
  `<img src=x onerror="window.__xss++">`,
  `<img src="javascript:window.__xss++">`,
  `<svg><script>window.__xss++</script></svg>`,
  `<svg onload="window.__xss++"></svg>`,
  `<math><mtext><table><mglyph><style><img src=x onerror="window.__xss++">`,
  `<a href="javascript:window.__xss++">x</a>`,
  `<a href="JaVaScRiPt&colon;window.__xss++">x</a>`,
  `<a href="java&#x09;script:window.__xss++">x</a>`,
  `<a href="data:text/html,<script>parent.__xss++</script>">x</a>`,
  `<a href="vbscript:msgbox(1)">x</a>`,
  `<iframe src="javascript:parent.__xss++"></iframe>`,
  `<iframe srcdoc="<script>parent.__xss++</script>"></iframe>`,
  `<object data="javascript:window.__xss++"></object>`,
  `<embed src="javascript:window.__xss++">`,
  `<form action="javascript:window.__xss++"><button>x</button></form>`,
  `<input autofocus onfocus="window.__xss++">`,
  `<details open ontoggle="window.__xss++">`,
  `<body onload="window.__xss++">`,
  `<style>@import "javascript:alert(1)";</style><p>x</p>`,
  `<p style="background:url(javascript:window.__xss++)">x</p>`,
  `<div id="__bv">clobber</div><form name="getElementById"></form>`,
  `<noscript><p title="</noscript><img src=x onerror=window.__xss++>">`,
  `<template><img src=x onerror="window.__xss++"></template>`,
  `<img src="data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIj48L3N2Zz4=">`,
  `<a href="//evil.example">x</a>`,
  `<base href="https://evil.example/">`,
  `<meta http-equiv="refresh" content="0;url=javascript:window.__xss++">`,
  `<link rel="import" href="https://evil.example/x.html">`,
  `<img src=x:alert(alt) onerror=eval(src) alt=0>`,
  `<a href="https://ok.example" target="_self" rel="opener">ok</a>`,
];

test("XSS corpus is neutralized by sanitizeHtml in Chromium", async ({ page }) => {
  await setup(page);
  const results = await page.evaluate(async (corpus) => {
    const w = window as unknown as { __bv: { sanitizeHtml(h: string): string }; __xss: number };
    const out = document.getElementById("out") as HTMLElement;
    const rows: Array<{ input: string; html: string; bad: string[] }> = [];
    for (const input of corpus) {
      const html = w.__bv.sanitizeHtml(input);
      out.innerHTML = html; // test harness sink: inserting sanitized output into a live DOM
      const bad: string[] = [];
      for (const el of Array.from(out.querySelectorAll("*"))) {
        const tag = el.tagName.toLowerCase();
        if (["script", "style", "iframe", "object", "embed", "form", "input", "svg", "math", "template", "base", "meta", "link", "noscript", "details"].includes(tag)) bad.push(`tag:${tag}`);
        for (const a of Array.from(el.attributes)) {
          const n = a.name.toLowerCase();
          if (n.startsWith("on") || ["style", "class", "id", "name", "srcdoc", "action"].includes(n)) bad.push(`attr:${n}`);
          if ((n === "href" || n === "src") && !/^(https:\/\/|\/(?!\/)|#|mailto:|data:image\/(png|jpeg|gif|webp|avif);base64,)/i.test(a.value)) bad.push(`url:${a.value}`);
        }
        if (tag === "a") {
          if (el.getAttribute("rel") !== "noopener noreferrer nofollow ugc") bad.push("rel");
          const href = el.getAttribute("href") ?? "";
          if (/^https:/.test(href) && el.getAttribute("target") !== "_blank") bad.push("target");
          if (!/^https:/.test(href) && el.hasAttribute("target")) bad.push("target-internal");
        }
      }
      rows.push({ input, html, bad });
    }
    await new Promise((r) => setTimeout(r, 300)); // let any deferred handler fire
    return { rows, xss: w.__xss };
  }, CORPUS);
  expect(results.xss).toBe(0);
  for (const r of results.rows) expect(r.bad, `${r.input} → ${r.html}`).toEqual([]);
});

test("keeps safe formatting and links", async ({ page }) => {
  await setup(page);
  const html = await page.evaluate(() =>
    (window as unknown as { __bv: { sanitizeHtml(h: string): string } }).__bv.sanitizeHtml(
      '<h2>Title</h2><p><strong>bold</strong> <a href="/games/x">int</a> <a href="https://ext.example/">ext</a></p><img src="https://cdn.example/a.png" alt="a">',
    ),
  );
  expect(html).toContain("<h2>Title</h2>");
  expect(html).toContain('<a href="/games/x" rel="noopener noreferrer nofollow ugc">int</a>');
  expect(html).toContain('href="https://ext.example/" rel="noopener noreferrer nofollow ugc" target="_blank"');
  expect(html).toMatch(/<img src="https:\/\/cdn\.example\/a\.png" alt="a" loading="lazy" decoding="async" referrerpolicy="no-referrer">/);
});

test("returns TrustedHTML under an enforced Trusted Types CSP", async ({ page }) => {
  await setup(page, { trustedTypes: true });
  const r = await page.evaluate(() => {
    const w = window as unknown as { __bv: { sanitizeHtmlForSink(h: string): unknown }; trustedTypes?: { isHTML(v: unknown): boolean } };
    const v = w.__bv.sanitizeHtmlForSink('<b>ok</b><img src=x onerror="window.__xss++">');
    const out = document.getElementById("out") as HTMLElement;
    out.innerHTML = v as string; // allowed only because v is TrustedHTML
    let rawBlocked = false;
    try {
      out.innerHTML = "<b>raw</b>";
    } catch {
      rawBlocked = true;
    }
    return { isTrusted: w.trustedTypes?.isHTML(v) ?? false, html: out.innerHTML, rawBlocked };
  });
  expect(r.isTrusted).toBe(true);
  expect(r.rawBlocked).toBe(true);
  expect(r.html).toBe("<b>ok</b>");
});
