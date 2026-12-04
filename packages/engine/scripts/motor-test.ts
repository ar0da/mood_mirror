// Mood Mirror profil motoru testi.
// Çalıştırma:  npx tsx scripts/motor-test.ts [adres1 adres2 ...] [--no-discover]
import { writeFileSync } from "node:fs";
import { BudgetExceeded, CgClient, type Category } from "../src/cg.ts";
import { BASES, classify, USDC, USDT, type Leg } from "../src/classify.ts";
import { enrich, walletMetrics, type EnrichedLeg, type WalletMetrics, type BuyStat } from "../src/metrics.ts";
import { addDays, ensurePrices, priceStore, stoppedTrading } from "../src/prices.ts";
import { panelSentence, RULES, traderProfile } from "../src/profile.ts";
import { loadSentiment, ZONE_TR, ZONES, zoneOf, type Sentiment } from "../src/sentiment.ts";
import { botSignal, fetchWalletTrades } from "../src/trades.ts";

const BUDGET = Number(process.env.CG_BUDGET ?? 600); // önbellekten gelmeyen ağ çağrısı sınırı
const AUTO_WALLETS = 4;
const MAX_PNL_CANDIDATES = 20;
const RESERVE_PER_WALLET = 60; // yeni cüzdana başlamak için kalması gereken minimum bütçe
const MIN_BUYS_AUTO = 10; // otomatik keşifte, 14.08.2024 sonrası bundan az alımı olan cüzdan yedekle değiştirilir
const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const STABLE_LIKE = new Set([USDC, USDT]);

const args = process.argv.slice(2);
const cliWallets = args.filter((a) => !a.startsWith("--"));
const discoverOn = !args.includes("--no-discover");

const cg = new CgClient(BUDGET);
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const pct = (x: number | null | undefined, digits = 0) =>
  x == null ? "—" : `${x > 0 ? "+" : x < 0 ? "−" : ""}%${Math.abs(x * 100).toFixed(digits)}`;
const ratio = (a: number, b: number) => (b ? `%${((a / b) * 100).toFixed(0)} (${a}/${b})` : "—");
const stopNotes: string[] = [];

// ---------------------------------------------------------------- keşif
interface Candidate {
  address: string;
  source: string;
  sampleTrades?: number;
  pnl?: { totalTokens: number | null; buyCount: number; sellCount: number; status: number; verdict: string };
}

