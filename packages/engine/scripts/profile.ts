// Build one wallet's profile and print it (regression check against docs/research/SINYAL-TESTI.md).
// Usage (from packages/engine): npx tsx scripts/profile.ts <wallet> [--as-of=2026-12-04T22:05:00Z] [--max-calls=250]
import { CgClient } from "../src/cg.ts";
import { buildProfile } from "../src/pipeline.ts";

const args = process.argv.slice(2);
const opt = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const wallet = args.find((a) => !a.startsWith("--"));
if (!wallet) {
  console.error("usage: profile.ts <wallet> [--as-of=ISO] [--max-calls=N]");
  process.exit(2);
}
const asOf = opt("as-of") ? new Date(opt("as-of")!) : undefined;
const cg = new CgClient(Number(process.env.CG_BUDGET ?? 400));
const t0 = Date.now();
const p = await buildProfile(cg, wallet, {
  asOf,
  maxCalls: opt("max-calls") ? Number(opt("max-calls")) : undefined,
  onProgress: (s) => console.error(`  … ${s} (${cg.calls} network calls, ${cg.cacheHits} cache hits)`),
});
const fmt = (s: typeof p.stats.pump) =>
  `${s.key}: verdict=${s.verdict} diff=${s.diffPts?.toFixed(1)} n=${s.nYes}/${s.nNo} p=${s.p?.toFixed(4)} q=${s.q?.toFixed(4)}`;
console.log(`wallet ${p.wallet}  asOf ${p.asOf}  ${((Date.now() - t0) / 1000).toFixed(1)}s  network calls ${p.cgCalls}`);
console.log(`trades ${p.tradeCount}  buys ${p.buyCount}  dedup ${p.stats.nBuysDedup}  with r30 ${p.stats.nBuysWithR30}  bot ${p.isBot}  type ${p.traderType}`);
console.log(fmt(p.stats.pump));
console.log(fmt(p.stats.newPool));
