import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SEED_AGGREGATES } from "@mood-mirror/engine/aggregate";
import type { TokenContext } from "@mood-mirror/engine/context";
import type { Profile } from "@mood-mirror/engine/pipeline";
import { createApp, type AppDeps, type JobState } from "../src/app.ts";

const WALLET = "1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w";
const MINT = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const EXT = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";

const profile = {
  version: 1, wallet: WALLET, builtAt: "", asOf: "", tradeCount: 1, buyCount: 1, firstTradeAt: null, lastTradeAt: null,
  capped: false, isBot: false, traderType: "pump_chaser", cgCalls: 0,
  stats: {
    nBuys: 1, nBuysDedup: 1, nBuysWithR30: 1,
    pump: { key: "pump_s_20", verdict: "worse", diffPts: -101.1, nYes: 14, nNo: 19, q: 0.0065, p: 0.0065, medYes: 0, medNo: 0, lossYes: 0, lossNo: 0, lossDiffPts: 0, sufficient: true },
    newPool: { key: "yeni_pool_24", verdict: "insufficient", diffPts: null, nYes: 0, nNo: 0, q: null, p: null, medYes: null, medNo: null, lossYes: null, lossNo: null, lossDiffPts: null, sufficient: false },
  },
} as unknown as Profile;

const ctx: TokenContext = {
  mint: MINT, asOf: "", change24h: 0.31, pumped: true, oldestPoolCreatedAt: null, isNewPool: false,
  fearGreed: { value: 62, label: "Greed", day: "2026-12-04" },
};

function app(state: JobState, over: Partial<AppDeps> = {}) {
  return createApp({
    jobs: { get: () => state },
    context: async () => ctx,
    priceChange: async () => null,
    contribute: () => ({ status: 404 }),
    aggregates: () => SEED_AGGREGATES,
    health: () => ({ ok: true, coingecko: { callsSinceBoot: 3 } }),
    allowedOrigins: [EXT],
    websiteOrigin: "https://ar0da.github.io",
    ...over,
  });
}

describe("API", () => {
  it("invalid wallet → 400", async () => {
    const r = await app({ status: "building", step: null, startedAt: "" }).request("/profile/not-a-wallet!");
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), { error: "invalid_wallet" });
  });

  it("202 while building (includes step)", async () => {
    const r = await app({ status: "building", step: "hourly", startedAt: "2026-12-05T10:00:00.000Z" }).request(`/profile/${WALLET}`);
    assert.equal(r.status, 202);
    assert.deepEqual(await r.json(), { status: "building", step: "hourly", startedAt: "2026-12-05T10:00:00.000Z" });
  });

  it("ready → 200 Profile", async () => {
    const r = await app({ status: "ready", profile }).request(`/profile/${WALLET}`);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).traderType, "pump_chaser");
  });

  it("upstream error → 503 with retryAfter", async () => {
    const r = await app({ status: "error", message: "HTTP 429" }).request(`/profile/${WALLET}`);
    assert.equal(r.status, 503);
    assert.deepEqual(await r.json(), { error: "upstream", retryAfter: 30 });
  });

  it("context: invalid mint → 400, valid → 200, failure → 503", async () => {
    assert.equal((await app({ status: "ready", profile }).request("/context/xyz")).status, 400);
    const ok = await app({ status: "ready", profile }).request(`/context/${MINT}`);
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).pumped, true);
    const bad = await app({ status: "ready", profile }, { context: async () => { throw new Error("boom"); } }).request(`/context/${MINT}`);
    assert.equal(bad.status, 503);
  });

  it("panel without wallet → no_wallet payload", async () => {
    const r = await app({ status: "ready", profile }).request(`/panel?mint=${MINT}`);
    assert.equal(r.status, 200);
    const p = await r.json();
    assert.equal(p.status, "no_wallet");
    assert.equal(p.attribution, "Data by CoinGecko API");
  });

  it("panel with a ready profile → personal finding and interstitial", async () => {
    const p = await (await app({ status: "ready", profile }).request(`/panel?wallet=${WALLET}&mint=${MINT}`)).json();
    assert.equal(p.status, "ready");
    assert.equal(p.interstitial, true);
    assert.ok(p.lines.some((l: { kind: string }) => l.kind === "pump"));
  });

  it("panel while building → building payload", async () => {
    const p = await (await app({ status: "building", step: null, startedAt: "" }).request(`/panel?wallet=${WALLET}&mint=${MINT}`)).json();
    assert.equal(p.status, "building");
  });

  it("panel: invalid mint or wallet → 400; profile error → 503", async () => {
    assert.equal((await app({ status: "ready", profile }).request(`/panel?mint=bad`)).status, 400);
    assert.equal((await app({ status: "ready", profile }).request(`/panel?wallet=bad&mint=${MINT}`)).status, 400);
    assert.equal((await app({ status: "error", message: "x" }).request(`/panel?wallet=${WALLET}&mint=${MINT}`)).status, 503);
  });

  it("panel cold start uses live aggregate", async () => {
    const insufficientProfile = {
      ...profile,
      stats: {
        ...profile.stats,
        pump: { ...profile.stats.pump, verdict: "insufficient", diffPts: null, nYes: 2, nNo: 3, sufficient: false },
      },
    } as unknown as Profile;

    const liveAgg = {
      pump: { ...SEED_AGGREGATES.pump, wallets: 56, fromWebsite: 1 },
      newPool: SEED_AGGREGATES.newPool,
    };
    const r = await app(
      { status: "ready", profile: insufficientProfile },
      { aggregates: () => liveAgg },
    ).request(`/panel?wallet=${WALLET}&mint=${MINT}`);
    assert.equal(r.status, 200);
    const p = await r.json();
    const coldStart = p.lines.find((l: { kind: string }) => l.kind === "cold_start");
    assert.ok(coldStart, "expected cold_start line");
    assert.match(coldStart.text, /Across the 56 traders/);
    assert.ok(coldStart.details.some((d: string) => d.includes("55 from our research runs, 1 from website users.")));

    // Seed-only output is unchanged ("Across the 55 traders", no website split).
    const seedRes = await app({ status: "ready", profile: insufficientProfile }).request(`/panel?wallet=${WALLET}&mint=${MINT}`);
    assert.equal(seedRes.status, 200);
    const seedColdStart = (await seedRes.json()).lines.find((l: { kind: string }) => l.kind === "cold_start");
    assert.ok(seedColdStart, "expected seed cold_start line");
    assert.match(seedColdStart.text, /Across the 55 traders/);
    assert.ok(!seedColdStart.details.some((d: string) => d.includes("from website users")));
  });

  it("POST /contribute returns fresh wallet counts after recomputing aggregate", async () => {
    let agg = SEED_AGGREGATES;
    const a = app(
      { status: "ready", profile },
      {
        contribute: () => {
          agg = {
            pump: { ...SEED_AGGREGATES.pump, wallets: SEED_AGGREGATES.pump.wallets + 1, fromWebsite: 1 },
            newPool: { ...SEED_AGGREGATES.newPool, wallets: SEED_AGGREGATES.newPool.wallets + 1, fromWebsite: 1 },
          };
          return { status: 200, added: true };
        },
        aggregates: () => agg,
      },
    );
    const r = await a.request(`/contribute/${WALLET}`, {
      method: "POST",
      headers: { Origin: "https://ar0da.github.io", "Content-Type": "application/json" },
    });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), {
      added: true,
      wallets: {
        pump: SEED_AGGREGATES.pump.wallets + 1,
        newPool: SEED_AGGREGATES.newPool.wallets + 1,
      },
    });
  });

  it("CORS header only for allowed origin", async () => {
    const a = app({ status: "ready", profile });
    const ok = await a.request(`/context/${MINT}`, { headers: { Origin: EXT } });
    assert.equal(ok.headers.get("access-control-allow-origin"), EXT);
    const no = await a.request(`/context/${MINT}`, { headers: { Origin: "https://evil.example" } });
    assert.equal(no.headers.get("access-control-allow-origin"), null);
  });

  it("61st request in a minute → 429; /health is exempt", async () => {
    const a = app({ status: "ready", profile });
    const h = { "x-forwarded-for": "1.2.3.4" };
    for (let i = 0; i < 60; i++) assert.equal((await a.request(`/context/${MINT}`, { headers: h })).status, 200);
    assert.equal((await a.request(`/context/${MINT}`, { headers: h })).status, 429);
    assert.equal((await a.request("/health", { headers: h })).status, 200);
    assert.equal((await a.request(`/context/${MINT}`, { headers: { "x-forwarded-for": "5.6.7.8" } })).status, 200);
  });

  it("/health returns the health object and never the key", async () => {
    // Built at runtime so no key-shaped literal is committed (the pre-commit hook blocks those).
    process.env.COINGECKO_API_KEY = ["CG", "fakekeyforhealthtest00000"].join("-");
    const r = await app({ status: "ready", profile }).request("/health");
    const text = await r.text();
    assert.equal(r.status, 200);
    assert.deepEqual(JSON.parse(text), { ok: true, coingecko: { callsSinceBoot: 3 } });
    assert.ok(!text.includes(process.env.COINGECKO_API_KEY));
  });
});

