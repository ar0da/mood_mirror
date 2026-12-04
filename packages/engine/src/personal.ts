// Per-user signal statistics (SPEC decision 7, docs/decisions.md D6).
// Unit: one buy per token per UTC day (earliest). Outcome: 30-day return (leg.r30).
// Comparison: flagged buys vs the user's other buys (median difference, permutation p), BH across the user's tests.
// A finding ("worse" / "better") needs q < 0.10 AND n ≥ 5 in both groups AND |difference| ≥ 10 points.
import type { BuySignals, SignalKey } from "./signals.ts";
import { bhAdjust, compare, type Comparison } from "./stats.ts";

export const SIG_Q = 0.1;
export const MIN_DIFF_PTS = 10;
export const PUMP_KEY: SignalKey = "pump_s_20";
export const NEW_POOL_KEY: SignalKey = "yeni_pool_24";

export type Verdict = "worse" | "better" | "no_difference" | "insufficient";

export interface SignalStat extends Comparison {
  key: SignalKey;
  q: number | null;
  verdict: Verdict;
}

export interface PersonalStats {
  pump: SignalStat;
  newPool: SignalStat;
  nBuys: number;
  nBuysDedup: number;
  nBuysWithR30: number;
}

export function dedupFirstPerTokenDay(buys: BuySignals[]): BuySignals[] {
  const first = new Map<string, BuySignals>();
  for (const b of buys) {
    const k = `${b.leg.token}|${b.leg.day}`;
    const cur = first.get(k);
    if (!cur || b.leg.ts < cur.leg.ts) first.set(k, b);
  }
  return [...first.values()].sort((a, b) => a.leg.ts.localeCompare(b.leg.ts));
}

export function verdictOf(c: Comparison, q: number | null): Verdict {
  if (!c.sufficient) return "insufficient";
  if (q == null || q >= SIG_Q || c.diffPts == null || Math.abs(c.diffPts) < MIN_DIFF_PTS) return "no_difference";
  return c.diffPts < 0 ? "worse" : "better";
}

export function personalStats(buys: BuySignals[], seed: number): PersonalStats {
  const d = dedupFirstPerTokenDay(buys);
  const values = d.map((b) => b.leg.r30);
  const run = (key: SignalKey, k: number) => compare(values, d.map((b) => b.flags[key]), seed + k);
  const pump = run(PUMP_KEY, 1);
  const newPool = run(NEW_POOL_KEY, 2);
  const [qPump, qPool] = bhAdjust([pump.p, newPool.p]);
  return {
    pump: { ...pump, key: PUMP_KEY, q: qPump, verdict: verdictOf(pump, qPump) },
    newPool: { ...newPool, key: NEW_POOL_KEY, q: qPool, verdict: verdictOf(newPool, qPool) },
    nBuys: buys.length,
    nBuysDedup: d.length,
    nBuysWithR30: values.filter((v) => v != null).length,
  };
}