async function discover(): Promise<{ qualified: Candidate[]; log: any }> {
  cg.scope = "discovery";
  const log: any = { tokens: [], candidatesChecked: [] };
  let pnlChecks = 0;

  // PnL ile "insan benzeri" kontrolü: 20 ≤ alım+satım ≤ 1500 ve ≥ 5 token
  async function qualify(list: Candidate[], want: number): Promise<Candidate[]> {
    const out: Candidate[] = [];
    for (const c of list) {
      if (out.length >= want || pnlChecks >= MAX_PNL_CANDIDATES) break;
      pnlChecks++;
      const r = await cg.get(`/onchain/wallets/${c.address}/pnl`, { networks: "solana", per_page: 300 }, "discovery");
      const a = r.body?.data?.attributes;
      const stats: any[] = a?.token_stats ?? [];
      const buy = stats.reduce((s, x) => s + (Number(x.total_buy_count) || 0), 0);
      const sell = stats.reduce((s, x) => s + (Number(x.total_sell_count) || 0), 0);
      const totalTokens = a?.total_tokens ?? null;
      let verdict = "ok";
      if (!r.ok) verdict = `HTTP ${r.status}`;
      else if (totalTokens != null && totalTokens > 300) verdict = `token sayısı ${totalTokens} > 300 (bot/aşırı aktif)`;
      else if (buy + sell < 20) verdict = `işlem ${buy + sell} < 20`;
      else if (buy + sell > 1500) verdict = `işlem ${buy + sell} > 1500`;
      else if ((totalTokens ?? stats.length) < 5) verdict = `token ${totalTokens} < 5`;
      c.pnl = { totalTokens, buyCount: buy, sellCount: sell, status: r.status, verdict };
      log.candidatesChecked.push({ address: c.address, source: c.source, ...c.pnl });
      if (verdict === "ok") out.push(c);
    }
    return out;
  }

  // Kaynak A — güncel kullanıcılar: trending (likidite 100k–20M $) bir memecoin'in son işlemleri
  const tr = await cg.get("/onchain/networks/solana/trending_pools", { duration: "24h", include: "base_token", page: 1 }, "discovery");
  const pools: any[] = Array.isArray(tr.body?.data) ? tr.body.data : [];
  if (pools[0]) {
    log.trendingKeys = { root: Object.keys(tr.body), attributes: Object.keys(pools[0].attributes ?? {}), relationships: Object.keys(pools[0].relationships ?? {}) };
    console.log(`   trending_pools: ${pools.length} pool; attributes: ${log.trendingKeys.attributes.slice(0, 12).join(", ")}…`);
  } else {
    console.log(`   ! trending_pools beklenmedik yanıt (HTTP ${tr.status}); anahtarlar: ${Object.keys(tr.body ?? {}).join(",")}`);
  }
  const mintOf = (rel: any) => String(rel?.data?.id ?? "").replace(/^solana_/, "");
  const picks = pools
    .map((p) => ({
      name: p.attributes?.name, pool: p.attributes?.address, reserve: Number(p.attributes?.reserve_in_usd),
      base: mintOf(p.relationships?.base_token), fdv: Number(p.attributes?.fdv_usd),
    }))
    .filter((p) => p.reserve > 100_000 && p.reserve < 20_000_000 && p.base && !BASES.has(p.base) && !STABLE_LIKE.has(p.base));
  // memecoin tercih: pump.fun mint'i varsa önce o
  picks.sort((a, b) => Number(b.base.endsWith("pump")) - Number(a.base.endsWith("pump")));
  const recentToken = picks[0]
    ? { mint: picks[0].base, why: `trending: ${picks[0].name}, likidite $${Math.round(picks[0].reserve).toLocaleString("en-US")}` }
    : { mint: WIF, why: "yedek: WIF (uygun trending pool yok)" };
  const r = await cg.get(`/onchain/networks/solana/tokens/${recentToken.mint}/trades`, { per_page: 300 }, "discovery");
  const data: any[] = Array.isArray(r.body?.data) ? r.body.data : [];
  const counts = new Map<string, number>();
  for (const d of data) {
    const a = d.attributes?.tx_from_address;
    if (a) counts.set(a, (counts.get(a) ?? 0) + 1);
  }
  log.tokens.push({ mint: recentToken.mint, why: recentToken.why, status: r.status, trades: data.length, uniqueWallets: counts.size, keys: data[0] ? Object.keys(data[0].attributes) : null });
  console.log(`   A) ${recentToken.why}: ${data.length} trade, ${counts.size} farklı cüzdan`);
  const recent: Candidate[] = [...counts]
    .filter(([, c]) => c < 10) // 300 işlemlik örnekte 10+ kez görünen: bot/MEV belirtisi
    .map(([address, c]) => ({ address, source: "A: trending token son işlemleri", sampleTrades: c }));

  // Kaynak B — daha eski geçmişi olan kullanıcılar: WIF top_traders, WIF'te 20–1500 işlemi olanlar
  const tt = await cg.get(`/onchain/networks/solana/tokens/${WIF}/top_traders`, { traders: 50 }, "discovery");
  const traders: any[] = tt.body?.data?.attributes?.traders ?? [];
  log.topTraders = { status: tt.status, count: traders.length, keys: traders[0] ? Object.keys(traders[0]) : Object.keys(tt.body ?? {}) };
  const older: Candidate[] = traders
    .filter((t) => {
      const n = (Number(t.total_buy_count) || 0) + (Number(t.total_sell_count) || 0);
      return n >= 20 && n <= 1500;
    })
    .map((t) => ({ address: t.address, source: "B: WIF top_traders (20–1500 WIF işlemi)" }));
  console.log(`   B) WIF top_traders: ${traders.length} trader, ${older.length} tanesi 20–1500 WIF işlemi aralığında`);

  const byActivity = (x: Candidate, y: Candidate) => (y.pnl!.buyCount + y.pnl!.sellCount) - (x.pnl!.buyCount + x.pnl!.sellCount);
  const qa = (await qualify(recent, 3)).sort(byActivity);
  const qb = await qualify(older, 6);
  console.log(`   ${pnlChecks} aday PnL ile kontrol edildi → A: ${qa.length}, B: ${qb.length} insan benzeri`);
  // 2 güncel (A) + 2 eski (B); kalanlar yedek — bot çıkan, kendi kaynağından bir yedekle değiştirilir
  const qualified = [qa[0], qb[0], qa[1], qb[1], qb[2], qb[3], qa[2], ...qb.slice(4)].filter(Boolean) as Candidate[];
  return { qualified, log };
}

