"use client";
import { useMemo, useSyncExternalStore } from "react";
import { sanitizeHtmlForSink } from "@/lib/security/sanitize-html";

const noopSubscribe = () => () => {};

/**
 * Renders untrusted rich text after DOMPurify sanitization (strict allowlist,
 * see src/lib/security/sanitize-html.ts). Sanitization only ever happens in
 * the browser: during SSR and the hydration pass this renders an empty
 * container (plus the optional plain-text `fallback`), then fills in on the
 * client. Never pass HTML to `dangerouslySetInnerHTML` anywhere else.
 */
/** Container elements only (never script/style/iframe…). */
export type SafeHtmlTag = "div" | "section" | "article" | "span";

export function SafeHtml({ html, as = "div", className, fallback }: { html: string; as?: SafeHtmlTag; className?: string; fallback?: string }) {
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const clean = useMemo(() => (isClient ? sanitizeHtmlForSink(html) : null), [isClient, html]);
  const Tag = as;
  if (clean === null) return <Tag className={className}>{fallback ?? null}</Tag>;
  // eslint-disable-next-line bv-frontend/no-unsafe-html-sinks -- SafeHtml is the single sanitized HTML sink (DOMPurify strict allowlist + Trusted Types)
  return <Tag className={className} dangerouslySetInnerHTML={{ __html: clean }} />;
}
