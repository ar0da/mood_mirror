// Expanded validation sample (step 3 of the 2026-12-05 research request).
// Discovery: 8–10 Solana memecoins launched in 2025 or later that still have liquidity → their top_traders.
// Rules: passes the bot rule, first trade ≥ 6 months ago, 50–500 de-duplicated (token+day) buys. Target 15–20 wallets.
// Writes genis-result.json (gitignored) for scripts/sinyal-test-2.ts. Usage (from packages/engine):
//   CG_CACHE_DIR=../../.cache npx tsx scripts/genis-kesif.ts
import { readFileSync, writeFileSync } from "node:fs";
import { BudgetExceeded, CgClient } from "../src/cg.ts";
import { BASES, classify } from "../src/classify.ts";
import { hourStore, priceHoursBefore, volumeRatioBefore } from "../src/hourly.ts";
import { enrich, type EnrichedLeg } from "../src/metrics.ts";
import { dedupFirstPerTokenDay, personalStats } from "../src/personal.ts";
import { ensurePools } from "../src/pools.ts";
import { addDays, ensurePrices, priceStore } from "../src/prices.ts";
import { resetStores } from "../src/pipeline.ts";
import { loadSentiment } from "../src/sentiment.ts";
import { computeSignals, SIGNALS, type SignalKey } from "../src/signals.ts";
import { botSignal, fetchWalletTrades, windows, type Trade } from "../src/trades.ts";

// Night run 2026-12-05 (owner-approved 4000 calls): `npm run night -w @mood-mirror/engine` (see package.json).
const TOTAL_BUDGET = Number(process.env.CG_BUDGET ?? 4000);
const RESERVE_STEP4 = Number(process.env.CG_RESERVE_STEP4 ?? 250); // holders_chart calls in scripts/sinyal-test-2.ts
const STEP3_BUDGET = TOTAL_BUDGET - RESERVE_STEP4;
// Night run 2026-12-06 (owner-approved: up to 20,000 calls or 08:00 TR, as many wallets as it finds):
// TARGET=100000 STOP_AT=<ISO time> CG_BUDGET=20000 TOKENS_WANTED=30. STOP_AT ends the wallet loop cleanly so the
// results file and the later steps still run; genis-result.json is also rewritten after every analyzed wallet.
const TARGET = Number(process.env.TARGET ?? 20);
const MIN_TARGET = 15;
const STOP_AT = process.env.STOP_AT ? Date.parse(process.env.STOP_AT) : Infinity;
// Candidate source (2026-12-06 source test): "top_traders" (default), "token_trades" (recent traders of the same
// memecoins: ordinary buyers, not only the top) or "sol_usdc_trades" (recent traders in real SOL/USDC pools).
// The two trade sources skip the previous sample and every wallet already in EXCLUDE_FILE, then take MAX_CANDIDATES
// at random (seeded). RESULT_FILE keeps each source's results apart from genis-result.json.
const SOURCE = process.env.CANDIDATE_SOURCE ?? "top_traders";
const RESULT_FILE = process.env.RESULT_FILE ?? "genis-result.json";
const EXCLUDE_FILE = process.env.EXCLUDE_FILE ?? "genis-result.json";
const MAX_CANDIDATES = Number(process.env.MAX_CANDIDATES ?? Infinity);
const SOL_MINT = "So11111111111111111111111111111111111111112";
const TOKENS_WANTED = Number(process.env.TOKENS_WANTED ?? 15); // 10 gave 233 candidates; more for the larger target
const PROBE_WINDOWS = 2; // newest two 30-day windows
const PROBE_MIN_DAYS = 14; // ≥ 300 trades within 14 days → far above the 3000-trade cap
const fmtMin = (ms: number) => new Date(ms).toISOString().slice(0, 16); // same format as trades.ts → same cache keys
const LAUNCH_AFTER = "2025-01-01";
// "Still has liquidity" proxy: ≥ $500k 24h volume on CoinGecko. Memecoin = CoinGecko category "solana-meme-coins".
// Launch date = first point of /coins/{id}/market_chart?days=max. The on-chain pool list was tried first and dropped:
// sorted by volume it is full of hours-old spam pools, and pool_created_at is unreliable (old SOL/USDC pools show 2026-05-01).
const MIN_VOLUME_USD = 500_000;
const MEME_CATEGORY = "solana-meme-coins";
const NOW = new Date();
const FIRST_TRADE_BEFORE = addDays(NOW.toISOString().slice(0, 10), -183); // ≥ 6 months ago
const DEDUP_MIN = 50, DEDUP_MAX = 500;
const MAX_BOUGHT_TOKENS = 250; // cost guard: one daily-OHLCV call per bought token
// Per-wallet network calls (trades + analysis). 230 cut 7Pyp's hourly prices (pump flags 0/0); 600 completes it.
const WALLET_CALL_CAP = Number(process.env.WALLET_CALL_CAP ?? 600);
const PREVIOUS = [ // human wallets from docs/research/SINYAL-TESTI.md, re-checked against the new rules
  "HKqeFUrjncNpoc9PmiMe8hXGewCd75T5NhKuLTdKsZPS", "Ait7nuyWJSxHF7c1WX2CQ7AHFa2nPFYYg84xL5nPhYtn",
  "1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w", "FBEmfWhmVD5m7JnS6hP4YMNbwNuYu1EEyzRfMg8hbvz9",
  "DcgVuxrYHCZQUtLgYSddqL12FKYa2qnWcGGyb1H79thc",
];