// ---------------------------------------------------------------- cüzdan profili
interface WalletResult {
  address: string;
  source: string;
  status: "ok" | "bot_excluded" | "too_thin" | "partial_budget" | "error";
  note?: string;
  pnlSummary?: Candidate["pnl"];
  trades: { count: number; capped: boolean; windows: number; splitWindows: number; errors: string[]; firstTs: string | null; lastTs: string | null };
  bot: ReturnType<typeof botSignal>;
  classify?: ReturnType<typeof classify>["stats"];
  metrics?: WalletMetrics;
  profile?: ReturnType<typeof traderProfile>;
  panel?: ReturnType<typeof panelSentence>;
  cost: {
    seconds: number;
    networkCalls: Partial<Record<Category, number>>;
    requests: Partial<Record<Category, number>>;
    coldOhlcvCalls: number; // bu cüzdanın token'ları için (hangi cüzdan tetiklemiş olursa olsun) yapılan OHLCV çağrıları
    sharedTokensFromOtherWallets: number;
  };
  sampleLegs?: EnrichedLeg[];
  enriched?: EnrichedLeg[];
}

async function profileWallet(c: Candidate, sent: Sentiment, currentFg: number, isAuto: boolean): Promise<WalletResult> {
  cg.scope = c.address;
  const t0 = Date.now();
  console.log(`\n▶ ${short(c.address)} (${c.source})`);
  const tokensBefore = new Set(priceStore.keys());
  const res: WalletResult = {
    address: c.address, source: c.source, status: "ok", pnlSummary: c.pnl,
    trades: { count: 0, capped: false, windows: 0, splitWindows: 0, errors: [], firstTs: null, lastTs: null },
    bot: { txCount: 0, subMinuteGaps: 0, subMinuteShare: 0, isBot: false },
    cost: { seconds: 0, networkCalls: {}, requests: {}, coldOhlcvCalls: 0, sharedTokensFromOtherWallets: 0 },
  };
  const finish = () => {
    res.cost.seconds = +((Date.now() - t0) / 1000).toFixed(1);
    res.cost.networkCalls = { ...(cg.usage[c.address] ?? {}) };
    res.cost.requests = { ...(cg.requests[c.address] ?? {}) };
    return res;
  };

  try {
    const tr = await fetchWalletTrades(cg, c.address, 3000);
    res.trades = {
      count: tr.trades.length, capped: tr.capped, windows: tr.windows.length,
      splitWindows: tr.windows.filter((w) => w.split).length, errors: tr.errors,
      firstTs: tr.trades[0]?.block_timestamp ?? null, lastTs: tr.trades.at(-1)?.block_timestamp ?? null,
    };
    res.bot = botSignal(tr.trades);
    console.log(`   trades: ${tr.trades.length}${tr.capped ? " (3000 sınırı!)" : ""}, ${tr.windows.length} pencere, tx ${res.bot.txCount}, <60sn aralık ${res.bot.subMinuteGaps} (${(res.bot.subMinuteShare * 100).toFixed(0)}%)`);
    if (res.bot.isBot && isAuto) {
      res.status = "bot_excluded";
      res.note = `bot belirtisi: ${res.bot.subMinuteGaps} işlem 60 sn'den kısa aralıkla (%${(res.bot.subMinuteShare * 100).toFixed(0)})`;
      console.log(`   ✗ elendi — ${res.note}`);
      return finish();
    }

    const { legs, stats } = classify(tr.trades);
    res.classify = stats;
    console.log(`   bacak: ${stats.buyLegs} alım, ${stats.sellLegs} satış; multi-hop tx ${stats.multiHopTxs}; baz↔baz ${stats.baseToBaseIgnored}; kind uyuşmazlığı ${stats.kindMismatch}/${stats.kindChecked}`);
    if (isAuto && stats.buyLegs < MIN_BUYS_AUTO) {
      res.status = "too_thin";
      res.note = `14.08.2024 sonrasında yalnızca ${stats.buyLegs} alım (< ${MIN_BUYS_AUTO}); yedekle değiştirildi, OHLCV çekilmedi`;
      console.log(`   ✗ ${res.note}`);
      return finish();
    }

    // Token başına gereken fiyat aralığı: ilk işlemden 1 gün önce → son işlem + 31 gün (dün ile sınırlı)
    const yesterday = addDays(new Date().toISOString().slice(0, 10), -1);
    const ranges = new Map<string, { start: string; end: string; n: number }>();
    for (const l of legs) {
      const r = ranges.get(l.token) ?? { start: l.day, end: l.day, n: 0 };
      if (l.day < r.start) r.start = l.day;
      if (l.day > r.end) r.end = l.day;
      r.n++;
      ranges.set(l.token, r);
    }
    res.cost.sharedTokensFromOtherWallets = [...ranges.keys()].filter((t) => tokensBefore.has(t)).length;
    const ordered = [...ranges.entries()].sort((a, b) => b[1].n - a[1].n);
    let done = 0;
    for (const [mint, r] of ordered) {
      const end = addDays(r.end, 31) < yesterday ? addDays(r.end, 31) : yesterday;
      try {
        await ensurePrices(cg, mint, addDays(r.start, -1), end);
      } catch (e) {
        if (e instanceof BudgetExceeded) {
          res.status = "partial_budget";
          res.note = `bütçe doldu: ${done}/${ordered.length} token'ın OHLCV'si çekilebildi`;
          stopNotes.push(`${short(c.address)}: ${res.note}`);
          console.log(`   ! ${res.note}`);
          break;
        }
        throw e;
      }
      done++;
    }
    // Önbellek boşken bu cüzdanın tek başına OHLCV maliyeti: token'larının tüm sayfa istekleri (önbellek veya başka cüzdan karşılamış olsa da)
    res.cost.coldOhlcvCalls = [...ranges.keys()].reduce((s, t) => s + (priceStore.get(t)?.requests ?? 0), 0);

    const enriched = enrich(legs, sent, priceStore);
    const tradeDays = tr.trades.map((t) => t.block_timestamp.slice(0, 10));
    res.metrics = walletMetrics(enriched, tradeDays, priceStore, new Set(sent.byDay.keys()));
    res.profile = traderProfile(res.metrics);
    res.panel = panelSentence(res.metrics, currentFg);
    res.enriched = enriched;
    const withR = enriched.filter((l) => (l.side === "buy" ? l.r30 != null : l.after30 != null));
    const pickS = (side: Leg["side"], k: number) => [
      ...withR.filter((l) => l.side === side),
      ...enriched.filter((l) => l.side === side && !withR.includes(l)),
    ].slice(0, k);
    res.sampleLegs = [...pickS("buy", 3), ...pickS("sell", 2)].slice(0, 5);
    const m = res.metrics;
    console.log(`   OHLCV: ${m.ohlcv.withOhlcv}/${m.ohlcv.tokens} token; getiri_30g hesaplanan alım ${m.ohlcv.buysWithR30}/${m.legs.buys}`);
    console.log(`   tip: ${res.profile.tags.join(", ")} | panel: ${res.panel.text ?? "(" + res.panel.why + ")"}`);
  } catch (e) {
    if (e instanceof BudgetExceeded) {
      res.status = "partial_budget";
      res.note = (e as Error).message;
      stopNotes.push(`${short(c.address)}: ${res.note}`);
    } else {
      res.status = "error";
      res.note = cg.scrub(String((e as Error).stack ?? e));
      console.log(`   ! hata: ${res.note.split("\n")[0]}`);
    }
  }
  return finish();
}

