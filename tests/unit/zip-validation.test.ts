import { describe, expect, it } from "vitest";
import yazl from "yazl";
import { DEFAULT_ZIP_LIMITS, PackageValidationError, checkEntryPath, validateZipBuffer, type ZipLimits } from "@/server/services/packages/zip";
import { buildZip, INDEX_HTML, PNG_1PX, unixMode, type RawEntry } from "../helpers/zip-writer";

async function errorsOf(zip: Buffer, limits: ZipLimits = DEFAULT_ZIP_LIMITS): Promise<string[]> {
  try {
    await validateZipBuffer(zip, limits);
  } catch (err) {
    if (err instanceof PackageValidationError) return err.errors;
    throw err;
  }
  return [];
}

const ok = (extra: RawEntry[] = []) => buildZip([{ name: "index.html", data: INDEX_HTML }, ...extra]);

describe("validateZipBuffer — accepts", () => {
  it("a minimal valid package", async () => {
    const pkg = await validateZipBuffer(ok([{ name: "game.js", data: "console.log(1)" }, { name: "img/a.png", data: PNG_1PX, method: 0 }]));
    expect(pkg.entry).toBe("index.html");
    expect(pkg.files.map((f) => f.path).sort()).toEqual(["game.js", "img/a.png", "index.html"]);
    expect(pkg.files.find((f) => f.path === "game.js")?.contentType).toContain("text/javascript");
  });

  it("strips a single top-level folder and skips __MACOSX/.DS_Store junk", async () => {
    const pkg = await validateZipBuffer(
      buildZip([
        { name: "my-game/index.html", data: INDEX_HTML },
        { name: "my-game/game.js", data: "1" },
        { name: "__MACOSX/my-game/._game.js", data: "junk" },
        { name: "my-game/.DS_Store", data: "junk" },
      ]),
    );
    expect(pkg.strippedPrefix).toBe("my-game/");
    expect(pkg.files.map((f) => f.path).sort()).toEqual(["game.js", "index.html"]);
  });

  it("uses manifest.entry and validates the manifest", async () => {
    const manifest = JSON.stringify({ slug: "x", title: "X", entry: "play.html", version: "1.2.3" });
    const pkg = await validateZipBuffer(buildZip([{ name: "play.html", data: INDEX_HTML }, { name: "manifest.json", data: manifest }]));
    expect(pkg.entry).toBe("play.html");
    expect(pkg.manifest?.version).toBe("1.2.3");
  });

  it("accepts archives made by yazl (real-world writer)", async () => {
    const z = new yazl.ZipFile();
    z.addBuffer(Buffer.from(INDEX_HTML), "index.html");
    z.addBuffer(Buffer.from("{}"), "data/levels.json");
    z.end();
    const chunks: Buffer[] = [];
    for await (const c of z.outputStream) chunks.push(Buffer.from(c));
    const pkg = await validateZipBuffer(Buffer.concat(chunks));
    expect(pkg.files).toHaveLength(2);
  });
});

