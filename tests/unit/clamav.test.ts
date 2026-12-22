import { afterEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:net";
import { parseClamAddress, parseClamResponse, scanBuffer } from "@/server/services/packages/clamav";

let server: Server | undefined;
afterEach(() => new Promise<void>((r) => (server ? server.close(() => r()) : r())));

/** Fake clamd that parses the INSTREAM framing and answers based on content. */
function fakeClamd(): Promise<number> {
  return new Promise((resolve) => {
    server = createServer((sock) => {
      let buf = Buffer.alloc(0);
      let headerDone = false;
      const body: Buffer[] = [];
      sock.on("data", (d: Buffer) => {
        buf = Buffer.concat([buf, d]);
        if (!headerDone) {
          const z = buf.indexOf(0);
          if (z === -1) return;
          if (buf.subarray(0, z).toString() !== "zINSTREAM") return void sock.end("UNKNOWN COMMAND\0");
          buf = buf.subarray(z + 1);
          headerDone = true;
        }
        while (buf.length >= 4) {
          const len = buf.readUInt32BE(0);
          if (len === 0) {
            const all = Buffer.concat(body).toString();
            return void sock.end(all.includes("EICAR") ? "stream: Eicar-Test-Signature FOUND\0" : "stream: OK\0");
          }
          if (buf.length < 4 + len) return;
          body.push(buf.subarray(4, 4 + len));
          buf = buf.subarray(4 + len);
        }
      });
    }).listen(0, "127.0.0.1", () => {
      const addr = server?.address();
      resolve(typeof addr === "object" && addr ? addr.port : 0);
    });
  });
}

describe("ClamAV INSTREAM client", () => {
  it("reports clean and infected streams (multi-chunk)", async () => {
    const port = await fakeClamd();
    expect(await scanBuffer(`127.0.0.1:${port}`, Buffer.alloc(200_000, 1))).toMatchObject({ status: "clean" });
    expect(await scanBuffer(`127.0.0.1:${port}`, Buffer.from("xxEICARxx"))).toMatchObject({ status: "infected", detail: "Eicar-Test-Signature" });
  });
  it("reports errors when clamd is unreachable", async () => {
    expect((await scanBuffer("127.0.0.1:1", Buffer.from("x"), 2000)).status).toBe("error");
  });
  it("parses addresses and responses", () => {
    expect(parseClamAddress("clamd:3310")).toEqual({ host: "clamd", port: 3310 });
    expect(() => parseClamAddress("nope")).toThrow();
    expect(parseClamResponse("stream: INSTREAM size limit exceeded. ERROR\0").status).toBe("error");
  });
});
