import type { Metadata } from "next";
import { notFound } from "next/navigation";

/**
 * Developer-only route group (currently /motion-lab). Deliberately minimal:
 * no public chrome, no DB or settings calls, so it renders without MongoDB.
 * Every route in here 404s in production builds.
 */
export const metadata: Metadata = {
  title: "Motion lab (dev)",
  robots: { index: false, follow: false },
};

export default function DevLayout({ children }: { children: React.ReactNode }) {
  if (process.env.NODE_ENV === "production") notFound();
  return <div className="min-h-dvh bg-ink text-fg">{children}</div>;
}
