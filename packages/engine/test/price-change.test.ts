import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CgClient } from "../src/cg.ts";
import { getPriceChange } from "../src/price-change.ts";

const H = 3600;
const NOW = Date.UTC(2026, 11, 6, 12, 30, 0);
const nowS = NOW / 1000;
const hourStart = Math.floor(nowS / H) * H;
const SINCE = hourStart - 48 * H + 20 * 60; // a skip two days ago, 20 minutes into the hour

/** [start, o, h, l, close, vol], newest first as CoinGecko returns them. */
const candle = (start: number, close: number) => [start, close, close, close, close, 1];

interface Call { path: string; params: Record<string, unknown> }

function stubCg(o: { latest?: number[][] | null; before?: number[][] | null; status?: number }): CgClient & { calls: Call[] } {
  const calls: Call[] = [];
  const answer = (list: number[][] | null | undefined, path: string) => {
    if (o.status) return { ok: false, status: o.status, body: "upstream", fromCache: false, label: path };
    return list == null
      ? { ok: false, status: 404, body: { errors: [] }, fromCache: false, label: path }
      : { ok: true, status: 200, body: { data: { attributes: { ohlcv_list: list } } }, fromCache: false, label: path };
  };
  return {
    calls,
    async get(path: string, params: Record<string, unknown>) {
      calls.push({ path, params });
      if (!path.includes("/ohlcv/hour")) throw new Error(`unexpected ${path}`);
      return answer(params.before_timestamp == null ? o.latest : o.before, path);
    },
  } as unknown as CgClient & { calls: Call[] };
}

describe("getPriceChange", () => {
  it("token fell 40% since the skip → change −0.4", async () => {
    const cg = stubCg({
      latest: [candle(hourStart, 0.6), candle(hourStart - H, 0.7)],
      before: [candle(hourStart - 49 * H, 1.0), candle(hourStart - 50 * H, 0.9)],
    });
    const r = await getPriceChange(cg, "M", SINCE);
    assert.deepEqual(r && { priceThen: r.priceThen, priceNow: r.priceNow }, { priceThen: 1.0, priceNow: 0.6 });
    assert.ok(Math.abs(r!.change - -0.4) < 1e-12);
  });

  it("priceThen is the close of the last candle that closed at or before `since`, not the one in progress", async () => {
    // The candle starting at the skip's hour closes after the skip, so it must not be used even if CoinGecko returns it.
    const cg = stubCg({
      latest: [candle(hourStart, 2)],
      before: [candle(hourStart - 48 * H, 5), candle(hourStart - 49 * H, 1)],
    });
    const r = await getPriceChange(cg, "M", SINCE);
    assert.equal(r!.priceThen, 1);
    assert.equal(r!.change, 1);
  });

  it("asks for candles before the skip's hour boundary, so skips in the same hour share one cached request", async () => {
    const cg = stubCg({ latest: [candle(hourStart, 1)], before: [candle(hourStart - 49 * H, 1)] });
    await getPriceChange(cg, "M", SINCE);
    await getPriceChange(cg, "M", SINCE + 30 * 60);
    const befores = cg.calls.filter((c) => c.params.before_timestamp != null).map((c) => c.params.before_timestamp);
    assert.deepEqual(befores, [hourStart - 48 * H, hourStart - 48 * H]);
  });

  it("priceNow uses the same request as /context (aggregate 1, limit 30, usd), so both share the cache", async () => {
    const cg = stubCg({ latest: [candle(hourStart, 1)], before: [candle(hourStart - 49 * H, 1)] });
    await getPriceChange(cg, "M", SINCE);
    const latest = cg.calls.find((c) => c.params.before_timestamp == null)!;
    assert.equal(latest.path, "/onchain/networks/solana/tokens/M/ohlcv/hour");
    assert.deepEqual(latest.params, { aggregate: 1, limit: 30, currency: "usd" });
  });

  it("no OHLCV for the token (404) → null", async () => {
    assert.equal(await getPriceChange(stubCg({ latest: null, before: null }), "M", SINCE), null);
  });

  it("no candle within 6 h before the skip → null (no honest 'then' price)", async () => {
    const cg = stubCg({ latest: [candle(hourStart, 1)], before: [candle(hourStart - 56 * H, 1)] });
    assert.equal(await getPriceChange(cg, "M", SINCE), null);
  });

  it("upstream failure (5xx / 429) throws, so the API answers 503 rather than a wrong 'no data'", async () => {
    await assert.rejects(getPriceChange(stubCg({ status: 503 }), "M", SINCE));
  });
});
