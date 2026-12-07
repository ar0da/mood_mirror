// "Skipping saved you $X" (M4): how a token's price moved since the user skipped it in the "Are you sure?" layer.
// Hourly OHLCV in USD. priceNow uses the same request as /context, so the two share one cached answer (5 min).
// priceThen asks for candles before the skip's hour boundary: that request never changes once the hour is 2 h old,
// so it is cached for good and every skip in the same hour shares it.
import type { CgClient } from "./cg.ts";

const H = 3600;
const MAX_STALE_H = 6;
/** CoinGecko answers that mean "no OHLCV for this token", not "CoinGecko is failing". */
export const NO_DATA = new Set([400, 404, 422]);

export interface PriceChange {
  priceThen: number;
  priceNow: number;
  change: number; // priceNow / priceThen − 1
}

/** Candles with a positive close, newest first. Throws on an upstream failure; [] when CoinGecko has no data. */
async function hourly(cg: CgClient, mint: string, params: Record<string, number | string>): Promise<number[][]> {
  const r = await cg.get(`/onchain/networks/solana/tokens/${mint}/ohlcv/hour`, params, "ohlcv_hour");
  if (!r.ok) {
    if (NO_DATA.has(r.status)) return [];
    throw new Error(`ohlcv_hour HTTP ${r.status}`);
  }
  const list = r.body?.data?.attributes?.ohlcv_list;
  return (Array.isArray(list) ? (list as number[][]) : [])
    .filter((c) => Number.isFinite(c[0]) && Number.isFinite(c[4]) && c[4] > 0)
    .sort((a, b) => b[0] - a[0]);
}

/** null when there is no honest price for then or now (no OHLCV, or no candle within 6 h before the skip). */
export async function getPriceChange(cg: CgClient, mint: string, sinceSec: number): Promise<PriceChange | null> {
  const now = await hourly(cg, mint, { aggregate: 1, limit: 30, currency: "usd" });
  if (!now.length) return null;
  const boundary = Math.floor(sinceSec / H) * H;
  const before = await hourly(cg, mint, { aggregate: 1, limit: 24, before_timestamp: boundary, currency: "usd" });
  // last candle that had closed when the user skipped: start + 1 h ≤ since
  const then = before.find((c) => c[0] + H <= sinceSec);
  if (!then || sinceSec - (then[0] + H) > MAX_STALE_H * H) return null;
  const priceThen = then[4], priceNow = now[0][4];
  return { priceThen, priceNow, change: priceNow / priceThen - 1 };
}
