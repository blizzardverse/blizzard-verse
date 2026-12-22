import type { Metadata } from "next";

/** Admin root: never indexed, never cached (proxy also sets X-Robots-Tag + no-store). */
export const metadata: Metadata = {
  title: { template: "%s · Admin · BlizzardVerse", default: "Admin · BlizzardVerse" },
  robots: { index: false, follow: false, nocache: true },
};

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return children;
}
