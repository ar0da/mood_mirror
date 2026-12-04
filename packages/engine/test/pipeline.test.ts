import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hourStore } from "../src/hourly.ts";
import type { PersonalStats, SignalStat, Verdict } from "../src/personal.ts";
import { resetStores, traderTypeOf } from "../src/pipeline.ts";
import { poolCreated } from "../src/pools.ts";
import { priceStore } from "../src/prices.ts";

function stat(verdict: Verdict): SignalStat {
  return {
    key: "pump_s_20", verdict, q: 0.01, nYes: 8, nNo: 8, medYes: 0, medNo: 0, diffPts: 0,
    lossYes: 0, lossNo: 0, lossDiffPts: 0, p: 0.01, sufficient: verdict !== "insufficient",
  };
}
const stats = (pump: Verdict, newPool: Verdict): PersonalStats => ({
  pump: stat(pump), newPool: { ...stat(newPool), key: "yeni_pool_24" }, nBuys: 20, nBuysDedup: 16, nBuysWithR30: 16,
});

describe("traderTypeOf", () => {
  it("bot_like wins over everything", () => assert.equal(traderTypeOf(stats("worse", "better"), true), "bot_like"));
  it("pump_chaser when the pump verdict is worse", () => assert.equal(traderTypeOf(stats("worse", "better"), false), "pump_chaser"));
  it("momentum_rider when the pump verdict is better", () => assert.equal(traderTypeOf(stats("better", "better"), false), "momentum_rider"));
  it("new_pool_hunter when only the new-pool verdict is better", () =>
    assert.equal(traderTypeOf(stats("no_difference", "better"), false), "new_pool_hunter"));
  it("not_enough_data when both are insufficient", () =>
    assert.equal(traderTypeOf(stats("insufficient", "insufficient"), false), "not_enough_data"));
  it("no_clear_pattern otherwise", () => {
    assert.equal(traderTypeOf(stats("no_difference", "no_difference"), false), "no_clear_pattern");
    assert.equal(traderTypeOf(stats("insufficient", "worse"), false), "no_clear_pattern");
  });
});

describe("resetStores", () => {
  it("empties the price, hourly and pool stores (0.5 GB RAM, D3)", () => {
    priceStore.set("m", {} as never);
    hourStore.set("m", {} as never);
    poolCreated.set("p", 1);
    resetStores();
    assert.equal(priceStore.size, 0);
    assert.equal(hourStore.size, 0);
    assert.equal(poolCreated.size, 0);
  });
});
