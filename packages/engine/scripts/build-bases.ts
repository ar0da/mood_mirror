// Baz token listesini (native + stabil + LST + sarılı BTC) önbellekteki veriden çıkarır ve API ile doğrular → src/bases.json
// Mint tahmini yok: aday = önbellekte (PnL token_stats / OHLCV meta / included) hedef sembolle görülen mint.
// Kabul = /onchain/networks/solana/tokens/multi yanıtında coingecko_coin_id dolu (CoinGecko'da listeli, taklit değil).
// Çalıştırma (packages/engine içinden): npx tsx scripts/build-bases.ts   — önbellek klasörü: CG_CACHE_DIR (varsayılan .cache)
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CgClient, defaultCacheDir } from "../src/cg.ts";

const NATIVE = ["SOL"];
const STABLE = ["USDC", "USDT", "USD1", "PYUSD", "USDS", "USDG", "JUPUSD", "USDE", "FDUSD", "EURC", "USDH", "USDY"];
const LST = ["JITOSOL", "MSOL", "JUPSOL", "BSOL", "STSOL", "HSOL", "DSOL", "INF", "BONKSOL", "COMPASSSOL", "STRONGSOL", "VSOL", "JSOL", "BBSOL", "LST", "PICOSOL"];
// Sinyal testinde kalan 2 "kind" tutarsızlığı bu iki sarılı BTC'den geliyordu (docs/research/SINYAL-TESTI.md §1).
const WRAPPED_BTC = ["WBTC", "CBBTC"];
const kindOf = (sym: string) => {
  const s = sym.toUpperCase();
  return NATIVE.includes(s) ? "native" : STABLE.includes(s) ? "stable" : LST.includes(s) ? "lst" : WRAPPED_BTC.includes(s) ? "wrapped_btc" : null;
};
const CACHE_DIR = defaultCacheDir();

interface Cand { mint: string; symbol: string; name: string; seen: number; sources: Set<string> }
const cands = new Map<string, Cand>();
const add = (mint: string | undefined, symbol: string | undefined, name: string | undefined, src: string) => {
  if (!mint || !symbol || !kindOf(symbol)) return;
  const c = cands.get(mint) ?? { mint, symbol, name: name ?? "", seen: 0, sources: new Set<string>() };
  c.seen++;
  c.sources.add(src);
  cands.set(mint, c);
};
for (const f of readdirSync(CACHE_DIR)) {
  if (!f.endsWith(".json")) continue;
  const c = JSON.parse(readFileSync(join(CACHE_DIR, f), "utf8"));
  for (const t of c.body?.data?.attributes?.token_stats ?? []) add(t.address, t.symbol, t.name, "pnl");
  const m = c.body?.meta;
  if (m?.base) add(m.base.address, m.base.symbol, m.base.name, "ohlcv");
  if (m?.quote) add(m.quote.address, m.quote.symbol, m.quote.name, "ohlcv");
  for (const i of c.body?.included ?? []) add(i.attributes?.address, i.attributes?.symbol, i.attributes?.name, "included");
}
console.log(`Önbellekte hedef sembollü ${cands.size} aday mint`);

const cg = new CgClient(10);
cg.scope = "bases";
const list = [...cands.values()];
const verified = new Map<string, any>();
for (let i = 0; i < list.length; i += 30) {
  const batch = list.slice(i, i + 30).map((c) => c.mint);
  const r = await cg.get(`/onchain/networks/solana/tokens/multi/${batch.join(",")}`, {}, "discovery");
  if (!r.ok || !Array.isArray(r.body?.data)) {
    console.log(`! tokens/multi HTTP ${r.status}; anahtarlar: ${Object.keys(r.body ?? {}).join(",")}`);
    continue;
  }
  if (i === 0) console.log(`tokens/multi attributes: ${Object.keys(r.body.data[0]?.attributes ?? {}).join(", ")}`);
  for (const d of r.body.data) verified.set(d.attributes?.address, d.attributes);
}

const accepted: Record<string, any> = {};
const rejected: any[] = [];
for (const c of list.sort((a, b) => a.symbol.localeCompare(b.symbol))) {
  const v = verified.get(c.mint);
  const row = {
    symbol: v?.symbol ?? c.symbol, name: v?.name ?? c.name, kind: kindOf(c.symbol),
    coingecko_coin_id: v?.coingecko_coin_id ?? null, seenInCache: c.seen, sources: [...c.sources].join("+"),
  };
  if (row.coingecko_coin_id) accepted[c.mint] = row;
  else rejected.push({ mint: c.mint, ...row, reason: v ? "coingecko_coin_id yok (listelenmemiş / taklit olabilir)" : "tokens/multi yanıtında yok" });
}
writeFileSync(
  new URL("../src/bases.json", import.meta.url),
  JSON.stringify({ generatedAt: new Date().toISOString(), rule: "önbellekte hedef sembolle görülen VE tokens/multi'de coingecko_coin_id dolu", accepted, rejected }, null, 2) + "\n",
);
console.log(`\nKabul (${Object.keys(accepted).length}):`);
for (const [m, r] of Object.entries(accepted)) console.log(`  ${r.kind.padEnd(6)} ${r.symbol.padEnd(10)} ${m}  ${r.coingecko_coin_id}`);
console.log(`Ret (${rejected.length}):`);
for (const r of rejected) console.log(`  ${r.symbol.padEnd(10)} ${r.mint}  ${r.name.slice(0, 30)} — ${r.reason}`);
const missing = [...STABLE, ...LST, ...WRAPPED_BTC].filter((s) => !Object.values(accepted).some((a: any) => a.symbol.toUpperCase() === s));
console.log(`Önbellekte bulunamayan / doğrulanamayan hedefler: ${missing.join(", ")}`);
console.log(`Ağ çağrısı: ${cg.calls}`);
