import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CgClient } from "../src/cg.ts";
import { getTokenContext } from "../src/context.ts";

const H = 3600;
const NOW = new Date("2026-12-05T12:30:00Z");
const nowS = Math.floor(NOW.getTime() / 1000);
const hourStart = Math.floor(nowS / H) * H;

/** Hourly candles newest-first, as CoinGecko returns them: [start, o, h, l, close, vol]. */
const candles = (closes: Record<number, number>) =>
  Object.entries(closes)
    .map(([hoursAgo, c]) => [hourStart - Number(hoursAgo) * H, c, c, c, c, 1])
    .sort((a, b) => b[0] - a[0]);

function stubCg(o: { ohlcv?: number[][] | null; ohlcvStatus?: number; pools?: string[]; fg?: [number, number, string][] }): CgClient {
  return {
    async get(path: string) {
      if (path.includes("/ohlcv/hour")) {
        return o.ohlcv == null
          ? { ok: false, status: o.ohlcvStatus ?? 404, body: { errors: [] }, fromCache: false, label: path }
          : { ok: true, status: 200, body: { data: { attributes: { ohlcv_list: o.ohlcv } } }, fromCache: false, label: path };
      }
      if (path.endsWith("/pools")) {
        const data = (o.pools ?? []).map((t) => ({ attributes: { pool_created_at: t } }));
        return { ok: true, status: 200, body: { data }, fromCache: false, label: path };
      }
      if (path.includes("fear_and_greed")) {
        return { ok: true, status: 200, body: { fear_and_greed: o.fg ?? [] }, fromCache: false, label: path };
      }
      throw new Error(`unexpected ${path}`);
    },
  } as unknown as CgClient;
}

const iso = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString();

describe("getTokenContext", () => {
  it("no ohlcv → change24h null, pumped null", async () => {
    const c = await getTokenContext(stubCg({ ohlcv: null }), "M", NOW);
    assert.equal(c.change24h, null);
    assert.equal(c.pumped, null);
  });

  it("no ohlcv for the token (400 / 422) → change24h null, not an error", async () => {
    for (const status of [400, 422]) {
      const c = await getTokenContext(stubCg({ ohlcv: null, ohlcvStatus: status }), "M", NOW);
      assert.equal(c.change24h, null, `status ${status}`);
    }
  });

  it("CoinGecko failing (bad key, rate limit after retries, server error, network) → throws, so the API answers 503", async () => {
    for (const status of [401, 429, 500, 0]) {
      await assert.rejects(getTokenContext(stubCg({ ohlcv: null, ohlcvStatus: status }), "M", NOW), /ohlcv_hour HTTP/, `status ${status}`);
    }
  });

  it("+25% over 24h → pumped", async () => {
    const c = await getTokenContext(stubCg({ ohlcv: candles({ 0: 1.25, 12: 1.1, 24: 1.0, 25: 0.9 }) }), "M", NOW);
    assert.ok(Math.abs(c.change24h! - 0.25) < 1e-12);
    assert.equal(c.pumped, true);
  });

  it("+20% exactly → not pumped (strictly greater)", async () => {
    const c = await getTokenContext(stubCg({ ohlcv: candles({ 0: 1.2, 24: 1.0 }) }), "M", NOW);
    assert.equal(c.pumped, false);
  });

  it("uses the nearest earlier candle when the exact 24h candle is missing", async () => {
    const c = await getTokenContext(stubCg({ ohlcv: candles({ 0: 2, 27: 1 }) }), "M", NOW);
    assert.ok(Math.abs(c.change24h! - 1) < 1e-12);
  });

  it("stale 24h reference (more than 6h before the target) → null", async () => {
    const c = await getTokenContext(stubCg({ ohlcv: candles({ 0: 2, 31: 1 }) }), "M", NOW);
    assert.equal(c.change24h, null);
  });

  it("stale current price (no candle in the last 6h) → null", async () => {
    const c = await getTokenContext(stubCg({ ohlcv: candles({ 8: 2, 32: 1 }) }), "M", NOW);
    assert.equal(c.change24h, null);
  });

  it("oldest pool younger than 24h → new pool (D7)", async () => {
    const c = await getTokenContext(stubCg({ ohlcv: null, pools: [iso(1), iso(3)] }), "M", NOW);
    assert.equal(c.isNewPool, true);
    assert.equal(c.oldestPoolCreatedAt, iso(3));
  });

  it("a fresh pool on an old token is not a new pool (D7)", async () => {
    const c = await getTokenContext(stubCg({ ohlcv: null, pools: [iso(1), iso(24 * 30)] }), "M", NOW);
    assert.equal(c.isNewPool, false);
  });

  it("no pools → isNewPool null", async () => {
    const c = await getTokenContext(stubCg({ ohlcv: null, pools: [] }), "M", NOW);
    assert.equal(c.isNewPool, null);
  });

  it("Fear & Greed: latest published day, with a readable label", async () => {
    const d1 = Date.UTC(2026, 11, 3), d2 = Date.UTC(2026, 11, 4);
    const c = await getTokenContext(stubCg({ ohlcv: null, fg: [[d1, 40, "fear"], [d2, 62, "greed"]] }), "M", NOW);
    assert.deepEqual(c.fearGreed, { value: 62, label: "Greed", day: "2026-12-04" });
  });
});
