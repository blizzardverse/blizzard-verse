/** Formatting helpers shared by server and client components (no Intl state). */

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat("en");
const dateFmt = new Intl.DateTimeFormat("en", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

export function formatCount(n: number): string {
  return n < 1000 ? whole.format(n) : compact.format(n);
}

export function formatNumber(n: number): string {
  return whole.format(n);
}

export function formatPlays(n: number): string {
  return `${formatCount(n)} ${n === 1 ? "play" : "plays"}`;
}

export function formatRating(avg: number): string {
  return (Math.round(avg * 10) / 10).toFixed(1);
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : dateFmt.format(d);
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}m ${s % 60}s` : `${s}s`;
}

export function pluralize(n: number, one: string, many = `${one}s`): string {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}
