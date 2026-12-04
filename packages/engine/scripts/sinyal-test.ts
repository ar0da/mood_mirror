// Davranış sinyali testi: hangi sinyaller kullanıcının kendi ortalamasından ayrışıyor?
// Çalıştırma: npx tsx scripts/sinyal-test.ts [adres ...] [--no-discover] [--tz=Europe/Istanbul] [--hourly-max=250]
import { writeFileSync } from "node:fs";
import { BudgetExceeded, CgClient, type Category } from "../src/cg.ts";
import { BASE_INFO, BASES, classify } from "../src/classify.ts";
import { hourStore, priceHoursBefore } from "../src/hourly.ts";
import { enrich, median, type EnrichedLeg } from "../src/metrics.ts";
import { ensurePools } from "../src/pools.ts";
import { addDays, ensurePrices, priceStore } from "../src/prices.ts";
import { loadSentiment } from "../src/sentiment.ts";
import { computeSignals, SIGNALS, type BuySignals, type SignalKey, type WalletSignalMeta } from "../src/signals.ts";
import { bhAdjust, compare, PERMUTATIONS, type Comparison } from "../src/stats.ts";
import { botSignal, fetchWalletTrades, simulateEarlyStop } from "../src/trades.ts";

const args = process.argv.slice(2);
const opt = (name: string, def: string) => args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? def;
const cliWallets = args.filter((a) => !a.startsWith("--"));
const DISCOVER = !args.includes("--no-discover");
const TZ = opt("tz", "Europe/Istanbul");
const HOURLY_MAX = Number(opt("hourly-max", "250"));
const BUDGET = Number(process.env.CG_BUDGET ?? 1500);
const MAX_AUTO = 5;
const MIN_BUYS = 10;
const OLD_BEFORE = "2025-06-01"; // keşifte ilk işlem bundan eski olmalı
const EARLY_STOP_K = 6;
const RESERVE = 80; // yeni cüzdana başlamak için gereken minimum kalan bütçe
const P_SIG = 0.1;