describe("validateZipBuffer — rejects", () => {
  it("non-zip and empty uploads", async () => {
    expect(await errorsOf(Buffer.from("not a zip at all"))).toEqual(["Not a valid ZIP archive."]);
    expect(await errorsOf(Buffer.alloc(0))).toEqual(["The upload is empty."]);
  });

  it("oversized zip files before parsing", async () => {
    expect((await errorsOf(ok(), { ...DEFAULT_ZIP_LIMITS, maxZipBytes: 50 }))[0]).toMatch(/larger than/);
  });

  it("zip-slip (../) paths", async () => {
    const errs = await errorsOf(ok([{ name: "../../evil.js", data: "x" }]));
    expect(errs.join(" ")).toMatch(/relative path|traversal|\.\./i);
  });

  it("nested traversal inside a folder", async () => {
    const errs = await errorsOf(ok([{ name: "assets/../../evil.js", data: "x" }]));
    expect(errs.length).toBeGreaterThan(0);
  });

  it("absolute paths and drive letters", async () => {
    expect((await errorsOf(ok([{ name: "/etc/passwd.txt", data: "x" }]))).join(" ")).toMatch(/absolute/i);
    expect((await errorsOf(ok([{ name: "C:/win.js", data: "x" }]))).join(" ")).toMatch(/absolute|drive/i);
  });

  it("backslashes in names", async () => {
    expect((await errorsOf(ok([{ name: "a\\..\\b.js", data: "x" }]))).length).toBeGreaterThan(0);
  });

  it("symlinks (unix mode in external attributes)", async () => {
    const errs = await errorsOf(ok([{ name: "link.js", data: "/etc/passwd", externalAttr: unixMode(0o120777) }]));
    expect(errs.join(" ")).toMatch(/symbolic link/);
  });

  it("other special files (fifo/device)", async () => {
    expect((await errorsOf(ok([{ name: "pipe.js", data: "", externalAttr: unixMode(0o010644) }]))).join(" ")).toMatch(/special/);
  });

  it("encrypted entries", async () => {
    expect((await errorsOf(ok([{ name: "secret.js", data: Buffer.alloc(13, 7), declaredSize: 1, flags: 0x1, method: 0 }]))).join(" ")).toMatch(/encrypted/);
  });

  it("decompression bombs by compression ratio", async () => {
    const zeros = Buffer.alloc(20 * 1024 * 1024);
    const errs = await errorsOf(ok([{ name: "bomb.txt", data: zeros }]));
    expect(errs.join(" ")).toMatch(/compression ratio|decompression bomb/);
  });

  it("decompression bombs that lie about their size (counted while inflating)", async () => {
    const zeros = Buffer.alloc(3 * 1024 * 1024);
    const limits = { ...DEFAULT_ZIP_LIMITS, maxFileBytes: 1024 * 1024, maxTotalBytes: 2 * 1024 * 1024 };
    const errs = await errorsOf(ok([{ name: "liar.txt", data: zeros, declaredSize: 100 }]), limits);
    expect(errs.length).toBeGreaterThan(0);
    expect(errs.join(" ")).toMatch(/size limit|could not be read|bomb/i);
  });

  it("files above the per-file and total limits", async () => {
    const big = Buffer.alloc(4096, 65);
    expect((await errorsOf(ok([{ name: "big.txt", data: big }]), { ...DEFAULT_ZIP_LIMITS, maxFileBytes: 1000 })).join(" ")).toMatch(/per-file|byte limit/);
    const many = Array.from({ length: 5 }, (_, i) => ({ name: `f${i}.txt`, data: big }));
    expect((await errorsOf(ok(many), { ...DEFAULT_ZIP_LIMITS, maxTotalBytes: 10_000 })).join(" ")).toMatch(/uncompressed/);
  });

  it("too many files", async () => {
    const files = Array.from({ length: 12 }, (_, i) => ({ name: `f${i}.js`, data: "1" }));
    expect((await errorsOf(ok(files), { ...DEFAULT_ZIP_LIMITS, maxFiles: 10 })).join(" ")).toMatch(/Too many/);
  });

  it("disallowed extensions", async () => {
    for (const name of ["run.exe", "shell.php", "x.sh", "README", "page.htm"]) {
      expect((await errorsOf(ok([{ name, data: "x" }]))).join(" ")).toMatch(/not allowed/);
    }
  });

  it("missing entry file", async () => {
    expect(await errorsOf(buildZip([{ name: "game.js", data: "1" }]))).toEqual(["Entry file index.html is missing from the package."]);
    const manifest = JSON.stringify({ entry: "start.html" });
    expect((await errorsOf(ok([{ name: "manifest.json", data: manifest }])))[0]).toMatch(/start\.html is missing/);
  });

  it("magic-byte mismatches (HTML disguised as PNG, binary in text)", async () => {
    expect((await errorsOf(ok([{ name: "a.png", data: "<script>alert(1)</script>" }]))).join(" ")).toMatch(/does not look like a \.png/);
    expect((await errorsOf(ok([{ name: "a.wasm", data: PNG_1PX }]))).join(" ")).toMatch(/\.wasm/);
    expect((await errorsOf(ok([{ name: "a.js", data: Buffer.from([0x41, 0x00, 0x42]) }]))).join(" ")).toMatch(/binary/);
  });

  it("duplicate paths (case-insensitive)", async () => {
    expect((await errorsOf(ok([{ name: "Game.js", data: "1" }, { name: "game.js", data: "2" }]))).join(" ")).toMatch(/duplicate/);
  });

  it("invalid manifest.json", async () => {
    expect((await errorsOf(ok([{ name: "manifest.json", data: "{not json" }])))[0]).toMatch(/not valid JSON/);
    expect((await errorsOf(ok([{ name: "manifest.json", data: JSON.stringify({ entry: "../x.html" }) }])))[0]).toMatch(/manifest\.json: entry/);
  });
});

describe("checkEntryPath", () => {
  it.each([
    ["ok/file.js", null],
    ["../x", "contains '..' (path traversal)"],
    ["a/./b.js", "contains an empty or '.' segment"],
    ["a//b.js", "contains an empty or '.' segment"],
    ["/abs.js", "is an absolute path"],
    ["D:x.js", "has a drive letter"],
    ["a\\b.js", "contains a backslash"],
    ["a\u0000.js", "contains a NUL byte"],
    ["bad|name.js", "contains characters that are not allowed"],
  ])("%s", (name, expected) => {
    expect(checkEntryPath(name)).toBe(expected);
  });
});
