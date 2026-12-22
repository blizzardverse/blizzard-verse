import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/components/public/seo";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/api", "/search", "/my"] }],
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
