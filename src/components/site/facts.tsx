"use client";
import { useAchievements, useHydrated } from "@/lib/client/hooks";
import { readGameSave } from "@/lib/client/storage";
import { Ico } from "./icons";

/** Best score and unlocked achievements, read from this browser. */
export function Best({ slug }: { slug: string }) {
  const ready = useHydrated();
  if (!ready) return null;
  const s = readGameSave(slug) as { best?: unknown; runs?: unknown } | null;
  const best = typeof s?.best === "number" ? Math.floor(s.best) : 0;
  if (best <= 0) return null;
  return <p className="best"><Ico name="cup" /> Your best is <b>{best.toLocaleString("en-US")}</b></p>;
}

export function Badges({ slug, list }: { slug: string; list: { id: string; name: string; description: string }[] }) {
  const mine = useAchievements(), ready = useHydrated();
  const have = new Set(ready ? mine.filter((a) => a.slug === slug).map((a) => a.id) : []);
  return (
    <ul className="badges">
      {list.map((a) => (
        <li key={a.id} data-on={have.has(a.id)}>
          <span className="badge-dot"><Ico name={have.has(a.id) ? "cup" : "lock"} /></span>
          <span><b>{a.name}</b>{a.description}{have.has(a.id) ? <span className="vh"> (unlocked)</span> : null}</span>
        </li>
      ))}
    </ul>
  );
}
