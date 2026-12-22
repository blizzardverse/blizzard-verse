/**
 * Prototype-pollution-safe JSON helpers.
 *
 * SERVER-SAFE: this module uses no DOM APIs (only `TextEncoder`, present in
 * Node ≥ 11 and every browser), so it can be imported from route handlers
 * (`src/server/http/handler.ts` readJson) as well as client code.
 *
 * - `safeJsonParse` drops `__proto__` / `constructor` / `prototype` keys at
 *   every depth (reviver), and enforces byte-size and nesting-depth caps
 *   *before* parsing (a pre-scan, so hostile input can't blow the stack).
 * - `safeMerge` deep-merges plain objects without ever copying those keys and
 *   without mutating its inputs.
 * - `createDict` returns a null-prototype dictionary for data keyed by
 *   external strings (ids, slugs, header names...).
 * - `stripDangerousKeys` sanitizes an already-materialized value (e.g. a
 *   structured-cloned postMessage payload) the same way.
 */

export const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

export function isForbiddenKey(key: string): boolean {
  return FORBIDDEN_KEYS.has(key);
}

export interface SafeJsonOptions {
  /** Max UTF-8 size of the input text. Default 1 MiB. */
  maxBytes?: number;
  /** Max nesting depth of arrays/objects. Default 32. */
  maxDepth?: number;
  /** Return objects with a null prototype (dictionaries). Default false. */
  nullPrototype?: boolean;
}

export class SafeJsonError extends Error {
  constructor(
    public readonly reason: "too_large" | "too_deep" | "invalid",
    message: string,
  ) {
    super(message);
    this.name = "SafeJsonError";
  }
}

const DEFAULT_MAX_BYTES = 1024 * 1024;
const DEFAULT_MAX_DEPTH = 32;

/** UTF-8 byte length without allocating when the string is obviously small. */
export function utf8ByteLength(text: string): number {
  // Every UTF-16 code unit encodes to at most 3 UTF-8 bytes.
  if (text.length * 3 <= 4096) return new TextEncoder().encode(text).length;
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const n = text.charCodeAt(i + 1);
      if (n >= 0xdc00 && n <= 0xdfff) {
        bytes += 4;
        i++;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

/** Max array/object nesting of a JSON text, ignoring brackets inside strings. Stops early past `limit`. */
export function jsonNestingDepth(text: string, limit = Infinity): number {
  let depth = 0;
  let max = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (inString) {
      if (c === 0x5c /* \ */) i++;
      else if (c === 0x22 /* " */) inString = false;
      continue;
    }
    if (c === 0x22) inString = true;
    else if (c === 0x7b /* { */ || c === 0x5b /* [ */) {
      depth++;
      if (depth > max) {
        max = depth;
        if (max > limit) return max;
      }
    } else if (c === 0x7d /* } */ || c === 0x5d /* ] */) depth--;
  }
  return max;
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const proto: unknown = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function toNullProto(v: Record<string, unknown>): Record<string, unknown> {
  const out = createDict<unknown>();
  for (const k of Object.keys(v)) out[k] = v[k];
  return out;
}

/**
 * JSON.parse with prototype-pollution protection and size/depth caps.
 * Throws `SafeJsonError` on oversize, over-deep or malformed input.
 */
export function safeJsonParse(text: string, opts: SafeJsonOptions = {}): unknown {
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxDepth = opts.maxDepth ?? DEFAULT_MAX_DEPTH;
  if (typeof text !== "string") throw new SafeJsonError("invalid", "Expected a JSON string.");
  if (text.length > maxBytes || utf8ByteLength(text) > maxBytes) throw new SafeJsonError("too_large", `JSON exceeds ${maxBytes} bytes.`);
  if (jsonNestingDepth(text, maxDepth) > maxDepth) throw new SafeJsonError("too_deep", `JSON nesting exceeds ${maxDepth}.`);
  const nullPrototype = opts.nullPrototype === true;
  try {
    return JSON.parse(text, function reviver(key: string, value: unknown) {
      if (FORBIDDEN_KEYS.has(key)) return undefined; // returning undefined deletes the property
      if (nullPrototype && isPlainRecord(value)) return toNullProto(value);
      return value;
    }) as unknown;
  } catch (err) {
    if (err instanceof SafeJsonError) throw err;
    throw new SafeJsonError("invalid", "Malformed JSON.");
  }
}

/** Like safeJsonParse but returns `undefined` (never throws) for missing, oversize or malformed input. */
export function tryJsonParse(text: string | null | undefined, opts?: SafeJsonOptions): unknown {
  if (typeof text !== "string" || text === "") return undefined;
  try {
    return safeJsonParse(text, opts);
  } catch {
    return undefined;
  }
}

/** Deep copy of a JSON-like value without forbidden keys; non-JSON values (functions, symbols) are dropped. */
export function stripDangerousKeys(value: unknown, maxDepth = DEFAULT_MAX_DEPTH): unknown {
  const walk = (v: unknown, depth: number): unknown => {
    if (depth > maxDepth) throw new SafeJsonError("too_deep", `Value nesting exceeds ${maxDepth}.`);
    if (v === null || typeof v === "string" || typeof v === "boolean") return v;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1));
    if (typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v)) {
        if (FORBIDDEN_KEYS.has(k)) continue;
        const child = walk((v as Record<string, unknown>)[k], depth + 1);
        if (child !== undefined) Object.defineProperty(out, k, { value: child, enumerable: true, writable: true, configurable: true });
      }
      return out;
    }
    return undefined;
  };
  return walk(value, 0);
}

/**
 * Deep merge of plain objects into a NEW object. Forbidden keys are skipped,
 * arrays are replaced (copied), non-plain objects (Date, Map, class instances)
 * are taken by reference from the last source. Inputs are never mutated.
 */
export function safeMerge<T extends Record<string, unknown>>(base: T, ...sources: ReadonlyArray<Record<string, unknown> | null | undefined>): T {
  const mergeInto = (target: Record<string, unknown>, src: Record<string, unknown>, depth: number) => {
    if (depth > DEFAULT_MAX_DEPTH) throw new SafeJsonError("too_deep", "Merge nesting too deep.");
    for (const k of Object.keys(src)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      const sv = src[k];
      const tv = Object.prototype.hasOwnProperty.call(target, k) ? target[k] : undefined;
      let next: unknown;
      if (isPlainRecord(sv)) {
        const nested: Record<string, unknown> = {};
        if (isPlainRecord(tv)) mergeInto(nested, tv, depth + 1);
        mergeInto(nested, sv, depth + 1);
        next = nested;
      } else if (Array.isArray(sv)) next = [...(sv as unknown[])];
      else next = sv;
      // defineProperty never triggers a __proto__ setter, even if a key slipped through.
      Object.defineProperty(target, k, { value: next, enumerable: true, writable: true, configurable: true });
    }
  };
  const out: Record<string, unknown> = {};
  mergeInto(out, base, 0);
  for (const s of sources) if (s && typeof s === "object") mergeInto(out, s, 0);
  return out as T;
}

/** Null-prototype dictionary: `dict["__proto__"]` is just a key, `dict.toString` is undefined. */
export function createDict<V>(): Record<string, V> {
  return Object.create(null) as Record<string, V>;
}