// ---------------------------------------------------------------- main
async function main() {
  const t0 = Date.now();
  console.log("=== Mood Mirror motor testi ===");
  cg.scope = "shared";
  const sent = await loadSentiment(cg);
  const currentDay = sent.last;
  const currentFg = sent.byDay.get(currentDay)!.value;
  console.log(`Korku-Açgözlülük: ${sent.points} gün (${sent.first} → ${sent.last}); güncel ${currentFg} (${ZONE_TR[zoneOf(currentFg)]}); API etiketi ≠ bizim bölge: ${sent.labelMismatch} gün`);

  const queue: { c: Candidate; auto: boolean }[] = cliWallets.map((a) => ({ c: { address: a, source: "komut satırı" }, auto: false }));
  let discovery: any = null;
  if (discoverOn) {
    console.log("\nKeşif:");
    const d = await discover();
    discovery = d.log;
    for (const c of d.qualified) queue.push({ c, auto: true });
  }

  const results: WalletResult[] = [];
  let autoOk = 0;
  for (const { c, auto } of queue) {
    if (auto && autoOk >= AUTO_WALLETS) break;
    if (cg.remaining < RESERVE_PER_WALLET) {
      stopNotes.push(`Kalan bütçe ${cg.remaining} < ${RESERVE_PER_WALLET}; ${short(c.address)} ve sonrası işlenmedi.`);
      console.log(`! ${stopNotes.at(-1)}`);
      break;
    }
    const r = await profileWallet(c, sent, currentFg, auto);
    results.push(r);
    if (auto && r.status !== "bot_excluded" && r.status !== "too_thin") autoOk++;
  }

  const included = results.filter((r) => r.metrics);
  const pooledLegs = included.flatMap((r) => r.enriched!);
  const pooled = walletMetrics(
    pooledLegs,
    included.flatMap((r) => r.enriched!.map((l) => l.day)),
    priceStore,
    new Set(sent.byDay.keys()),
  );
  // Ölçüm 1 için ham işlem bazında eşleşme
  const tradeTotals = included.reduce((s, r) => ({ t: s.t + r.metrics!.match.trades, m: s.m + r.metrics!.match.tradesMatched }), { t: 0, m: 0 });
  // Ölçüm 2: tüm alınan token'lar (benzersiz)
  const bought = [...new Set(pooledLegs.filter((l) => l.side === "buy").map((l) => l.token))];
  const ok = (t: string) => priceStore.get(t)?.status === "ok";
  const pumpT = bought.filter((t) => t.endsWith("pump"));
  const nonPumpT = bought.filter((t) => !t.endsWith("pump"));
  const deadT = bought.filter((t) => stoppedTrading(priceStore.get(t)));
  const traded = [...new Set(pooledLegs.map((l) => l.token))];
  const soldOnly = traded.filter((t) => !bought.includes(t));
  const noOhlcvReasons: Record<string, number> = {};
  for (const t of traded) if (!ok(t)) {
    const k = (priceStore.get(t)?.reason ?? "çekilmedi").split(":")[0];
    noOhlcvReasons[k] = (noOhlcvReasons[k] ?? 0) + 1;
  }
  const coverage = {
    tradedTokens: traded.length, tradedWithOhlcv: traded.filter(ok).length,
    soldOnlyTokens: soldOnly.length, soldOnlyWithOhlcv: soldOnly.filter(ok).length,
    sampleSoldOnlyNoOhlcv: soldOnly.filter((t) => !ok(t)).slice(0, 8).map((t) => ({ mint: t, reason: priceStore.get(t)?.reason?.slice(0, 40) })),
    boughtTokens: bought.length, withOhlcv: bought.filter(ok).length,
    pumpTokens: pumpT.length, pumpWithOhlcv: pumpT.filter(ok).length,
    nonPumpTokens: nonPumpT.length, nonPumpWithOhlcv: nonPumpT.filter(ok).length,
    deadTokens: deadT.length, deadPump: deadT.filter((t) => t.endsWith("pump")).length,
    noOhlcvReasons,
    buys: pooled.legs.buys, buysNoOhlcv: pooled.ohlcv.noOhlcvBuys, buysWithR30: pooled.ohlcv.buysWithR30,
    buysPendingFuture: pooled.ohlcv.buysPendingFuture, buysStaleR30: pooled.ohlcv.buysStaleR30,
    sampleNoOhlcv: bought.filter((t) => !ok(t)).slice(0, 5).map((t) => ({ mint: t, reason: priceStore.get(t)?.reason })),
    sampleDead: deadT.slice(0, 5).map((t) => ({ mint: t, firstDay: priceStore.get(t)!.firstDay, lastDay: priceStore.get(t)!.lastDay })),
  };

  const summary = {
    testedAt: new Date().toISOString(),
    budget: BUDGET, networkCalls: cg.calls, cacheHits: cg.cacheHits, seconds: +((Date.now() - t0) / 1000).toFixed(1),
    usage: cg.usage, requests: cg.requests,
    stopNotes,
    sentiment: { first: sent.first, last: sent.last, points: sent.points, current: currentFg, currentZone: zoneOf(currentFg), labelMismatch: sent.labelMismatch, labelMismatchExamples: sent.labelMismatchExamples },
    rules: RULES,
    discovery,
    measurement1_match: { trades: tradeTotals.t, tradesMatched: tradeTotals.m, legs: pooled.match.legs, legsMatched: pooled.match.legsMatched, unmatchedDays: pooled.match.legsUnmatchedDays },
    measurement2_ohlcv: coverage,
    pooled,
    wallets: results.map(({ enriched, ...r }) => r),
    errors: cg.errors.map((e) => ({ status: e.status, label: e.label, body: e.body })),
  };
  writeFileSync("motor-test-result.json", JSON.stringify(summary, null, 2) + "\n");
  writeFileSync("MOTOR-TESTI.data.md", renderReport(summary, results, pooled));

  // ---- konsol özeti
  console.log("\n=== ÖZET ===");
  console.log(`Cüzdan: ${included.length} profillendi, ${results.filter((r) => r.status === "bot_excluded").length} bot elendi`);
  console.log(`1) Eşleşme: işlem ${ratio(tradeTotals.m, tradeTotals.t)}, bacak ${ratio(pooled.match.legsMatched, pooled.match.legs)}`);
  console.log(`2) OHLCV: alınan token ${ratio(coverage.withOhlcv, coverage.boughtTokens)}; pump.fun ${ratio(coverage.pumpWithOhlcv, coverage.pumpTokens)}; diğer ${ratio(coverage.nonPumpWithOhlcv, coverage.nonPumpTokens)}; ölü ${coverage.deadTokens}`);
  for (const r of results) {
    const n = r.cost.networkCalls, q = r.cost.requests;
    console.log(`3) ${short(r.address)} [${r.status}]: ${r.cost.seconds}s; ağ çağrısı trades ${n.trades ?? 0} + ohlcv ${n.ohlcv ?? 0}; mantıksal istek trades ${q.trades ?? 0} + ohlcv ${q.ohlcv ?? 0}; soğuk OHLCV ${r.cost.coldOhlcvCalls}`);
  }
  console.log(`Toplam ağ çağrısı ${cg.calls}/${BUDGET}, önbellek isabeti ${cg.cacheHits}, ${summary.seconds}s`);
  if (stopNotes.length) console.log("Durma notları:\n  " + stopNotes.join("\n  "));
}

