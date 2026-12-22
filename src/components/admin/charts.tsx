/**
 * Small, dependency-free SVG charts (server-renderable). Each chart has a
 * text summary for screen readers (role="img" + aria-label) and a
 * collapsible data table with the exact values.
 */
import { formatNumber } from "@/lib/format";
import { SafeLink } from "@/components/ui/safe-link";

export interface SeriesPoint {
  label: string; // YYYY-MM-DD
  value: number;
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / exp;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * exp;
}

function shortDay(d: string): string {
  const [, m, day] = d.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${Number(day)} ${months[Number(m) - 1] ?? ""}`;
}

function DataTable({ caption, cols, rows }: { caption: string; cols: [string, string]; rows: [string, number][] }) {
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer text-muted hover:text-fg">View data table</summary>
      <div className="mt-2 max-h-56 overflow-y-auto">
        <table className="w-full text-left">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className="py-1 pr-2 font-semibold text-faint">{cols[0]}</th>
              <th scope="col" className="py-1 text-right font-semibold text-faint">{cols[1]}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k} className="border-t border-line/60">
                <th scope="row" className="py-1 pr-2 font-normal text-muted">{k}</th>
                <td className="py-1 text-right tabular-nums text-fg">{formatNumber(v)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/**
 * Daily trend for up to two series (area + line). Values are plotted on a
 * shared, zero-based y axis.
 */
export function TrendChart({ title, series, height = 180 }: { title: string; series: { name: string; tone: "frost" | "ember"; points: SeriesPoint[] }[]; height?: number }) {
  const W = 640;
  const H = height;
  const pad = { l: 40, r: 12, t: 10, b: 24 };
  const n = Math.max(...series.map((s) => s.points.length), 0);
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.points.map((p) => p.value))));
  const x = (i: number) => pad.l + (n <= 1 ? (W - pad.l - pad.r) / 2 : (i * (W - pad.l - pad.r)) / (n - 1));
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const totals = series.map((s) => `${s.name}: ${formatNumber(s.points.reduce((a, p) => a + p.value, 0))} total`).join("; ");
  const first = series[0]?.points[0]?.label;
  const last = series[0]?.points[n - 1]?.label;
  const ticks = [0, max / 2, max];
  const labelEvery = Math.max(1, Math.ceil(n / 7));
  const color = { frost: "var(--color-frost)", ember: "var(--color-ember)" };
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${title}, ${first ?? ""} to ${last ?? ""}. ${totals}.`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeDasharray={t === 0 ? undefined : "3 4"} />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--color-faint)">
              {t >= 1000 ? `${Math.round(t / 100) / 10}k` : Math.round(t)}
            </text>
          </g>
        ))}
        {series[0]?.points.map((p, i) =>
          i % labelEvery === 0 || i === n - 1 ? (
            <text key={p.label} x={x(i)} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--color-faint)">
              {shortDay(p.label)}
            </text>
          ) : null,
        )}
        {series.map((s) => {
          if (s.points.length === 0) return null;
          const line = s.points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
          const area = `${line} L${x(s.points.length - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`;
          return (
            <g key={s.name}>
              <path d={area} fill={color[s.tone]} opacity={0.08} />
              <path d={line} fill="none" stroke={color[s.tone]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {s.points.length <= 31
                ? s.points.map((p, i) => <circle key={p.label} cx={x(i)} cy={y(p.value)} r={2.5} fill={color[s.tone]}><title>{`${shortDay(p.label)}: ${formatNumber(p.value)} ${s.name.toLowerCase()}`}</title></circle>)
                : null}
            </g>
          );
        })}
      </svg>
      {series.length > 1 ? (
        <figcaption className="mt-1 flex flex-wrap gap-4 text-xs text-muted">
          {series.map((s) => (
            <span key={s.name} className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-0.5 w-4 rounded" style={{ background: color[s.tone] }} />
              {s.name}
            </span>
          ))}
        </figcaption>
      ) : null}
      {series.map((s) => (
        <DataTable key={s.name} caption={`${title}: ${s.name} per day`} cols={["Day", s.name]} rows={s.points.map((p) => [p.label, p.value])} />
      ))}
    </figure>
  );
}

/** Horizontal ranked bars (top games/categories). */
export function BarList({ title, items, unit }: { title: string; items: { label: string; value: number; href?: string }[]; unit: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <figure className="m-0">
      <ol className="flex flex-col gap-2" aria-label={title}>
        {items.map((i, idx) => (
          <li key={`${i.label}-${idx}`} className="grid grid-cols-[1.25rem_1fr_auto] items-center gap-2 text-sm">
            <span className="text-right text-xs tabular-nums text-faint">{idx + 1}</span>
            <div className="min-w-0">
              <div className="flex items-baseline justify-between gap-2">
                {i.href ? (
                  <SafeLink href={i.href} sameTab className="truncate text-fg hover:text-frost">{i.label}</SafeLink>
                ) : (
                  <span className="truncate text-fg">{i.label}</span>
                )}
              </div>
              <div aria-hidden className="mt-1 h-1.5 rounded-full bg-raised">
                <div className="h-full rounded-full bg-frost/80" style={{ width: `${Math.max(2, (i.value / max) * 100)}%` }} />
              </div>
            </div>
            <span className="tabular-nums text-muted">
              {formatNumber(i.value)} <span className="sr-only">{unit}</span>
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}
