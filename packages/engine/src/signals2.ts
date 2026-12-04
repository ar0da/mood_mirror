// Four pre-registered research signals (owner-specified, docs/research/SINYAL-TESTI-2.md). Thresholds fixed in advance;
// no other variants are tested. Not used by the product unless the research changes the panel's main signal.
import { median } from "./metrics.ts";
import { addDays } from "./prices.ts";
import type { FgDay } from "./sentiment.ts";

export const FG_PERCENTILE_TOP = 0.8; // fg_percentile: top 20% of the last 90 days = "relative greed"
export const FG_PERCENTILE_WINDOW = 90;
export const FG_PERCENTILE_MIN_DAYS = 60;
export const FG_CHANGE_7D_MIN = 15; // fg_change_7d: > +15 points in 7 days
export const SIZE_SPIKE_X = 3; // size_spike: buy USD > 3 × the user's median buy
export const TOKEN_GREED_TOP_SHARE = 0.25; // token_greed: per-user top quartile of the composite

/** Share of the 90 days ending on `day` (inclusive) whose value is ≤ the value on `day`. */
export function fgPercentile(byDay: Map<string, FgDay>, day: string): number | null {
  const v = byDay.get(day)?.value;
  if (v == null) return null;
  const vals: number[] = [];
  for (let i = 0; i < FG_PERCENTILE_WINDOW; i++) {
    const x = byDay.get(addDays(day, -i))?.value;
    if (x != null) vals.push(x);
  }
  if (vals.length < FG_PERCENTILE_MIN_DAYS) return null;
  return vals.filter((x) => x <= v).length / vals.length;
}

export function fgChange7d(byDay: Map<string, FgDay>, day: string): number | null {
  const a = byDay.get(day)?.value, b = byDay.get(addDays(day, -7))?.value;
  return a == null || b == null ? null : a - b;
}

export function sizeSpikeFlags(volumesUsd: (number | null)[]): (boolean | null)[] {
  const m = median(volumesUsd.filter((v): v is number => v != null && v > 0));
  return volumesUsd.map((v) => (v == null || m == null ? null : v > SIZE_SPIKE_X * m));
}

/** Holder growth between the last two chart points dated strictly before the buy day (the chart is weekly with days=max). */
export function holdersGrowthBefore(series: [string, number][], day: string): number | null {
  const before = series.filter(([t]) => t.slice(0, 10) < day).sort(([a], [b]) => a.localeCompare(b));
  if (before.length < 2) return null;
  const [, h0] = before[before.length - 2], [, h1] = before[before.length - 1];
  return h0 > 0 ? h1 / h0 - 1 : null;
}

/** Normalized rank in [0, 1] (ties share their average rank) of each non-null value; null stays null. */
function ranks(xs: (number | null)[]): (number | null)[] {
  const idx = xs.map((v, i) => [v, i] as const).filter((x): x is readonly [number, number] => x[0] != null).sort((a, b) => a[0] - b[0]);
  const out: (number | null)[] = xs.map(() => null);
  const n = idx.length;
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++;
    const r = n > 1 ? (i + j) / 2 / (n - 1) : 0.5;
    for (let k = i; k <= j; k++) out[idx[k][1]] = r;
    i = j + 1;
  }
  return out;
}

/**
 * components[i] = this buy's component values (e.g. [24h change, volume ratio, holder growth]). Buys with fewer than
 * `minComponents` known values are null and excluded from ranking. Score = mean of the buy's per-component ranks;
 * the top quarter (at least 1, ties included) is flagged. Fewer than 4 scored buys → all null.
 */
export function tokenGreedFlags(components: (number | null)[][], minComponents: number): (boolean | null)[] {
  const eligible = components.map((c) => c.filter((x) => x != null).length >= minComponents);
  const width = Math.max(0, ...components.map((c) => c.length));
  const cols = Array.from({ length: width }, (_, j) => ranks(components.map((c, i) => (eligible[i] ? c[j] ?? null : null))));
  const scores = components.map((_, i) => {
    if (!eligible[i]) return null;
    const rs = cols.map((col) => col[i]).filter((r): r is number => r != null);
    return rs.reduce((s, r) => s + r, 0) / rs.length;
  });
  const known = scores.filter((s): s is number => s != null).sort((a, b) => b - a);
  if (known.length < 4) return scores.map(() => null);
  const k = Math.max(1, Math.round(known.length * TOKEN_GREED_TOP_SHARE));
  const threshold = known[k - 1];
  return scores.map((s) => (s == null ? null : s >= threshold));
}
