import type { Metadata } from "next";
import { absoluteUrl } from "@/server/content/url";
import type { SeoDTO } from "@/types/dto";

export function clampText(text: string, max = 158): string {
  const t = text.replace(/[#*_`>[\]()!]/g, "").replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

export interface PageMeta {
  title: string;
  description: string;
  path: string;
  image?: string | null;
  seo?: SeoDTO | null;
  noindex?: boolean;
  /** Use the title exactly as given, without the site name behind it. */
  bare?: boolean;
  type?: "website" | "article";
}

/** Complete metadata for one page: title, description, canonical address, link preview. */
export function pageMetadata(p: PageMeta): Metadata {
  const title = p.seo?.title?.trim() || p.title, description = clampText(p.seo?.description?.trim() || p.description), canonical = p.seo?.canonicalUrl || absoluteUrl(p.path);
  const image = p.seo?.ogImage || p.image || "/art/og.jpg";
  return {
    title: p.bare ? { absolute: title } : title,
    description,
    alternates: { canonical },
    robots: p.noindex || p.seo?.noindex ? { index: false, follow: true } : undefined,
    openGraph: { type: p.type ?? "website", title, description, url: canonical, images: [{ url: image, width: 1200, height: 630, alt: title }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}