const cg = new CgClient(STEP3_BUDGET);
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const log: string[] = [];
const say = (s: string) => { console.log(s); log.push(s); };

interface Candidate { address: string; source: string }
interface Row {
  token: string; ts: string; day: string; r30: number | null; volumeUsd: number | null; fg: number | null;
  pumpHourly: number | null; volRatio: number | null; poolAgeHours: number | null; flags: Record<SignalKey, boolean | null>;
}
interface WalletOut {
  address: string; source: string; status: string; note?: string; trades?: number; firstTs?: string | null;
  dedupBuys?: number; boughtTokens?: number; calls: number; rows?: Row[];
  stats?: ReturnType<typeof personalStats>;
}

// ------------------------------------------------------------------ tokens
async function pickTokens() {
  const picked: { mint: string; symbol: string; id: string; launched: string; volume24h: number }[] = [];
  // Page 1 (top 100 by market cap) gave only 15 qualifying tokens; MARKET_PAGES widens the search (2026-12-06 night run).
  const markets: any[] = [];
  for (let page = 1; page <= Number(process.env.MARKET_PAGES ?? 1); page++) {
    const m = await cg.get("/coins/markets", { vs_currency: "usd", category: MEME_CATEGORY, order: "market_cap_desc", per_page: 100, page }, "discovery");
    if (!Array.isArray(m.body) || m.body.length === 0) break;
    markets.push(...m.body);
  }
  const list = await cg.get("/coins/list", { include_platform: "true" }, "discovery");
  const mintOf = new Map<string, string>((list.body ?? []).map((c: any) => [c.id, c.platforms?.solana ?? ""]));
  for (const c of markets) {
    if (picked.length >= TOKENS_WANTED) break;
    const mint = mintOf.get(c.id);
    if (!mint || BASES.has(mint) || !(c.total_volume >= MIN_VOLUME_USD)) continue;
    const ch = await cg.get(`/coins/${c.id}/market_chart`, { vs_currency: "usd", days: "max", interval: "daily" }, "discovery");
    const first = ch.body?.prices?.[0]?.[0];
    if (!first) continue;
    const launched = new Date(first).toISOString().slice(0, 10);
    if (launched < LAUNCH_AFTER) continue;
    picked.push({ mint, symbol: String(c.symbol).toUpperCase(), id: c.id, launched, volume24h: c.total_volume });
  }
  return picked;
}

async function topTraders(mint: string): Promise<string[]> {
  const r = await cg.get(`/onchain/networks/solana/tokens/${mint}/top_traders`, { traders: 50 }, "discovery");
  const t: any[] = r.body?.data?.attributes?.traders ?? [];
  return t
    .filter((x) => {
      const n = (Number(x.total_buy_count) || 0) + (Number(x.total_sell_count) || 0);
      return n >= 3 && n <= 500 && (Number(x.total_buy_count) || 0) >= 1; // excludes market makers / pure sellers
    })
    .map((x) => x.address);
}

/** Cheap pre-filter (1 call): enough tokens and buys to possibly reach 50 de-duplicated buys, not a mega-wallet. */
async function pnlOk(address: string): Promise<string | null> {
  const r = await cg.get(`/onchain/wallets/${address}/pnl`, { networks: "solana", per_page: 300 }, "pnl");
  if (!r.ok) return `pnl HTTP ${r.status}`;
  const a = r.body?.data?.attributes;
  const stats: any[] = a?.token_stats ?? [];
  const tokens = a?.total_tokens ?? stats.length;
  const buys = stats.reduce((s, x) => s + (Number(x.total_buy_count) || 0), 0);
  if (tokens < 20) return `pnl tokens ${tokens} < 20`;
  if (tokens > 600) return `pnl tokens ${tokens} > 600`;
  if (buys < 60) return `pnl buys ${buys} < 60`;
  const trades = stats.reduce((s, x) => s + (Number(x.total_buy_count) || 0) + (Number(x.total_sell_count) || 0), 0);
  if (trades > 3000) return `pnl trades ${trades} > 3000`;
  return null;
}

