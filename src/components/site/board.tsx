"use client";
import { useEffect, useRef, useState } from "react";
import type { LeaderboardRowDTO } from "@/types/dto";
import { apiFetch, isAbortError } from "@/lib/client/api";
import { nicknameStore, normalizeNickname } from "@/lib/client/storage";
import { useHydrated, useNickname } from "@/lib/client/hooks";

/** The player tells the board that a new score was accepted. */
export const SCORED = "bv:scored";

/** Top scores for one game. Loads when it comes into view, and again after a new score. */
export function Board({ slug, title }: { slug: string; title: string }) {
  const ref = useRef<HTMLElement>(null);
  const [rows, setRows] = useState<LeaderboardRowDTO[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const saved = useNickname(), ready = useHydrated();
  useEffect(() => {
    const on = () => setRound((r) => r + 1);
    window.addEventListener(SCORED, on);
    return () => window.removeEventListener(SCORED, on);
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ctrl = new AbortController();
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      apiFetch<{ enabled: boolean; items: LeaderboardRowDTO[] }>(`/api/v1/games/${encodeURIComponent(slug)}/leaderboard?limit=10`, { signal: ctrl.signal })
        .then((d) => setRows(d.items ?? []))
        .catch((err) => { if (!isAbortError(err)) setFailed(true); });
    }, { rootMargin: "300px" });
    io.observe(el);
    return () => { io.disconnect(); ctrl.abort(); };
  }, [slug, round]);
  const value = name ?? (ready ? saved : "");
  const bad = value.trim() !== "" && !normalizeNickname(value);
  return (
    <section ref={ref} className="board" aria-labelledby="board-h">
      <h2 id="board-h">Top scores</h2>
      {rows === null ? <p>{failed ? "The scores didn’t load. Reload the page to try again." : "Loading scores…"}</p> : rows.length === 0 ? <p>Nobody is on the board yet. Finish a run and the first place is yours.</p> : (
        <ol aria-label={`Top scores in ${title}`}>
          {rows.map((r) => <li key={`${r.rank}-${r.nickname}`}><span>{r.nickname}</span><b>{r.score.toLocaleString("en-US")}</b></li>)}
        </ol>
      )}
      <label className="board-name">
        Your name on the board
        <input type="text" maxLength={24} placeholder="Player" autoComplete="nickname" value={value} aria-invalid={bad} onChange={(e) => { setName(e.target.value); const n = normalizeNickname(e.target.value); if (n || e.target.value.trim() === "") nicknameStore.set(n ?? ""); }} />
        {bad ? <small role="alert">Use letters, numbers, spaces, dots, dashes or underscores.</small> : null}
      </label>
    </section>
  );
}
