// Cüzdan işlemlerini 14.08.2024'ten bugüne çeker: 30 günlük pencereler (408'de 7 güne bölünür) + next_cursor.
import type { CgClient } from "./cg.ts";

export const FG_START_MS = Date.UTC(2024, 7, 14);
const DAY = 86_400_000;

export interface Trade {
  id: string;
  pool_address: string;
  pool_dex: string;
  block_number: number;
  block_timestamp: string;
  tx_hash: string;
  tx_from_address: string;
  kind: string;
  from_token_address: string;
  to_token_address: string;
  from_token_amount: string;
  to_token_amount: string;
  price_from_in_usd: string | null;
  price_to_in_usd: string | null;
  volume_in_usd: string | null;
  is_anomalous: boolean;
}

export interface WindowLog {
  from: string;
  to: string;
  pages: number;
  trades: number;
  status: number[];
  split?: boolean;
  error?: string;
}

export interface TradesResult {
  trades: Trade[];
  capped: boolean;
  windows: WindowLog[];
  /** 30 günlük ana pencereler, en yeniden eskiye; her birinde yeni eklenen işlem sayısı */
  topWindows: { from: string; to: string; trades: number }[];
  stoppedEarly: boolean;
  errors: string[];
}

/** Erken durma kuralının etkisi: tam taramanın pencere günlüğü üzerinde "k boş pencerede dur" simülasyonu. */
export function simulateEarlyStop(top: TradesResult["topWindows"], k: number) {
  let seen = false, streak = 0, scanned = 0, kept = 0;
  for (const w of top) {
    scanned++;
    kept += w.trades;
    if (w.trades > 0) { seen = true; streak = 0; } else if (seen) streak++;
    if (seen && streak >= k) break;
  }
  const total = top.reduce((s, w) => s + w.trades, 0);
  return { windowsTotal: top.length, windowsScanned: scanned, callsSaved: top.length - scanned, tradesTotal: total, tradesMissed: total - kept };
}

const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 16); // YYYY-MM-DDTHH:MM

/** 14.08.2024'e sabitlenmiş 30 günlük pencereler (tekrar çalıştırmada önbellek anahtarları sabit kalsın), en yeniden eskiye. */
// Son pencere "şimdi"de biter (bir dakika geriden; API gelecekteki to/from'u 400 ile reddediyor). 10 dakikaya yuvarlanır:
// böylece en yeni pencerenin önbellek anahtarı 10 dk boyunca aynı kalır (trades TTL'i de 10 dk).
export function windows(stepDays = 30, startMs = FG_START_MS, endMs = Math.floor((Date.now() - 60_000) / 600_000) * 600_000) {
  const out: [number, number][] = [];
  for (let s = startMs; s < endMs; s += stepDays * DAY) out.push([s, Math.min(s + stepDays * DAY, endMs)]);
  return out.reverse();
}

export async function fetchWalletTrades(
  cg: CgClient,
  wallet: string,
  maxTrades = 3000,
  opts: { stopAfterEmpty?: number; endMs?: number } = {},
): Promise<TradesResult> {
  const byId = new Map<string, Trade>();
  const logs: WindowLog[] = [];
  const errors: string[] = [];
  let capped = false;

  async function fetchWindow(from: number, to: number, allowSplit: boolean): Promise<void> {
    const log: WindowLog = { from: fmt(from), to: fmt(to), pages: 0, trades: 0, status: [] };
    logs.push(log);
    let cursor: string | undefined;
    do {
      const r = await cg.get(
        `/onchain/networks/solana/wallets/${wallet}/trades`,
        { from: fmt(from), to: fmt(to), per_page: 300, cursor },
        "trades",
        { max408: 2 },
      );
      log.pages++;
      log.status.push(r.status);
      if (r.status === 408 && allowSplit && log.pages === 1) {
        log.split = true;
        for (let s = from; s < to; s += 7 * DAY) await fetchWindow(s, Math.min(s + 7 * DAY, to), false);
        return;
      }
      if (!r.ok) {
        log.error = `HTTP ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}`;
        errors.push(`${log.from}→${log.to} ${log.error}`);
        return;
      }
      if (!Array.isArray(r.body?.data)) {
        log.error = `beklenmedik format, anahtarlar: ${Object.keys(r.body ?? {}).join(",")}`;
        errors.push(log.error);
        return;
      }
      for (const d of r.body.data) {
        if (!byId.has(d.id)) log.trades++;
        byId.set(d.id, { id: d.id, ...d.attributes });
      }
      if (byId.size >= maxTrades) {
        capped = true;
        return;
      }
      cursor = r.body?.meta?.next_cursor ?? undefined;
    } while (cursor);
  }

  const topWindows: TradesResult["topWindows"] = [];
  let seen = false, streak = 0, stoppedEarly = false;
  for (const [from, to] of opts.endMs == null ? windows() : windows(30, FG_START_MS, opts.endMs)) {
    if (capped) break;
    const before = byId.size;
    await fetchWindow(from, to, true);
    const added = byId.size - before;
    topWindows.push({ from: fmt(from), to: fmt(to), trades: added });
    if (added > 0) { seen = true; streak = 0; } else if (seen) streak++;
    if (opts.stopAfterEmpty && seen && streak >= opts.stopAfterEmpty) { stoppedEarly = true; break; }
  }
  const trades = [...byId.values()].sort((a, b) => a.block_timestamp.localeCompare(b.block_timestamp));
  return { trades, capped, windows: logs, topWindows, stoppedEarly, errors };
}

/** Bot belirtisi: tx bazında 60 sn'den kısa aralıkla gelen işlem sayısı. */
export function botSignal(trades: Trade[]) {
  const txTimes = [...new Map(trades.map((t) => [t.tx_hash, Date.parse(t.block_timestamp)])).values()].sort((a, b) => a - b);
  let subMinute = 0;
  for (let i = 1; i < txTimes.length; i++) if (txTimes[i] - txTimes[i - 1] < 60_000) subMinute++;
  const share = txTimes.length > 1 ? subMinute / (txTimes.length - 1) : 0;
  // Kural: yüzlerce hızlı işlem (≥100 ve >%30) YA DA işlemlerin çoğunluğu dakika altı (≥30 ve >%50)
  const isBot = (subMinute >= 100 && share > 0.3) || (subMinute >= 30 && share > 0.5);
  return { txCount: txTimes.length, subMinuteGaps: subMinute, subMinuteShare: share, isBot };
}
