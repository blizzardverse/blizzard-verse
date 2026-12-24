import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ViewTransition, type CSSProperties } from "react";
import { artUrl } from "@/content/art";
import { GAMES, categoryBySlug } from "@/content/catalog";
import { SaveLine } from "@/components/site/account";
import { AdBand } from "@/components/site/ad-band";
import { Board } from "@/components/site/board";
import { Drift } from "@/components/site/drift";
import { Badges, Best } from "@/components/site/facts";
import { Feedback } from "@/components/site/feedback";
import { Globe } from "@/components/site/globe";
import { Ico } from "@/components/site/icons";
import { JsonLd } from "@/components/site/json-ld";
import { Player } from "@/components/site/player";
import { Prose } from "@/components/site/prose";
import { clampText, pageMetadata } from "@/components/site/seo";
import { ShareButton } from "@/components/site/share-button";
import { monetizationConfig } from "@/config/monetization";
import { getH5EligibilityBySlug } from "@/server/services/ads/monetization";
import { absoluteUrl, getGame, getRating, getRelated, getSite, hasServerRecord, siteUrl, type PublicGame } from "@/server/content";
import type { H5GameEligibility } from "@/types/monetization";

type Params = Promise<{ slug: string }>;
export const dynamicParams = true;
export function generateStaticParams() {
  return GAMES.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const g = await getGame((await params).slug);
  if (!g) return { title: "Game not found", robots: { index: false } };
  return pageMetadata({ title: `Play ${g.title} online`, description: g.line || clampText(g.about), path: `/games/${g.slug}`, image: g.cover ?? artUrl(g, "og.jpg"), seo: g.seo });
}

/** Built-in games declare their own ad breaks and rewards; uploaded ones need an admin's approval. */
async function inGameAds(g: PublicGame): Promise<H5GameEligibility> {
  if (g.launch?.kind !== "built-in") return getH5EligibilityBySlug(g.slug);
  const on = monetizationConfig().h5Mode === "enabled";
  return { interstitial: on && g.breaks, rewarded: on ? g.rewards : [], reason: on ? null : "off" };
}

export default async function GamePage({ params }: { params: Params }) {
  const game = await getGame((await params).slug);
  if (!game) notFound();
  const [site, related, record, h5, rating] = await Promise.all([getSite(), getRelated(game, 6), hasServerRecord(game.slug), inGameAds(game), getRating(game.slug)]);
  const category = categoryBySlug(game.category), url = absoluteUrl(`/games/${game.slug}`), t = game.theme;
  return (
    <ViewTransition default="page">
      <div className="play over-art" style={{ "--deep": t.deep, "--accent": t.accent, "--from": t.from, "--to": t.to, "--mid": t.mid } as CSSProperties}>
        <JsonLd data={{ "@type": "VideoGame", name: game.title, url, description: game.line, image: absoluteUrl(game.cover ?? artUrl(game, "og.jpg")), genre: category?.name, gamePlatform: "Web browser", applicationCategory: "Game", operatingSystem: "Any", isAccessibleForFree: true, offers: { "@type": "Offer", price: 0, priceCurrency: "USD" }, datePublished: game.released, publisher: { "@type": "Organization", name: site.brandName, url: siteUrl() }, ...(rating ? { aggregateRating: { "@type": "AggregateRating", ratingValue: rating.value, ratingCount: rating.count, bestRating: 5, worstRating: 1 } } : {}) }} />
        <JsonLd data={{ "@type": "BreadcrumbList", itemListElement: [{ name: "Home", item: siteUrl() }, ...(category ? [{ name: category.name, item: absoluteUrl(`/categories/${category.slug}`) }] : []), { name: game.title, item: url }].map((c, i) => ({ "@type": "ListItem", position: i + 1, ...c })) }} />
        <div className="wrap play-top">
          <Player
            game={{ slug: game.slug, title: game.title, theme: t, lockup: game.lockup, art: game.art, cover: game.cover, launch: game.launch, capabilities: game.capabilities, achievements: game.achievements, aspectRatio: game.aspectRatio, orientation: game.orientation, category: game.category, scored: game.scoring.enabled && site.leaderboardsEnabled, lowerIsBetter: game.scoring.lowerIsBetter }}
            record={record}
            h5={h5}
            keepDays={site.historyRetentionDays}
          />
        </div>

        <div className="band field play-more">
          <Drift shape={1} />
          <div className="wrap play-cols">
            <div className="play-main">
              <p className="play-line">{game.line}</p>
              <div className="play-acts"><Best slug={game.slug} /><ShareButton title={game.title} path={`/games/${game.slug}`} />{rating ? <span className="best"><Ico name="star" /> <b>{rating.value.toFixed(1)}</b> from {rating.count.toLocaleString("en-US")} {rating.count === 1 ? "rating" : "ratings"}</span> : null}</div>
              {site.services && game.launch?.kind === "built-in" ? <SaveLine slug={game.slug} /> : null}

              {game.controls.length ? (
                <section aria-labelledby="ctl-h">
                  <h2 id="ctl-h">Controls</h2>
                  <dl className="controls">{game.controls.map((c) => <div key={c.input}><dt>{c.input.split(" / ").map((k) => <kbd key={k}>{k}</kbd>)}</dt><dd>{c.action}</dd></div>)}{game.launch?.kind === "built-in" ? <div><dt><kbd>F</kbd></dt><dd>Full screen, and Esc to leave it</dd></div> : null}</dl>
                </section>
              ) : null}
              {game.how ? <section aria-labelledby="how-h"><h2 id="how-h">How to play</h2><Prose>{game.how}</Prose></section> : null}
              {game.about ? <section aria-labelledby="about-h"><h2 id="about-h">About {game.title}</h2><Prose>{game.about}</Prose>{category ? <p>More like this in <Link className="link" href={`/categories/${category.slug}`}>{category.name}</Link>.</p> : null}</section> : null}
            </div>
            <aside className="play-side" aria-label={`More about ${game.title}`}>
              {game.achievements.length ? <section aria-labelledby="ach-h"><h2 id="ach-h">Achievements</h2><Badges slug={game.slug} list={game.achievements} /></section> : null}
              {game.tips.length ? <section aria-labelledby="tips-h"><h2 id="tips-h">Get further</h2><ul className="tips">{game.tips.map((x) => <li key={x}>{x}</li>)}</ul></section> : null}
              {record && site.leaderboardsEnabled && game.scoring.enabled ? <Board slug={game.slug} title={game.title} /> : null}
              {record ? <Feedback slug={game.slug} title={game.title} /> : null}
              <AdBand place="game-side" />
            </aside>
          </div>
          {related.length ? (
            <section className="wrap play-next" aria-labelledby="next-h">
              <h2 id="next-h">Next on the shelf</h2>
              <ul className="shelf">{related.map((g) => <li key={g.slug}><Globe game={g} /></li>)}</ul>
            </section>
          ) : null}
        </div>
        <AdBand place="game-end" />
      </div>
    </ViewTransition>
  );
}
