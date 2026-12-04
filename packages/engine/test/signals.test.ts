import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EnrichedLeg } from "../src/metrics.ts";
import { computeSignals } from "../src/signals.ts";

function buy(i: number, ts: string): EnrichedLeg {
  return {
    side: "buy", token: `T${i}`, priceUsd: 1, amount: 1, volumeUsd: 1, ts, day: ts.slice(0, 10),
    txHash: `tx${i}`, source: "single", counterToken: "SOL", pool: null,
    fg: 50, zone: "notr", apiLabel: null, ohlcv: "ok", r7: null, r30: null, r30StaleDays: null,
    pump24: null, after30: null, isPumpBuy: null, pendingFuture: false,
  };
}

describe("computeSignals — hourly pump (primary signal, >+20% in the 24h before the buy)", () => {
  const legs = [
    buy(1, "2025-03-01T10:00:00Z"),
    buy(2, "2025-03-02T10:00:00Z"),
    buy(3, "2025-03-03T10:00:00Z"),
    buy(4, "2025-03-04T10:00:00Z"),
  ];
  const hourlyPump = new Map<EnrichedLeg, number | null>([
    [legs[0], 0.25],
    [legs[1], 0.2],
    [legs[2], -0.1],
    // legs[3]: no hourly data
  ]);
  const { buys } = computeSignals(legs, { tz: "UTC", hourlyPump });
  const flag = (i: number) => buys.find((b) => b.leg === legs[i])!.flags.pump_s_20;

  it("flags a buy after a >20% rise", () => assert.equal(flag(0), true));
  it("does not flag exactly +20% (strictly greater)", () => assert.equal(flag(1), false));
  it("does not flag a fall", () => assert.equal(flag(2), false));
  it("returns null when the 24h-before price is unknown", () => assert.equal(flag(3), null));
});