/**
 * First wallet check (1 call), before pnl: the latest 300 trades. Rejects on trade count (300 trades within 14 days is
 * a pace far above the 3000-trade cap), on token count (a full page touching < 3 tokens = market maker / single-token
 * trader), and on the bot rule. The full rules still run on all trades later.
 */
async function probe(address: string): Promise<string | null> {
  // Without from/to the endpoint returns only a short recent window (17 of 21 probes came back empty on 2026-12-05).
  // So the probe asks for the first page of the two newest 30-day windows, with exactly the parameters
  // fetchWalletTrades uses: if the wallet passes, the full fetch reuses these two responses from the cache.
  const sample: Trade[] = [];
  for (const [from, to] of windows().slice(0, PROBE_WINDOWS)) {
    const r = await cg.get(`/onchain/networks/solana/wallets/${address}/trades`, { from: fmtMin(from), to: fmtMin(to), per_page: 300, cursor: undefined }, "trades", { max408: 2 });
    if (!r.ok) return `probe HTTP ${r.status}`;
    for (const d of r.body?.data ?? []) sample.push({ id: d.id, ...d.attributes });
  }
  if (sample.length >= 300) {
    const ts = sample.map((t) => Date.parse(t.block_timestamp)).sort((a, b) => a - b);
    const days = (ts[ts.length - 1] - ts[0]) / 86_400_000;
    if (days < PROBE_MIN_DAYS) return `probe trades: 300 in ${days.toFixed(1)} days`;
    const tokens = new Set(sample.flatMap((t: any) => [t.from_token_address, t.to_token_address]).filter((m) => m && !BASES.has(m)));
    if (tokens.size < 3) return `probe tokens: ${tokens.size} in 300 trades`;
  }
  const b = botSignal(sample);
  return b.isBot ? `bot on latest ${sample.length} trades (<60 s gaps ${b.subMinuteGaps}, ${(b.subMinuteShare * 100).toFixed(0)}%)` : null;
}

