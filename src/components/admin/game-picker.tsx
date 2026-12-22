"use client";
import { useEffect, useId, useState } from "react";
import { IconButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { GameRefDTO } from "@/server/services/admin/dto";
import { AdminIcon } from "./admin-icons";
import { errorMessage, useAdminApi } from "./admin-session";
import { GAME_STATUS_INFO } from "@/server/services/admin/constants";

/** Ordered multi-game picker: search, add, move up/down, remove. */
export function GamePicker({
  label,
  value,
  onChange,
  max = 100,
  error,
  hint,
}: {
  label: string;
  value: GameRefDTO[];
  onChange: (v: GameRefDTO[]) => void;
  max?: number;
  error?: string | null;
  hint?: string;
}) {
  const api = useAdminApi();
  const id = useId();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<GameRefDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  useEffect(() => {
    const term = q.trim();
    if (!term) return;
    let cancel = false;
    const t = setTimeout(() => {
      setLoading(true);
      api
        .get<{ items: GameRefDTO[] }>(`/api/admin/games/search?q=${encodeURIComponent(term)}`)
        .then((r) => {
          if (!cancel) {
            setResults(r.items);
            setSearchError(null);
          }
        })
        .catch((e: unknown) => {
          if (!cancel) setSearchError(errorMessage(e));
        })
        .finally(() => {
          if (!cancel) setLoading(false);
        });
    }, 250);
    return () => {
      cancel = true;
      clearTimeout(t);
    };
  }, [api, q]);

  const chosen = new Set(value.map((g) => g.id));
  const move = (i: number, d: -1 | 1) => {
    const next = [...value];
    const j = i + d;
    const a = next[i];
    const b = next[j];
    if (!a || !b) return;
    next[i] = b;
    next[j] = a;
    onChange(next);
  };

  return (
    <div role="group" aria-labelledby={`${id}-label`} className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <span id={`${id}-label`} className="text-sm font-medium text-fg">
          {label}
        </span>
        <span className="text-xs tabular-nums text-faint">
          {value.length} / {max}
        </span>
      </div>
      {value.length ? (
        <ol className="flex flex-col divide-y divide-line rounded-sm border border-line bg-sunken">
          {value.map((g, i) => (
            <li key={g.id} className="flex items-center gap-2 px-2.5 py-1.5">
              <span className="w-6 text-right text-xs tabular-nums text-faint">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-fg">{g.title}</span>
              {g.status !== "published" ? <span className="text-xs text-warning">{GAME_STATUS_INFO[g.status].label}</span> : null}
              <IconButton icon="chevron-up" size="sm" label={`Move ${g.title} up`} disabled={i === 0} onClick={() => move(i, -1)} />
              <IconButton icon="chevron-down" size="sm" label={`Move ${g.title} down`} disabled={i === value.length - 1} onClick={() => move(i, 1)} />
              <IconButton icon="close" size="sm" label={`Remove ${g.title}`} onClick={() => onChange(value.filter((x) => x.id !== g.id))} />
            </li>
          ))}
        </ol>
      ) : (
        <p className="rounded-sm border border-dashed border-line px-3 py-3 text-sm text-muted">No games selected.</p>
      )}
      <div className="relative">
        <label htmlFor={`${id}-search`} className="sr-only">
          Search games to add to {label}
        </label>
        <AdminIcon name="search" size={16} className="pointer-events-none absolute left-3 top-3 text-faint" />
        <Input
          id={`${id}-search`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search games to add…"
          className="pl-9"
          disabled={value.length >= max}
          aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
          aria-invalid={error ? true : undefined}
        />
      </div>
      {q.trim() ? (
        <div aria-live="polite" className="rounded-sm border border-line bg-surface">
          {loading && results.length === 0 ? <p className="px-3 py-2 text-sm text-muted">Searching…</p> : null}
          {searchError ? <p className="px-3 py-2 text-sm text-danger">{searchError}</p> : null}
          {!loading && !searchError && results.length === 0 ? <p className="px-3 py-2 text-sm text-muted">No games match “{q.trim()}”.</p> : null}
          <ul className="max-h-56 overflow-y-auto">
            {results.map((g) => (
              <li key={g.id}>
                <button
                  type="button"
                  disabled={chosen.has(g.id) || value.length >= max}
                  onClick={() => onChange([...value, g])}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm text-fg hover:bg-raised disabled:cursor-not-allowed disabled:text-faint"
                >
                  <span className="truncate">
                    {g.title} <span className="text-faint">/{g.slug}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted">{chosen.has(g.id) ? "Added" : GAME_STATUS_INFO[g.status].label}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-err`} className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
