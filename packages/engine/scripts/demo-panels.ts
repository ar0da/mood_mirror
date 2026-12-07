// Demo candidates: panel payloads (current copy) for the three earlier wallets, built straight from the engine
// (no API server). Picks two live tokens: one that pumped > 20% in 24h and one in a pool younger than 24h.
// Usage (from packages/engine): CG_CACHE_DIR=../../.cache npx tsx scripts/demo-panels.ts
import { writeFileSync } from "node:fs";
import { SEED_AGGREGATES } from "../src/aggregate.ts";
import { CgClient } from "../src/cg.ts";
import { getTokenContext, type TokenContext } from "../src/context.ts";
import { decidePanel } from "../src/panel.ts";
import { buildProfile } from "../src/pipeline.ts";

const WALLETS = [
  "Ait7nuyWJSxHF7c1WX2CQ7AHFa2nPFYYg84xL5nPhYtn",
  "1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w",
  "HKqeFUrjncNpoc9PmiMe8hXGewCd75T5NhKuLTdKsZPS",
];
const cg = new CgClient(Number(process.env.CG_BUDGET ?? 400));
const now = new Date();

async function firstToken(path: string, want: (c: TokenContext) => boolean, tries = 4): Promise<TokenContext | null> {
  const r = await cg.get(path, { page: 1, include: "base_token" }, "sentiment");
  const mints = (r.body?.data ?? []).map((p: any) => String(p.relationships?.base_token?.data?.id ?? "").replace(/^solana_/, "")).filter(Boolean);
  for (const m of [...new Set<string>(mints)].slice(0, tries)) {
    const c = await getTokenContext(cg, m, now);
    if (want(c)) return c;
  }
  return null;
}

const pumped = await firstToken("/onchain/networks/solana/trending_pools", (c) => c.pumped === true && c.isNewPool === false);
const fresh = await firstToken("/onchain/networks/solana/new_pools", (c) => c.isNewPool === true);
const out: any[] = [];
for (const w of WALLETS) {
  const profile = await buildProfile(cg, w, { asOf: now });
  const s = profile.stats;
  const row: any = {
    wallet: w, traderType: profile.traderType, dedup: s.nBuysDedup, withR30: s.nBuysWithR30,
    pump: { verdict: s.pump.verdict, medYes: s.pump.medYes, medNo: s.pump.medNo, n: [s.pump.nYes, s.pump.nNo], q: s.pump.q },
    newPool: { verdict: s.newPool.verdict, medYes: s.newPool.medYes, medNo: s.newPool.medNo, n: [s.newPool.nYes, s.newPool.nNo], q: s.newPool.q },
    panels: {} as Record<string, unknown>,
  };
  if (pumped) row.panels.pumpedToken = decidePanel({ profile, profileStatus: "ready", ctx: pumped, aggregates: SEED_AGGREGATES });
  if (fresh) row.panels.newPoolToken = decidePanel({ profile, profileStatus: "ready", ctx: fresh, aggregates: SEED_AGGREGATES });
  out.push(row);
  console.log(JSON.stringify(row, null, 1));
}
writeFileSync("demo-panels-result.json", JSON.stringify({ at: now.toISOString(), pumped, fresh, wallets: out, calls: cg.calls }, null, 1) + "\n");
console.log(`calls ${cg.calls}`);
