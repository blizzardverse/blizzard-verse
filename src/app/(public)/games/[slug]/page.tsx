import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getGameBySlug, getRelatedGames, getGamesFromSameCollections } from "@/server/services/games/public";
import { listVisibleReviews } from "@/server/services/reviews/public";
import { getLeaderboard } from "@/server/services/scores/public";
import { getAdSlots } from "@/server/services/ads/public";
import { getH5EligibilityBySlug } from "@/server/services/ads/monetization";
import { getPublicSite } from "@/server/services/settings";
import { Container } from "@/components/public/container";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Tabs } from "@/components/ui/tabs";
import { MarkdownContent } from "@/components/ui/markdown";
import { Icon } from "@/components/ui/icons";
import { JsonLd } from "@/components/public/json-ld";
import { pageMetadata, absoluteUrl, siteUrl, clampText } from "@/components/public/seo";
import { DeviceIcons, GameCard, RatingInline } from "@/components/public/game-card";
import { ScrollRow } from "@/components/public/scroll-row";
import { SectionHeader } from "@/components/public/section-header";
import { ImpressionTracker } from "@/components/public/impressions";
import { AdSlot } from "@/components/public/ad-slot";
import { PlayerLauncher } from "@/components/public/game/player-launcher";
import { FavoriteButton } from "@/components/public/game/favorite-button";
import { ShareButton } from "@/components/public/game/share-button";
import { ReportDialogButton } from "@/components/public/game/report-dialog";
import { ReviewForm } from "@/components/public/game/review-form";
import { RatingSummary, ReviewList } from "@/components/public/game/reviews";
import { LeaderboardNote, LeaderboardTable } from "@/components/public/game/leaderboard";
import { AchievementsList } from "@/components/public/game/achievements-list";
import type { GameCardDTO } from "@/types/dto";
import { formatCount, formatDate } from "@/lib/format";
import { CountUp } from "@/components/motion/count-up";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const game = await getGameBySlug(slug);
  if (!game) return { title: "Game not found", robots: { index: false } };
  return pageMetadata({
    title: `Play ${game.title}`,
    description: game.shortDescription || clampText(game.description),
    path: `/games/${game.slug}`,
    image: game.banner ?? game.thumbnail,
    imageAlt: `${game.title} cover art`,
    seo: game.seo,
  });
}

const DEVICE_LABEL = { desktop: "Desktop", mobile: "Mobile", tablet: "Tablet" } as const;

function Row({ id, title, games, ctaHref }: { id: string; title: string; games: GameCardDTO[]; ctaHref?: string }) {
  if (!games.length) return null;
  return (
    <section aria-labelledby={id}>
      <ImpressionTracker list={id}>
        <ScrollRow label={title} header={<SectionHeader id={id} title={title} ctaHref={ctaHref} />}>
          {games.map((g) => (
            <li key={g.id}>
              <GameCard game={g} layout="row" />
            </li>
          ))}
        </ScrollRow>
      </ImpressionTracker>
    </section>
  );
}

