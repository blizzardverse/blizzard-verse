/**
 * HTML sanitizer for FUTURE rich text (the site renders Markdown today via
 * src/components/ui/markdown.tsx, which never renders raw HTML).
 *
 * Browser-only: `sanitizeHtml()` throws when called without a DOM (on the
 * server) — never sanitize on the server with a fake DOM and ship the result.
 * Render through `<SafeHtml html={…}/>` (src/components/ui/safe-html.tsx).
 *
 * Policy (all of it is plain data/functions exported below and unit-tested
 * without a DOM; the DOM-level behavior is tested in a real Chromium page by
 * tests/frontend-security/browser.spec.ts):
 *  - strict tag/attribute allowlist; HTML namespace only (no SVG/MathML)
 *  - no style/class/id/name, no event handlers, no data-* / aria-*
 *  - no forms, iframes, objects, scripts, templates, media
 *  - href: internal path, #fragment, https:, mailto: — nothing else
 *  - img src: https: or data:image/(png|jpeg|gif|webp|avif);base64 only
 *  - every link gets rel="noopener noreferrer nofollow ugc"; external links
 *    open in a new tab, internal links never carry a target
 *  - images get loading="lazy", decoding="async", referrerpolicy="no-referrer"
 *  - returns TrustedHTML via DOMPurify's "dompurify" Trusted Types policy
 *    when the browser supports Trusted Types
 */
import DOMPurify, { type Config, type DOMPurify as DOMPurifyInstance } from "dompurify";
import { classifyHref } from "./safe-navigation";

export const MAX_HTML_INPUT = 200_000;

export const ALLOWED_TAGS: readonly string[] = Object.freeze([
  "p", "br", "hr", "strong", "b", "em", "i", "u", "s", "del", "ins", "mark", "small", "sub", "sup",
  "code", "pre", "kbd", "blockquote", "ul", "ol", "li", "dl", "dt", "dd",
  "h2", "h3", "h4", "h5", "h6", "a", "img",
  "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "figure", "figcaption",
  "span", "abbr", "q", "time",
]);

export const ALLOWED_ATTR: readonly string[] = Object.freeze(["href", "title", "alt", "src", "width", "height", "lang", "dir", "colspan", "rowspan", "scope", "datetime"]);

export const FORBID_TAGS: readonly string[] = Object.freeze([
  "script", "style", "link", "meta", "base", "noscript", "template", "slot",
  "iframe", "frame", "frameset", "object", "embed", "applet", "portal", "fencedframe",
  "form", "input", "button", "textarea", "select", "option", "label", "fieldset", "output",
  "svg", "math", "audio", "video", "source", "track", "picture", "canvas", "dialog", "details", "marquee",
]);

export const FORBID_ATTR: readonly string[] = Object.freeze([
  "style", "class", "id", "name", "srcset", "srcdoc", "action", "formaction", "background", "poster", "xlink:href", "ping", "target", "rel", "is",
]);

export const SANITIZE_CONFIG: Readonly<Config> = Object.freeze({
  ALLOWED_TAGS: [...ALLOWED_TAGS],
  ALLOWED_ATTR: [...ALLOWED_ATTR],
  FORBID_TAGS: [...FORBID_TAGS],
  FORBID_ATTR: [...FORBID_ATTR],
  ALLOWED_NAMESPACES: ["http://www.w3.org/1999/xhtml"],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  ALLOW_UNKNOWN_PROTOCOLS: false,
  ALLOWED_URI_REGEXP: /^(?:https:|mailto:|\/(?![/\\])|#|data:image\/(?:png|jpeg|gif|webp|avif);base64,)/i,
  SAFE_FOR_XML: true,
  SANITIZE_DOM: true,
  SANITIZE_NAMED_PROPS: true,
  KEEP_CONTENT: true,
  WHOLE_DOCUMENT: false,
  RETURN_DOM: false,
  RETURN_DOM_FRAGMENT: false,
});

const RASTER_DATA_URL = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/]+={0,2}$/i;
const MAX_DATA_URL = 512 * 1024;

