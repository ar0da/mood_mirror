// LEGACY — do not use in apps/api or apps/extension.
// Kept only so scripts/motor-test.ts can reproduce docs/research/MOTOR-TESTI.md. Its rules rely on signals
// that the signal test dropped (Fear & Greed zones, daily pump > +50%). The product uses personal.ts
// (per-user stats), pipeline.ts (traderTypeOf) and panel.ts (copy) instead. See docs/SPEC.md decisions 2–5.
//
// Kural tabanlı trader tipi taslağı + panel cümlesi (yalnızca n ≥ 5 istatistiklerden).
import type { WalletMetrics } from "./metrics.ts";
import { ZONE_TR, zoneOf } from "./sentiment.ts";

export const MIN_N = 5;

export const RULES: { tag: string; rule: string }[] = [
  { tag: "Yetersiz veri", rule: "30 günlük getirisi hesaplanabilen alım sayısı < 10" },
  { tag: "FOMO Buyer", rule: "Endeksli alımların > %50'si açgözlülük/aşırı açgözlülük bölgesinde VE bu alımların medyan getiri_30g < 0 (n ≥ 5)" },
  { tag: "Pump Chaser", rule: "Alımların ≥ %25'i pump sonrası (pump_24s > +%50) VE bu alımların medyan getiri_30g < 0 (n ≥ 5)" },
  { tag: "Panic Seller", rule: "Korkuda (endeks < 45) yapılan satışlardan sonra 30 günlük medyan değişim > +%10 (n ≥ 5)" },
  { tag: "Contrarian", rule: "Endeksli alımların > %50'si korku/aşırı korku bölgesinde VE bu alımların medyan getiri_30g > 0 (n ≥ 5)" },
  { tag: "Belirgin örüntü yok", rule: "Yukarıdakilerin hiçbiri tutmuyorsa" },
];

const pct = (x: number, sign = true) => `${sign && x > 0 ? "+" : x < 0 ? "−" : ""}%${Math.abs(x * 100).toFixed(0)}`;

export function traderProfile(m: WalletMetrics): { tags: string[]; reasons: string[] } {
  const tags: string[] = [];
  const reasons: string[] = [];
  if (m.allBuys.nR30 < 10) {
    tags.push("Yetersiz veri");
    reasons.push(`getiri_30g hesaplanabilen alım n=${m.allBuys.nR30}`);
  }
  const g = m.greedBuys;
  if ((m.greedShareOfBuys ?? 0) > 0.5 && g.nR30 >= MIN_N && (g.medianR30 ?? 0) < 0) {
    tags.push("FOMO Buyer");
    reasons.push(`alımların ${pct(m.greedShareOfBuys!, false)}'i açgözlülükte, medyan getiri_30g ${pct(g.medianR30!)} (n=${g.nR30})`);
  }
  const p = m.pump.post;
  const pumpShare = p.n / Math.max(1, p.n + m.pump.nonPump.n);
  if (pumpShare >= 0.25 && p.nR30 >= MIN_N && (p.medianR30 ?? 0) < 0) {
    tags.push("Pump Chaser");
    reasons.push(`alımların ${pct(pumpShare, false)}'i pump sonrası, medyan ${pct(p.medianR30!)} (n=${p.nR30})`);
  }
  const fs = m.fearSells;
  if (fs.nAfter30 >= MIN_N && (fs.medianAfter30 ?? 0) > 0.1) {
    tags.push("Panic Seller");
    reasons.push(`korkuda satıştan 30 gün sonra medyan ${pct(fs.medianAfter30!)} (n=${fs.nAfter30})`);
  }
  const f = m.fearBuys;
  if ((m.fearShareOfBuys ?? 0) > 0.5 && f.nR30 >= MIN_N && (f.medianR30 ?? 0) > 0) {
    tags.push("Contrarian");
    reasons.push(`alımların ${pct(m.fearShareOfBuys!, false)}'i korkuda, medyan ${pct(f.medianR30!)} (n=${f.nR30})`);
  }
  if (!tags.length) tags.push("Belirgin örüntü yok");
  return { tags, reasons };
}

/** Ürünün o anki endekste göstereceği tek cümle. Yalnızca n ≥ 5 istatistikler kullanılır; yoksa null. */
export function panelSentence(m: WalletMetrics, currentFg: number): { text: string | null; why: string } {
  const z = zoneOf(currentFg);
  const parts: string[] = [];
  const zs = m.zones[z];
  const isGreed = z === "acgozluluk" || z === "asiri_acgozluluk";
  const isFear = z === "korku" || z === "asiri_korku";
  if (zs.nR30 >= MIN_N) {
    parts.push(`Endeks ${currentFg} (${ZONE_TR[z].split(" (")[0].toLowerCase()}). Bu bölgede yaptığın ${zs.nR30} alımın 30 gün sonraki medyan getirisi ${pct(zs.medianR30!)} (n=${zs.nR30}).`);
  } else if (isGreed && m.greedBuys.nR30 >= MIN_N) {
    parts.push(`Endeks ${currentFg}. Açgözlülük dönemlerinde yaptığın ${m.greedBuys.nR30} alımın 30 gün sonraki medyan getirisi ${pct(m.greedBuys.medianR30!)} (n=${m.greedBuys.nR30}).`);
  } else if (isFear && m.fearBuys.nR30 >= MIN_N) {
    parts.push(`Endeks ${currentFg}. Korku dönemlerinde yaptığın ${m.fearBuys.nR30} alımın 30 gün sonraki medyan getirisi ${pct(m.fearBuys.medianR30!)} (n=${m.fearBuys.nR30}).`);
  }
  const p = m.pump.post;
  if (p.nR30 >= MIN_N) {
    parts.push(`24 saatte +%50'den fazla yükselmiş token'larda yaptığın alımların ${pct(p.lossRate!, false)}'i 30 gün sonra zararda (n=${p.nR30}).`);
  }
  if (!parts.length) {
    return { text: null, why: `n ≥ 5 olan istatistik yok (bölge ${z}: n=${zs.nR30}, pump sonrası: n=${p.nR30})` };
  }
  return { text: parts.join(" "), why: "ok" };
}