// ------------------------------------------------------------------ wallet
async function analyze(c: Candidate, sentiment: Awaited<ReturnType<typeof loadSentiment>>): Promise<WalletOut> {
  const start = cg.calls;
  cg.scope = c.address;
  const w: WalletOut = { address: c.address, source: c.source, status: "ok", calls: 0 };
  const done = (status: string, note?: string) => Object.assign(w, { status, note, calls: cg.calls - start });
  try {
    const tr = await fetchWalletTrades(cg, c.address, 3000);
    w.trades = tr.trades.length;
    w.firstTs = tr.trades[0]?.block_timestamp ?? null;
    if (tr.capped) return done("too_active", "≥ 3000 trades");
    const bot = botSignal(tr.trades);
    if (bot.isBot) return done("bot", `<60 s gaps ${bot.subMinuteGaps} (${(bot.subMinuteShare * 100).toFixed(0)}%)`);
    if (!w.firstTs || w.firstTs.slice(0, 10) > FIRST_TRADE_BEFORE) return done("too_young", `first trade ${w.firstTs?.slice(0, 10) ?? "none"}`);
    const { legs } = classify(tr.trades);
    const buyLegs = legs.filter((l) => l.side === "buy");
    w.dedupBuys = new Set(buyLegs.map((l) => `${l.token}|${l.day}`)).size;
    w.boughtTokens = new Set(buyLegs.map((l) => l.token)).size;
    if (w.dedupBuys < DEDUP_MIN || w.dedupBuys > DEDUP_MAX) return done("dedup_out_of_range", `${w.dedupBuys} de-duplicated buys`);
    if (w.boughtTokens > MAX_BOUGHT_TOKENS) return done("too_costly", `${w.boughtTokens} bought tokens > ${MAX_BOUGHT_TOKENS}`);

    const yesterday = addDays(NOW.toISOString().slice(0, 10), -1);
    const ranges = new Map<string, { s: string; e: string }>();
    for (const l of buyLegs) {
      const r = ranges.get(l.token) ?? { s: l.day, e: l.day };
      if (l.day < r.s) r.s = l.day;
      if (l.day > r.e) r.e = l.day;
      ranges.set(l.token, r);
    }
    for (const [mint, r] of ranges) {
      const end = addDays(r.e, 31) < yesterday ? addDays(r.e, 31) : yesterday;
      await ensurePrices(cg, mint, addDays(r.s, -1), end);
    }
    const enriched = enrich(legs, sentiment, priceStore, NOW);
    const buys = enriched.filter((l) => l.side === "buy");
    await ensurePools(cg, buys.map((b) => b.pool).filter((p): p is string => !!p));

    // Hourly price 24 h before (and the volume ratio) only for de-duplicated buys: the statistics use only those.
    const firstKeys = new Set<EnrichedLeg>();
    const seen = new Map<string, EnrichedLeg>();
    for (const b of buys) {
      const k = `${b.token}|${b.day}`;
      const cur = seen.get(k);
      if (!cur || b.ts < cur.ts) seen.set(k, b);
    }
    for (const b of seen.values()) firstKeys.add(b);
    const hourlyPump = new Map<EnrichedLeg, number | null>();
    const volRatio = new Map<EnrichedLeg, number | null>();
    let partial = false;
    for (const b of [...firstKeys].sort((a, b2) => b2.ts.localeCompare(a.ts))) {
      if (!b.priceUsd) continue;
      const tSec = Math.floor(Date.parse(b.ts) / 1000);
      const r = await priceHoursBefore(cg, b.token, tSec, 24, () => cg.calls - start < WALLET_CALL_CAP);
      if (r.status === "skipped_budget") partial = true;
      hourlyPump.set(b, r.status === "ok" ? b.priceUsd / r.price - 1 : null);
      volRatio.set(b, volumeRatioBefore(b.token, tSec));
    }
    const sig = computeSignals(enriched, { tz: "Europe/Istanbul", hourlyPump });
    const dedup = dedupFirstPerTokenDay(sig.buys);
    w.rows = dedup.map((b) => ({
      token: b.leg.token, ts: b.leg.ts, day: b.leg.day, r30: b.leg.r30, volumeUsd: b.leg.volumeUsd, fg: b.leg.fg,
      pumpHourly: b.pumpHourly, volRatio: volRatio.get(b.leg) ?? null, poolAgeHours: b.poolAgeHours, flags: b.flags,
    }));
    w.stats = personalStats(sig.buys, [...c.address].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7));
    return done(partial ? "ok_partial_hourly" : "ok");
  } catch (e) {
    if (e instanceof BudgetExceeded) throw e;
    return done("error", String((e as Error).message).slice(0, 160));
  } finally {
    resetStores();
  }
}

/**
 * Recent traders from the last ~300 trades of each source. A wallet seen 10+ times in one snapshot is skipped
 * (bot/MEV sign). The real SOL/USDC pools are picked by name: the top "SOL pools" by reserve are mostly spam
 * (e.g. MONERO / SOL with a $1.8B reserve and 8 buyers a day).
 */
async function tradeCandidates(source: string): Promise<Candidate[]> {
  const snapshots: { label: string; path: string }[] = [];
  if (source === "token_trades") {
    for (const t of tokens) snapshots.push({ label: `${t.symbol} trades`, path: `/onchain/networks/solana/tokens/${t.mint}/trades` });
  } else if (source === "sol_usdc_trades") {
    const r = await cg.get(`/onchain/networks/solana/tokens/${SOL_MINT}/pools`, {}, "discovery");
    for (const p of (r.body?.data ?? []) as any[]) {
      if (p.attributes?.name === "SOL / USDC") {
        snapshots.push({ label: `SOL/USDC ${p.relationships?.dex?.data?.id ?? "?"}`, path: `/onchain/networks/solana/pools/${p.attributes.address}/trades` });
      }
    }
  } else throw new Error(`unknown CANDIDATE_SOURCE ${source}`);

  const excluded = new Set<string>(PREVIOUS);
  try {
    const prev = JSON.parse(readFileSync(EXCLUDE_FILE, "utf8"));
    for (const w of prev.wallets ?? []) excluded.add(w.address);
    for (const p of prev.prefilter ?? []) excluded.add(p.address);
  } catch { /* no earlier run */ }

  const seen = new Map<string, string>();
  for (const s of snapshots) {
    const r = await cg.get(s.path, {}, "discovery");
    const counts = new Map<string, number>();
    for (const d of (r.body?.data ?? []) as any[]) {
      const a = d.attributes?.tx_from_address;
      if (a) counts.set(a, (counts.get(a) ?? 0) + 1);
    }
    for (const [a, n] of counts) if (n < 10 && !excluded.has(a) && !seen.has(a)) seen.set(a, s.label);
    say(`  ${s.label}: ${counts.size} wallets in the snapshot`);
  }
  const hash = (a: string) => [...a].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 11);
  return [...seen].sort((x, y) => hash(x[0]) - hash(y[0])).slice(0, MAX_CANDIDATES)
    .map(([address, label]) => ({ address, source: label }));
}

