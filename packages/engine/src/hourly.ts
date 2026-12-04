// Saatlik OHLCV — yalnızca pump_24s için: alım anından tam 24 saat önceki fiyat.
// Sayfa: before_timestamp = alım anı, limit 1000 (≈ 41 gün, boş saatler atlanırsa daha uzun). Aynı token'ın
// alımları yeniden eskiye işlenir; hedef saat zaten çekilmiş bir aralıktaysa yeni çağrı yapılmaz.
import type { CgClient } from "./cg.ts";

const H = 3600;

interface HourSeries {
  closes: Map<number, number>; // mum başlangıcı (sn) → kapanış
  vols: Map<number, number>; // mum başlangıcı (sn) → hacim (USD)
  starts: number[]; // sıralı
  spans: [number, number][]; // kapsanan [en eski mum, before_timestamp]
  requests: number;
  calls: number;
  noData: boolean;
}
export const hourStore = new Map<string, HourSeries>();

function lookup(s: HourSeries, target: number): { price: number; staleHours: number } | null {
  // hedeften önce kapanmış son mum: başlangıç ≤ target − 1 saat
  const lim = target - H;
  let lo = 0, hi = s.starts.length - 1, idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s.starts[mid] <= lim) { idx = mid; lo = mid + 1; } else hi = mid - 1;
  }
  if (idx < 0) return null;
  const st = s.starts[idx];
  return { price: s.closes.get(st)!, staleHours: (target - (st + H)) / H };
}

/**
 * 24h volume before tSec divided by the 7-day daily average volume before tSec (closed candles only: start + 1h ≤ tSec).
 * Hours without a candle count as zero volume (CoinGecko skips empty hours). Uses only already-fetched candles; null when
 * they do not cover the 7 days before tSec, or when there was no volume. Research signal token_greed (SINYAL-TESTI-2).
 */
export function volumeRatioBefore(mint: string, tSec: number): number | null {
  const s = hourStore.get(mint);
  if (!s || s.noData) return null;
  const from7 = tSec - 7 * 24 * H;
  if (!s.spans.some(([a, b]) => from7 >= a && tSec <= b + H)) return null;
  let v24 = 0, v7 = 0;
  for (const [start, v] of s.vols) {
    if (start < from7 || start + H > tSec) continue;
    v7 += v;
    if (start >= tSec - 24 * H) v24 += v;
  }
  return v7 > 0 ? v24 / (v7 / 7) : null;
}

export type HourlyResult =
  | { status: "ok"; price: number; staleHours: number }
  | { status: "too_young" | "no_data" | "stale" | "skipped_budget" };

/** tSec anından `hours` saat önceki fiyat. canSpend() false ise ağ çağrısı yapılmaz. */
export async function priceHoursBefore(
  cg: CgClient, mint: string, tSec: number, hours: number, canSpend: () => boolean,
): Promise<HourlyResult> {
  let s = hourStore.get(mint);
  if (!s) {
    s = { closes: new Map(), vols: new Map(), starts: [], spans: [], requests: 0, calls: 0, noData: false };
    hourStore.set(mint, s);
  }
  if (s.noData) return { status: "no_data" };
  const target = tSec - hours * H;
  const covered = s.spans.some(([a, b]) => target >= a && tSec <= b + H);
  if (!covered) {
    if (!canSpend()) return { status: "skipped_budget" };
    const before = Math.floor(tSec);
    const callsBefore = cg.calls;
    const r = await cg.get(
      `/onchain/networks/solana/tokens/${mint}/ohlcv/hour`,
      { aggregate: 1, limit: 1000, before_timestamp: before, currency: "usd" },
      "ohlcv_hour",
    );
    s.requests++;
    s.calls += cg.calls - callsBefore;
    const list = r.ok ? r.body?.data?.attributes?.ohlcv_list : null;
    if (!Array.isArray(list) || list.length === 0) {
      if (s.starts.length === 0) s.noData = true;
      return { status: "no_data" };
    }
    let oldest = Infinity;
    for (const [ts, , , , close, vol] of list as number[][]) {
      if (Number.isFinite(close) && close > 0) s.closes.set(ts, close);
      if (Number.isFinite(vol) && vol >= 0) s.vols.set(ts, vol);
      oldest = Math.min(oldest, ts);
    }
    s.starts = [...s.closes.keys()].sort((a, b) => a - b);
    // 1000 mumdan az döndüyse token'ın tüm geçmişi gelmiştir → aralığı token başlangıcına kadar kabul et
    s.spans.push([list.length < 1000 ? -Infinity : oldest, before]);
    if (list.length < 1000 && target < oldest) return { status: "too_young" };
  }
  const hit = lookup(s, target);
  if (!hit) return { status: "too_young" };
  if (hit.staleHours > 6) return { status: "stale" }; // 24 saat önce civarında işlem yok
  return { status: "ok", ...hit };
}