describe("GET /price-change", () => {
  const NOW = Date.UTC(2026, 11, 6, 12, 0, 0);
  const SINCE = NOW / 1000 - 2 * 86_400;
  const change = { priceThen: 1, priceNow: 0.6, change: -0.4 };
  const pc = (over: Partial<AppDeps> = {}) => app({ status: "building", step: null, startedAt: "" }, { now: () => NOW, ...over });

  it("valid mint and since → 200 { priceThen, priceNow, change }, passing both to the engine", async () => {
    const seen: [string, number][] = [];
    const r = await pc({ priceChange: async (m, s) => (seen.push([m, s]), change) }).request(`/price-change?mint=${MINT}&since=${SINCE}`);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), change);
    assert.deepEqual(seen, [[MINT, SINCE]]);
  });

  it("invalid or missing mint → 400 invalid_mint", async () => {
    for (const q of [`since=${SINCE}`, `mint=nope&since=${SINCE}`]) {
      const r = await pc({ priceChange: async () => change }).request(`/price-change?${q}`);
      assert.equal(r.status, 400, q);
      assert.deepEqual(await r.json(), { error: "invalid_mint" });
    }
  });

  it("since missing, not a whole number of seconds, before 2020 or in the future → 400 invalid_since", async () => {
    const future = NOW / 1000 + 3600;
    for (const s of ["", "abc", "1.5", String(SINCE * 1000), "1500000000", String(future), "-1"]) {
      const r = await pc({ priceChange: async () => change }).request(`/price-change?mint=${MINT}&since=${s}`);
      assert.equal(r.status, 400, s);
      assert.deepEqual(await r.json(), { error: "invalid_since" });
    }
  });

  it("no price data → 404 no_data; upstream failure → 503 with retryAfter", async () => {
    const none = await pc({ priceChange: async () => null }).request(`/price-change?mint=${MINT}&since=${SINCE}`);
    assert.equal(none.status, 404);
    assert.deepEqual(await none.json(), { error: "no_data" });
    const down = await pc({ priceChange: async () => { throw new Error("x"); } }).request(`/price-change?mint=${MINT}&since=${SINCE}`);
    assert.equal(down.status, 503);
    assert.deepEqual(await down.json(), { error: "upstream", retryAfter: 30 });
  });
});
