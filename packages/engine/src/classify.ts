// İşlemleri alım/satım "bacaklarına" çevirir. Aynı tx içindeki çok adımlı (multi-hop) rotalar önce net akışa indirgenir.
import { existsSync, readFileSync } from "node:fs";
import type { Trade } from "./trades.ts";

export const SOL = "So11111111111111111111111111111111111111112";
export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";

/** Doğrulanmış stabil coin + LST listesi (scripts/build-bases.ts üretir). Yoksa yalnızca SOL/USDC/USDT. */
const basesFile = new URL("./bases.json", import.meta.url);
export const BASE_INFO: Record<string, { symbol: string; kind: string; coingecko_coin_id: string }> = existsSync(basesFile)
  ? JSON.parse(readFileSync(basesFile, "utf8")).accepted
  : {};
export const BASES = new Set([SOL, USDC, USDT, ...Object.keys(BASE_INFO)]);

export interface Leg {
  side: "buy" | "sell";
  token: string;
  priceUsd: number | null;
  amount: number;
  volumeUsd: number | null;
  ts: string;
  day: string; // YYYY-MM-DD UTC
  txHash: string;
  source: "single" | "multihop";
  counterToken: string;
  pool: string | null; // bu token'ın el değiştirdiği pool (multi-hop'ta ilgili adımın pool'u)
}

export interface ClassifyStats {
  trades: number;
  txs: number;
  multiHopTxs: number;
  multiHopCollapsed: number;
  multiHopFallback: number;
  circularTxs: number;
  baseToBaseIgnored: number;
  nonBaseBoth: number;
  buyLegs: number;
  sellLegs: number;
  missingPrice: number;
  kindChecked: number;
  kindMismatch: number;
  kindMismatchExamples: { txHash: string; kind: string; from: string; to: string }[];
}

const num = (s: string | null | undefined) => {
  const n = Number(s);
  return s != null && Number.isFinite(n) ? n : null;
};

function legsFromSwap(
  from: string, to: string, fromAmt: number, toAmt: number,
  pFrom: number | null, pTo: number | null, vol: number | null,
  ts: string, tx: string, source: Leg["source"], st: ClassifyStats,
  poolTo: string | null, poolFrom: string | null,
): Leg[] {
  const day = ts.slice(0, 10);
  const fb = BASES.has(from), tb = BASES.has(to);
  if (fb && tb) { st.baseToBaseIgnored++; return []; }
  const out: Leg[] = [];
  if (!tb) out.push({ side: "buy", token: to, priceUsd: pTo, amount: toAmt, volumeUsd: vol, ts, day, txHash: tx, source, counterToken: from, pool: poolTo });
  if (!fb) out.push({ side: "sell", token: from, priceUsd: pFrom, amount: fromAmt, volumeUsd: vol, ts, day, txHash: tx, source, counterToken: to, pool: poolFrom });
  if (!fb && !tb) st.nonBaseBoth++;
  return out;
}

