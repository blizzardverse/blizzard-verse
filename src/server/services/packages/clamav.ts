import { lookup } from "node:dns/promises";
import { isIP, Socket } from "node:net";
import { isPrivateAddress } from "@/server/security/url-safety";

/**
 * Minimal clamd client using the INSTREAM command over TCP:
 *   "zINSTREAM\0", then chunks of <uint32 BE length><bytes>, then a zero-length
 *   chunk; clamd answers "stream: OK\0" or "stream: <signature> FOUND\0".
 */
export type ScanResult =
  | { status: "clean"; engine: string; detail: null }
  | { status: "infected"; engine: string; detail: string }
  | { status: "error"; engine: string; detail: string };

const CHUNK = 64 * 1024;

export function parseClamAddress(addr: string): { host: string; port: number } {
  const m = /^\[?([^\]]+?)\]?:(\d{1,5})$/.exec(addr.trim());
  if (!m || !m[1] || !m[2]) throw new Error("CLAMAV_ADDRESS must be host:port");
  const port = Number(m[2]);
  if (port < 1 || port > 65535) throw new Error("Invalid ClamAV port");
  return { host: m[1], port };
}

export function parseClamResponse(reply: string): ScanResult {
  const text = reply.replace(/\0/g, "").trim();
  if (/^stream: OK$/i.test(text)) return { status: "clean", engine: "clamav", detail: null };
  const found = /^stream: (.+) FOUND$/i.exec(text);
  if (found?.[1]) return { status: "infected", engine: "clamav", detail: found[1].slice(0, 200) };
  return { status: "error", engine: "clamav", detail: text.slice(0, 200) || "empty response" };
}

/**
 * Egress rule for clamd: the INSTREAM protocol is plaintext, so in production the
 * daemon must be on a private network (sidecar / VPC) — uploads never cross the
 * internet unencrypted. Returns an error message when the target is not allowed.
 */
export async function clamTargetIssue(host: string, production: boolean, resolve: (h: string) => Promise<string[]> = async (h) => (await lookup(h, { all: true })).map((r) => r.address)): Promise<string | null> {
  if (!production) return null;
  let addrs: string[];
  try {
    addrs = isIP(host) ? [host] : await resolve(host);
  } catch {
    return "ClamAV host did not resolve";
  }
  if (addrs.length === 0 || addrs.some((a) => !isPrivateAddress(a))) return "ClamAV must be reachable on a private network address in production (clamd traffic is unencrypted)";
  return null;
}

export async function scanBuffer(address: string, data: Buffer, timeoutMs = 30_000): Promise<ScanResult> {
  const { host, port } = parseClamAddress(address);
  const issue = await clamTargetIssue(host, process.env.NODE_ENV === "production" && process.env.APP_ENV !== "test");
  if (issue) {
    const { emitSecurityEvent } = await import("@/server/security/egress");
    emitSecurityEvent({ type: "egress.blocked", meta: { purpose: "clamav", host: host.slice(0, 253), reason: "public_address" } });
    return { status: "error", engine: "clamav", detail: issue };
  }
  return new Promise((resolve) => {
    const socket = new Socket();
    const chunks: Buffer[] = [];
    let settled = false;
    const done = (r: ScanResult) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(r);
    };
    socket.setTimeout(timeoutMs, () => done({ status: "error", engine: "clamav", detail: "scan timed out" }));
    socket.on("error", (err) => done({ status: "error", engine: "clamav", detail: err.message.slice(0, 200) }));
    socket.on("data", (d: Buffer) => {
      chunks.push(d);
      if (d.includes(0)) done(parseClamResponse(Buffer.concat(chunks).toString("utf8")));
    });
    socket.on("end", () => done(parseClamResponse(Buffer.concat(chunks).toString("utf8"))));
    socket.connect(port, host, () => {
      socket.write("zINSTREAM\0");
      for (let off = 0; off < data.length; off += CHUNK) {
        const part = data.subarray(off, Math.min(off + CHUNK, data.length));
        const len = Buffer.alloc(4);
        len.writeUInt32BE(part.length, 0);
        socket.write(len);
        socket.write(part);
      }
      socket.write(Buffer.alloc(4)); // zero-length terminator
    });
  });
}
