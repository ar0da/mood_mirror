// Davranış sinyalleri: her ALIM için bayraklar. null = hesaplanamadı (o alım o sinyalin testine girmez).
import type { EnrichedLeg } from "./metrics.ts";
import { poolCreated } from "./pools.ts";

export type SignalKey =
  | "pump_g_20" | "pump_g_50" | "pump_g_100"
  | "pump_s_20" | "pump_s_50" | "pump_s_100"
  | "revenge_30" | "revenge_60" | "revenge_240"
  | "gece_tz" | "gece_sessiz"
  | "yeni_pool_1" | "yeni_pool_6" | "yeni_pool_24"
  | "endeks_acgozluluk" | "endeks_korku"
  | "seri_15";

export interface SignalDef { key: SignalKey; family: string; variant: string; panel: string }

export const SIGNALS: SignalDef[] = [
  { key: "pump_g_20", family: "pump (günlük mum)", variant: ">+%20", panel: "Önceki güne göre +%20'den fazla yükselmiş token'lara yaptığın alımlar" },
  { key: "pump_g_50", family: "pump (günlük mum)", variant: ">+%50", panel: "Önceki güne göre +%50'den fazla yükselmiş token'lara yaptığın alımlar" },
  { key: "pump_g_100", family: "pump (günlük mum)", variant: ">+%100", panel: "Önceki güne göre 2 katına çıkmış token'lara yaptığın alımlar" },
  { key: "pump_s_20", family: "pump (saatlik, tam 24 sa)", variant: ">+%20", panel: "Son 24 saatte +%20'den fazla yükselmiş token'lara yaptığın alımlar" },
  { key: "pump_s_50", family: "pump (saatlik, tam 24 sa)", variant: ">+%50", panel: "Son 24 saatte +%50'den fazla yükselmiş token'lara yaptığın alımlar" },
  { key: "pump_s_100", family: "pump (saatlik, tam 24 sa)", variant: ">+%100", panel: "Son 24 saatte 2 katına çıkmış token'lara yaptığın alımlar" },
  { key: "revenge_30", family: "revenge", variant: "30 dk", panel: "Zararlı bir satıştan sonraki 30 dakika içindeki alımların" },
  { key: "revenge_60", family: "revenge", variant: "60 dk", panel: "Zararlı bir satıştan sonraki 1 saat içindeki alımların" },
  { key: "revenge_240", family: "revenge", variant: "4 sa", panel: "Zararlı bir satıştan sonraki 4 saat içindeki alımların" },
  { key: "gece_tz", family: "gece", variant: "00–06 yerel", panel: "Gece (00–06) yaptığın alımlar" },
  { key: "gece_sessiz", family: "gece", variant: "en sessiz 6 sa", panel: "Normalde en az işlem yaptığın saatlerdeki alımların" },
  { key: "yeni_pool_1", family: "yeni pool", variant: "<1 sa", panel: "1 saatten genç pool'lardaki alımların" },
  { key: "yeni_pool_6", family: "yeni pool", variant: "<6 sa", panel: "6 saatten genç pool'lardaki alımların" },
  { key: "yeni_pool_24", family: "yeni pool", variant: "<24 sa", panel: "24 saatten genç pool'lardaki alımların" },
  { key: "endeks_acgozluluk", family: "endeks_3", variant: "açgözlülük (>55)", panel: "Açgözlülük döneminde (endeks >55) yaptığın alımlar" },
  { key: "endeks_korku", family: "endeks_3", variant: "korku (<45)", panel: "Korku döneminde (endeks <45) yaptığın alımlar" },
  { key: "seri_15", family: "seri alım", variant: "15 dk'da 3.+", panel: "15 dakika içinde art arda yaptığın 3. ve sonraki alımların" },
];

export interface BuySignals {
  leg: EnrichedLeg;
  flags: Record<SignalKey, boolean | null>;
  pumpHourly: number | null;
  poolAgeHours: number | null;
  localHour: number;
}

export interface SignalContext {
  tz: string;
  /** saatlik pump: alım → 24 sa önceki fiyata göre değişim (yoksa null) */
  hourlyPump: Map<EnrichedLeg, number | null>;
}

export interface WalletSignalMeta {
  quietWindowUtc: [number, number]; // [başlangıç saati, bitiş saati) UTC, dairesel
  hourHistogramUtc: number[];
  revenge: { sellsTotal: number; lossSells: number; sellsWithoutCostBasis: number };
  pools: { buysWithPool: number; buysWithAge: number; negativeAge: number };
}

