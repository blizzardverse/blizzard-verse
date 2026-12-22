/**
 * Serialize JSON-LD for an inline <script type="application/ld+json">.
 * JSON.stringify alone is not safe inside HTML: `</script>` or `<!--` would
 * break out of the element. Escape every HTML-significant character as a JSON
 * \u escape (still valid JSON, identical data): < > & and the JS line
 * terminators U+2028/U+2029. Undefined input serializes as `null`.
 */
export function serializeJsonLd(data: unknown): string {
  const json = JSON.stringify(data) ?? "null";
  return json.replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