export const LINK_REL = "noopener noreferrer nofollow ugc";

/** URL policy for one attribute. Pure; mirrors what the DOMPurify hooks enforce. */
export function isAllowedUrlAttribute(tag: string, attr: string, value: string): boolean {
  const t = tag.toLowerCase();
  const a = attr.toLowerCase();
  if (a === "href") return t === "a" && classifyHref(value, { allowMailto: true, allowFragment: true, externalHosts: "any" }) !== null;
  if (a === "src") {
    if (t !== "img") return false;
    const v = value.trim();
    if (v.toLowerCase().startsWith("data:")) return v.length <= MAX_DATA_URL && RASTER_DATA_URL.test(v);
    const c = classifyHref(v, { allowFragment: false, externalHosts: "any" });
    return c !== null && c.kind !== "mailto";
  }
  return true;
}

/** Attributes forced on a sanitized link. */
export function linkAttributes(href: string | null): { rel: string; target: "_blank" | null } {
  const c = href === null ? null : classifyHref(href, { allowMailto: true, allowFragment: true, externalHosts: "any" });
  return { rel: LINK_REL, target: c?.kind === "external" ? "_blank" : null };
}

/** Is this attribute name an event handler or otherwise never allowed? */
export function isForbiddenAttributeName(name: string): boolean {
  const n = name.toLowerCase();
  return n.startsWith("on") || FORBID_ATTR.includes(n) || n.startsWith("data-") || n.startsWith("aria-") || n.includes(":");
}

let instance: DOMPurifyInstance | null = null;

function purifier(): DOMPurifyInstance {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("sanitizeHtml() is browser-only. Render untrusted HTML with <SafeHtml> on the client; never sanitize on the server.");
  }
  if (instance) return instance;
  const p = DOMPurify(window);
  if (!p.isSupported) throw new Error("sanitizeHtml(): this browser can't run DOMPurify safely.");
  p.addHook("uponSanitizeAttribute", (node, data) => {
    if (isForbiddenAttributeName(data.attrName)) {
      data.keepAttr = false;
      return;
    }
    if ((data.attrName === "href" || data.attrName === "src") && !isAllowedUrlAttribute(node.nodeName, data.attrName, data.attrValue)) {
      data.keepAttr = false;
    }
  });
  p.addHook("afterSanitizeAttributes", (node) => {
    if (node.nodeName === "A") {
      const { rel, target } = linkAttributes(node.getAttribute("href"));
      node.setAttribute("rel", rel);
      if (target) node.setAttribute("target", target);
      else node.removeAttribute("target");
    } else if (node.nodeName === "IMG") {
      if (!node.hasAttribute("src")) {
        node.remove();
        return;
      }
      node.setAttribute("loading", "lazy");
      node.setAttribute("decoding", "async");
      node.setAttribute("referrerpolicy", "no-referrer");
    }
  });
  instance = p;
  return p;
}

function checkInput(html: unknown): string {
  if (typeof html !== "string") return "";
  if (html.length > MAX_HTML_INPUT) throw new Error(`sanitizeHtml(): input exceeds ${MAX_HTML_INPUT} characters.`);
  return html;
}

/** Sanitize to a plain string (tests, text processing). */
export function sanitizeHtml(html: unknown): string {
  const p = purifier();
  return p.sanitize(checkInput(html), { ...SANITIZE_CONFIG, RETURN_TRUSTED_TYPE: false });
}

/** Sanitize for an innerHTML sink: TrustedHTML where Trusted Types exist, else a string. */
export function sanitizeHtmlForSink(html: unknown): TrustedHTML | string {
  const p = purifier();
  const tt = typeof window !== "undefined" && "trustedTypes" in window && window.trustedTypes !== undefined;
  if (tt) {
    const out: TrustedHTML = p.sanitize(checkInput(html), { ...SANITIZE_CONFIG, RETURN_TRUSTED_TYPE: true });
    return out;
  }
  return p.sanitize(checkInput(html), { ...SANITIZE_CONFIG, RETURN_TRUSTED_TYPE: false });
}
