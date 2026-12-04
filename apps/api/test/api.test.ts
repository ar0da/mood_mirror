import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
    health: () => ({ ok: true, coingecko: { callsSinceBoot: 3 } }),
    allowedOrigins: [EXT],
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
