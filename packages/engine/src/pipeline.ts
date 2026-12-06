// Wallet → Profile. Ported from the per-wallet flow of scripts/sinyal-test.ts (processWallet), reduced to what the
// product needs: the primary (pump_s_20) and secondary (yeni_pool_24) signals on de-duplicated buys (SPEC 3, 4, 7).
import { classify, type Leg } from "./classify.ts";
import type { CgClient } from "./cg.ts";
import { hourStore, priceHoursBefore } from "./hourly.ts";
import { enrich, type EnrichedLeg } from "./metrics.ts";
import { personalStats, type PersonalStats } from "./personal.ts";
import { ensurePools, poolCreated, POOLS_PER_CALL } from "./pools.ts";
import { addDays, closeAt, ensurePrices, priceStore } from "./prices.ts";
import { loadSentiment } from "./sentiment.ts";
import { computeSignals } from "./signals.ts";
import { botSignal, fetchWalletTrades } from "./trades.ts";

export type TraderType = "bot_like" | "pump_chaser" | "momentum_rider" | "new_pool_hunter" | "not_enough_data" | "no_clear_pattern";
export type ProfileStep = "trades" | "prices" | "hourly" | "pools" | "stats";

export interface Profile {
  version: 1;
  wallet: string;
  builtAt: string;
  asOf: string;
  tradeCount: number;
  buyCount: number;
  firstTradeAt: string | null;
  lastTradeAt: string | null;
  capped: boolean;
  /** The call budget ran out before every bought token had its daily and hourly prices; stats use fewer buys. Absent in profiles built before this field. */
  budgetLimited?: boolean;
  isBot: boolean;
  stats: PersonalStats;
  traderType: TraderType;
  cgCalls: number;
}

export interface BuildOptions {
  asOf?: Date;
  maxTrades?: number;
  maxCalls?: number;
  tz?: string;
  onProgress?: (s: ProfileStep) => void;
}

export function traderTypeOf(stats: PersonalStats, isBot: boolean): TraderType {
  if (isBot) return "bot_like";
  if (stats.pump.verdict === "worse") return "pump_chaser";
  if (stats.pump.verdict === "better") return "momentum_rider";
  if (stats.newPool.verdict === "better") return "new_pool_hunter";
  if (stats.pump.verdict === "insufficient" && stats.newPool.verdict === "insufficient") return "not_enough_data";
  return "no_clear_pattern";
}

/** Engine stores are module-level maps; the API empties them after every build to stay within 0.5 GB RAM (D3). */
export function resetStores(): void {
  priceStore.clear();
  hourStore.clear();
  poolCreated.clear();
}

export interface PriceFetch {
  /** Buy leg → price change over the 24 hours before the buy (null: no usable hourly price). Skipped tokens are absent. */
  hourlyPump: Map<Leg, number | null>;
  tokensSkipped: number;
  budgetLimited: boolean;
}

/**
 * Daily and hourly prices token by token, the token with the newest buy first. When the budget runs out, whole older
 * tokens are dropped, so every token that was fetched has both prices: the pump signal is never left without data
 * while the daily prices used the whole budget. Only buys that can have a 30-day return (buy day + 30 ≤ yesterday)
 * are fetched: the stats use nothing else, and sells use the trade's own price.
 */
