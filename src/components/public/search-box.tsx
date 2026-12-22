"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import type { SearchSuggestionDTO } from "@/types/dto";
import { apiFetch, isAbortError } from "@/lib/client/api";
import { track } from "@/lib/client/analytics";
import { safeNavigate } from "@/lib/security/safe-navigation";
import { cx } from "@/components/ui/cx";
import { Icon, categoryIcon } from "@/components/ui/icons";
import { Spinner } from "@/components/ui/button";

interface Option {
  key: string;
  href: string;
  label: string;
  meta: string | null;
  kind: "game" | "category" | "search";
  thumbnail?: string | null;
  icon?: string;
}

const DEBOUNCE_MS = 180;

/**
 * Site search combobox (WAI-ARIA 1.2 pattern): debounced suggestions with
 * AbortController cancellation, aria-activedescendant keyboard navigation,
 * and a plain GET form fallback to /search when JS is unavailable.
 */
export function SearchBox({ className, autoFocus, onNavigate, defaultValue = "" }: { className?: string; autoFocus?: boolean; onNavigate?: () => void; defaultValue?: string }) {
  const router = useRouter();
  const id = useId();
  const listId = `${id}-list`;
  const [q, setQ] = useState(defaultValue);
  const [data, setData] = useState<SearchSuggestionDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const term = q.trim();

  useEffect(() => {
    if (term.length < 1 || term.length > 60) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setFailed(false);
      try {
        const res = await apiFetch<SearchSuggestionDTO>(`/api/v1/search/suggest?q=${encodeURIComponent(term)}`, { signal: ctrl.signal });
        setData(res);
        setActive(-1);
      } catch (err) {
        if (!isAbortError(err)) setFailed(true);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [term]);

  const options: Option[] = [];
  if (term && data) {
    for (const g of data.games) options.push({ key: `g-${g.slug}`, href: `/games/${g.slug}`, label: g.title, meta: g.category, kind: "game", thumbnail: g.thumbnail });
    for (const c of data.categories) options.push({ key: `c-${c.slug}`, href: `/categories/${c.slug}`, label: c.name, meta: "Category", kind: "category", icon: c.slug });
  }
  if (term) options.push({ key: "search", href: `/search?q=${encodeURIComponent(term)}`, label: `Search for “${term}”`, meta: null, kind: "search" });

  const expanded = open && term.length > 0;
  const activeOption = active >= 0 ? options[active] : undefined;

  function go(opt: Option) {
    if (opt.kind === "search") track("search_performed", { props: { q: term.slice(0, 60), source: "suggest" } });
    setOpen(false);
    onNavigate?.();
    safeNavigate(opt.href, { router });
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (options.length ? (i + 1) % options.length : -1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (options.length ? (i <= 0 ? options.length - 1 : i - 1) : -1));
    } else if (e.key === "Escape") {
      if (expanded) {
        e.preventDefault();
        setOpen(false);
        setActive(-1);
      } else if (q) {
        e.preventDefault();
        setQ("");
      }
    } else if (e.key === "Enter" && expanded && activeOption) {
      e.preventDefault();
      go(activeOption);
    }
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!term) return;
    track("search_performed", { props: { q: term.slice(0, 60), source: "submit" } });
    setOpen(false);
    onNavigate?.();
    safeNavigate(`/search?q=${encodeURIComponent(term)}`, { router });
  }

  return (
    <div
      ref={rootRef}
      className={cx("relative", className)}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <form role="search" action="/search" method="get" onSubmit={onSubmit}>
        <label htmlFor={`${id}-input`} className="sr-only">
          Search games
        </label>
        <Icon name="search" size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input
          id={`${id}-input`}
          name="q"
          type="search"
          role="combobox"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={expanded && activeOption ? `${id}-opt-${active}` : undefined}
          autoComplete="off"
          autoFocus={autoFocus}
          maxLength={60}
          placeholder="Search games and categories"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="h-11 w-full rounded-sm border border-line bg-sunken pl-10 pr-10 text-[0.9375rem] text-fg placeholder:text-faint transition-colors hover:border-line-strong focus-visible:border-frost focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frost/25 [&::-webkit-search-cancel-button]:appearance-none"
        />
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted">{loading ? <Spinner /> : null}</span>
      </form>

      <div
        className={cx(
          "absolute inset-x-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-md border border-line-strong bg-surface shadow-[var(--shadow-card)]",
          !expanded && "hidden",
        )}
      >
        <ul id={listId} role="listbox" aria-label="Search suggestions" className="max-h-[min(26rem,70dvh)] overflow-y-auto py-1.5">
          {options.map((opt, i) => (
            <li
              key={opt.key}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => go(opt)}
              onMouseMove={() => setActive(i)}
              className={cx(
                "mx-1.5 flex cursor-pointer items-center gap-3 rounded-sm px-2.5 py-2 text-sm",
                i === active ? "bg-raised text-fg" : "text-fg/90",
                opt.kind === "search" && options.length > 1 && "mt-1",
              )}
            >
              {opt.kind === "game" ? (
                <span className="relative aspect-video w-14 shrink-0 overflow-hidden rounded-[4px] bg-raised">
                  {opt.thumbnail ? <Image src={opt.thumbnail} alt="" fill sizes="56px" className="object-cover" /> : null}
                </span>
              ) : (
                <span className="grid h-8 w-14 shrink-0 place-items-center text-muted">
                  <Icon name={opt.kind === "search" ? "search" : categoryIcon(opt.icon)} size={18} />
                </span>
              )}
              <span className="min-w-0 flex-1 truncate">{opt.label}</span>
              {opt.meta ? <span className="shrink-0 text-xs text-muted">{opt.meta}</span> : null}
            </li>
          ))}
        </ul>
        <p className="sr-only" role="status" aria-live="polite">
          {expanded && data && !loading ? `${options.length - 1} suggestions` : ""}
        </p>
        {failed ? <p className="border-t border-line px-4 py-2 text-xs text-muted">Suggestions are unavailable right now. Press Enter to search.</p> : null}
        {data && term && options.length === 1 && !loading ? (
          <p className="border-t border-line px-4 py-2 text-xs text-muted">No quick matches. Press Enter to search everything.</p>
        ) : null}
      </div>
    </div>
  );
}
