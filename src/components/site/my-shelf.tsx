"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useMonetization } from "@/components/monetization/monetization-provider";
import { accountStore } from "@/lib/client/account";
import { useAchievements, useConsent, useFavorites, useHydrated, usePrefs, useRecent, useStore } from "@/lib/client/hooks";
import { GRAPHICS_QUALITIES, clearHistory, favoritesStore, prefsStore, readGameSave, removeGameSaves, type GraphicsQuality } from "@/lib/client/storage";
import { adsConsentStore, setAdsConsent } from "@/lib/monetization/consent";
import { setConsent } from "./consent";
import { Globe, type GlobeGame } from "./globe";
import { Ico } from "./icons";
import { useNotice } from "./notice";

type ShelfItem = GlobeGame & { achievements: number };
const NAMES: Record<GraphicsQuality, string> = { auto: "Auto", low: "Low", medium: "Medium", high: "High" };

/** The visitor's own corner: saved games, best scores, settings. Everything is read from this browser. */
export function MyShelf({ games, services }: { games: ShelfItem[]; services: boolean }) {
  const ready = useHydrated(), favs = useFavorites(), recent = useRecent(), got = useAchievements(), prefs = usePrefs(), consent = useConsent(), ads = useStore(adsConsentStore), m = useMonetization(), say = useNotice(), { who } = useStore(accountStore);
  const [sure, setSure] = useState(false);
  const [wiped, setWiped] = useState(0);
  const by = useMemo(() => new Map(games.map((g) => [g.slug, g])), [games]);
  const scores = useMemo(() => {
    void wiped;
    if (!ready) return [];
    return games.flatMap((g) => {
      const s = readGameSave(g.slug) as { best?: unknown; runs?: unknown } | null;
      const best = typeof s?.best === "number" ? Math.floor(s.best) : 0;
      return best > 0 ? [{ g, best, runs: typeof s?.runs === "number" ? s.runs : 0, got: got.filter((a) => a.slug === g.slug).length }] : [];
    });
  }, [ready, games, got, wiped]);
  if (!ready) return <div className="mine-wait" role="status"><span className="vh">Loading your shelf</span></div>;
  const saved = favs.flatMap((f) => by.get(f.slug) ?? []), last = recent.flatMap((r) => by.get(r.slug) ?? []).slice(0, 12);
  const adChoice = !!m && m.status !== "off" && m.config.consentSource === "site";
  return (
    <div className="mine">
      {services ? <p className="save-line mine-who"><Ico name="person" /> <span>{who ? <>Signed in as <b>{who.name}</b>. <Link className="link" href="/account">Your account</Link></> : <><Link className="link" href="/account">Sign in</Link> and your progress follows you to every device.</>}</span></p> : null}
      <section aria-labelledby="fav-h">
        <h2 id="fav-h">Saved games</h2>
        {saved.length ? <ul className="shelf">{saved.map((g) => <li key={g.slug}><Globe game={g} /></li>)}</ul> : (
          <div className="empty"><p>Your shelf is empty. Tap the heart on any game and it will stand here next time.</p><Link href="/games" className="btn">Find a game</Link></div>
        )}
      </section>
      {last.length ? <section aria-labelledby="last-h"><h2 id="last-h">Played lately</h2><ul className="hive">{last.map((g) => <li key={g.slug}><Globe game={g} small /></li>)}</ul></section> : null}
      {scores.length ? (
        <section aria-labelledby="best-h">
          <h2 id="best-h">Best scores</h2>
          <div className="table"><table><thead><tr><th scope="col">Game</th><th scope="col">Best</th><th scope="col">Runs</th><th scope="col">Achievements</th></tr></thead>
            <tbody>{scores.map((s) => <tr key={s.g.slug}><th scope="row"><Link className="link" href={`/games/${s.g.slug}`}>{s.g.title}</Link></th><td>{s.best.toLocaleString("en-US")}</td><td>{s.runs.toLocaleString("en-US")}</td><td>{s.got} of {s.g.achievements}</td></tr>)}</tbody></table></div>
        </section>
      ) : null}
      <section aria-labelledby="set-h" className="settings">
        <h2 id="set-h">Settings</h2>
        <fieldset><legend>Graphics in every game<small>Auto measures your device while you play and picks a level.</small></legend>
          <div className="grades light" role="radiogroup" aria-label="Graphics in every game">{GRAPHICS_QUALITIES.map((q) => <button key={q} type="button" role="radio" aria-checked={prefs.graphics === q} onClick={() => prefsStore.set({ ...prefs, graphics: q })}>{NAMES[q]}</button>)}</div>
        </fieldset>
        <Switch label="Sound in games" on={prefs.sound === "on"} set={(v) => prefsStore.set({ ...prefs, sound: v ? "on" : "off" })} />
        <Switch label="Snow and motion on the site" on={prefs.motion !== "reduce"} set={(v) => prefsStore.set({ ...prefs, motion: v ? "system" : "reduce" })} />
        {adChoice ? <Switch label="Ads that suit me" hint="Off means general ads only." on={ads?.value === "personalized"} set={(v) => setAdsConsent(v ? "personalized" : "non_personalized")} /> : null}
        {services ? <Switch label="Count my plays" hint="Helps us see which games people like." on={consent?.value === "granted"} set={(v) => setConsent(v ? "granted" : "denied")} /> : null}
        <div className="wipe">
          <div><b>Erase everything on this device</b><small>Saved games, scores, achievements and progress. {who ? "What is in your account stays there." : "This can’t be undone."}</small></div>
          {sure ? (
            <span className="ask-row"><button type="button" className="btn small snow" onClick={() => setSure(false)}>Keep it</button><button type="button" className="btn small bad" onClick={() => { clearHistory(); favoritesStore.set([]); removeGameSaves(games.map((g) => g.slug)); setWiped((n) => n + 1); setSure(false); say({ icon: "trash", title: "Everything on this device is erased" }); }}>Erase it all</button></span>
          ) : <button type="button" className="btn small snow" onClick={() => setSure(true)}><Ico name="trash" /> Erase…</button>}
        </div>
      </section>
    </div>
  );
}

function Switch({ label, hint, on, set }: { label: string; hint?: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="switch" onClick={() => set(!on)}>
      <span>{label}{hint ? <small>{hint}</small> : null}</span><i aria-hidden="true" />
    </button>
  );
}
