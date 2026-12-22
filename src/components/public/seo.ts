import "server-only";
import type { Metadata } from "next";
import { env } from "@/config/env";
import type { SeoDTO } from "@/types/dto";

/** Canonical site origin (APP_URL), without trailing slash. */
export function siteUrl(): string {
  return env().APP_URL.replace(/\/+$/, "");
}

export function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${siteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

export function clampText(text: string, max = 160): string {
  const t = text.replace(/[#*_`>[\]()!]/g, "").replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

export interface PageMetaInput {
  title: string;
  description: string;
  path: string;
  image?: string | null;
  imageAlt?: string;
  seo?: SeoDTO | null;
  noindex?: boolean;
  /** Use the title as-is instead of applying the site title template. */
  absoluteTitle?: boolean;
  type?: "website" | "article";
}

/**
 * Builds unique, complete page metadata: title/description (entity SEO
 * overrides win), canonical, Open Graph and Twitter cards. When no image is
 * known the images key is omitted so the default opengraph-image applies.
 */
export function pageMetadata(input: PageMetaInput): Metadata {
  const title = input.seo?.title?.trim() || input.title;
  const description = clampText(input.seo?.description?.trim() || input.description);
  const canonical = input.seo?.canonicalUrl || absoluteUrl(input.path);
  const image = input.seo?.ogImage || input.image || null;
  const noindex = input.noindex || input.seo?.noindex || false;
  const images = image ? [{ url: image, alt: input.imageAlt ?? title }] : null;

  return {
    title: input.absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical },
    robots: noindex ? { index: false, follow: true } : undefined,
    openGraph: {
      type: input.type ?? "website",
      title,
      description,
      url: canonical,
      ...(images ? { images } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      ...(images ? { images: images.map((i) => i.url) } : {}),
    },
  };
}
