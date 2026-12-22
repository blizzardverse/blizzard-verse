import { describe, expect, it } from "vitest";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Supply-chain assertions for the dependency tree (run in CI — see Request to D):
 *  1. pnpm-lock.yaml resolves every package from https://registry.npmjs.org only
 *     (no tarball URLs, git deps, file: links or other registries).
 *  2. Only allowlisted packages run install scripts (pre/post/install, binding.gyp).
 */
const root = path.resolve(__dirname, "../..");
const lock = readFileSync(path.join(root, "pnpm-lock.yaml"), "utf8");
export const INSTALL_SCRIPT_ALLOWLIST = new Set(["sharp", "@node-rs/argon2", "esbuild"]);

describe("lockfile provenance", () => {
  it("uses lockfile v9 and integrity hashes for every package", () => {
    expect(lock).toMatch(/^lockfileVersion: '9\.0'/m);
    const resolutions = lock.match(/resolution: \{[^}]*\}/g) ?? [];
    expect(resolutions.length).toBeGreaterThan(100);
    const bad = resolutions.filter((r) => !/^resolution: \{integrity: sha512-[A-Za-z0-9+/=]+\}$/.test(r));
    expect(bad).toEqual([]);
  });

  it("has no tarball/git/file/link sources or foreign registries", () => {
    expect(lock).not.toMatch(/\btarball:/);
    expect(lock).not.toMatch(/\b(git\+|github:|gitlab:|bitbucket:|codeload\.github\.com)/);
    expect(lock).not.toMatch(/(version|specifier): (file|link|portal):/);
    const urls = lock.match(/https?:\/\/[^\s'"}]+/g) ?? [];
    expect(urls.filter((u) => !u.startsWith("https://registry.npmjs.org/"))).toEqual([]);
    const npmrc = path.join(root, ".npmrc");
    if (existsSync(npmrc)) {
      const reg = /^\s*(?:@[^:]+:)?registry\s*=\s*(\S+)/gm;
      for (const m of readFileSync(npmrc, "utf8").matchAll(reg)) expect(m[1]).toMatch(/^https:\/\/registry\.npmjs\.org\/?$/);
    }
  });
});

describe("install scripts", () => {
  const store = path.join(root, "node_modules/.pnpm");
  it.skipIf(!existsSync(store))("only allowlisted packages declare install scripts", () => {
    const offenders = new Set<string>();
    for (const entry of readdirSync(store)) {
      const nm = path.join(store, entry, "node_modules");
      if (!existsSync(nm)) continue;
      for (const n of readdirSync(nm)) {
        const names = n.startsWith("@") ? readdirSync(path.join(nm, n)).map((x) => `${n}/${x}`) : [n];
        for (const name of names) {
          const dir = path.join(nm, name);
          if (lstatSync(dir).isSymbolicLink()) continue; // a dependency link, checked in its own store entry
          const pj = path.join(dir, "package.json");
          if (!existsSync(pj)) continue;
          const pkg = JSON.parse(readFileSync(pj, "utf8")) as { name?: string; scripts?: Record<string, string>; gypfile?: boolean };
          const s = pkg.scripts ?? {};
          const hasScripts = Boolean(s.preinstall || s.install || s.postinstall || pkg.gypfile || existsSync(path.join(dir, "binding.gyp")));
          if (hasScripts && !INSTALL_SCRIPT_ALLOWLIST.has(pkg.name ?? name)) offenders.add(pkg.name ?? name);
        }
      }
    }
    expect([...offenders]).toEqual([]);
  });
});
