// Live context for the token on the swap page: 24h change (hourly OHLCV), pool age (D7) and today's Fear & Greed
// (context line only, SPEC decision 2).
import type { CgClient } from "./cg.ts";
import { NO_DATA } from "./price-change.ts";
import { loadSentiment } from "./sentiment.ts";

export const PUMP_THRESHOLD_24H = 0.2; // SPEC decision 3: > +20% (strict)
export const NEW_POOL_HOURS = 24;
const H = 3600;
const MAX_STALE_H = 6;

export interface TokenContext {
  mint: string;
  asOf: string;
  change24h: number | null;
  pumped: boolean | null;
  oldestPoolCreatedAt: string | null;
  isNewPool: boolean | null;
  fearGreed: { value: number; label: string; day: string } | null;
}

const FG_LABEL: Record<string, string> = {
  extreme_fear: "Extreme fear", fear: "Fear", neutral: "Neutral", greed: "Greed", extreme_greed: "Extreme greed",
};
const fgLabelOf = (apiLabel: string | null, value: number) =>
  (apiLabel && FG_LABEL[apiLabel]) ??
  (value < 25 ? "Extreme fear" : value < 45 ? "Fear" : value <= 55 ? "Neutral" : value <= 75 ? "Greed" : "Extreme greed");

async function change24h(cg: CgClient, mint: string, nowS: number): Promise<number | null> {
  const r = await cg.get(`/onchain/networks/solana/tokens/${mint}/ohlcv/hour`, { aggregate: 1, limit: 30, currency: "usd" }, "ohlcv_hour");
  // A failing CoinGecko must not look like "no data": the panel would hide the pump line without saying why.
  // Throwing makes the API answer 503, and the extension hides the panel (Review Focus 5).
  if (!r.ok && !NO_DATA.has(r.status)) throw new Error(`ohlcv_hour HTTP ${r.status}`);
  const list: number[][] = r.ok && Array.isArray(r.body?.data?.attributes?.ohlcv_list) ? r.body.data.attributes.ohlcv_list : [];
  const candles = list.filter((c) => Number.isFinite(c[4]) && c[4] > 0).sort((a, b) => b[0] - a[0]);
  const cur = candles[0];
  if (!cur || nowS - cur[0] > MAX_STALE_H * H) return null;
  const target = cur[0] - 24 * H;
  const ref = candles.find((c) => c[0] <= target);
  if (!ref || target - ref[0] > MAX_STALE_H * H) return null;
  return cur[4] / ref[4] - 1;
}

async function oldestPool(cg: CgClient, mint: string): Promise<number | null> {
  const r = await cg.get(`/onchain/networks/solana/tokens/${mint}/pools`, { page: 1 }, "pools");
  const data: any[] = r.ok && Array.isArray(r.body?.data) ? r.body.data : [];
  const times = data.map((d) => Date.parse(d.attributes?.pool_created_at ?? "")).filter(Number.isFinite);
  return times.length ? Math.min(...times) : null;
}

async function fearGreed(cg: CgClient): Promise<TokenContext["fearGreed"]> {
  try {
    const s = await loadSentiment(cg);
    const day = s.byDay.get(s.last);
    return day ? { value: day.value, label: fgLabelOf(day.apiLabel, day.value), day: s.last } : null;
  } catch {
    return null;
  }
}

export async function getTokenContext(cg: CgClient, mint: string, now: Date = new Date()): Promise<TokenContext> {
  const nowMs = now.getTime();
  const [chg, pool, fg] = [await change24h(cg, mint, Math.floor(nowMs / 1000)), await oldestPool(cg, mint), await fearGreed(cg)];
  return {
    mint,
    asOf: now.toISOString(),
    change24h: chg,
    pumped: chg == null ? null : chg > PUMP_THRESHOLD_24H,
    oldestPoolCreatedAt: pool == null ? null : new Date(pool).toISOString(),
    isNewPool: pool == null ? null : nowMs - pool < NEW_POOL_HOURS * 3_600_000,
    fearGreed: fg,
  };
}
