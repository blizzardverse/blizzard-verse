import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/server/content/url";

export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/api", "/search", "/my", "/account"] }], sitemap: absoluteUrl("/sitemap.xml") };
}
