import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EnrichedLeg } from "../src/metrics.ts";
import { dedupFirstPerTokenDay, MIN_DIFF_PTS, personalStats, SIG_Q, verdictOf } from "../src/personal.ts";
import type { BuySignals, SignalKey } from "../src/signals.ts";
import type { Comparison } from "../src/stats.ts";

let n = 0;
function buy(token: string, ts: string, r30: number | null, flags: Partial<Record<SignalKey, boolean | null>> = {}): BuySignals {
  n++;
  const leg = {
    side: "buy", token, priceUsd: 1, amount: 1, volumeUsd: 1, ts, day: ts.slice(0, 10), txHash: `tx${n}`,
    source: "single", counterToken: "SOL", pool: null, fg: null, zone: null, apiLabel: null, ohlcv: "ok",
    r7: null, r30, r30StaleDays: 0, pump24: null, after30: null, isPumpBuy: null, pendingFuture: false,
  } as EnrichedLeg;
  return {
    leg,
    flags: { pump_s_20: null, yeni_pool_24: null, ...flags } as Record<SignalKey, boolean | null>,
    pumpHourly: null, poolAgeHours: null, localHour: 12,
  };
}

function cmp(over: Partial<Comparison>): Comparison {
  return {
    nYes: 10, nNo: 10, medYes: 0, medNo: 0, diffPts: 0, lossYes: 0, lossNo: 0, lossDiffPts: 0, p: 0.01, sufficient: true,
    ...over,
  };
}

describe("dedupFirstPerTokenDay", () => {
  it("keeps the earliest buy per token per UTC day", () => {
    const late = buy("T1", "2025-03-01T15:00:00Z", 0.1);
    const early = buy("T1", "2025-03-01T10:00:00Z", 0.2);
    const out = dedupFirstPerTokenDay([late, early]);
    assert.deepEqual(out, [early]);
  });
  it("keeps one buy per day for the same token on different days", () => {
    const out = dedupFirstPerTokenDay([buy("T1", "2025-03-01T10:00:00Z", 0), buy("T1", "2025-03-02T10:00:00Z", 0)]);
    assert.equal(out.length, 2);
  });
  it("keeps different tokens on the same day", () => {
    const out = dedupFirstPerTokenDay([buy("T1", "2025-03-01T10:00:00Z", 0), buy("T2", "2025-03-01T10:00:00Z", 0)]);
    assert.equal(out.length, 2);
  });
});

describe("verdictOf (owner rule: q < 0.10 AND n ≥ 5 both groups AND |diff| ≥ 10 points)", () => {
  it("uses the decided thresholds", () => {
    assert.equal(SIG_Q, 0.1);
    assert.equal(MIN_DIFF_PTS, 10);
  });
  it("insufficient when a group has n < 5", () => assert.equal(verdictOf(cmp({ nYes: 4, sufficient: false }), 0.01), "insufficient"));
  it("worse", () => assert.equal(verdictOf(cmp({ diffPts: -30 }), 0.05), "worse"));
  it("better", () => assert.equal(verdictOf(cmp({ diffPts: 40 }), 0.05), "better"));
  it("no_difference when q ≥ 0.10", () => {
    assert.equal(verdictOf(cmp({ diffPts: -30 }), 0.2), "no_difference");
    assert.equal(verdictOf(cmp({ diffPts: -30 }), 0.1), "no_difference");
  });
  it("no_difference when q is null", () => assert.equal(verdictOf(cmp({ diffPts: -30 }), null), "no_difference"));
  it("no_difference when |diff| < 10 even if significant", () => assert.equal(verdictOf(cmp({ diffPts: -9.9 }), 0.01), "no_difference"));
  it("|diff| = 10 counts (inclusive)", () => {
    assert.equal(verdictOf(cmp({ diffPts: -10 }), 0.01), "worse");
    assert.equal(verdictOf(cmp({ diffPts: 10 }), 0.01), "better");
  });
});

describe("personalStats", () => {
  const flagged = [-0.8, -0.7, -0.6, -0.5, -0.4, -0.3, -0.2, -0.1].map((r, i) =>
    buy(`P${i}`, `2025-03-${String(i + 1).padStart(2, "0")}T10:00:00Z`, r, { pump_s_20: true }));
  const other = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8].map((r, i) =>
    buy(`O${i}`, `2025-04-${String(i + 1).padStart(2, "0")}T10:00:00Z`, r, { pump_s_20: false }));

  it("finds a worse pump pattern; new pool insufficient; BH family of one", () => {
    const s = personalStats([...flagged, ...other], 1);
    assert.equal(s.pump.key, "pump_s_20");
    assert.equal(s.pump.verdict, "worse");
    assert.equal(s.newPool.key, "yeni_pool_24");
    assert.equal(s.newPool.verdict, "insufficient");
    assert.equal(s.pump.q, s.pump.p);
    assert.equal(s.nBuys, 16);
    assert.equal(s.nBuysDedup, 16);
    assert.equal(s.nBuysWithR30, 16);
  });

  it("de-duplicates before comparing", () => {
    const repeat = buy("P0", "2025-03-01T18:00:00Z", -0.9, { pump_s_20: true });
    const s = personalStats([...flagged, ...other, repeat], 1);
    assert.equal(s.nBuys, 17);
    assert.equal(s.nBuysDedup, 16);
    assert.equal(s.pump.nYes, 8);
  });

  it("does not count buys without r30", () => {
    const noR = buy("X", "2025-05-01T10:00:00Z", null, { pump_s_20: true });
    const s = personalStats([...flagged, ...other, noR], 1);
    assert.equal(s.pump.nYes, 8);
    assert.equal(s.nBuysWithR30, 16);
  });
});
