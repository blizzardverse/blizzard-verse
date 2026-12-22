import { headers } from "next/headers";
import { serializeJsonLd } from "@/lib/security/json-ld";

export { serializeJsonLd };

/** Inline JSON-LD carrying the per-request CSP nonce. */
export async function JsonLd({ data }: { data: unknown }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // eslint-disable-next-line bv-frontend/no-unsafe-html-sinks -- JSON-LD must be inline; serializeJsonLd escapes < > & U+2028 U+2029 so the payload can't leave the script element
  return <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
