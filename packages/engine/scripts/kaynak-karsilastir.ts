// Compares candidate sources (2026-12-06 source test): yield, filter reasons, per-wallet verdicts and the
// wallet-weighted medians, from the result files genis-kesif.ts writes. No API calls.
// Usage (from packages/engine): npx tsx scripts/kaynak-karsilastir.ts genis-result.json kaynak-token.json kaynak-sol.json
import { readFileSync } from "node:fs";
import { walletWeightedMedians } from "../src/aggregate.ts";

const pct = (x: number | null) => (x == null ? "—" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(Math.round(x * 100))}%`);
const tally = (xs: string[]) => {
  const m: Record<string, number> = {};
  for (const x of xs) m[x] = (m[x] ?? 0) + 1;
  return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ");
};

const rows: string[] = [
  "| Source | Candidates | Pre-filtered | Fully analyzed | Passed | Passed per 100 | Calls | Calls per passed wallet |",
  "|---|---|---|---|---|---|---|---|",
];
const detail: string[] = [];
for (const file of process.argv.slice(2)) {
  const d = JSON.parse(readFileSync(file, "utf8"));
  const ok = d.wallets.filter((w: any) => String(w.status).startsWith("ok"));
  const label = `\`${file}\``;
  rows.push(`| ${label} | ${d.candidates} | ${d.prefilter.length} | ${d.wallets.length} | ${ok.length} | ${(100 * ok.length / Math.max(1, d.candidates)).toFixed(1)} | ${d.networkCalls} | ${ok.length ? Math.round(d.networkCalls / ok.length) : "—"} |`);
  const of = (key: string) => walletWeightedMedians(ok.map((w: any) => ({ r30: w.rows.map((r: any) => r.r30), flags: w.rows.map((r: any) => r.flags[key]) })));
  const p = of("pump_s_20"), n = of("yeni_pool_24");
  detail.push(
    `### ${label}`,
    "",
    `- Pre-filter reasons: ${tally(d.prefilter.map((x: any) => String(x.reason).split(/[ (:]/)[0]))}`,
    `- Analysis results: ${tally(d.wallets.map((w: any) => w.status))}`,
    `- Pump verdicts: ${tally(ok.map((w: any) => w.stats?.pump?.verdict ?? "none"))}`,
    `- New-pool verdicts: ${tally(ok.map((w: any) => w.stats?.newPool?.verdict ?? "none"))}`,
    `- Wallet-weighted medians, pump: ${pct(p.medYes)} vs ${pct(p.medNo)} (${p.wallets} wallets); new pool: ${pct(n.medYes)} vs ${pct(n.medNo)} (${n.wallets} wallets)`,
    `- Median de-duplicated buys per passed wallet: ${ok.length ? ok.map((w: any) => w.stats?.nBuysDedup ?? 0).sort((a: number, b: number) => a - b)[Math.floor(ok.length / 2)] : "—"}`,
    "",
  );
}
console.log([...rows, "", ...detail].join("\n"));
