import Link from "next/link";
import type { DeviceDTO, GameFilter, GameSort } from "@/types/dto";
import { cx } from "@/components/ui/cx";

export const SORT_OPTIONS: { value: GameSort; label: string }[] = [
  { value: "popular", label: "Most played" },
  { value: "newest", label: "Newest" },
  { value: "rating", label: "Top rated" },
  { value: "title", label: "A to Z" },
  { value: "editorial", label: "Staff order" },
];
export const FILTER_OPTIONS: { value: GameFilter; label: string }[] = [
  { value: "featured", label: "Featured" },
  { value: "trending", label: "Trending" },
  { value: "new", label: "New" },
];
export const DEVICE_OPTIONS: { value: DeviceDTO; label: string }[] = [
  { value: "desktop", label: "Desktop" },
  { value: "mobile", label: "Mobile" },
  { value: "tablet", label: "Tablet" },
];

export interface GameListParams {
  sort?: GameSort;
  filter?: GameFilter;
  device?: DeviceDTO;
  category?: string;
  tag?: string;
  page?: number;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Validate raw searchParams into list params; unknown values are dropped. */
export function parseListParams(sp: Record<string, string | string[] | undefined>, defaults: { sort: GameSort }): Required<Pick<GameListParams, "sort" | "page">> & GameListParams {
  const sort = SORT_OPTIONS.find((o) => o.value === first(sp.sort))?.value ?? defaults.sort;
  const filter = FILTER_OPTIONS.find((o) => o.value === first(sp.filter))?.value;
  const device = DEVICE_OPTIONS.find((o) => o.value === first(sp.device))?.value;
  const category = first(sp.category);
  const tag = first(sp.tag);
  const pageRaw = Number(first(sp.page) ?? "1");
  const page = Number.isInteger(pageRaw) && pageRaw >= 1 && pageRaw <= 1000 ? pageRaw : 1;
  return {
    sort,
    page,
    ...(filter ? { filter } : {}),
    ...(device ? { device } : {}),
    ...(category && SLUG.test(category) && category.length <= 80 ? { category } : {}),
    ...(tag && SLUG.test(tag) && tag.length <= 80 ? { tag } : {}),
  };
}

/** Canonical query string: stable key order, defaults omitted. */
export function listHref(base: string, p: GameListParams, defaultSort: GameSort): string {
  const q = new URLSearchParams();
  if (p.category) q.set("category", p.category);
  if (p.tag) q.set("tag", p.tag);
  if (p.filter) q.set("filter", p.filter);
  if (p.device) q.set("device", p.device);
  if (p.sort && p.sort !== defaultSort) q.set("sort", p.sort);
  if (p.page && p.page > 1) q.set("page", String(p.page));
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={cx(
        "inline-flex h-8 shrink-0 items-center rounded-full border px-3.5 text-sm transition-colors",
        active ? "border-fg bg-fg font-medium text-ink" : "border-line text-muted hover:border-line-strong hover:text-fg",
      )}
    >
      {children}
    </Link>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-3">
      <span className="w-14 shrink-0 text-xs text-faint">{label}</span>
      <div className="scrollbar-none -mr-4 flex gap-1.5 overflow-x-auto pr-4">{children}</div>
    </div>
  );
}

/** Link-based filters (zero JS): every option is a crawlable, shareable URL. */
export function GameFilters({ base, params, defaultSort, showFilter = true }: { base: string; params: GameListParams; defaultSort: GameSort; showFilter?: boolean }) {
  const href = (patch: Partial<GameListParams>) => listHref(base, { ...params, ...patch, page: 1 }, defaultSort);
  return (
    <div className="flex flex-col gap-2.5">
      <Group label="Sort">
        {SORT_OPTIONS.map((o) => (
          <Chip key={o.value} href={href({ sort: o.value })} active={params.sort === o.value}>
            {o.label}
          </Chip>
        ))}
      </Group>
      {showFilter ? (
        <Group label="Show">
          <Chip href={href({ filter: undefined })} active={!params.filter}>
            All
          </Chip>
          {FILTER_OPTIONS.map((o) => (
            <Chip key={o.value} href={href({ filter: o.value })} active={params.filter === o.value}>
              {o.label}
            </Chip>
          ))}
        </Group>
      ) : null}
      <Group label="Device">
        <Chip href={href({ device: undefined })} active={!params.device}>
          Any
        </Chip>
        {DEVICE_OPTIONS.map((o) => (
          <Chip key={o.value} href={href({ device: o.value })} active={params.device === o.value}>
            {o.label}
          </Chip>
        ))}
      </Group>
    </div>
  );
}
