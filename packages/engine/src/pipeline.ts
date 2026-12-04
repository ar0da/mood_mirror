// Wallet → Profile. Ported from the per-wallet flow of scripts/sinyal-test.ts (processWallet), reduced to what the
// product needs: the primary (pump_s_20) and secondary (yeni_pool_24) signals on de-duplicated buys (SPEC 3, 4, 7).
import { classify } from "./classify.ts";
import type { CgClient } from "./cg.ts";
import { hourStore, priceHoursBefore } from "./hourly.ts";
import { enrich, type EnrichedLeg } from "./metrics.ts";
import { personalStats, type PersonalStats } from "./personal.ts";
import { ensurePools, poolCreated } from "./pools.ts";
import { addDays, ensurePrices, priceStore } from "./prices.ts";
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
    const bot = botSignal(tr.trades);
    const { legs } = classify(tr.trades);
    const buyCount = legs.filter((l) => l.side === "buy").length;

    let stats = personalStats([], seedOf(wallet));
    if (!bot.isBot && buyCount > 0) {
      step("prices");
      const sentiment = await loadSentiment(cg);
      const yesterday = addDays(asOf.toISOString().slice(0, 10), -1);
      const ranges = new Map<string, { start: string; end: string }>();
      for (const l of legs) {
        const r = ranges.get(l.token) ?? { start: l.day, end: l.day };
        if (l.day < r.start) r.start = l.day;
        if (l.day > r.end) r.end = l.day;
        ranges.set(l.token, r);
      }
      for (const [mint, r] of ranges) {
        const end = addDays(r.end, 31) < yesterday ? addDays(r.end, 31) : yesterday;
        await ensurePrices(cg, mint, addDays(r.start, -1), end);
      }
      const enriched = enrich(legs, sentiment, priceStore, asOf);
      const buys = enriched.filter((l) => l.side === "buy");

      step("pools");
      await ensurePools(cg, buys.map((b) => b.pool).filter((p): p is string => !!p));

      step("hourly");
      const hourlyPump = new Map<EnrichedLeg, number | null>();
      const canSpend = () => cg.calls - start < maxCalls - 20;
      for (const b of [...buys].sort((a, c) => c.ts.localeCompare(a.ts))) {
        if (!b.priceUsd) continue;
        const r = await priceHoursBefore(cg, b.token, Math.floor(Date.parse(b.ts) / 1000), 24, canSpend);
        hourlyPump.set(b, r.status === "ok" ? b.priceUsd / r.price - 1 : null);
      }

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