const localHourFmt = (tz: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" });

export function computeSignals(legs: EnrichedLeg[], ctx: SignalContext): { buys: BuySignals[]; meta: WalletSignalMeta } {
  const sorted = [...legs].sort((a, b) => a.ts.localeCompare(b.ts));
  const ms = (l: EnrichedLeg) => Date.parse(l.ts);

  // --- gece_sessiz: tx'lerin UTC saat histogramı → en az işlem olan dairesel 6 saatlik dilim
  const hist = new Array(24).fill(0);
  for (const tx of new Map(sorted.map((l) => [l.txHash, l])).values()) hist[new Date(ms(tx)).getUTCHours()]++;
  let bestStart = 0, best = Infinity;
  for (let h = 0; h < 24; h++) {
    let s = 0;
    for (let k = 0; k < 6; k++) s += hist[(h + k) % 24];
    if (s < best) { best = s; bestStart = h; }
  }
  const inQuiet = (hUtc: number) => (hUtc - bestStart + 24) % 24 < 6;

  // --- revenge: ortalama maliyet (miktar ağırlıklı) ile zararlı satışlar
  const pos = new Map<string, { qty: number; avg: number }>();
  const lossSells: { t: number; tx: string }[] = [];
  let sellsTotal = 0, sellsWithoutCostBasis = 0;
  for (const l of sorted) {
    const p = l.priceUsd;
    if (!p || p <= 0) continue;
    const ps = pos.get(l.token) ?? { qty: 0, avg: 0 };
    if (l.side === "buy") {
      const q = l.amount > 0 ? l.amount : 0;
      ps.avg = ps.qty + q > 0 ? (ps.qty * ps.avg + q * p) / (ps.qty + q) : ps.avg;
      ps.qty += q;
      pos.set(l.token, ps);
    } else {
      sellsTotal++;
      if (ps.qty <= 0 || ps.avg <= 0) { sellsWithoutCostBasis++; continue; } // 14.08.2024 öncesi alınmış olabilir
      if (p < ps.avg) lossSells.push({ t: ms(l), tx: l.txHash });
      ps.qty = Math.max(0, ps.qty - l.amount);
      pos.set(l.token, ps);
    }
  }

  const fmt = localHourFmt(ctx.tz);
  const buyLegs = sorted.filter((l) => l.side === "buy");
  let buysWithPool = 0, buysWithAge = 0, negativeAge = 0;
  const out: BuySignals[] = buyLegs.map((l) => {
    const t = ms(l);
    const revengeIn = (min: number) => lossSells.some((s) => s.tx !== l.txHash && s.t < t && t - s.t <= min * 60_000);
    // seri: [t−15 dk, t] aralığında farklı tx'lerdeki alım sayısı ≥ 3
    const recentTx = new Set(buyLegs.filter((b) => { const bt = ms(b); return bt <= t && t - bt <= 15 * 60_000; }).map((b) => b.txHash));
    let ageH: number | null = null;
    if (l.pool) {
      buysWithPool++;
      const c = poolCreated.get(l.pool);
      if (c != null) {
        ageH = (t - c) / 3_600_000;
        if (ageH < 0) { negativeAge++; ageH = null; } else buysWithAge++;
      }
    }
    const pg = l.pump24;
    const ph = ctx.hourlyPump.get(l) ?? null;
    const localHour = Number(fmt.format(new Date(t)));
    const flags: Record<SignalKey, boolean | null> = {
      pump_g_20: pg == null ? null : pg > 0.2,
      pump_g_50: pg == null ? null : pg > 0.5,
      pump_g_100: pg == null ? null : pg > 1.0,
      pump_s_20: ph == null ? null : ph > 0.2,
      pump_s_50: ph == null ? null : ph > 0.5,
      pump_s_100: ph == null ? null : ph > 1.0,
      revenge_30: revengeIn(30),
      revenge_60: revengeIn(60),
      revenge_240: revengeIn(240),
      gece_tz: localHour < 6,
      gece_sessiz: inQuiet(new Date(t).getUTCHours()),
      yeni_pool_1: ageH == null ? null : ageH < 1,
      yeni_pool_6: ageH == null ? null : ageH < 6,
      yeni_pool_24: ageH == null ? null : ageH < 24,
      endeks_acgozluluk: l.fg == null ? null : l.fg > 55,
      endeks_korku: l.fg == null ? null : l.fg < 45,
      seri_15: recentTx.size >= 3,
    };
    return { leg: l, flags, pumpHourly: ph, poolAgeHours: ageH, localHour };
  });

  return {
    buys: out,
    meta: {
      quietWindowUtc: [bestStart, (bestStart + 6) % 24],
      hourHistogramUtc: hist,
      revenge: { sellsTotal, lossSells: lossSells.length, sellsWithoutCostBasis },
      pools: { buysWithPool, buysWithAge, negativeAge },
    },
  };
}
