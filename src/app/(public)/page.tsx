import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import { STAGE_SLUGS } from "@/content/catalog";
import { AdBand } from "@/components/site/ad-band";
import { AgainRow } from "@/components/site/again-row";
import { Drift } from "@/components/site/drift";
import { JsonLd } from "@/components/site/json-ld";
import { Levels } from "@/components/site/levels";
import { Posters } from "@/components/site/posters";
import { Reel } from "@/components/site/reel";
import { pageMetadata } from "@/components/site/seo";
import { Shelf } from "@/components/site/shelf";
import { Stage } from "@/components/site/stage";
import { Wordwall } from "@/components/site/wordwall";
import { absoluteUrl, getCategories, getGames, getSite, isNew, siteUrl, type PublicGame } from "@/server/content";

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  return pageMetadata({ title: `${site.brandName}: free browser games in 3D`, description: site.defaultSeo.description, path: "/", bare: true });
}

const pick = (games: PublicGame[], slugs: readonly string[]) => slugs.flatMap((s) => games.find((g) => g.slug === s) ?? []);
const slim = (g: PublicGame) => ({ slug: g.slug, title: g.title, line: g.line, theme: g.theme, art: g.art, cover: g.cover });

export default async function HomePage() {
  const [site, games, categories] = await Promise.all([getSite(), getGames(), getCategories()]);
  const now = Date.now();
  const stage = pick(games, STAGE_SLUGS).filter((g) => g.art.hero).map((g) => ({ ...slim(g), lockup: g.lockup }));
  const runners = pick(games, ["metro-dash", "idol-escape", "powder-rush", "glacier-dash", "turbo-traffic"]);
  const puzzles = pick(games, ["frost-2048", "crystal-cascade", "planet-merge", "frost-blocks", "bubble-frenzy", "frostbite-sweeper"]);
  const night = pick(games, ["last-light", "neon-descent", "nova-strike"]);
  return (
    <ViewTransition default="page">
      <div>
        <JsonLd data={{ "@type": "WebSite", name: site.brandName, url: siteUrl(), potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: `${absoluteUrl("/games")}?q={search_term_string}` }, "query-input": "required name=search_term_string" } }} />
        <Stage games={stage} />

        <section className="band field" aria-labelledby="shelf-h">
          <Drift shape={0} />
          <div className="wrap">
            <AgainRow games={games.map(slim)} />
            <div className="field-head">
              <h1 id="shelf-h">Pick a world</h1>
              <p>{games.length} free games that open right in your browser. Nothing to download, no account, and they all work on your phone.</p>
            </div>
            <Shelf fold={18} moods={categories.map(({ slug, name }) => ({ slug, name }))} games={games.map((g) => ({ ...slim(g), category: g.category, fresh: isNew(g, now) }))} />
          </div>
        </section>

        <AdBand place="home" />

        <section className="band run on-dark" aria-labelledby="run-h">
          <Drift shape={1} color="var(--cobalt)" />
          <div className="wrap">
            <div className="field-head"><h2 id="run-h">Keep running</h2><p>Trains, temples, avalanches, traffic. One slip and it’s over, and you’ll be running again before you’ve finished groaning.</p></div>
          </div>
          <Posters games={runners} />
          <div className="wrap"><p className="more"><Link className="link" href="/categories/runners">All runners</Link></p></div>
        </section>

        <section className="band tune" aria-labelledby="tune-h">
          <Drift shape={2} />
          <div className="wrap">
            <div className="field-head"><h2 id="tune-h">Your phone sets the pace</h2><p>Every game has the same four settings: Low, Medium, High and Auto. On Auto it watches its own speed and steps down before you notice a stutter.</p></div>
            <Levels slug="metro-dash" title="Metro Dash" />
          </div>
        </section>

        <section className="band think" aria-labelledby="think-h">
          <Drift shape={0} color="var(--ice)" flip />
          <div className="wrap">
            <h2 id="think-h" className="think-h">Something for a slow afternoon</h2>
            <Wordwall games={puzzles.map(slim)} />
          </div>
        </section>

        <AdBand place="home-low" tone="ice" />

        <section className="band dark on-dark" aria-labelledby="dark-h">
          <Drift shape={1} color="var(--deep-night)" />
          <div className="wrap">
            <div className="field-head"><h2 id="dark-h">After dark</h2><p>Turn the lights down first. These worlds glow.</p></div>
            <Reel games={night} />
            <p className="more"><Link className="link" href="/collections/after-dark">More games for the night</Link></p>
          </div>
        </section>
      </div>
    </ViewTransition>
  );
}
