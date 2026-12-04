// Bacak düzeyi zenginleştirme (endeks, getiri, pump) ve cüzdan düzeyi istatistikler.
import type { Leg } from "./classify.ts";
import { addDays, closeAt, stoppedTrading, type PriceSeries } from "./prices.ts";
import { ZONES, type Sentiment, type Zone } from "./sentiment.ts";

export const PUMP_THRESHOLD = 0.5; // pump_24s > +%50
export const STALE_DEAD_DAYS = 7; // hedef günde mum yok ve son mum 7+ gün önce → "ölü/likiditesiz" bayrağı

export interface EnrichedLeg extends Leg {
  fg: number | null;
  zone: Zone | null;
  apiLabel: string | null;
  ohlcv: "ok" | "no_ohlcv";
  r7: number | null;
  r30: number | null;
  r30StaleDays: number | null;
  pump24: number | null;
  after30: number | null; // satış sonrası 30 gün değişimi
  isPumpBuy: boolean | null;
  pendingFuture: boolean; // 30 gün henüz dolmadı
}

/** now: profilin hangi ana göre kurulduğu (varsayılan şimdi). r30 yalnızca now'dan önce kapanmış mumlardan. */
export function enrich(legs: Leg[], sent: Sentiment, prices: Map<string, PriceSeries>, now: Date = new Date()): EnrichedLeg[] {
  const lastClosed = addDays(now.toISOString().slice(0, 10), -1); // bugünün mumu tamamlanmadı
  return legs.map((l) => {
    const fgDay = sent.byDay.get(l.day);
    const ps = prices.get(l.token);
    const hasPx = ps?.status === "ok";
    const p = l.priceUsd && l.priceUsd > 0 ? l.priceUsd : null;
    const ret = (n: number) => {
      const target = addDays(l.day, n);
      if (target > lastClosed || !hasPx || !p) return { r: null, stale: null };
      const c = closeAt(ps!, target);
      return c ? { r: c.close / p - 1, stale: c.staleDays } : { r: null, stale: null };
    };
    const e: EnrichedLeg = {
      ...l,
      fg: fgDay?.value ?? null,
      zone: fgDay?.zone ?? null,
      apiLabel: fgDay?.apiLabel ?? null,
      ohlcv: hasPx ? "ok" : "no_ohlcv",
      r7: null, r30: null, r30StaleDays: null, pump24: null, after30: null, isPumpBuy: null,
      pendingFuture: addDays(l.day, 30) > lastClosed,
    };
    if (l.side === "buy") {
      e.r7 = ret(7).r;
      const r30 = ret(30);
      e.r30 = r30.r;
      e.r30StaleDays = r30.stale;
      if (hasPx && p) {
        const prev = closeAt(ps!, addDays(l.day, -1));
        if (prev && prev.staleDays <= 2) {
          e.pump24 = p / prev.close - 1;
          e.isPumpBuy = e.pump24 > PUMP_THRESHOLD;
        }
      }
    } else {
      e.after30 = ret(30).r;
    }
    return e;
  });
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface BuyStat {
  n: number; // alım sayısı
  nR30: number; // 30 günlük getirisi hesaplanabilen
  medianR30: number | null;
  winRate: number | null; // r30 > 0
  lossRate: number | null; // r30 < 0
  nR7: number;
  medianR7: number | null;
}

export function buyStat(legs: EnrichedLeg[]): BuyStat {
  const r = legs.map((l) => l.r30).filter((x): x is number => x != null);
  const r7 = legs.map((l) => l.r7).filter((x): x is number => x != null);
  return {
    nR7: r7.length,
    medianR7: median(r7),
    n: legs.length,
    nR30: r.length,
    medianR30: median(r),
    winRate: r.length ? r.filter((x) => x > 0).length / r.length : null,
    lossRate: r.length ? r.filter((x) => x < 0).length / r.length : null,
  };
}

export interface WalletMetrics {
  legs: { total: number; buys: number; sells: number };
  match: {
    trades: number; tradesMatched: number; legs: number; legsMatched: number;
    legsUnmatchedDays: string[];
  };
  zones: Record<Zone, BuyStat>;
  greedShareOfBuys: number | null; // açgözlülük + aşırı açgözlülük bölgesindeki alımların oranı (endeksli alımlar içinde)
  fearShareOfBuys: number | null;
  greedBuys: BuyStat;
  fearBuys: BuyStat;
  pump: { post: BuyStat; nonPump: BuyStat; noPrevClose: number };
  fearSells: { n: number; nAfter30: number; medianAfter30: number | null; panicCandidates: number };
  allBuys: BuyStat;
  ohlcv: {
    tokens: number; withOhlcv: number;
    pumpTokens: number; pumpWithOhlcv: number;
    deadTokens: number; // son mum > 30 gün önce
    noOhlcvBuys: number; buysWithR30: number; buysPendingFuture: number; buysStaleR30: number;
    noOhlcvReasons: Record<string, number>;
  };
  separation: { zoneSpread: number | null; zoneSpreadPair: [Zone, Zone] | null; pumpGap: number | null };
}

export function walletMetrics(
  legs: EnrichedLeg[],
  tradeDays: string[],
  prices: Map<string, PriceSeries>,
  sentimentDays: Set<string>,
): WalletMetrics {
  const buys = legs.filter((l) => l.side === "buy");
  const sells = legs.filter((l) => l.side === "sell");
  const matchedBuys = buys.filter((l) => l.zone);

  const zones = Object.fromEntries(ZONES.map((z) => [z, buyStat(buys.filter((l) => l.zone === z))])) as Record<Zone, BuyStat>;
  const greed = buys.filter((l) => l.zone === "acgozluluk" || l.zone === "asiri_acgozluluk");
  const fear = buys.filter((l) => l.zone === "korku" || l.zone === "asiri_korku");

  const fs = sells.filter((l) => l.fg != null && l.fg < 45);
  const fsA = fs.map((l) => l.after30).filter((x): x is number => x != null);

  const tokens = [...new Set(legs.map((l) => l.token))];
  const boughtTokens = [...new Set(buys.map((l) => l.token))];
  const reasons: Record<string, number> = {};
  for (const t of tokens) {
    const p = prices.get(t);
    if (p?.status === "no_ohlcv") {
      const k = (p.reason ?? "?").split(":")[0];
      reasons[k] = (reasons[k] ?? 0) + 1;
    }
  }

  // Ayrıştırma gücü: n(r30) ≥ 5 olan bölgeler arasındaki medyan farkı vs pump/pump-değil medyan farkı
  const eligible = ZONES.filter((z) => zones[z].nR30 >= 5 && zones[z].medianR30 != null);
  let zoneSpread: number | null = null, pair: [Zone, Zone] | null = null;
  if (eligible.length >= 2) {
    const sorted = [...eligible].sort((a, b) => zones[a].medianR30! - zones[b].medianR30!);
    pair = [sorted[0], sorted.at(-1)!];
    zoneSpread = zones[pair[1]].medianR30! - zones[pair[0]].medianR30!;
  }
  const post = buyStat(buys.filter((l) => l.isPumpBuy === true));
  const nonPump = buyStat(buys.filter((l) => l.isPumpBuy === false));
  const pumpGap = post.nR30 >= 5 && nonPump.nR30 >= 5 ? nonPump.medianR30! - post.medianR30! : null;

  return {
    legs: { total: legs.length, buys: buys.length, sells: sells.length },
    match: {
      trades: tradeDays.length,
      tradesMatched: tradeDays.filter((d) => sentimentDays.has(d)).length,
      legs: legs.length,
      legsMatched: legs.filter((l) => l.zone).length,
      legsUnmatchedDays: [...new Set(legs.filter((l) => !l.zone).map((l) => l.day))].sort(),
    },
    zones,
    greedShareOfBuys: matchedBuys.length ? greed.length / matchedBuys.length : null,
    fearShareOfBuys: matchedBuys.length ? fear.length / matchedBuys.length : null,
    greedBuys: buyStat(greed),
    fearBuys: buyStat(fear),
    pump: { post, nonPump, noPrevClose: buys.filter((l) => l.ohlcv === "ok" && l.isPumpBuy == null).length },
    fearSells: {
      n: fs.length, nAfter30: fsA.length, medianAfter30: median(fsA),
      panicCandidates: fsA.filter((x) => x > 0.5).length,
    },
    allBuys: buyStat(buys),
    ohlcv: {
      tokens: boughtTokens.length,
      withOhlcv: boughtTokens.filter((t) => prices.get(t)?.status === "ok").length,
      pumpTokens: boughtTokens.filter((t) => t.endsWith("pump")).length,
      pumpWithOhlcv: boughtTokens.filter((t) => t.endsWith("pump") && prices.get(t)?.status === "ok").length,
      deadTokens: boughtTokens.filter((t) => stoppedTrading(prices.get(t))).length,
      noOhlcvBuys: buys.filter((l) => l.ohlcv === "no_ohlcv").length,
      buysWithR30: buys.filter((l) => l.r30 != null).length,
      buysPendingFuture: buys.filter((l) => l.pendingFuture).length,
      buysStaleR30: buys.filter((l) => (l.r30StaleDays ?? 0) >= STALE_DEAD_DAYS).length,
      noOhlcvReasons: reasons,
    },
    separation: { zoneSpread, zoneSpreadPair: pair, pumpGap },
  };
}
