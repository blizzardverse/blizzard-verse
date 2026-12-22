/** Pure brute-force rules (unit-tested). */
export const BACKOFF_BASE_MS = 250;
export const BACKOFF_MAX_MS = 8000;
export const STUFFING_WINDOW_MS = 10 * 60 * 1000;
export const STUFFING_THRESHOLD = 10;

/** Delay before the next attempt after n consecutive failures: 2^n × 250 ms, capped at 8 s. */
export function backoffDelayMs(failures: number): number {
  if (!Number.isFinite(failures) || failures <= 0) return 0;
  const n = Math.min(Math.trunc(failures), 16);
  return Math.min(BACKOFF_MAX_MS, 2 ** n * BACKOFF_BASE_MS);
}

/** Report at the threshold and at every doubling after it (10, 20, 40, …) to avoid event floods. */
export function shouldReportStuffing(distinctAccounts: number): boolean {
  if (distinctAccounts < STUFFING_THRESHOLD) return false;
  const ratio = distinctAccounts / STUFFING_THRESHOLD;
  return Number.isInteger(ratio) && (ratio & (ratio - 1)) === 0;
}
