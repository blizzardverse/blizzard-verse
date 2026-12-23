import { serializeJsonLd } from "@/lib/security/json-ld";

/** Structured data for search engines. */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  // eslint-disable-next-line bv-frontend/no-unsafe-html-sinks -- serializeJsonLd escapes every character that could close the script element
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd({ "@context": "https://schema.org", ...data }) }} />;
}
