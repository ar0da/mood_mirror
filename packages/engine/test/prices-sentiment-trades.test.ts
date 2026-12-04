import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Leg } from "../src/classify.ts";
import { enrich } from "../src/metrics.ts";
import { addDays, closeAt, type PriceSeries } from "../src/prices.ts";
import { zoneOf, type Sentiment } from "../src/sentiment.ts";
import { botSignal, windows, type Trade } from "../src/trades.ts";

function series(closes: Record<string, number>): PriceSeries {
  const days = Object.keys(closes).sort();
  return {
    mint: "m", status: "ok", closes: new Map(Object.entries(closes)), days,
    firstDay: days[0], lastDay: days.at(-1)!, covered: [days[0], days.at(-1)!], calls: 0, requests: 0,
  };
}

describe("prices", () => {
  const s = series({ "2025-01-01": 1, "2025-01-02": 2, "2025-01-05": 5 });

  it("addDays crosses month and year boundaries", () => {
    assert.equal(addDays("2024-12-31", 1), "2025-01-01");
    assert.equal(addDays("2025-03-01", -1), "2025-02-28");
  });
  it("closeAt returns the exact day's close", () => assert.deepEqual(closeAt(s, "2025-01-02"), { close: 2, staleDays: 0 }));
  it("closeAt falls back to the previous candle and reports staleness", () =>
    assert.deepEqual(closeAt(s, "2025-01-04"), { close: 2, staleDays: 2 }));
  it("closeAt returns null before the first candle", () => assert.equal(closeAt(s, "2024-12-31"), null));
});

describe("enrich with an explicit `now` (profiles built as of a date)", () => {
  const leg: Leg = {
    side: "buy", token: "m", priceUsd: 1, amount: 1, volumeUsd: 1, ts: "2025-03-01T10:00:00Z", day: "2025-03-01",
    txHash: "tx", source: "single", counterToken: "SOL", pool: null,
  };
  const sent: Sentiment = { byDay: new Map(), first: "", last: "", points: 0, labelMismatch: 0, labelMismatchExamples: [] };
  const prices = new Map([["m", series({ "2025-02-28": 1, "2025-03-31": 2 })]]);

  it("computes r30 when 30 days have passed by `now`", () => {
    const [e] = enrich([leg], sent, prices, new Date("2025-04-15T00:00:00Z"));
    assert.equal(e.r30, 1);
    assert.equal(e.pendingFuture, false);
  });
  it("leaves r30 null when 30 days have not passed by `now`", () => {
    const [e] = enrich([leg], sent, prices, new Date("2025-03-20T00:00:00Z"));
    assert.equal(e.r30, null);
    assert.equal(e.pendingFuture, true);
  });
});

describe("zoneOf (Fear & Greed, context line only)", () => {
  it("maps boundaries", () => {
    assert.equal(zoneOf(24), "asiri_korku");
    assert.equal(zoneOf(25), "korku");
    assert.equal(zoneOf(45), "notr");
    assert.equal(zoneOf(55), "notr");
    assert.equal(zoneOf(56), "acgozluluk");
    assert.equal(zoneOf(75), "acgozluluk");
    assert.equal(zoneOf(76), "asiri_acgozluluk");
  });
});

describe("trades", () => {
  const DAY = 86_400_000;
  it("windows are anchored at the start, newest first, and the last one ends at `end`", () => {
    const start = Date.UTC(2025, 0, 1);
    const end = start + 65 * DAY;
    const w = windows(30, start, end);
    assert.deepEqual(w, [
      [start + 60 * DAY, end],
      [start + 30 * DAY, start + 60 * DAY],
      [start, start + 30 * DAY],
    ]);
  });

  it("the default newest window ends on a 10-minute boundary at least 1 minute ago (stable cache key)", () => {
    const [[, end]] = windows();
    assert.equal(end % (10 * 60_000), 0);
    assert.ok(end <= Date.now() - 60_000);
    assert.ok(end > Date.now() - 11 * 60_000);
  });

  it("botSignal flags wallets whose transactions are mostly under a minute apart", () => {
    const mk = (i: number, ms: number) => ({ tx_hash: `tx${i}`, block_timestamp: new Date(ms).toISOString() }) as Trade;
    const t0 = Date.UTC(2025, 0, 1);
    const fast = Array.from({ length: 40 }, (_, i) => mk(i, t0 + i * 10_000));
    const slow = Array.from({ length: 40 }, (_, i) => mk(i, t0 + i * 3_600_000));
    assert.equal(botSignal(fast).isBot, true);
    assert.equal(botSignal(slow).isBot, false);
  });
});