export async function fetchPricesByToken(cg: CgClient, legs: Leg[], yesterday: string, canSpend: () => boolean): Promise<PriceFetch> {
  const lastUsableDay = addDays(yesterday, -30);
  const tokens = new Map<string, { start: string; end: string; lastBuy: string; buys: Leg[] }>();
  for (const l of legs) {
    if (l.side !== "buy" || l.day > lastUsableDay) continue;
    const t = tokens.get(l.token) ?? { start: l.day, end: l.day, lastBuy: l.ts, buys: [] };
    if (l.day < t.start) t.start = l.day;
    if (l.day > t.end) t.end = l.day;
    if (l.ts > t.lastBuy) t.lastBuy = l.ts;
    t.buys.push(l);
    tokens.set(l.token, t);
  }

  const hourlyPump = new Map<Leg, number | null>();
  let tokensSkipped = 0;
  let budgetLimited = false;
  for (const [mint, t] of [...tokens].sort(([, a], [, b]) => b.lastBuy.localeCompare(a.lastBuy))) {
    if (!canSpend()) {
      tokensSkipped++;
      budgetLimited = true;
      continue;
    }
    const end = addDays(t.end, 31) < yesterday ? addDays(t.end, 31) : yesterday;
    const series = await ensurePrices(cg, mint, addDays(t.start, -1), end);
    for (const b of [...t.buys].sort((a, c) => c.ts.localeCompare(a.ts))) {
      if (!b.priceUsd) continue;
      // No close 30 days later (often a token GeckoTerminal no longer serves): the buy cannot count, so no hourly call.
      if (!closeAt(series, addDays(b.day, 30))) {
        hourlyPump.set(b, null);
        continue;
      }
      const r = await priceHoursBefore(cg, mint, Math.floor(Date.parse(b.ts) / 1000), 24, canSpend);
      if (r.status === "skipped_budget") budgetLimited = true;
      hourlyPump.set(b, r.status === "ok" ? b.priceUsd / r.price - 1 : null);
    }
  }
  return { hourlyPump, tokensSkipped, budgetLimited };
}

const seedOf = (s: string) => [...s].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);

export async function buildProfile(cg: CgClient, wallet: string, opts: BuildOptions = {}): Promise<Profile> {
  const asOf = opts.asOf ?? new Date();
  const maxCalls = opts.maxCalls ?? 250;
  const step = (s: ProfileStep) => opts.onProgress?.(s);
  const start = cg.calls;
  const prevScope = cg.scope;
  cg.scope = wallet;
  try {
    step("trades");
    const tr = await fetchWalletTrades(cg, wallet, opts.maxTrades ?? 3000, { endMs: Math.floor((asOf.getTime() - 60_000) / 600_000) * 600_000 });
    // A missing trade window would silently change the stats (or empty them in an outage), so an incomplete
    // trade history is a failed build: the job retries, and a previously stored profile stays in place (D13).
    if (tr.errors.length > 0) throw new Error(`trades incomplete: ${tr.errors.length} window(s) failed; first: ${tr.errors[0]}`);
    const bot = botSignal(tr.trades);
    const { legs } = classify(tr.trades);
    const buyCount = legs.filter((l) => l.side === "buy").length;

    let stats = personalStats([], seedOf(wallet));
    let budgetLimited = false;
    if (!bot.isBot && buyCount > 0) {
      step("prices");
      const sentiment = await loadSentiment(cg);
      const yesterday = addDays(asOf.toISOString().slice(0, 10), -1);
      const buyPools = legs.filter((l) => l.side === "buy" && l.pool).map((l) => l.pool as string);
      const poolReserve = Math.ceil(new Set(buyPools).size / POOLS_PER_CALL);
      const canSpend = () => cg.calls - start < maxCalls - poolReserve;
      const fetched = await fetchPricesByToken(cg, legs, yesterday, canSpend);
      budgetLimited = fetched.budgetLimited;
      const enriched = enrich(legs, sentiment, priceStore, asOf);

      step("pools");
      await ensurePools(cg, buyPools);

      // enrich keeps the order of legs, so each enriched leg takes its source leg's hourly pump.
      const hourlyPump = new Map<EnrichedLeg, number | null>();
      enriched.forEach((e, i) => {
        if (fetched.hourlyPump.has(legs[i])) hourlyPump.set(e, fetched.hourlyPump.get(legs[i]) ?? null);
      });

      step("stats");
      const sig = computeSignals(enriched, { tz: opts.tz ?? "UTC", hourlyPump });
      stats = personalStats(sig.buys, seedOf(wallet));
    }

    return {
      version: 1,
      wallet,
      builtAt: new Date().toISOString(),
      asOf: asOf.toISOString(),
      tradeCount: tr.trades.length,
      buyCount,
      firstTradeAt: tr.trades[0]?.block_timestamp ?? null,
      lastTradeAt: tr.trades.at(-1)?.block_timestamp ?? null,
      capped: tr.capped,
      budgetLimited,
      isBot: bot.isBot,
      stats,
      traderType: traderTypeOf(stats, bot.isBot),
      cgCalls: cg.calls - start,
    };
  } finally {
    cg.scope = prevScope;
    resetStores();
  }
}
