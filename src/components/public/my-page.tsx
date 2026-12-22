"use client";
import { useState } from "react";
import Link from "next/link";
import type { GameRef, GraphicsQuality } from "@/lib/client/storage";
import { clearHistory, favoritesStore, nicknameStore, normalizeNickname, prefsStore, recentStore } from "@/lib/client/storage";
import { useStore, useAchievements, useConsent, useFavorites, useHydrated, useNickname, usePrefs, useRecent, useScores } from "@/lib/client/hooks";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icons";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/checkbox";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { CardSkeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { GameCard } from "./game-card";
import { useHydratedGames } from "./my-games";
import { setConsent } from "./consent-banner";
import { adsConsentStore, setAdsConsent } from "@/lib/monetization/consent";
import { useMonetization } from "@/components/monetization/monetization-provider";
import { useSiteConfig } from "./site-config";
import { formatDate, formatNumber } from "@/lib/format";

function HydratedGrid({ refs, emptyTitle, emptyText, onRemove }: { refs: GameRef[]; emptyTitle: string; emptyText: string; onRemove?: (id: string) => void }) {
  const { games, loading, error } = useHydratedGames(refs);
  if (!refs.length) {
    return (
      <EmptyState
        as="h3"
        title={emptyTitle}
        description={emptyText}
        action={
          <Link href="/games" className="text-sm font-medium text-frost underline underline-offset-4">
            Browse games
          </Link>
        }
      />
    );
  }
  if (error) return <ErrorState as="h3" title="Couldn't load your games" description="Check your connection and reload the page." />;
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-7 md:grid-cols-3 xl:grid-cols-4">
      {loading && !games.length
        ? refs.slice(0, 8).map((r) => (
            <li key={r.id}>
              <CardSkeleton />
            </li>
          ))
        : games.map((g) => (
            <li key={g.id} className="flex flex-col gap-2">
              <GameCard game={g} />
              {onRemove ? (
                <button type="button" onClick={() => onRemove(g.id)} className="relative z-10 self-start text-xs text-muted underline-offset-4 hover:text-fg hover:underline">
                  Remove<span className="sr-only"> {g.title}</span>
                </button>
              ) : null}
            </li>
          ))}
    </ul>
  );
}

function Section({ id, title, action, children }: { id: string; title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-24">
      <div className="mb-5 flex items-end justify-between gap-4 border-b border-line pb-3">
        <h2 id={`${id}-h`} className="text-xl font-semibold text-fg sm:text-2xl">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function NicknameForm() {
  const saved = useNickname();
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const v = value ?? saved;
  return (
    <form
      noValidate
      className="flex flex-col gap-3 sm:flex-row sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        if (!v.trim()) {
          nicknameStore.set("");
          setError(null);
          toast({ tone: "success", title: "Display name removed" });
          return;
        }
        const n = normalizeNickname(v);
        if (!n) {
          setError("Use 1 to 24 letters, numbers, spaces, dots, dashes or underscores.");
          return;
        }
        setError(null);
        nicknameStore.set(n);
        setValue(null);
        toast({ tone: "success", title: "Display name saved" });
      }}
    >
      <FormField id="nickname" label="Display name" optional hint="Shown on leaderboards and reviews. Stored only in this browser." error={error} className="flex-1">
        <Input value={v} maxLength={24} autoComplete="nickname" onChange={(e) => setValue(e.target.value)} />
      </FormField>
      <Button type="submit" variant="secondary" className="sm:mb-6">
        Save name
      </Button>
    </form>
  );
}

function Preferences() {
  const prefs = usePrefs();
  const consent = useConsent();
  const { consentMode } = useSiteConfig();
  const analyticsOn = consent?.value === "granted" || (consentMode === "notice" && consent?.value !== "denied");
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <NicknameForm />
      <Switch
        id="pref-sound"
        label="Start games with sound on"
        description="Games that support sound will start muted when this is off."
        checked={prefs.sound === "on"}
        onChange={(e) => prefsStore.set({ ...prefs, sound: e.target.checked ? "on" : "off" })}
      />
      <Switch
        id="pref-motion"
        label="Reduce motion"
        description="Turns off animations on this site. Your system setting is always respected."
        checked={prefs.motion === "reduce"}
        onChange={(e) => prefsStore.set({ ...prefs, motion: e.target.checked ? "reduce" : "system" })}
      />
      <div className="flex items-start justify-between gap-4">
        <div>
          <label htmlFor="pref-graphics" className="text-sm font-medium text-fg">
            Game graphics
          </label>
          <p className="text-sm text-muted">For action games such as Last Light, Ice Serpent and Glacier Dash. Lower quality runs smoother on older phones and laptops; you can also change it while playing.</p>
        </div>
        <select
          id="pref-graphics"
          value={prefs.graphics}
          onChange={(e) => prefsStore.set({ ...prefs, graphics: e.target.value as GraphicsQuality })}
          className="h-9 shrink-0 rounded-md border border-line bg-sunken px-2 text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-frost"
        >
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
      </div>
      <Switch
        id="pref-analytics"
        label="Help improve the catalog"
        description="Share anonymous, first-party usage data such as plays and searches."
        checked={analyticsOn}
        onChange={(e) => setConsent(e.target.checked ? "granted" : "denied")}
      />
      <AdsPersonalization />
    </div>
  );
}