const cg = new CgClient(BUDGET);
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const pts = (x: number | null | undefined) => (x == null ? "—" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(0)}`);
const pv = (p: number | null | undefined) => (p == null ? "—" : p < 0.001 ? "<0.001" : p.toFixed(3));
const hash = (s: string) => [...s].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);
const notes: string[] = [];

// ---------------------------------------------------------------- keşif
interface Candidate { address: string; source: string; tokenTrades?: number; pnl?: any }

async function discover(): Promise<{ list: Candidate[]; log: any }> {
  cg.scope = "discovery";
  const log: any = { tokens: [], pnlChecks: [] };
  const sources: Candidate[][] = [];
  for (const id of ["dogwifcoin", "bonk", "popcat"]) {
    const c = await cg.get(`/coins/${id}`, { localization: false, tickers: false, market_data: false, community_data: false, developer_data: false, sparkline: false }, "discovery");
    const mint: string | undefined = c.body?.platforms?.solana || c.body?.detail_platforms?.solana?.contract_address;
    const sym = String(c.body?.symbol ?? id).toUpperCase();
    if (!c.ok || !mint) {
      log.tokens.push({ id, status: c.status, error: "Solana mint bulunamadı", keys: Object.keys(c.body ?? {}).slice(0, 12) });
      console.log(`   ! ${id}: Solana mint bulunamadı (HTTP ${c.status})`);
      continue;
    }
    const r = await cg.get(`/onchain/networks/solana/tokens/${mint}/top_traders`, { traders: 50 }, "discovery");
    const traders: any[] = r.body?.data?.attributes?.traders ?? [];
    const inRange = traders.filter((t) => {
      const n = (Number(t.total_buy_count) || 0) + (Number(t.total_sell_count) || 0);
      return n >= 20 && n <= 1500;
    });
    log.tokens.push({ id, symbol: sym, mint, status: r.status, traders: traders.length, inRange: inRange.length, error: r.ok ? undefined : r.body });
    console.log(`   ${sym} (${short(mint)}): top_traders HTTP ${r.status}, ${traders.length} trader, ${inRange.length} tanesi 20–1500 işlem`);
    sources.push(inRange.map((t) => ({ address: t.address, source: `${sym} top_traders`, tokenTrades: (Number(t.total_buy_count) || 0) + (Number(t.total_sell_count) || 0) })));
  }
  // kaynaklar arasında sırayla (round-robin), tekrarsız
  const merged: Candidate[] = [];
  const seen = new Set<string>();
  for (let i = 0; sources.some((s) => i < s.length); i++)
    for (const s of sources) if (s[i] && !seen.has(s[i].address)) { seen.add(s[i].address); merged.push(s[i]); }

  // PnL: token çeşitliliği (5–300). Not: PnL alım+satım sayıları her swap'ı iki kez sayar → swap ≈ Σ total_buy_count
  const out: Candidate[] = [];
  for (const c of merged.slice(0, 30)) {
    const r = await cg.get(`/onchain/wallets/${c.address}/pnl`, { networks: "solana", per_page: 300 }, "discovery");
    const a = r.body?.data?.attributes;
    const stats: any[] = a?.token_stats ?? [];
    const swaps = stats.reduce((s, x) => s + (Number(x.total_buy_count) || 0), 0);
    const tokens = a?.total_tokens ?? stats.length;
    let verdict = "ok";
    if (!r.ok) verdict = `HTTP ${r.status}`;
    else if (tokens > 300) verdict = `token ${tokens} > 300`;
    else if (tokens < 5) verdict = `token ${tokens} < 5`;
    c.pnl = { tokens, swaps, verdict };
    log.pnlChecks.push({ address: c.address, source: c.source, tokenTrades: c.tokenTrades, ...c.pnl });
    if (verdict === "ok") out.push(c);
  }
  console.log(`   ${log.pnlChecks.length} aday PnL ile kontrol edildi → ${out.length} uygun`);
  return { list: out, log };
}

// ---------------------------------------------------------------- cüzdan
type Status = "ok" | "bot_excluded" | "too_young" | "too_thin" | "partial_budget" | "error";
interface WalletOut {
  address: string;
  source: string;
  status: Status;
  note?: string;
  trades: number;
  firstTs: string | null;
  lastTs: string | null;
  bot: ReturnType<typeof botSignal>;
  earlyStop: ReturnType<typeof simulateEarlyStop>;
  earlyStopByK?: Record<string, ReturnType<typeof simulateEarlyStop>>;
  classify?: ReturnType<typeof classify>["stats"];
  metric?: "getiri_30g" | "getiri_7g";
  baselineMedian?: number | null;
  nBuysWithMetric?: number;
  signalMeta?: WalletSignalMeta;
  hourly?: { calls: number; requests: number; buys: number; ok: number; statuses: Record<string, number> };
  pools?: Awaited<ReturnType<typeof ensurePools>>;
  comparisons?: Partial<Record<SignalKey, Comparison>>;
  comparisonsDedup?: Partial<Record<SignalKey, Comparison>>;
  dedupMask?: boolean[];
  panel?: string[];
  cost: { seconds: number; network: Partial<Record<Category, number>>; logical: Partial<Record<Category, number>> };
  buys?: BuySignals[];
}

const valueOf = (l: EnrichedLeg, m: WalletOut["metric"]) => (m === "getiri_30g" ? l.r30 : l.r7);

async function processWallet(c: Candidate, auto: boolean, sentiment: Awaited<ReturnType<typeof loadSentiment>>, hourlyBudget: { used: number }): Promise<WalletOut> {
  cg.scope = c.address;
  const t0 = Date.now();
  console.log(`\n▶ ${short(c.address)} (${c.source})`);
  const w: WalletOut = {
    address: c.address, source: c.source, status: "ok", trades: 0, firstTs: null, lastTs: null,
    bot: { txCount: 0, subMinuteGaps: 0, subMinuteShare: 0, isBot: false },
    earlyStop: { windowsTotal: 0, windowsScanned: 0, callsSaved: 0, tradesTotal: 0, tradesMissed: 0 },
    cost: { seconds: 0, network: {}, logical: {} },
  };
  const done = () => {
    w.cost = { seconds: +((Date.now() - t0) / 1000).toFixed(1), network: { ...(cg.usage[c.address] ?? {}) }, logical: { ...(cg.requests[c.address] ?? {}) } };
    return w;
  };
  try {
    // Tam tarama (yeniden eskiye) + "6 boş pencerede dur" kuralının simülasyonu
    const tr = await fetchWalletTrades(cg, c.address, 3000);
    w.trades = tr.trades.length;
    w.firstTs = tr.trades[0]?.block_timestamp ?? null;
    w.lastTs = tr.trades.at(-1)?.block_timestamp ?? null;
    w.earlyStop = simulateEarlyStop(tr.topWindows, EARLY_STOP_K);
    w.earlyStopByK = Object.fromEntries([3, 6, 9, 12].map((k) => [k, simulateEarlyStop(tr.topWindows, k)]));
    w.bot = botSignal(tr.trades);
    console.log(`   ${tr.trades.length} işlem (${w.firstTs?.slice(0, 10) ?? "—"} → ${w.lastTs?.slice(0, 10) ?? "—"}); <60sn ${w.bot.subMinuteGaps} (%${(w.bot.subMinuteShare * 100).toFixed(0)}); erken durma: ${w.earlyStop.windowsScanned}/${w.earlyStop.windowsTotal} pencere, kaçan ${w.earlyStop.tradesMissed} işlem`);
    if (auto && w.bot.isBot) { w.status = "bot_excluded"; w.note = `<60 sn aralık ${w.bot.subMinuteGaps} (%${(w.bot.subMinuteShare * 100).toFixed(0)})`; console.log(`   ✗ bot`); return done(); }
    if (auto && (!w.firstTs || w.firstTs >= OLD_BEFORE)) { w.status = "too_young"; w.note = `ilk işlem ${w.firstTs?.slice(0, 10) ?? "yok"} (≥ ${OLD_BEFORE})`; console.log(`   ✗ ${w.note}`); return done(); }

    const { legs, stats } = classify(tr.trades);
    w.classify = stats;
    if (auto && stats.buyLegs < MIN_BUYS) { w.status = "too_thin"; w.note = `${stats.buyLegs} alım < ${MIN_BUYS}`; console.log(`   ✗ ${w.note}`); return done(); }
    console.log(`   ${stats.buyLegs} alım, ${stats.sellLegs} satış; kind uyuşmazlığı ${stats.kindMismatch}/${stats.kindChecked}`);

    // Günlük OHLCV (getiri + günlük pump)
    const yesterday = addDays(new Date().toISOString().slice(0, 10), -1);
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
    const enriched = enrich(legs, sentiment, priceStore);
    const buys = enriched.filter((l) => l.side === "buy");

    // Pool yaşları (toplu)
    w.pools = await ensurePools(cg, buys.map((b) => b.pool).filter((p): p is string => !!p));

    // Saatlik pump (bütçe sınırlı): token başına yeniden eskiye
    const hourlyPump = new Map<EnrichedLeg, number | null>();
    const hs: Record<string, number> = {};
    const hourlyCallsBefore = cg.usage[c.address]?.ohlcv_hour ?? 0;
    const reqBefore = [...hourStore.values()].reduce((s, h) => s + h.requests, 0);
    for (const b of [...buys].sort((a, b2) => b2.ts.localeCompare(a.ts))) {
      if (!b.priceUsd) { hs.no_price = (hs.no_price ?? 0) + 1; continue; }
      const r = await priceHoursBefore(cg, b.token, Math.floor(Date.parse(b.ts) / 1000), 24, () => hourlyBudget.used < HOURLY_MAX && cg.remaining > 40);
      hs[r.status] = (hs[r.status] ?? 0) + 1;
      hourlyPump.set(b, r.status === "ok" ? b.priceUsd / r.price - 1 : null);
    }
    const hourlyCalls = (cg.usage[c.address]?.ohlcv_hour ?? 0) - hourlyCallsBefore;
    hourlyBudget.used += hourlyCalls;
    w.hourly = {
      calls: hourlyCalls, requests: [...hourStore.values()].reduce((s, h) => s + h.requests, 0) - reqBefore,
      buys: buys.length, ok: hs.ok ?? 0, statuses: hs,
    };

    const sig = computeSignals(enriched, { tz: TZ, hourlyPump });
    w.signalMeta = sig.meta;
    w.buys = sig.buys;
    const n30 = buys.filter((b) => b.r30 != null).length;
    w.metric = n30 >= 10 ? "getiri_30g" : "getiri_7g";
    const vals = sig.buys.map((b) => valueOf(b.leg, w.metric));
    w.nBuysWithMetric = vals.filter((v) => v != null).length;
    w.baselineMedian = median(vals.filter((v): v is number => v != null));
    w.comparisons = {};
    for (const s of SIGNALS) w.comparisons[s.key] = compare(vals, sig.buys.map((b) => b.flags[s.key]), hash(c.address + s.key));
    // Dayanıklılık: aynı token'a aynı gün yapılan art arda alımlar bağımsız değil → token+gün başına yalnızca ilk alım
    const seenTD = new Set<string>();
    w.dedupMask = sig.buys.map((b) => {
      const k = `${b.leg.token}|${b.leg.day}`;
      if (seenTD.has(k)) return false;
      seenTD.add(k);
      return true;
    });
    w.comparisonsDedup = {};
    for (const s of SIGNALS) {
      w.comparisonsDedup[s.key] = compare(
        vals.filter((_, i) => w.dedupMask![i]),
        sig.buys.filter((_, i) => w.dedupMask![i]).map((b) => b.flags[s.key]),
        hash(c.address + s.key + "dedup"),
      );
    }
    w.panel = panelSentences(w);
    console.log(`   ölçüt ${w.metric} (n=${w.nBuysWithMetric}, kendi medyanı ${pts((w.baselineMedian ?? 0) * 100)}%); pool yaşı ${sig.meta.pools.buysWithAge}/${buys.length}; saatlik ${w.hourly.ok}/${buys.length} (${hourlyCalls} çağrı)`);
    for (const p of w.panel) console.log(`   panel: ${p}`);
  } catch (e) {
    if (e instanceof BudgetExceeded) { w.status = "partial_budget"; w.note = (e as Error).message; notes.push(`${short(c.address)}: ${w.note}`); }
    else { w.status = "error"; w.note = cg.scrub(String((e as Error).stack ?? e)); console.log(`   ! ${w.note.split("\n")[0]}`); }
  }
  return done();
}

/**
 * Panel cümlesi: yalnızca hem tüm alımlarda hem token+gün tekilleştirilmiş veride n ≥ 5, aynı yön ve tekil p < 0.1 olan
 * sinyaller; rakamlar tekil veriden (art arda aynı token alımları şişirmesin). En düşük tekil p'li, farklı ailelerden en fazla 2.
 */
function panelSentences(w: WalletOut): string[] {
  const cands = SIGNALS.map((s) => ({ s, c: w.comparisons![s.key]!, d: w.comparisonsDedup![s.key]! }))
    .filter((x) => x.c.sufficient && x.d.sufficient && x.d.p != null && x.d.p < P_SIG
      && Math.sign(x.c.diffPts ?? 0) === Math.sign(x.d.diffPts ?? 0) && x.d.diffPts !== 0)
    .sort((a, b) => a.d.p! - b.d.p! || Math.abs(b.d.diffPts!) - Math.abs(a.d.diffPts!));
  const out: string[] = [];
  const fams = new Set<string>();
  for (const { s, d } of cands) {
    const fam = s.family.split(" ")[0];
    if (out.length >= 2 || fams.has(fam)) continue;
    fams.add(fam);
    const word = d.diffPts! < 0 ? "kötü" : "iyi";
    const horizon = w.metric === "getiri_7g" ? " (7 günlük getiri)" : "";
    out.push(`${s.panel}, diğer alımlarından ${Math.abs(d.diffPts!).toFixed(0)} puan daha ${word} sonuç verdi${horizon} (n=${d.nYes}). [tekil p=${pv(d.p)}]`);
  }
  return out;
}

// ---------------------------------------------------------------- main
async function main() {
  const t0 = Date.now();
  console.log(`=== Sinyal testi === (tz ${TZ}, bütçe ${BUDGET}, saatlik üst sınır ${HOURLY_MAX}, permütasyon ${PERMUTATIONS})`);
  console.log(`Baz listesi: ${BASES.size} mint (${Object.values(BASE_INFO).map((b) => b.symbol).join(", ")})`);
  cg.scope = "shared";
  const sentiment = await loadSentiment(cg);

  const queue: { c: Candidate; auto: boolean }[] = cliWallets.map((a) => ({ c: { address: a, source: "komut satırı" }, auto: false }));
  let discovery: any = null;
  if (DISCOVER) {
    console.log("\nKeşif:");
    const d = await discover();
    discovery = d.log;
    for (const c of d.list) queue.push({ c, auto: true });
  }

  const wallets: WalletOut[] = [];
  const hourlyBudget = { used: 0 };
  let autoOk = 0;
  for (const { c, auto } of queue) {
    if (auto && autoOk >= MAX_AUTO) break;
    if (cg.remaining < RESERVE) { notes.push(`Kalan bütçe ${cg.remaining} < ${RESERVE}: ${short(c.address)} ve sonrası işlenmedi.`); console.log(`! ${notes.at(-1)}`); break; }
    const w = await processWallet(c, auto, sentiment, hourlyBudget);
    wallets.push(w);
    if (auto && w.status === "ok") autoOk++;
  }

  const ok = wallets.filter((w) => w.status === "ok" && w.comparisons);

  // Havuz: her alımın değeri kendi cüzdan medyanından çıkarılır; etiketler cüzdan içinde karıştırılır
  const pooled: Partial<Record<SignalKey, Comparison>> = {};
  const pooledDedup: Partial<Record<SignalKey, Comparison>> = {};
  for (const dedup of [false, true]) for (const s of SIGNALS) {
    const v: (number | null)[] = [], f: (boolean | null)[] = [], st: string[] = [];
    for (const w of ok) w.buys!.forEach((b, i) => {
      if (dedup && !w.dedupMask![i]) return;
      const x = valueOf(b.leg, w.metric);
      v.push(x == null || w.baselineMedian == null ? null : x - w.baselineMedian);
      f.push(b.flags[s.key]);
      st.push(w.address);
    });
    (dedup ? pooledDedup : pooled)[s.key] = compare(v, f, hash((dedup ? "pooledD" : "pooled") + s.key), st);
  }

  // Sıralama: kaç cüzdanda havuz yönüyle aynı yönde VE p<0.1
  const ranking = SIGNALS.map((s) => {
    const pc = pooled[s.key]!;
    const per = ok.map((w) => ({ w: w.address, c: w.comparisons![s.key]! }));
    const suff = per.filter((x) => x.c.sufficient);
    const dir = Math.sign(pc.diffPts ?? suff.reduce((a, x) => a + (x.c.diffPts ?? 0), 0));
    const sameDir = suff.filter((x) => Math.sign(x.c.diffPts ?? 0) === dir);
    const sig = sameDir.filter((x) => (x.c.p ?? 1) < P_SIG);
    const pd = pooledDedup[s.key]!;
    const dirD = Math.sign(pd.diffPts ?? 0);
    const sigDedup = ok.filter((w) => {
      const c = w.comparisonsDedup![s.key]!;
      return c.sufficient && Math.sign(c.diffPts ?? 0) === dirD && (c.p ?? 1) < P_SIG;
    }).length;
    const suffDedup = ok.filter((w) => w.comparisonsDedup![s.key]!.sufficient).length;
    return { key: s.key, family: s.family, variant: s.variant, walletsSufficient: suff.length, walletsSameDir: sameDir.length, walletsSigSameDir: sig.length, pooled: pc, pooledDedup: pd, walletsSigSameDirDedup: sigDedup, walletsSufficientDedup: suffDedup, per };
  }).sort((a, b) => b.walletsSigSameDir - a.walletsSigSameDir || b.walletsSameDir - a.walletsSameDir || (a.pooled.p ?? 1) - (b.pooled.p ?? 1));
  // Çoklu test: 17 sinyal varyantı → havuz p'leri için Benjamini–Hochberg q
  const qAll = bhAdjust(ranking.map((r) => (r.pooled.sufficient ? r.pooled.p : null)));
  const qDedup = bhAdjust(ranking.map((r) => (r.pooledDedup.sufficient ? r.pooledDedup.p : null)));
  ranking.forEach((r, i) => Object.assign(r, { qPooled: qAll[i], qPooledDedup: qDedup[i] }));

  // Saatlik vs günlük pump uyumu
  const agree: Record<string, { both: number; same: number; dailyYes: number; hourlyYes: number }> = {};
  for (const th of ["20", "50", "100"] as const) {
    const a = { both: 0, same: 0, dailyYes: 0, hourlyYes: 0 };
    for (const w of ok) for (const b of w.buys!) {
      const d = b.flags[`pump_g_${th}` as SignalKey], h = b.flags[`pump_s_${th}` as SignalKey];
      if (d == null || h == null) continue;
      a.both++;
      if (d === h) a.same++;
      if (d) a.dailyYes++;
      if (h) a.hourlyYes++;
    }
    agree[th] = a;
  }

  const summary = {
    testedAt: new Date().toISOString(), tz: TZ, budget: BUDGET, networkCalls: cg.calls, cacheHits: cg.cacheHits,
    seconds: +((Date.now() - t0) / 1000).toFixed(1), usage: cg.usage, requests: cg.requests, notes,
    bases: { count: BASES.size, info: BASE_INFO },
    discovery,
    hourly: { maxCalls: HOURLY_MAX, used: hourlyBudget.used, agreement: agree },
    ranking: ranking.map(({ per, ...r }) => ({ ...r, perWallet: Object.fromEntries(per.map((x) => [x.w, x.c])) })),
    wallets: wallets.map(({ buys, dedupMask, ...w }) => ({
      ...w,
      sampleBuys: (buys ?? []).slice(0, 5).map((b) => ({ ts: b.leg.ts, token: b.leg.token, pool: b.leg.pool, price: b.leg.priceUsd, r7: b.leg.r7, r30: b.leg.r30, pumpDaily: b.leg.pump24, pumpHourly: b.pumpHourly, poolAgeHours: b.poolAgeHours, localHour: b.localHour, fg: b.leg.fg, flags: b.flags })),
      // tüm alımlar (kompakt) — uç değer / veri kalitesi incelemesi için
      allBuys: (buys ?? []).map((b) => [b.leg.ts, b.leg.token, b.leg.priceUsd, b.leg.r7, b.leg.r30, b.leg.pump24, b.pumpHourly, b.poolAgeHours, b.leg.r30StaleDays, b.leg.volumeUsd]),
    })),
    errors: cg.errors.map((e) => ({ status: e.status, label: e.label, body: e.body })),
  };
  writeFileSync("sinyal-test-result.json", JSON.stringify(summary, null, 2) + "\n");
  writeFileSync("SINYAL-TESTI.data.md", render(summary, ranking, ok, wallets, agree));

  console.log(`\n=== ÖZET ===`);
  console.log(`Cüzdan: ${ok.length} analiz edildi; ${wallets.filter((w) => w.status !== "ok").map((w) => `${short(w.address)}:${w.status}`).join(", ") || "elenen yok"}`);
  console.log(`Sinyal sıralaması (p<${P_SIG} & aynı yön cüzdan sayısı / yeterli cüzdan; havuz farkı puan, p):`);
  for (const r of ranking) console.log(`  ${(r.family + " " + r.variant).padEnd(40)} ${r.walletsSigSameDir}/${r.walletsSufficient}  havuz ${pts(r.pooled.diffPts).padStart(5)}  p=${pv(r.pooled.p)}  n=${r.pooled.nYes}/${r.pooled.nNo}  | tekil ${r.walletsSigSameDirDedup}/${r.walletsSufficientDedup} ${pts(r.pooledDedup.diffPts).padStart(5)} p=${pv(r.pooledDedup.p)} n=${r.pooledDedup.nYes}/${r.pooledDedup.nNo}`);
  console.log(`Ağ çağrısı ${cg.calls}/${BUDGET} (saatlik ${hourlyBudget.used}), önbellek ${cg.cacheHits}, ${summary.seconds}s`);
  if (notes.length) console.log("Notlar:\n  " + notes.join("\n  "));
}

// ---------------------------------------------------------------- rapor veri bölümü
function render(sum: any, ranking: any[], ok: WalletOut[], all: WalletOut[], agree: any): string {
  const L: string[] = ["<!-- otomatik: scripts/sinyal-test.ts -->", ""];
  const cell = (c: Comparison | undefined) =>
    !c ? "—" : !c.sufficient ? `yetersiz (${c.nYes}/${c.nNo})` : `${pts(c.diffPts)} p=${pv(c.p)} (${c.nYes}/${c.nNo})`;
  L.push(`## Sinyal sıralaması`);
  L.push(`Sıralama: p<${P_SIG} ve havuzla aynı yönde olan cüzdan sayısı → aynı yönde olan cüzdan sayısı → havuz p. Hücre: medyan farkı (puan), p, (n evet/n hayır).`, "");
  L.push(`| # | Sinyal | p<0.1 & aynı yön | Aynı yön / yeterli | Havuz fark | Havuz zarar oranı farkı | Havuz p (BH q) | Havuz n (evet/hayır) | Tekil*: p<0.1 & aynı yön / yeterli | Tekil havuz fark, p (BH q) | ${ok.map((w) => `\`${short(w.address)}\``).join(" | ")} |`);
  L.push(`|---|---|---|---|---|---|---|---|---|---|${ok.map(() => "---").join("|")}|`);
  ranking.forEach((r, i) => {
    L.push(`| ${i + 1} | ${r.family} ${r.variant} | ${r.walletsSigSameDir} | ${r.walletsSameDir}/${r.walletsSufficient} | ${r.pooled.sufficient ? pts(r.pooled.diffPts) : "yetersiz"} | ${pts(r.pooled.lossDiffPts)} | ${pv(r.pooled.p)} (${pv(r.qPooled)}) | ${r.pooled.nYes}/${r.pooled.nNo} | ${r.walletsSigSameDirDedup}/${r.walletsSufficientDedup} | ${r.pooledDedup.sufficient ? `${pts(r.pooledDedup.diffPts)}, ${pv(r.pooledDedup.p)} (${pv(r.qPooledDedup)})` : "yetersiz"} | ${r.per.map((x: any) => cell(x.c)).join(" | ")} |`);
  });
  L.push("", `\\* Tekil: token+gün başına yalnızca ilk alım (art arda aynı token alımları bağımsız sayılmasın diye).`);
  L.push("", `## Pump: günlük vs saatlik uyum`, `| Eşik | İkisi de hesaplı | Aynı karar | Günlük "evet" | Saatlik "evet" |`, `|---|---|---|---|---|`);
  for (const [th, a] of Object.entries<any>(agree)) L.push(`| >+%${th} | ${a.both} | ${a.both ? ((a.same / a.both) * 100).toFixed(0) + "%" : "—"} | ${a.dailyYes} | ${a.hourlyYes} |`);
  L.push("", `## Cüzdanlar`, `| Cüzdan | Kaynak | Durum | İşlem | Dönem | Alım | Ölçüt (n) | Kendi medyanı | Sessiz dilim (UTC) | Zararlı satış / satış | Pool yaşı bilinen alım | Saatlik ok/alım (çağrı) |`, `|---|---|---|---|---|---|---|---|---|---|---|---|`);
  for (const w of all) {
    L.push(`| \`${short(w.address)}\` | ${w.source} | ${w.status}${w.note ? ` — ${w.note}` : ""} | ${w.trades} | ${w.firstTs?.slice(0, 10) ?? "—"} → ${w.lastTs?.slice(0, 10) ?? "—"} | ${w.classify?.buyLegs ?? "—"} | ${w.metric ? `${w.metric} (${w.nBuysWithMetric})` : "—"} | ${w.baselineMedian == null ? "—" : pts(w.baselineMedian * 100) + "%"} | ${w.signalMeta ? `${w.signalMeta.quietWindowUtc[0]}–${w.signalMeta.quietWindowUtc[1]}` : "—"} | ${w.signalMeta ? `${w.signalMeta.revenge.lossSells}/${w.signalMeta.revenge.sellsTotal} (maliyetsiz ${w.signalMeta.revenge.sellsWithoutCostBasis})` : "—"} | ${w.signalMeta ? `${w.signalMeta.pools.buysWithAge}/${w.classify?.buyLegs}` : "—"} | ${w.hourly ? `${w.hourly.ok}/${w.hourly.buys} (${w.hourly.calls})` : "—"} |`);
  }
  L.push("", `## Panel cümleleri (n ≥ 5, en düşük p'li 1–2 sinyal, farklı aileler)`);
  for (const w of ok) {
    L.push(`- \`${short(w.address)}\`:`);
    for (const p of w.panel ?? []) L.push(`  - ${p}`);
    if (!w.panel?.length) L.push(`  - (n ≥ 5 olan karşılaştırma yok)`);
  }
  L.push("", `## Maliyet`, `| Cüzdan | Durum | Süre | trades | ohlcv (gün) | ohlcv (saat) | pools | Mantıksal istek (trades/ohlcv/saat/pools) | Erken durma: taranan/toplam pencere | Tasarruf (çağrı) | Kaçan işlem |`, `|---|---|---|---|---|---|---|---|---|---|---|`);
  for (const w of all) {
    const n = w.cost.network, q = w.cost.logical, e = w.earlyStop;
    L.push(`| \`${short(w.address)}\` | ${w.status} | ${w.cost.seconds}s | ${n.trades ?? 0} | ${n.ohlcv ?? 0} | ${n.ohlcv_hour ?? 0} | ${n.pools ?? 0} | ${q.trades ?? 0}/${q.ohlcv ?? 0}/${q.ohlcv_hour ?? 0}/${q.pools ?? 0} | ${e.windowsScanned}/${e.windowsTotal} | ${e.callsSaved} | ${e.tradesMissed}/${e.tradesTotal} |`);
  }
  L.push("", `Toplam ${sum.networkCalls} ağ çağrısı / ${sum.budget}; önbellek ${sum.cacheHits}; keşif ${sum.usage.discovery?.discovery ?? 0}; saatlik ${sum.hourly.used}/${sum.hourly.maxCalls}.`);
  const km = ok.reduce((s, w) => ({ c: s.c + (w.classify?.kindChecked ?? 0), m: s.m + (w.classify?.kindMismatch ?? 0) }), { c: 0, m: 0 });
  L.push(`kind uyuşmazlığı (yeni baz listesiyle): ${km.m}/${km.c}. Örnekler: ${JSON.stringify(ok.flatMap((w) => w.classify?.kindMismatchExamples ?? []).slice(0, 5))}`);
  return L.join("\n") + "\n";
}

main().catch((e) => {
  console.error("HATA:", cg.scrub(String((e as Error).stack ?? e)));
  process.exit(1);
});
