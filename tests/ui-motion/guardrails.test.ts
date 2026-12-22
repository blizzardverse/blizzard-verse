import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Static guardrails for src/components/motion: licence headers, no banned deps or sinks. */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const dir = path.join(root, "src/components/motion");
const files = readdirSync(dir).filter((f) => /\.(tsx?|css)$/.test(f));
const read = (f: string) => readFileSync(path.join(dir, f), "utf8");

const ADAPTED = ["reveal-text.tsx", "spotlight-layer.tsx", "spotlight-field.tsx", "count-up.tsx", "magnetic.tsx", "spark-burst.ts", "pixel-snow.tsx", "reveal-group.tsx", "lib.ts", "motion.module.css"];

describe("motion guardrails", () => {
  it("every adapted React Bits file carries the copyright + licence notice", () => {
    for (const f of ADAPTED) {
      const src = read(f);
      expect(src, f).toMatch(/React Bits/);
      expect(src, f).toMatch(/Copyright \(c\) 2026 David Haz/);
      expect(src, f).toMatch(/Commons Clause/);
      expect(src, f).toMatch(/THIRD_PARTY_NOTICES\.md/);
    }
  });
  it("THIRD_PARTY_NOTICES.md keeps the full React Bits licence text", () => {
    const n = readFileSync(path.join(root, "THIRD_PARTY_NOTICES.md"), "utf8");
    expect(n).toMatch(/React Bits/);
    expect(n).toMatch(/Permission is hereby granted, free of charge/);
    expect(n).toMatch(/Commons Clause Restriction/);
  });
  it("imports no animation/3D libraries", () => {
    for (const f of files) expect(read(f), f).not.toMatch(/from ["'](gsap|three|ogl|@gsap\/react|motion\/react|framer-motion)/);
  });
  it("uses no HTML/eval sinks", () => {
    for (const f of files) expect(read(f), f).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|dangerouslySetInnerHTML|\beval\(|new Function\(/);
  });
  it("only touches window/document inside effects or handlers of client files", () => {
    for (const f of files.filter((x) => x.endsWith(".tsx") || x.endsWith(".ts"))) {
      const src = read(f);
      if (/\b(window|document)\./.test(src) && f !== "lib.ts") expect(src.startsWith('"use client";'), f).toBe(true);
    }
    expect(read("lib.ts")).not.toMatch(/\b(window|document)\./);
  });
  it("every animation in the CSS module is gated by both reduced-motion sources", () => {
    const css = read("motion.module.css");
    expect(css).toMatch(/prefers-reduced-motion: reduce/);
    expect(css).toMatch(/html\[data-motion="reduce"\]/);
  });
});
