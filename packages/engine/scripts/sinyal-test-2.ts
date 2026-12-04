// Step 4 of the 2026-12-05 research request: 4 pre-registered signals tested together with the earlier 17, on the
// expanded sample from scripts/genis-kesif.ts (genis-result.json), de-duplicated buys only, BH across all 21 tests.
// Only extra API calls: holders_chart (one per token, capped by the remaining budget). Usage (from packages/engine):
//   CG_CACHE_DIR=../../.cache npx tsx scripts/sinyal-test-2.ts
import { readFileSync, writeFileSync } from "node:fs";
import { CgClient } from "../src/cg.ts";
import { median } from "../src/metrics.ts";
import { loadSentiment } from "../src/sentiment.ts";
import { SIGNALS, type SignalKey } from "../src/signals.ts";
import {
  FG_CHANGE_7D_MIN, FG_PERCENTILE_TOP, fgChange7d, fgPercentile, holdersGrowthBefore, sizeSpikeFlags, tokenGreedFlags,
} from "../src/signals2.ts";
import { bhAdjust, compare, PERMUTATIONS, type Comparison } from "../src/stats.ts";

const TOTAL_BUDGET = Number(process.env.CG_BUDGET ?? 2000);
const HOLDERS_CAP = 250;
type NewKey = "token_greed" | "fg_percentile" | "fg_change_7d" | "size_spike";
type Key = SignalKey | NewKey;
const NEW: { key: NewKey; label: string }[] = [
  { key: "token_greed", label: "token_greed: top quartile of (24h change, 24h/7d volume, holder growth)" },
  { key: "fg_percentile", label: "fg_percentile: F&G in the top 20% of its last 90 days" },
  { key: "fg_change_7d", label: "fg_change_7d: F&G up > 15 points in 7 days" },
  { key: "size_spike", label: "size_spike: buy > 3× own median buy (USD)" },
];

interface Row {
  token: string; ts: string; day: string; r30: number | null; volumeUsd: number | null; fg: number | null;
  pumpHourly: number | null; volRatio: number | null; poolAgeHours: number | null; flags: Record<SignalKey, boolean | null>;
}
const data = JSON.parse(readFileSync("genis-result.json", "utf8"));
const wallets: { address: string; rows: Row[]; stats: any }[] = data.wallets.filter((w: any) => String(w.status).startsWith("ok"));
const step3Calls: number = data.networkCalls;
const cg = new CgClient(Math.max(0, Math.min(HOLDERS_CAP, TOTAL_BUDGET - step3Calls)));
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const seedOf = (s: string) => [...s].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);

// ---- holders_chart: tokens whose buys already have the two other token_greed components, most-bought first
const sentiment = await loadSentiment(cg); // cached by step 3
const callsBeforeHolders = cg.calls;
const tokenCount = new Map<string, number>();
for (const w of wallets) for (const r of w.rows) if (r.pumpHourly != null && r.volRatio != null) tokenCount.set(r.token, (tokenCount.get(r.token) ?? 0) + 1);
const holders = new Map<string, [string, number][]>();
let holdersRequested = 0, holdersSkipped = 0;
for (const [mint] of [...tokenCount].sort((a, b) => b[1] - a[1])) {
  if (cg.calls >= cg.budget) { holdersSkipped++; continue; }
  holdersRequested++;
  const r = await cg.get(`/onchain/networks/solana/tokens/${mint}/holders_chart`, { days: "max" }, "discovery");
  const list = r.body?.data?.attributes?.token_holders_list;
  if (r.ok && Array.isArray(list)) holders.set(mint, list);
}
const holdersCalls = cg.calls - callsBeforeHolders;

// ---- per-buy flags for the 4 new signals
const flagsOf = new Map<Row, Record<NewKey, boolean | null>>();
let withHolders = 0;
for (const w of wallets) {
  const spikes = sizeSpikeFlags(w.rows.map((r) => r.volumeUsd));
  const comps = w.rows.map((r) => {
    const h = holders.get(r.token);
    const g = h ? holdersGrowthBefore(h, r.day) : null;
    if (g != null) withHolders++;
    return [r.pumpHourly, r.volRatio, g];
  });
  const greed = tokenGreedFlags(comps, 2);
  w.rows.forEach((r, i) => {
    const pct = fgPercentile(sentiment.byDay, r.day);
    const chg = fgChange7d(sentiment.byDay, r.day);
    flagsOf.set(r, {
      token_greed: greed[i],
      fg_percentile: pct == null ? null : pct > FG_PERCENTILE_TOP,
      fg_change_7d: chg == null ? null : chg > FG_CHANGE_7D_MIN,
      size_spike: spikes[i],
    });
  });
}
const flag = (r: Row, k: Key) => (k in r.flags ? r.flags[k as SignalKey] : flagsOf.get(r)![k as NewKey]);

