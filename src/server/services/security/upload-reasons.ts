/**
 * Maps package validation errors (which contain file names) to coarse reason
 * codes for security events, so no file name — potentially personal data or
 * attacker-chosen text — ever reaches the event store or alert payloads.
 */
export type UploadRejectReason =
  | "path_traversal"
  | "absolute_path"
  | "symlink"
  | "special_file"
  | "encrypted"
  | "compression"
  | "decompression_bomb"
  | "too_many_files"
  | "oversize"
  | "disallowed_type"
  | "magic_mismatch"
  | "duplicate_path"
  | "invalid_zip"
  | "empty"
  | "manifest_invalid"
  | "entry_invalid"
  | "malware"
  | "scan_failed"
  | "storage_failed"
  | "other";

const PATTERNS: [RegExp, UploadRejectReason][] = [
  [/malware detected/i, "malware"],
  [/malware scanner could not/i, "scan_failed"],
  [/decompression bomb|compression ratio/i, "decompression_bomb"],
  [/path traversal|'\.\.'|backslash|NUL byte|empty or '\.' segment|characters that are not allowed/i, "path_traversal"],
  [/absolute path|drive letter/i, "absolute_path"],
  [/symbolic link/i, "symlink"],
  [/special files/i, "special_file"],
  [/encrypted/i, "encrypted"],
  [/compression method|compressed size/i, "compression"],
  [/too many (files|entries)/i, "too_many_files"],
  [/larger than|too large/i, "oversize"],
  [/file type .* is not allowed|\.[a-z0-9]+ files are not allowed/i, "disallowed_type"],
  [/duplicate path/i, "duplicate_path"],
  [/manifest\.json/i, "manifest_invalid"],
  [/entry file/i, "entry_invalid"],
  [/not a valid zip|invalid zip entry|could not be read/i, "invalid_zip"],
  [/upload is empty|contains no files/i, "empty"],
  [/storage upload failed/i, "storage_failed"],
  // Magic-byte sniffing messages (src/server/services/packages/sniff.ts).
  [/does not look like|binary data|not valid UTF-8/i, "magic_mismatch"],
];

export function classifyUploadError(message: string): UploadRejectReason {
  for (const [re, code] of PATTERNS) if (re.test(message)) return code;
  return "other";
}

/** Most severe reason first (malware > bombs > traversal …), plus the distinct set (bounded). */
export function classifyUploadErrors(errors: readonly string[]): { reason: UploadRejectReason; reasons: string } {
  const codes = new Set<UploadRejectReason>();
  for (const e of errors.slice(0, 50)) codes.add(classifyUploadError(e));
  const order = PATTERNS.map(([, c]) => c);
  const sorted = [...codes].sort((a, b) => (order.indexOf(a) === -1 ? 99 : order.indexOf(a)) - (order.indexOf(b) === -1 ? 99 : order.indexOf(b)));
  return { reason: sorted[0] ?? "other", reasons: sorted.slice(0, 8).join(",") };
}