// ------------------------------------------------------------------ main
const t0 = Date.now();
const tokens = await pickTokens();
say(`Tokens (${tokens.length}): ${tokens.map((t) => `${t.symbol} ${short(t.mint)} (launched ${t.launched}, 24h vol $${(t.volume24h / 1e6).toFixed(1)}M)`).join("; ")}`);
let candidates: Candidate[] = [];
if (SOURCE === "top_traders") {
  const perToken: string[][] = [];
  for (const t of tokens) perToken.push(await topTraders(t.mint));
  candidates = PREVIOUS.map((a) => ({ address: a, source: "previous sample" }));
  for (let i = 0; i < 50; i++) for (let j = 0; j < perToken.length; j++) {
    const a = perToken[j][i];
    if (a && !candidates.some((c) => c.address === a)) candidates.push({ address: a, source: `${tokens[j].symbol} top_traders` });
  }
  say(`Candidates: ${candidates.length} (${PREVIOUS.length} previous + top_traders); discovery calls so far ${cg.calls}`);
} else {
  candidates = await tradeCandidates(SOURCE);
  say(`Candidates (${SOURCE}): ${candidates.length} after exclusions and sampling; discovery calls so far ${cg.calls}`);
}

const sentiment = await loadSentiment(cg);
const out: WalletOut[] = [];
const prefilter: { address: string; reason: string }[] = [];
const writeResult = () => writeFileSync(RESULT_FILE, JSON.stringify({
  ranAt: NOW.toISOString(), rules: { FIRST_TRADE_BEFORE, DEDUP_MIN, DEDUP_MAX, MAX_BOUGHT_TOKENS, WALLET_CALL_CAP, LAUNCH_AFTER, MIN_VOLUME_USD, MEME_CATEGORY },
  tokens, candidates: candidates.length, prefilter, wallets: out, networkCalls: cg.calls, cacheHits: cg.cacheHits, usage: cg.usage, log,
  signals: SIGNALS.map((s) => s.key), hourlySeries: hourStore.size,
}, null, 1) + "\n");
let analyzed = 0;
try {
  for (const c of candidates) {
    if (analyzed >= TARGET) break;
    if (Date.now() >= STOP_AT) { say(`Stopping: STOP_AT ${new Date(STOP_AT).toISOString()} reached`); break; }
    if (cg.calls > STEP3_BUDGET - 120) { say(`Stopping: step-3 budget nearly used (${cg.calls}/${STEP3_BUDGET})`); break; }
    if (c.source !== "previous sample") {
      // Cheapest first: probe (2 calls, reused by the full fetch) on trade count, token count and the bot rule; pnl only for survivors.
      const why = (await probe(c.address)) ?? (await pnlOk(c.address));
      if (why) { prefilter.push({ address: c.address, reason: why }); continue; }
    }
    const w = await analyze(c, sentiment);
    out.push(w);
    if (w.status.startsWith("ok")) { analyzed++; writeResult(); }
    const s = w.stats;
    say(`${short(w.address)} [${w.source}] ${w.status}${w.note ? ` (${w.note})` : ""} calls=${w.calls} total=${cg.calls}` +
      (s ? ` | dedup ${s.nBuysDedup}, r30 ${s.nBuysWithR30}; pump ${s.pump.verdict} ${s.pump.diffPts?.toFixed(0)} (${s.pump.nYes}/${s.pump.nNo}); pool ${s.newPool.verdict} ${s.newPool.diffPts?.toFixed(0)} (${s.newPool.nYes}/${s.newPool.nNo})` : ""));
  }
} catch (e) {
  if (!(e instanceof BudgetExceeded)) throw e;
  say(`Budget exceeded: ${(e as Error).message}`);
}
const ok = out.filter((w) => w.status.startsWith("ok"));
say(`Done in ${((Date.now() - t0) / 1000).toFixed(0)} s: ${prefilter.length + out.length} candidates screened, ${ok.length} analyzed (target ${MIN_TARGET}–${TARGET}), network calls ${cg.calls}, cache hits ${cg.cacheHits}`);
writeResult();
