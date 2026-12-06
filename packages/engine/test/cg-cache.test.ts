import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { CgClient, ttlMs, type CacheEntry, type CacheStore } from "../src/cg.ts";

const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const H = 3_600_000;
const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 16); // trades `to` format: YYYY-MM-DDTHH:MM
const sec = (ms: number) => Math.floor(ms / 1000);

describe("ttlMs", () => {
  it("trades: a window that ended more than 1 h ago never expires", () => {
    assert.equal(ttlMs(`/onchain/networks/solana/wallets/W/trades?from=x&to=${fmt(NOW - 2 * H)}`, "trades", NOW), Infinity);
  });
  it("trades: the window ending within the last hour expires after 10 min", () => {
    assert.equal(ttlMs(`/onchain/networks/solana/wallets/W/trades?from=x&to=${fmt(NOW - 10 * 60_000)}`, "trades", NOW), 10 * 60_000);
  });
  it("ohlcv_hour: candles before a timestamp older than 2 h never expire", () => {
    assert.equal(ttlMs(`/onchain/networks/solana/tokens/M/ohlcv/hour?before_timestamp=${sec(NOW - 3 * H)}`, "ohlcv_hour", NOW), Infinity);
  });
  it("ohlcv_hour: latest or recent candles expire after 5 min", () => {
    assert.equal(ttlMs(`/onchain/networks/solana/tokens/M/ohlcv/hour?limit=30`, "ohlcv_hour", NOW), 5 * 60_000);
    assert.equal(ttlMs(`/onchain/networks/solana/tokens/M/ohlcv/hour?before_timestamp=${sec(NOW - H)}`, "ohlcv_hour", NOW), 5 * 60_000);
  });
  it("ohlcv (day): before a timestamp older than 2 days never expires, otherwise 6 h", () => {
    assert.equal(ttlMs(`/onchain/networks/solana/tokens/M/ohlcv/day?before_timestamp=${sec(NOW - 3 * 24 * H)}`, "ohlcv", NOW), Infinity);
    assert.equal(ttlMs(`/onchain/networks/solana/tokens/M/ohlcv/day?before_timestamp=${sec(NOW - H)}`, "ohlcv", NOW), 6 * H);
  });
  it("pools never expire; sentiment 6 h; pnl and discovery 24 h", () => {
    assert.equal(ttlMs("/onchain/networks/solana/pools/multi/A,B", "pools", NOW), Infinity);
    assert.equal(ttlMs("/global/fear_and_greed_chart?days=max", "sentiment", NOW), 6 * H);
    assert.equal(ttlMs("/onchain/wallets/W/pnl", "pnl", NOW), 24 * H);
    assert.equal(ttlMs("/coins/bonk", "discovery", NOW), 24 * H);
  });
});

class MemCache implements CacheStore {
  m = new Map<string, CacheEntry>();
  get(k: string) {
    return this.m.get(k) ?? null;
  }
  set(k: string, e: CacheEntry) {
    this.m.set(k, e);
  }
}

describe("CgClient with a CacheStore", () => {
  const realFetch = globalThis.fetch;
  let fetchCalls: string[];
  beforeEach(() => {
    process.env.COINGECKO_API_KEY = "test-key";
    fetchCalls = [];
    globalThis.fetch = (async (url: string) => {
      fetchCalls.push(String(url));
      return new Response(JSON.stringify({ fresh: true }), { status: 200 });
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const label = "/onchain/networks/solana/pools/multi/A";

  it("serves a fresh hit without calling fetch", async () => {
    const cache = new MemCache();
    cache.set(label, { status: 200, body: { cached: true }, fetchedAt: Date.now() });
    const cg = new CgClient(10, cache, 0);
    const r = await cg.get("/onchain/networks/solana/pools/multi/A", {}, "pools");
    assert.deepEqual(r.body, { cached: true });
    assert.equal(r.fromCache, true);
    assert.equal(fetchCalls.length, 0);
  });

  it("refetches a cached 404 older than 1 h, even for a never-expiring category", async () => {
    const cache = new MemCache();
    cache.set(label, { status: 404, body: { error: "nf" }, fetchedAt: Date.now() - 2 * H });
    const cg = new CgClient(10, cache, 0);
    const r = await cg.get("/onchain/networks/solana/pools/multi/A", {}, "pools");
    assert.equal(fetchCalls.length, 1);
    assert.deepEqual(r.body, { fresh: true });
    assert.equal(cache.get(label)!.status, 200);
  });

  it("reports each network call through onNetworkCall, not cache hits", async () => {
    const cache = new MemCache();
    const cg = new CgClient(10, cache, 0);
    let n = 0;
    cg.onNetworkCall = () => n++;
    await cg.get("/onchain/networks/solana/pools/multi/A", {}, "pools");
    await cg.get("/onchain/networks/solana/pools/multi/A", {}, "pools");
    assert.equal(n, 1);
  });

  it("keeps the minimum gap between concurrent calls and sends them in call order", async () => {
    const GAP = 40;
    const sent: { url: string; at: number }[] = [];
    globalThis.fetch = (async (url: string) => {
      sent.push({ url: String(url), at: performance.now() });
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    const cg = new CgClient(10, new MemCache(), GAP);
    await Promise.all(["A", "B", "C", "D", "E"].map((p) => cg.get(`/onchain/networks/solana/pools/multi/${p}`, {}, "pools")));
    assert.deepEqual(sent.map((s) => s.url.at(-1)), ["A", "B", "C", "D", "E"]);
    // Slots follow a fixed schedule, so one late timer shortens the next measured gap; the k-th call is still ≥ k gaps in.
    const offsets = sent.map((s) => s.at - sent[0]!.at);
    assert.ok(offsets.every((o, k) => o >= k * GAP - 2), `offsets ${offsets.map((o) => o.toFixed(0)).join(", ")} ms`);
  });
});