export default async function GamePage({ params }: { params: Params }) {
  const { slug } = await params;
  const game = await getGameBySlug(slug);
  if (!game) notFound();

  const [site, ads, related, collections, reviews, h5] = await Promise.all([
    getPublicSite(),
    getAdSlots(),
    getRelatedGames(game.id, 12),
    getGamesFromSameCollections(game.id, 12),
    listVisibleReviews(game.id, 20),
    getH5EligibilityBySlug(game.slug),
  ]);
  const showLeaderboard = site.leaderboardsEnabled && game.scoring.enabled;
  const [allScores, verifiedScores] = showLeaderboard
    ? await Promise.all([getLeaderboard(game.id, { limit: 20 }), getLeaderboard(game.id, { verifiedOnly: true, limit: 20 })])
    : [[], []];

  const url = absoluteUrl(`/games/${game.slug}`);
  const crumbs = [
    { label: "Home", href: "/" },
    { label: "Games", href: "/games" },
    ...(game.category ? [{ label: game.category.name, href: `/categories/${game.category.slug}` }] : []),
    { label: game.title },
  ];

  const videoGame = {
    "@context": "https://schema.org",
    "@type": "VideoGame",
    name: game.title,
    url,
    description: game.shortDescription || clampText(game.description, 300),
    ...(game.thumbnail ? { image: game.thumbnail } : {}),
    ...(game.category ? { genre: game.category.name } : {}),
    ...(game.tags.length ? { keywords: game.tags.map((t) => t.name).join(", ") } : {}),
    gamePlatform: game.devices.map((d) => `${DEVICE_LABEL[d]} web browser`),
    applicationCategory: "Game",
    operatingSystem: "Any (web browser)",
    isAccessibleForFree: true,
    ...(game.publishedAt ? { datePublished: game.publishedAt } : {}),
    dateModified: game.updatedAt,
    publisher: { "@type": "Organization", name: site.brandName, url: siteUrl() },
    ...(game.rating && game.rating.count > 0
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: Number(game.rating.average.toFixed(2)), ratingCount: game.rating.count, bestRating: 5, worstRating: 1 } }
      : {}),
  };
  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.label, item: c.href ? absoluteUrl(c.href) : url })),
  };

  const about = (
    <div className="flex flex-col gap-10">
      {game.description ? <MarkdownContent className="max-w-[68ch]">{game.description}</MarkdownContent> : null}
      {game.instructions ? (
        <section aria-labelledby="how-to-play">
          <h3 id="how-to-play" className="text-lg font-semibold text-fg">
            How to play
          </h3>
          <MarkdownContent className="mt-3 max-w-[68ch]">{game.instructions}</MarkdownContent>
        </section>
      ) : null}
      {game.controls.length ? (
        <section aria-labelledby="controls">
          <h3 id="controls" className="text-lg font-semibold text-fg">
            Controls
          </h3>
          <table className="mt-3 w-full max-w-xl border-collapse text-left text-sm">
            <caption className="sr-only">Controls for {game.title}</caption>
            <thead>
              <tr className="border-b border-line-strong text-xs text-muted">
                <th scope="col" className="py-2 pr-4 font-medium">Input</th>
                <th scope="col" className="py-2 font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {game.controls.map((c) => (
                <tr key={`${c.input}-${c.action}`} className="border-b border-line">
                  <th scope="row" className="py-2.5 pr-4 font-medium text-fg">
                    <kbd className="rounded-[4px] border border-line-strong bg-raised px-1.5 py-0.5 font-sans text-xs">{c.input}</kbd>
                  </th>
                  <td className="py-2.5 text-fg/85">{c.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      {game.tags.length ? (
        <section aria-labelledby="tags">
          <h3 id="tags" className="text-lg font-semibold text-fg">
            Tags
          </h3>
          <ul className="mt-3 flex flex-wrap gap-2">
            {game.tags.map((t) => (
              <li key={t.slug}>
                <Link href={`/games?tag=${t.slug}`} className="inline-flex h-8 items-center rounded-full border border-line px-3 text-sm text-muted hover:border-line-strong hover:text-fg">
                  {t.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );

  const reviewsTab = (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <div className="flex flex-col gap-8">
        <RatingSummary rating={game.rating} />
        <ReviewList reviews={reviews} />
      </div>
      <ReviewForm slug={game.slug} />
    </div>
  );

  const tabs = [
    { id: "about", label: "About", content: about },
    { id: "reviews", label: game.rating ? `Reviews (${formatCount(game.rating.count)})` : "Reviews", content: reviewsTab },
    ...(showLeaderboard
      ? [
          {
            id: "leaderboard",
            label: "Leaderboard",
            content: (
              <div>
                <Tabs
                  label="Leaderboard view"
                  items={[
                    { id: "all", label: "All scores", content: <LeaderboardTable rows={allScores} caption={`Top scores for ${game.title}`} /> },
                    { id: "verified", label: "Verified only", content: <LeaderboardTable rows={verifiedScores} caption={`Top verified scores for ${game.title}`} /> },
                  ]}
                />
                <LeaderboardNote />
              </div>
            ),
          },
        ]
      : []),
    ...(game.achievements.length
      ? [{ id: "achievements", label: `Achievements (${game.achievements.length})`, content: <AchievementsList gameId={game.id} achievements={game.achievements} /> }]
      : []),
  ];

  return (
    <>
      <JsonLd data={[videoGame, breadcrumbLd]} />
      <Container className="pt-6">
        <Breadcrumbs items={crumbs} />
        <div className="mt-6 grid gap-8 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="flex min-w-0 flex-col gap-6">
            <section id="play" aria-label={`Play ${game.title}`} className="scroll-mt-24">
              <PlayerLauncher
                game={{
                  id: game.id,
                  slug: game.slug,
                  title: game.title,
                  thumbnail: game.thumbnail,
                  banner: game.banner,
                  launch: game.launch,
                  capabilities: game.capabilities,
                  scoring: game.scoring,
                  orientation: game.orientation,
                  aspectRatio: game.aspectRatio,
                  achievements: game.achievements,
                  devices: game.devices,
                  categorySlug: game.category?.slug ?? null,
                }}
                preAd={ads.pre_game ?? null}
                postAd={ads.post_game ?? null}
                leaderboardsEnabled={site.leaderboardsEnabled}
                h5={h5}
              />
            </section>

            <header className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
              <div className="min-w-0">
                <h1 className="text-balance font-display text-3xl font-bold leading-[1.05] tracking-[-0.04em] text-fg sm:text-[2.75rem]">{game.title}</h1>
                {game.shortDescription ? <p className="mt-2 max-w-[60ch] text-base text-muted">{game.shortDescription}</p> : null}
                <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
                  {game.category ? (
                    <Link href={`/categories/${game.category.slug}`} className="text-fg/90 hover:text-fg hover:underline hover:underline-offset-4">
                      {game.category.name}
                    </Link>
                  ) : null}
                  <RatingInline rating={game.rating} />
                  {game.plays > 0 ? <CountUp value={game.plays} suffix=" plays" /> : null}
                  {game.isNew ? <span className="text-ember">New</span> : null}
                  <DeviceIcons devices={game.devices} size={16} />
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <FavoriteButton id={game.id} slug={game.slug} title={game.title} />
                <ShareButton title={game.title} text={game.shortDescription} url={url} />
              </div>
            </header>

            <Tabs label={`${game.title} details`} items={tabs} className="mt-2" />
          </div>

          <aside aria-label="Game information" className="flex flex-col gap-6">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-4 rounded-md border border-line bg-surface p-5 text-sm xl:grid-cols-1">
              <div>
                <dt className="text-xs text-muted">Works on</dt>
                <dd className="mt-1.5 flex flex-col gap-1 text-fg">
                  {game.devices.map((d) => (
                    <span key={d} className="flex items-center gap-2">
                      <Icon name={d} size={16} className="text-muted" /> {DEVICE_LABEL[d]}
                    </span>
                  ))}
                </dd>
              </div>
              {game.orientation !== "any" ? (
                <div>
                  <dt className="text-xs text-muted">Best played in</dt>
                  <dd className="mt-1.5 capitalize text-fg">{game.orientation}</dd>
                </div>
              ) : null}
              {game.publishedAt ? (
                <div>
                  <dt className="text-xs text-muted">Released</dt>
                  <dd className="mt-1.5 text-fg">{formatDate(game.publishedAt)}</dd>
                </div>
              ) : null}
              <div>
                <dt className="text-xs text-muted">Updated</dt>
                <dd className="mt-1.5 text-fg">{formatDate(game.updatedAt)}</dd>
              </div>
            </dl>
            {ads.game_sidebar ? <AdSlot ad={ads.game_sidebar} /> : null}
            <div>
              <ReportDialogButton slug={game.slug} title={game.title} />
            </div>
          </aside>
        </div>
      </Container>

      {/* Bottom padding keeps the last content clear of an Auto ads anchor (safe-area aware). */}
      <Container className="mt-16 flex flex-col gap-14 pb-[calc(6rem+env(safe-area-inset-bottom))]">
        <Row id="related" title="You might also like" games={related} ctaHref={game.category ? `/categories/${game.category.slug}` : "/games"} />
        {collections.map((c) => (
          <Row key={c.collection.slug} id={`col-${c.collection.slug}`} title={`More from ${c.collection.name}`} games={c.games} ctaHref={`/collections/${c.collection.slug}`} />
        ))}
        {/* Multiplex (native) ad: below game info and related games, visually separated and labeled "Sponsored". */}
        {ads.game_below ? (
          <div className="border-t border-line pt-8">
            <AdSlot ad={ads.game_below} />
          </div>
        ) : null}
      </Container>
    </>
  );
}