export function classify(trades: Trade[]): { legs: Leg[]; stats: ClassifyStats } {
  const st: ClassifyStats = {
    trades: trades.length, txs: 0, multiHopTxs: 0, multiHopCollapsed: 0, multiHopFallback: 0, circularTxs: 0,
    baseToBaseIgnored: 0, nonBaseBoth: 0, buyLegs: 0, sellLegs: 0, missingPrice: 0,
    kindChecked: 0, kindMismatch: 0, kindMismatchExamples: [],
  };
  const byTx = new Map<string, Trade[]>();
  for (const t of trades) (byTx.get(t.tx_hash) ?? byTx.set(t.tx_hash, []).get(t.tx_hash)!).push(t);
  st.txs = byTx.size;

  const legs: Leg[] = [];
  for (const [tx, group] of byTx) {
    // "kind" tutarlılığı: tek taraf baz olan tekil işlemlerde, bizim yönümüzle karşılaştır.
    for (const t of group) {
      const fb = BASES.has(t.from_token_address), tb = BASES.has(t.to_token_address);
      if (fb !== tb) {
        st.kindChecked++;
        const ours = fb ? "buy" : "sell";
        if (t.kind !== ours) {
          st.kindMismatch++;
          if (st.kindMismatchExamples.length < 5)
            st.kindMismatchExamples.push({ txHash: tx, kind: t.kind, from: t.from_token_address, to: t.to_token_address });
        }
      }
    }

    if (group.length === 1) {
      const t = group[0];
      legs.push(...legsFromSwap(
        t.from_token_address, t.to_token_address, num(t.from_token_amount) ?? 0, num(t.to_token_amount) ?? 0,
        num(t.price_from_in_usd), num(t.price_to_in_usd), num(t.volume_in_usd), t.block_timestamp, tx, "single", st,
        t.pool_address, t.pool_address,
      ));
      continue;
    }

    // Multi-hop: token başına net akış; ara token'lar (net ≈ 0) düşer.
    st.multiHopTxs++;
    type Flow = { in: number; out: number; pIn: number | null; pOut: number | null; poolIn: string | null; poolOut: string | null };
    const flow = new Map<string, Flow>();
    const f = (tok: string) => flow.get(tok) ?? flow.set(tok, { in: 0, out: 0, pIn: null, pOut: null, poolIn: null, poolOut: null }).get(tok)!;
    for (const t of group) {
      const a = f(t.from_token_address);
      a.out += num(t.from_token_amount) ?? 0;
      a.pOut ??= num(t.price_from_in_usd);
      a.poolOut ??= t.pool_address;
      const b = f(t.to_token_address);
      b.in += num(t.to_token_amount) ?? 0;
      b.pIn ??= num(t.price_to_in_usd);
      b.poolIn ??= t.pool_address;
    }
    const outs: [string, number, number | null, string | null][] = [];
    const ins: [string, number, number | null, string | null][] = [];
    for (const [tok, v] of flow) {
      const net = v.in - v.out;
      const scale = Math.max(v.in, v.out);
      if (scale === 0 || Math.abs(net) / scale < 0.01) continue;
      if (net < 0) outs.push([tok, -net, v.pOut, v.poolOut]);
      else ins.push([tok, net, v.pIn, v.poolIn]);
    }
    const ts = group.map((t) => t.block_timestamp).sort()[0];
    const vol = Math.max(...group.map((t) => num(t.volume_in_usd) ?? 0));
    if (outs.length === 1 && ins.length === 1) {
      st.multiHopCollapsed++;
      legs.push(...legsFromSwap(outs[0][0], ins[0][0], outs[0][1], ins[0][1], outs[0][2], ins[0][2], vol, ts, tx, "multihop", st, ins[0][3], outs[0][3]));
    } else if (outs.length === 0 || ins.length === 0) {
      st.circularTxs++; // ör. SOL→X→SOL arbitraj: net pozisyon yok
    } else {
      st.multiHopFallback++;
      for (const [tok, amt, p, pool] of outs) if (!BASES.has(tok)) legs.push({ side: "sell", token: tok, priceUsd: p, amount: amt, volumeUsd: vol, ts, day: ts.slice(0, 10), txHash: tx, source: "multihop", counterToken: ins[0][0], pool });
      for (const [tok, amt, p, pool] of ins) if (!BASES.has(tok)) legs.push({ side: "buy", token: tok, priceUsd: p, amount: amt, volumeUsd: vol, ts, day: ts.slice(0, 10), txHash: tx, source: "multihop", counterToken: outs[0][0], pool });
    }
  }
  for (const l of legs) {
    if (l.side === "buy") st.buyLegs++;
    else st.sellLegs++;
    if (l.priceUsd == null || l.priceUsd <= 0) st.missingPrice++;
  }
  legs.sort((a, b) => a.ts.localeCompare(b.ts));
  return { legs, stats: st };
}