// ---------------------------------------------------------------- rapor (veri bölümü)
function statRow(label: string, s: BuyStat) {
  return `| ${label} | ${s.n} | ${s.nR7} | ${pct(s.medianR7)} | ${s.nR30} | ${pct(s.medianR30)} | ${s.winRate == null ? "—" : pct(s.winRate).replace("+", "")} |`;
}

function renderReport(sum: any, results: WalletResult[], pooled: WalletMetrics): string {
  const L: string[] = [];
  const m1 = sum.measurement1_match, m2 = sum.measurement2_ohlcv;
  L.push(`<!-- otomatik üretilen veri bölümü: scripts/motor-test.ts -->`);
  L.push(`## Üç ölçüm`);
  L.push(`| Ölçüm | Sonuç |`, `|---|---|`);
  L.push(`| 1. İşlemlerin endeksle eşleşmesi (14.08.2024+) | ${ratio(m1.tradesMatched, m1.trades)} işlem; ${ratio(m1.legsMatched, m1.legs)} alım/satım bacağı |`);
  L.push(`| 2. Alınan token'larda günlük OHLCV | ${ratio(m2.withOhlcv, m2.boughtTokens)} |`);
  L.push(`| — pump.fun ("pump" ile biten) | ${ratio(m2.pumpWithOhlcv, m2.pumpTokens)} |`);
  L.push(`| — diğer | ${ratio(m2.nonPumpWithOhlcv, m2.nonPumpTokens)} |`);
  L.push(`| — ölü (çekilen aralık bitmeden 7+ gün önce mumlar kesilmiş) | ${m2.deadTokens} token (${m2.deadPump} pump.fun) |`);
  L.push(`| — yalnızca satılan token'lar | ${ratio(m2.soldOnlyWithOhlcv, m2.soldOnlyTokens)} |`);
  L.push(`| — işlem gören tüm token'lar | ${ratio(m2.tradedWithOhlcv, m2.tradedTokens)} (OHLCV yok nedenleri: ${JSON.stringify(m2.noOhlcvReasons)}) |`);
  L.push(`| — getiri_30g hesaplanabilen alım | ${ratio(m2.buysWithR30, m2.buys)} (OHLCV yok: ${m2.buysNoOhlcv}, 30 gün dolmadı: ${m2.buysPendingFuture}, hedef günde mum yok ve 7+ gün bayat: ${m2.buysStaleR30}) |`);
  L.push("");
  L.push(`### 3. Maliyet (cüzdan başına)`);
  L.push(`| Cüzdan | Durum | Süre | Ağ çağrısı: trades | Ağ çağrısı: OHLCV | Mantıksal istek: trades / OHLCV | Soğuk OHLCV* | İşlem | Token |`);
  L.push(`|---|---|---|---|---|---|---|---|---|`);
  for (const r of results) {
    const n = r.cost.networkCalls, q = r.cost.requests;
    L.push(`| \`${short(r.address)}\` | ${r.status} | ${r.cost.seconds}s | ${n.trades ?? 0} | ${n.ohlcv ?? 0} | ${q.trades ?? 0} / ${q.ohlcv ?? 0} | ${r.cost.coldOhlcvCalls} | ${r.trades.count} | ${r.metrics?.ohlcv.tokens ?? "—"} |`);
  }
  L.push(`\n\\* Soğuk OHLCV: cüzdanın token'ları için yapılan tüm OHLCV çağrıları (başka cüzdan önce çekmiş olsa bile) — önbellek boşken bu cüzdanın tek başına maliyeti.`);
  L.push(`Toplam: ${sum.networkCalls} ağ çağrısı / ${sum.budget} bütçe, ${sum.cacheHits} önbellek isabeti, ${sum.seconds}s. Keşif: ${sum.usage.discovery?.discovery ?? 0} çağrı.`);
  L.push("");

  for (const r of results) {
    L.push(`## Cüzdan \`${short(r.address)}\``);
    L.push(`Kaynak: ${r.source}. PnL (tüm zamanlar): ${r.pnlSummary ? `${r.pnlSummary.buyCount} alım / ${r.pnlSummary.sellCount} satış, ${r.pnlSummary.totalTokens} token` : "—"}. Çekilen işlem: ${r.trades.count}${r.trades.capped ? " (**3000 sınırına takıldı**)" : ""} (${r.trades.firstTs?.slice(0, 10) ?? "—"} → ${r.trades.lastTs?.slice(0, 10) ?? "—"}). Bot kontrolü: tx ${r.bot.txCount}, <60 sn aralık ${r.bot.subMinuteGaps} (%${(r.bot.subMinuteShare * 100).toFixed(0)}).`);
    if (r.status !== "ok") L.push(`\n**Durum: ${r.status}** — ${r.note ?? ""}`);
    if (!r.metrics) { L.push(""); continue; }
    const m = r.metrics, c = r.classify!;
    L.push(`\nSınıflandırma: ${c.buyLegs} alım, ${c.sellLegs} satış bacağı; ${c.txs} tx'in ${c.multiHopTxs}'i multi-hop (${c.multiHopCollapsed} birleştirildi, ${c.circularTxs} döngüsel); baz↔baz yok sayılan ${c.baseToBaseIgnored}; \`kind\` uyuşmazlığı ${c.kindMismatch}/${c.kindChecked}.`);
    L.push(`\n| Bölge | Alım n | getiri_7g n | Medyan getiri_7g | getiri_30g n | Medyan getiri_30g | 30g kârda oranı |`, `|---|---|---|---|---|---|---|`);
    for (const z of ZONES) L.push(statRow(ZONE_TR[z], m.zones[z]));
    L.push(statRow("**Tüm alımlar**", m.allBuys));
    L.push(`\n| Pump ekseni | Alım n | getiri_30g n | Medyan getiri_30g | 30g zararda oranı |`, `|---|---|---|---|---|`);
    L.push(`| Pump sonrası (pump_24s > +%50) | ${m.pump.post.n} | ${m.pump.post.nR30} | ${pct(m.pump.post.medianR30)} | ${m.pump.post.lossRate == null ? "—" : pct(m.pump.post.lossRate).replace("+", "")} |`);
    L.push(`| Pump değil | ${m.pump.nonPump.n} | ${m.pump.nonPump.nR30} | ${pct(m.pump.nonPump.medianR30)} | ${m.pump.nonPump.lossRate == null ? "—" : pct(m.pump.nonPump.lossRate).replace("+", "")} |`);
    L.push(`\nKorkuda (<45) satış: n=${m.fearSells.n}, 30 gün sonrası hesaplanan n=${m.fearSells.nAfter30}, medyan değişim ${pct(m.fearSells.medianAfter30)}, "erken/panik satış" adayı (+%50 üstü) ${m.fearSells.panicCandidates}.`);
    L.push(`\nAyrıştırma: bölge ekseni farkı ${m.separation.zoneSpread == null ? "— (n≥5 olan iki bölge yok)" : `${pct(m.separation.zoneSpread)} puan (${m.separation.zoneSpreadPair!.map((z) => ZONE_TR[z].split(" (")[0]).join(" vs ")})`}; pump ekseni farkı ${m.separation.pumpGap == null ? "— (n<5)" : `${pct(m.separation.pumpGap)} puan`}.`);
    L.push(`\n**Trader tipi taslağı:** ${r.profile!.tags.join(", ")}${r.profile!.reasons.length ? " — " + r.profile!.reasons.join("; ") : ""}`);
    L.push(`\n**Panel cümlesi:** ${r.panel!.text ? `"${r.panel!.text}"` : `üretilmedi (${r.panel!.why})`}`);
    L.push("");
  }

  L.push(`## Havuzlanmış (tüm profillenen cüzdanlar)`);
  L.push(`| Bölge | Alım n | getiri_7g n | Medyan getiri_7g | getiri_30g n | Medyan getiri_30g | 30g kârda oranı |`, `|---|---|---|---|---|---|---|`);
  for (const z of ZONES) L.push(statRow(ZONE_TR[z], pooled.zones[z]));
  L.push(statRow("Pump sonrası", pooled.pump.post));
  L.push(statRow("Pump değil", pooled.pump.nonPump));
  L.push(`\nHavuz ayrıştırma: bölge ${pooled.separation.zoneSpread == null ? "—" : pct(pooled.separation.zoneSpread) + " puan (" + pooled.separation.zoneSpreadPair!.join(" vs ") + ")"}; pump ${pooled.separation.pumpGap == null ? "—" : pct(pooled.separation.pumpGap) + " puan"}.`);
  return L.join("\n") + "\n";
}

main().catch((e) => {
  console.error("HATA:", cg.scrub(String((e as Error).stack ?? e)));
  process.exit(1);
});