// ---- pooled comparison: r30 minus the wallet's own median (dedup buys), labels shuffled within each wallet
function pooled(k: Key, filter: (r: Row) => boolean = () => true): Comparison {
  const v: (number | null)[] = [], f: (boolean | null)[] = [], st: string[] = [];
  for (const w of wallets) {
    const med = median(w.rows.map((r) => r.r30).filter((x): x is number => x != null));
    for (const r of w.rows) {
      if (!filter(r)) continue;
      v.push(r.r30 == null || med == null ? null : r.r30 - med);
      f.push(flag(r, k));
      st.push(w.address);
    }
  }
  return compare(v, f, seedOf("pooled2" + k), st);
}
function rawMedians(k: Key) {
  const yes: number[] = [], no: number[] = [];
  for (const w of wallets) for (const r of w.rows) {
    const fl = flag(r, k);
    if (r.r30 == null || fl == null) continue;
    (fl ? yes : no).push(r.r30);
  }
  return { medYes: median(yes), medNo: median(no), nYes: yes.length, nNo: no.length };
}
function perWallet(k: Key, w: (typeof wallets)[number]): Comparison {
  return compare(w.rows.map((r) => r.r30), w.rows.map((r) => flag(r, k)), seedOf(w.address + k + "w2"));
}

const keys: { key: Key; label: string; family: "old" | "new" }[] = [
  ...SIGNALS.map((s) => ({ key: s.key as Key, label: `${s.family} ${s.variant}`, family: "old" as const })),
  ...NEW.map((s) => ({ key: s.key as Key, label: s.label, family: "new" as const })),
];
const res = keys.map((k) => ({ ...k, c: pooled(k.key) }));
const q = bhAdjust(res.map((r) => r.c.p));
const table = res.map((r, i) => {
  const pw = wallets.map((w) => perWallet(r.key, w));
  const dir = Math.sign(r.c.diffPts ?? 0);
  return {
    key: r.key, label: r.label, family: r.family, diffPts: r.c.diffPts, nYes: r.c.nYes, nNo: r.c.nNo, p: r.c.p, q: q[i],
    walletsSufficient: pw.filter((c) => c.sufficient).length,
    walletsSigSameDir: pw.filter((c) => c.sufficient && (c.p ?? 1) < 0.1 && Math.sign(c.diffPts ?? 0) === dir).length,
    walletsSigOppDir: pw.filter((c) => c.sufficient && (c.p ?? 1) < 0.1 && Math.sign(c.diffPts ?? 0) === -dir).length,
  };
}).sort((a, b) => (a.q ?? 1) - (b.q ?? 1) || (a.p ?? 1) - (b.p ?? 1));

// ---- product signals per wallet (verdicts from step 3: personalStats, own BH over the 2 tests, |diff| ≥ 10)
const verdictCount = (k: "pump" | "newPool") => {
  const c: Record<string, number> = {};
  for (const w of wallets) c[w.stats[k].verdict] = (c[w.stats[k].verdict] ?? 0) + 1;
  return c;
};

// ---- token_greed vs pump
const both = (r: Row) => flag(r, "token_greed") != null && flag(r, "pump_s_20") != null;
let tg = 0, pu = 0, overlap = 0, bothKnown = 0;
for (const w of wallets) for (const r of w.rows) if (both(r)) {
  bothKnown++;
  const a = flag(r, "token_greed"), b = flag(r, "pump_s_20");
  if (a) tg++;
  if (b) pu++;
  if (a && b) overlap++;
}
const sameRows = { tg: pooled("token_greed", both), pump: pooled("pump_s_20", both) };
const greedAmongNonPump = pooled("token_greed", (r) => flag(r, "pump_s_20") === false);
const pumpAmongNonGreed = pooled("pump_s_20", (r) => flag(r, "token_greed") === false);