/** Separate "ads" consent purpose (only shown when ads can run and our banner is the consent source). */
function AdsPersonalization() {
  const ads = useStore(adsConsentStore);
  const m = useMonetization();
  if (!m || m.status === "off" || m.config.consentSource !== "site") return null;
  return (
    <Switch
      id="pref-ads"
      label="Personalized ads"
      description="Off: Google shows non-personalized ads only. Ads keep the games free; this choice never affects gameplay."
      checked={ads?.value === "personalized"}
      onChange={(e) => setAdsConsent(e.target.checked ? "personalized" : "non_personalized")}
    />
  );
}

/** Everything stored for this player in this browser. */
export function MyPage() {
  const hydrated = useHydrated();
  const favorites = useFavorites();
  const recent = useRecent();
  const achievements = useAchievements();
  const scores = useScores();
  const { historyRetentionDays } = useSiteConfig();
  const toast = useToast();

  if (!hydrated) {
    return (
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4" aria-busy="true">
        {Array.from({ length: 4 }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-16">
      <Section id="favorites" title="Favorites">
        <HydratedGrid
          refs={favorites}
          emptyTitle="No favorites yet"
          emptyText="Tap Favorite on any game page to keep it here."
          onRemove={(id) => favoritesStore.update((prev) => prev.filter((f) => f.id !== id))}
        />
      </Section>

      <Section
        id="recent"
        title="Recently played"
        action={
          recent.length || achievements.length || scores.length ? (
            <Button
              size="sm"
              variant="ghost"
              icon="history"
              onClick={() => {
                if (!window.confirm("Clear recently played, achievements and score history from this browser? Favorites are kept.")) return;
                clearHistory();
                toast({ tone: "success", title: "History cleared" });
              }}
            >
              Clear history
            </Button>
          ) : null
        }
      >
        <HydratedGrid
          refs={recent}
          emptyTitle="Nothing played yet"
          emptyText={`Games you play appear here for ${historyRetentionDays} days.`}
          onRemove={(id) => recentStore.update((prev) => prev.filter((r) => r.id !== id))}
        />
      </Section>

      <Section id="achievements" title="Achievements">
        {achievements.length ? (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {achievements.map((a) => (
              <li key={`${a.gameId}-${a.id}`} className="flex items-start gap-3 rounded-md border border-line bg-surface p-3.5">
                <Icon name="trophy" size={20} className="mt-0.5 shrink-0 text-ember" />
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-fg">{a.name}</p>
                  <p className="mt-0.5 text-muted">
                    <Link href={`/games/${a.slug}`} className="hover:text-fg hover:underline hover:underline-offset-4">
                      {a.gameTitle}
                    </Link>
                    , {formatDate(new Date(a.at).toISOString())}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState as="h3" icon="trophy" title="No achievements yet" description="Unlock achievements in supported games and they'll be listed here." />
        )}
      </Section>

      {scores.length ? (
        <Section id="scores" title="Recent scores">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[30rem] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line-strong text-xs text-muted">
                  <th scope="col" className="py-2 pr-3 font-medium">Game</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Score</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Status</th>
                  <th scope="col" className="py-2 font-medium">Date</th>
                </tr>
              </thead>
              <tbody>
                {scores.slice(0, 30).map((s) => (
                  <tr key={`${s.slug}-${s.at}`} className="border-b border-line">
                    <td className="py-2.5 pr-3">
                      <Link href={`/games/${s.slug}`} className="text-fg hover:underline hover:underline-offset-4">
                        {s.gameTitle}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-semibold tabular-nums text-fg">{formatNumber(s.score)}</td>
                    <td className="py-2.5 pr-3">
                      {s.status === "accepted" ? <Badge tone={s.verified ? "success" : "neutral"}>{s.verified ? "Verified" : "Unverified"}</Badge> : <Badge tone={s.status === "flagged" ? "warning" : "danger"}>{s.status === "flagged" ? "Under review" : "Rejected"}</Badge>}
                    </td>
                    <td className="py-2.5 text-muted">{formatDate(new Date(s.at).toISOString())}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      ) : null}

      <Section id="preferences" title="Preferences">
        <Preferences />
      </Section>
    </div>
  );
}
