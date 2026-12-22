import type { Metadata } from "next";
import { siteUrl } from "@/server/content/url";
import "./globals.css";

/**
 * Root layout: only html and body. The public site brings its own fonts and styles in
 * src/app/(public)/layout.tsx, the admin in src/app/admin/layout.tsx.
 */
export const metadata: Metadata = { metadataBase: new URL(siteUrl()) };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