// ---- output
const pts = (x: number | null | undefined) => (x == null ? "—" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(0)}`);
const pv = (x: number | null | undefined) => (x == null ? "—" : x < 0.001 ? "<0.001" : x.toFixed(3));
const pct = (x: number | null) => (x == null ? "—" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(0)}%`);
const md: string[] = [];
md.push(`# SINYAL-TESTI-2 — generated tables`, ``, `Generated ${new Date().toISOString()} by \`packages/engine/scripts/sinyal-test-2.ts\` from \`genis-result.json\` (step 3 run at ${data.ranAt}).`, ``);
md.push(`Wallets: ${wallets.length}. De-duplicated buys: ${wallets.reduce((s, w) => s + w.rows.length, 0)} (with r30: ${wallets.reduce((s, w) => s + w.rows.filter((r) => r.r30 != null).length, 0)}). Permutations: ${PERMUTATIONS}, labels shuffled within wallet. BH across all ${table.length} tests.`, ``);
md.push(`API: step 3 ${step3Calls} network calls; step 4 holders_chart ${holdersCalls} calls (${holdersRequested} tokens requested, ${holders.size} with data, ${holdersSkipped} skipped for budget; ${withHolders} buys got a holder-growth value). Total ${step3Calls + cg.calls}.`, ``);
md.push(`## All ${table.length} signals (pooled, de-duplicated, vs own median)`, ``, `| # | Signal | Set | Diff (pts) | n yes/no | p | q | Wallets: sig. same dir / opposite / sufficient |`, `|---|---|---|---|---|---|---|---|`);
table.forEach((t, i) => md.push(`| ${i + 1} | ${t.label} | ${t.family} | ${pts(t.diffPts)} | ${t.nYes}/${t.nNo} | ${pv(t.p)} | ${pv(t.q)} | ${t.walletsSigSameDir} / ${t.walletsSigOppDir} / ${t.walletsSufficient} |`));
md.push(``, `## Raw medians (for the cold-start copy)`, ``, `| Signal | Flagged median r30 (n) | Other buys median r30 (n) |`, `|---|---|---|`);
for (const k of ["pump_s_20", "yeni_pool_24", "token_greed"] as Key[]) {
  const m = rawMedians(k);
  md.push(`| ${k} | ${pct(m.medYes)} (${m.nYes}) | ${pct(m.medNo)} (${m.nNo}) |`);
}
md.push(``, `## Product signals per wallet (personalStats: own BH over 2 tests, q < 0.10, n ≥ 5, |diff| ≥ 10)`, ``);
md.push(`- pump_s_20: ${JSON.stringify(verdictCount("pump"))}`, `- yeni_pool_24: ${JSON.stringify(verdictCount("newPool"))}`, ``);
md.push(`| Wallet | Dedup buys (r30) | pump_s_20 | yeni_pool_24 |`, `|---|---|---|---|`);
for (const w of wallets) {
  const s = w.stats;
  const cell = (x: any) => `${x.verdict} ${pts(x.diffPts)} (${x.nYes}/${x.nNo}, q ${pv(x.q)})`;
  md.push(`| \`${short(w.address)}\` | ${s.nBuysDedup} (${s.nBuysWithR30}) | ${cell(s.pump)} | ${cell(s.newPool)} |`);
}
md.push(``, `## token_greed vs pump_s_20`, ``);
md.push(`- Buys where both are known: ${bothKnown}. token_greed flags ${tg}, pump flags ${pu}, both ${overlap}.`);
md.push(`- Same rows: token_greed ${pts(sameRows.tg.diffPts)} (n ${sameRows.tg.nYes}/${sameRows.tg.nNo}, p ${pv(sameRows.tg.p)}) vs pump ${pts(sameRows.pump.diffPts)} (n ${sameRows.pump.nYes}/${sameRows.pump.nNo}, p ${pv(sameRows.pump.p)}).`);
md.push(`- token_greed among non-pump buys: ${pts(greedAmongNonPump.diffPts)} (n ${greedAmongNonPump.nYes}/${greedAmongNonPump.nNo}, p ${pv(greedAmongNonPump.p)}).`);
md.push(`- pump among buys token_greed did not flag: ${pts(pumpAmongNonGreed.diffPts)} (n ${pumpAmongNonGreed.nYes}/${pumpAmongNonGreed.nNo}, p ${pv(pumpAmongNonGreed.p)}).`);
writeFileSync("../../docs/research/SINYAL-TESTI-2.data.md", md.join("\n") + "\n");
writeFileSync("sinyal-test-2-result.json", JSON.stringify({ table, holdersCalls, holdersRequested, holdersWithData: holders.size, withHolders, step3Calls, step4Calls: cg.calls, overlap: { bothKnown, tg, pu, overlap }, sameRows, greedAmongNonPump, pumpAmongNonGreed, raw: Object.fromEntries((["pump_s_20", "yeni_pool_24", "token_greed"] as Key[]).map((k) => [k, rawMedians(k)])) }, null, 1) + "\n");
console.log(md.join("\n"));
