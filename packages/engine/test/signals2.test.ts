import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDays } from "../src/prices.ts";
import type { FgDay } from "../src/sentiment.ts";
import {
  fgChange7d, fgPercentile, FG_CHANGE_7D_MIN, FG_PERCENTILE_TOP, holdersGrowthBefore, sizeSpikeFlags, SIZE_SPIKE_X, tokenGreedFlags,
} from "../src/signals2.ts";

function fgSeries(start: string, values: number[]): Map<string, FgDay> {
  return new Map(values.map((v, i) => [addDays(start, i), { value: v, apiLabel: null, zone: "notr" } as FgDay]));
}

describe("pre-registered thresholds (SINYAL-TESTI-2)", () => {
  it("are fixed", () => {
    assert.equal(FG_PERCENTILE_TOP, 0.8);
    assert.equal(FG_CHANGE_7D_MIN, 15);
    assert.equal(SIZE_SPIKE_X, 3);
  });
});

describe("fgPercentile: share of the 90 days ending on the buy day with a value ≤ that day's value", () => {
  const values = Array.from({ length: 90 }, (_, i) => i + 1); // 1..90, last day = 90
  const s = fgSeries("2025-01-01", values);
  const last = addDays("2025-01-01", 89);
  it("top of the window → 1", () => assert.equal(fgPercentile(s, last), 1));
  it("middle value", () => {
    const m = fgSeries("2025-01-01", [...values.slice(0, 89), 45]);
    assert.equal(fgPercentile(m, last), 46 / 90); // days 1..45 plus the buy day itself
  });
  it("null with fewer than 60 days of data in the window", () => {
    assert.equal(fgPercentile(fgSeries("2025-01-01", values.slice(0, 59)), addDays("2025-01-01", 58)), null);
  });
  it("null when the buy day has no value", () => assert.equal(fgPercentile(s, "2026-01-01"), null));
});

describe("fgChange7d", () => {
  const s = fgSeries("2025-01-01", [30, 31, 32, 33, 34, 35, 36, 50]);
  it("value on the day minus value 7 days earlier", () => assert.equal(fgChange7d(s, "2025-01-08"), 20));
  it("null when either day is missing", () => assert.equal(fgChange7d(s, "2025-01-05"), null));
});

describe("sizeSpikeFlags: buy USD > 3 × the user's own median buy", () => {
  it("flags only buys above 3 × median; null for unknown size", () => {
    assert.deepEqual(sizeSpikeFlags([10, 10, 10, 31, 30, null]), [false, false, false, true, false, null]);
  });
  it("all null when no sizes are known", () => assert.deepEqual(sizeSpikeFlags([null, null]), [null, null]));
});

describe("holdersGrowthBefore: growth between the last two holder points strictly before the buy day", () => {
  const series: [string, number][] = [
    ["2025-01-01T00:00:00.000Z", 100],
    ["2025-01-08T00:00:00.000Z", 150],
    ["2025-01-15T00:00:00.000Z", 300],
  ];
  it("uses points before the buy day", () => assert.equal(holdersGrowthBefore(series, "2025-01-10"), 0.5));
  it("a point on the buy day is not used (it may include the buy)", () => assert.equal(holdersGrowthBefore(series, "2025-01-15"), 0.5));
  it("null with fewer than two earlier points", () => assert.equal(holdersGrowthBefore(series, "2025-01-05"), null));
});

describe("tokenGreedFlags: per-user top quartile of the mean percentile rank of available components", () => {
  it("flags the top quarter", () => {
    const comps = [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 8]];
    assert.deepEqual(tokenGreedFlags(comps, 2), [false, false, false, false, false, false, true, true]);
  });
  it("buys with too few components are null and do not shape the ranks", () => {
    const comps = [[1, null], [1, 1], [2, 2], [3, 3], [4, 4]];
    const f = tokenGreedFlags(comps, 2);
    assert.equal(f[0], null);
    assert.deepEqual(f.slice(1), [false, false, false, true]);
  });
  it("a component missing for one buy is averaged over the rest", () => {
    const comps = [[1, 1, null], [2, 2, 2], [3, 3, 3], [4, 4, 4]];
    assert.deepEqual(tokenGreedFlags(comps, 2), [false, false, false, true]);
  });
  it("all null when fewer than 4 buys have a score", () => assert.deepEqual(tokenGreedFlags([[1, 1], [2, 2], [3, 3]], 2), [null, null, null]));
});
