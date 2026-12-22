import { describe, expect, it } from "vitest";
import {
  ALLOWED_ATTR,
  ALLOWED_TAGS,
  FORBID_TAGS,
  isAllowedUrlAttribute,
  isForbiddenAttributeName,
  linkAttributes,
  LINK_REL,
  SANITIZE_CONFIG,
  sanitizeHtml,
} from "@/lib/security/sanitize-html";

describe("sanitizer allowlist (DOM-free)", () => {
  it("never allows active, styling, form, frame or foreign-namespace elements", () => {
    for (const t of ["script", "style", "iframe", "object", "embed", "form", "input", "button", "svg", "math", "template", "link", "meta", "base", "video", "audio"]) {
      expect(ALLOWED_TAGS).not.toContain(t);
      expect(FORBID_TAGS).toContain(t);
    }
    expect(SANITIZE_CONFIG.ALLOWED_NAMESPACES).toEqual(["http://www.w3.org/1999/xhtml"]);
    expect(SANITIZE_CONFIG.ALLOW_DATA_ATTR).toBe(false);
    expect(SANITIZE_CONFIG.ALLOW_UNKNOWN_PROTOCOLS).toBe(false);
  });

  it("never allows style/class/id/name/event handler attributes", () => {
    for (const a of ["style", "class", "id", "name", "srcset", "onerror", "onclick", "ONLOAD", "data-x", "aria-label", "xlink:href", "formaction"]) {
      expect(ALLOWED_ATTR).not.toContain(a.toLowerCase());
      expect(isForbiddenAttributeName(a)).toBe(true);
    }
    expect(isForbiddenAttributeName("href")).toBe(false);
  });

  it("URL policy: href and img src", () => {
    const ok: Array<[string, string, string]> = [
      ["a", "href", "/games"],
      ["a", "href", "#x"],
      ["a", "href", "https://example.com"],
      ["a", "href", "mailto:a@b.co"],
      ["img", "src", "https://cdn.example/x.png"],
      ["img", "src", "data:image/png;base64,iVBORw0KGgo="],
      ["img", "src", "data:image/webp;base64,UklGRg=="],
    ];
    const bad: Array<[string, string, string]> = [
      ["a", "href", "javascript:alert(1)"],
      ["a", "href", "data:text/html,x"],
      ["a", "href", "vbscript:x"],
      ["a", "href", "//evil.example"],
      ["a", "href", "http://example.com"],
      ["img", "src", "data:image/svg+xml;base64,PHN2Zz4="],
      ["img", "src", "data:text/html;base64,PHNjcmlwdD4="],
      ["img", "src", "javascript:alert(1)"],
      ["img", "src", "mailto:a@b.co"],
      ["img", "href", "/x"],
      ["span", "src", "https://x"],
    ];
    for (const [t, a, v] of ok) expect(isAllowedUrlAttribute(t, a, v), `${t} ${a}=${v}`).toBe(true);
    for (const [t, a, v] of bad) expect(isAllowedUrlAttribute(t, a, v), `${t} ${a}=${v}`).toBe(false);
  });

  it("forces rel on every link and target only for external links", () => {
    expect(linkAttributes("https://x.example")).toEqual({ rel: LINK_REL, target: "_blank" });
    expect(linkAttributes("/games")).toEqual({ rel: LINK_REL, target: null });
    expect(linkAttributes(null)).toEqual({ rel: LINK_REL, target: null });
    expect(LINK_REL).toBe("noopener noreferrer nofollow ugc");
  });

  it("refuses to run on the server", () => {
    expect(() => sanitizeHtml("<b>x</b>")).toThrow(/browser-only/);
  });
});
