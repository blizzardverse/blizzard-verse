import type { Metadata, Viewport } from "next";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/figtree";
import "../globals.css";

/** Admin root: never indexed, never cached (proxy also sets X-Robots-Tag + no-store). */
export const metadata: Metadata = {
  title: { template: "%s · Admin · BlizzardVerse", default: "Admin · BlizzardVerse" },
  robots: { index: false, follow: false, nocache: true },
};

export const viewport: Viewport = { themeColor: "#0b0d10", colorScheme: "dark", width: "device-width", initialScale: 1 };

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return children;
}
