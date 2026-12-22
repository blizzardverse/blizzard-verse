import type { Metadata } from "next";
import Link from "next/link";
import { NotFoundView } from "@/components/public/not-found-view";
import { BrandMark } from "@/components/public/brand";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

/** Root 404 for URLs outside any route (rendered without the DB-driven public chrome). */
export default function NotFound() {
  return (
    <>
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-[90rem] items-center px-4 sm:px-6 lg:px-10">
          <Link href="/" aria-label="Home" className="rounded-sm text-fg">
            <BrandMark />
          </Link>
        </div>
      </header>
      <main id="main">
        <NotFoundView />
      </main>
    </>
  );
}
