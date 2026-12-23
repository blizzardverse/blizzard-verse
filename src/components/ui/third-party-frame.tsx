import { cx } from "./cx";
import { classifyHref } from "@/lib/security/safe-navigation";

/**
 * Sandboxed iframe for future third-party widgets (video, social embeds…).
 * Not for games: those use the game player (src/components/site/player.tsx).
 *
 * - `src` must be https and on `allowedHosts` (the page CSP frame-src must allow it too)
 * - sandbox defaults to "allow-scripts" only. allow-same-origin is granted
 *   only when explicitly requested AND the frame is cross-origin (a same-
 *   origin frame with allow-scripts + allow-same-origin can remove its own
 *   sandbox). Popups/top-navigation/forms are never granted by default.
 * - referrerPolicy no-referrer, loading lazy, empty `allow` unless features are listed
 *   (each delegated only to the frame's own origin: "<feature> 'src'").
 * - `title` is required (accessibility; also states what the frame is).
 */
export type FrameSandboxToken = "allow-scripts" | "allow-same-origin" | "allow-popups" | "allow-popups-to-escape-sandbox" | "allow-forms" | "allow-presentation";
export type FrameFeature = "fullscreen" | "autoplay" | "encrypted-media" | "picture-in-picture";

export function frameSandbox(src: string, requested: readonly FrameSandboxToken[], pageOrigin: string | null): string {
  const tokens = new Set<FrameSandboxToken>(requested.length ? requested : ["allow-scripts"]);
  if (tokens.has("allow-same-origin") && tokens.has("allow-scripts")) {
    let crossOrigin = false;
    try {
      crossOrigin = pageOrigin !== null && new URL(src).origin !== pageOrigin;
    } catch {
      crossOrigin = false;
    }
    if (!crossOrigin) tokens.delete("allow-same-origin");
  }
  return [...tokens].sort().join(" ");
}

export function frameAllow(features: readonly FrameFeature[]): string {
  return features.map((f) => `${f} 'src'`).join("; ");
}

export function ThirdPartyFrame({
  src,
  title,
  allowedHosts,
  sandbox = ["allow-scripts"],
  features = [],
  pageOrigin = null,
  className,
}: {
  src: string;
  title: string;
  allowedHosts: readonly string[];
  sandbox?: readonly FrameSandboxToken[];
  features?: readonly FrameFeature[];
  /** The app origin (APP_URL); required for allow-same-origin to be honoured. */
  pageOrigin?: string | null;
  className?: string;
}) {
  const c = classifyHref(src, { externalHosts: allowedHosts, allowFragment: false });
  if (!c || c.kind !== "external" || !title.trim()) return null;
  return (
    <iframe
      // eslint-disable-next-line bv-frontend/no-unsafe-href -- c.href validated by classifyHref against allowedHosts (https only)
      src={c.href}
      title={title}
      sandbox={frameSandbox(c.href, sandbox, pageOrigin)}
      allow={frameAllow(features)}
      referrerPolicy="no-referrer"
      loading="lazy"
      className={cx("border-0", className)}
    />
  );
}
