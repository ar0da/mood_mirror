// Token başına günlük OHLCV (USD). Yalnızca gereken aralık çekilir; çağrı başına ≤6 ay olduğu için before_timestamp ile geri gidilir.
import type { CgClient } from "./cg.ts";

const DAY = 86_400_000;

export interface PriceSeries {
  mint: string;
  status: "ok" | "no_ohlcv";
  reason?: string;
  closes: Map<string, number>; // YYYY-MM-DD → kapanış
  days: string[]; // sıralı
  firstDay: string | null;
  lastDay: string | null;
  covered: [string, string] | null;
  calls: number; // bu token için ağa giden çağrı (bu çalıştırmada)
  requests: number; // bu token için sayfa isteği (önbellekten gelse de) → önbellek boşken maliyet
}

const store = new Map<string, PriceSeries>();
export const priceStore = store;

const dayOf = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);
const tsOf = (day: string) => Date.parse(day + "T00:00:00Z");

/** [startDay, endDay] aralığını kapsayan günlük kapanışları getirir (önceden kapsanmışsa tekrar çekmez). */
export async function ensurePrices(cg: CgClient, mint: string, startDay: string, endDay: string): Promise<PriceSeries> {
  let s = store.get(mint);
  if (!s) {
    s = { mint, status: "ok", closes: new Map(), days: [], firstDay: null, lastDay: null, covered: null, calls: 0, requests: 0 };
    store.set(mint, s);
  }
  if (s.status === "no_ohlcv") return s;
  if (s.covered && s.covered[0] <= startDay && s.covered[1] >= endDay) return s;

  // Kapsanmayan parça(lar) — basitlik için istenen aralığın tamamı, eksik ucundan itibaren.
  const needEnd = s.covered && s.covered[1] >= endDay ? s.covered[0] : endDay;
  const needStart = s.covered && s.covered[0] <= startDay ? s.covered[1] : startDay;
  let before = Math.floor((tsOf(needEnd) + DAY) / 1000) - 1; // endDay'in son saniyesi
  const startSec = tsOf(needStart) / 1000;
  let gotAny = false;

  for (let page = 0; page < 10; page++) {
    const callsBefore = cg.calls;
    const r = await cg.get(
      `/onchain/networks/solana/tokens/${mint}/ohlcv/day`,
      { limit: 1000, before_timestamp: before, currency: "usd" },
      "ohlcv",
    );
    s.calls += cg.calls - callsBefore;
    s.requests++;
    if (!r.ok) {
      if (!gotAny && s.days.length === 0) {
        s.status = "no_ohlcv";
        s.reason = `HTTP ${r.status}: ${JSON.stringify(r.body).slice(0, 160)}`;
      }
      break;
    }
    const list = r.body?.data?.attributes?.ohlcv_list;
    if (!Array.isArray(list)) {
      if (!gotAny && s.days.length === 0) {
        s.status = "no_ohlcv";
        s.reason = `beklenmedik format; anahtarlar: ${Object.keys(r.body ?? {}).join(",")} / data: ${Object.keys(r.body?.data ?? {}).join(",")}`;
      }
      break;
    }
    if (list.length === 0) {
      if (!gotAny && s.days.length === 0) {
        s.status = "no_ohlcv";
        s.reason = "boş ohlcv_list";
      }
      break;
    }
    gotAny = true;
    let oldest = Infinity;
    for (const [ts, , , , close] of list as number[][]) {
      if (Number.isFinite(close) && close > 0) s.closes.set(dayOf(ts), close);
      oldest = Math.min(oldest, ts);
    }
    // startDay = ilk işlem günü − 1. En eski mum ilk işlem gününe ulaştıysa dur: token büyük olasılıkla o gün doğdu
    // ve bir sayfa daha geri gitmek 404 "Not found" döndürüyor (gözlendi) — boşa çağrı.
    if (oldest <= startSec + DAY / 1000) break;
    before = oldest - 1;
  }

  s.days = [...s.closes.keys()].sort();
  s.firstDay = s.days[0] ?? null;
  s.lastDay = s.days.at(-1) ?? null;
  if (s.status === "ok") {
    const lo = s.covered ? (s.covered[0] < startDay ? s.covered[0] : startDay) : startDay;
    const hi = s.covered ? (s.covered[1] > endDay ? s.covered[1] : endDay) : endDay;
    s.covered = [lo, hi];
    if (s.days.length === 0) {
      s.status = "no_ohlcv";
      s.reason ??= "kapanış verisi yok";
    }
  }
  return s;
}

/** Hedef güne ait kapanış; o gün mum yoksa (işlem olmayan gün) en yakın önceki mum. Bayatlık gün sayısı döner. */
export function closeAt(s: PriceSeries, day: string): { close: number; staleDays: number } | null {
  if (s.status !== "ok" || !s.firstDay || day < s.firstDay) return null;
  const exact = s.closes.get(day);
  if (exact != null) return { close: exact, staleDays: 0 };
  // ikili arama: day'den küçük en büyük gün
  let lo = 0, hi = s.days.length - 1, idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s.days[mid] <= day) { idx = mid; lo = mid + 1; } else hi = mid - 1;
  }
  if (idx < 0) return null;
  const d = s.days[idx];
  return { close: s.closes.get(d)!, staleDays: Math.round((tsOf(day) - tsOf(d)) / DAY) };
}

export const addDays = (day: string, n: number) => new Date(tsOf(day) + n * DAY).toISOString().slice(0, 10);

/** "Ölü": çekilen aralığın sonundan 7+ gün önce mumlar bitmiş → token o dönemde işlem görmeyi bırakmış.
 *  (Yalnızca gereken aralık çekildiği için "son mum 30 gün önce" ölçütü yanıltıcı: aralık sonu ≠ token'ın sonu.) */
export function stoppedTrading(s: PriceSeries | undefined, graceDays = 7): boolean {
  return !!s && s.status === "ok" && !!s.covered && !!s.lastDay && s.lastDay < addDays(s.covered[1], -graceDays);
}
