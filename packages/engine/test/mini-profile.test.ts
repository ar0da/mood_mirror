import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { miniProfile } from "../src/panel.ts";
import type { SignalStat, Verdict } from "../src/personal.ts";
import type { Profile } from "../src/pipeline.ts";

function stat(key: "pump_s_20" | "yeni_pool_24", verdict: Verdict, medYes = -0.5, medNo = 0.2, nYes = 14, nNo = 19): SignalStat {
  return {
    key, verdict, diffPts: (medYes - medNo) * 100, nYes, nNo, q: 0.01, p: 0.01, medYes, medNo, lossYes: 0, lossNo: 0, lossDiffPts: 0,
    sufficient: verdict !== "insufficient",
  };
}
const ins = (k: "pump_s_20" | "yeni_pool_24") => stat(k, "insufficient");
function profile(pump: SignalStat, newPool: SignalStat = ins("yeni_pool_24"), isBot = false): Profile {
  return {
    version: 1, wallet: "W", builtAt: "", asOf: "", tradeCount: 100, buyCount: 50, firstTradeAt: null, lastTradeAt: null,
    capped: false, isBot, traderType: "no_clear_pattern", cgCalls: 0,
    stats: { pump, newPool, nBuys: 50, nBuysDedup: 40, nBuysWithR30: 33 },
  };
}

describe("miniProfile: popup label + strongest stat (pump and new pool weigh the same, D8)", () => {
  it("bot → label only, no stat", () => {
    const m = miniProfile(profile(stat("pump_s_20", "worse"), ins("yeni_pool_24"), true));
    assert.equal(m.label, "Bot-like activity");
    assert.match(m.line, /trades like a bot/);
  });

  it("pump worse → Pump chaser, with the panel's own wording", () => {
    const m = miniProfile(profile(stat("pump_s_20", "worse", -0.56, 0.45)));
    assert.equal(m.label, "Pump chaser");
    assert.equal(m.line, "When you bought after a pump like this, you were usually down 56% a month later. Your other buys: up 45%.");
    assert.equal(m.basis, "Based on 14 of your trades");
  });

  it("new pool worse counts too (traderTypeOf ignores it) → Early pool chaser", () => {
    const m = miniProfile(profile(stat("pump_s_20", "no_difference"), stat("yeni_pool_24", "worse", -0.9, -0.1)));
    assert.equal(m.label, "Early pool chaser");
    assert.match(m.line, /^Your buys in pools this new were usually down 90% a month later/);
  });

  it("both signals are findings → the one with the larger difference wins", () => {
    const m = miniProfile(profile(stat("pump_s_20", "worse", -0.3, 0.1), stat("yeni_pool_24", "better", 3.59, 0.05, 7, 25)));
    assert.equal(m.label, "Early pool hunter");
    assert.match(m.line, /up 359% a month later\. This style has worked for you\.$/);
  });

  it("pump better → Momentum rider", () => {
    assert.equal(miniProfile(profile(stat("pump_s_20", "better", 0.4, 0.05))).label, "Momentum rider");
  });

  it("both insufficient → Not enough history yet", () => {
    const m = miniProfile(profile(ins("pump_s_20")));
    assert.equal(m.label, "Not enough history yet");
    assert.match(m.line, /at least 5 of your buys/);
  });

  it("no finding but some data → No clear pattern", () => {
    const m = miniProfile(profile(stat("pump_s_20", "no_difference")));
    assert.equal(m.label, "No clear pattern");
    assert.match(m.line, /No pattern stands out/);
  });
});
