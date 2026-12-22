import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { BrandMark } from "./brand";

/** Shared 404 content (used inside the public chrome and by the root not-found page). */
export function NotFoundView() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-start gap-5 px-4 py-24 sm:px-6">
      <BrandMark size={44} className="text-muted" />
      <p className="font-display text-7xl font-bold tracking-[-0.05em] text-faint">404</p>
      <h1 className="font-display text-3xl font-bold tracking-[-0.035em] text-fg sm:text-4xl">This page drifted off the map</h1>
      <p className="text-base leading-relaxed text-muted">The link may be old, or the game may no longer be available. Search the catalog or start from the homepage.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Link href="/games" className={buttonClasses("primary")}>
          <Icon name="grid" size={18} />
          Browse games
        </Link>
        <Link href="/search" className={buttonClasses("quiet")}>
          <Icon name="search" size={18} />
          Search
        </Link>
      </div>
    </div>
  );
}
