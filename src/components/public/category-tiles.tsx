import Link from "next/link";
import Image from "next/image";
import type { CategoryDTO } from "@/types/dto";
import { Icon, categoryIcon } from "@/components/ui/icons";
import { pluralize } from "@/lib/format";
import { SpotlightLayer, spotlightAttrs } from "@/components/motion/spotlight-layer";

/** Category tiles: glyph, name, count. Artwork (when set) sits quietly at the right edge. */
export function CategoryTiles({ categories, headingLevel = 3 }: { categories: CategoryDTO[]; headingLevel?: 2 | 3 }) {
  const H = `h${headingLevel}` as const;
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {categories.map((c) => (
        <li key={c.id}>
          <article {...spotlightAttrs} className="group relative isolate flex h-full min-h-28 flex-col justify-between overflow-hidden rounded-md border border-line bg-surface p-4 transition-colors hover:border-line-strong hover:bg-raised">
            {c.artwork ? (
              <Image src={c.artwork} alt="" fill sizes="(min-width:1024px) 16vw, 45vw" className="object-cover opacity-25 transition-opacity group-hover:opacity-35" />
            ) : null}
            <Icon name={categoryIcon(c.icon ?? c.slug)} size={26} className="relative text-frost" />
            <div className="relative mt-6">
              <H className="text-base font-semibold text-fg">
                <Link href={`/categories/${c.slug}`} className="outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-frost">
                  {c.name}
                </Link>
              </H>
              {c.gameCount > 0 ? <p className="mt-0.5 text-xs text-muted">{pluralize(c.gameCount, "game")}</p> : null}
            </div>
            <SpotlightLayer />
          </article>
        </li>
      ))}
    </ul>
  );
}
