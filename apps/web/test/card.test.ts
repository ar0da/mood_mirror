import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SignalStat, Verdict } from "@mood-mirror/engine/personal";
import type { Profile } from "@mood-mirror/engine/pipeline";
import { cardModel, fmtMove } from "../src/lib/card.ts";

const DEMO_WALLET = "1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w";

function stat(
  key: "pump_s_20" | "yeni_pool_24",
  verdict: Verdict,
  medYes: number | null = -0.5,
  medNo: number | null = 0.2,
  nYes = 14,
  nNo = 19,
): SignalStat {
  return {
    key,
    verdict,
    diffPts: medYes != null && medNo != null ? (medYes - medNo) * 100 : null,
    nYes,
    nNo,
    q: 0.0065,
    p: 0.0065,
    medYes,
    medNo,
    lossYes: 0.7,
    lossNo: 0.3,
    lossDiffPts: 40,
    sufficient: verdict !== "insufficient",
  };
}

const ins = (key: "pump_s_20" | "yeni_pool_24") => stat(key, "insufficient", null, null, 1, 2);

function makeProfile(pump: SignalStat, newPool: SignalStat = ins("yeni_pool_24"), isBot = false): Profile {
  return {
    version: 1,
    wallet: DEMO_WALLET,
    builtAt: "2026-12-07T00:00:00.000Z",
    asOf: "2026-12-07T00:00:00.000Z",
    tradeCount: 261,
    buyCount: 63,
    firstTradeAt: "2024-08-17T00:00:00.000Z",
    lastTradeAt: "2026-07-24T00:00:00.000Z",
    capped: false,
    isBot,
    traderType: isBot ? "bot_like" : "pump_chaser",
    cgCalls: 92,
    stats: { pump, newPool, nBuys: 63, nBuysDedup: 47, nBuysWithR30: 33 },
  };
}

describe("fmtMove", () => {
  it("formats negative numbers with real minus U+2212, positive with +, and zero as 0%", () => {
    assert.equal(fmtMove(-0.56), "\u221256%");
    assert.equal(fmtMove(0.45), "+45%");
    assert.equal(fmtMove(3.59), "+359%");
    assert.equal(fmtMove(0), "0%");
    assert.equal(fmtMove(-0.004), "0%");
    assert.equal(fmtMove(0.004), "0%");
  });
});

describe("cardModel", () => {
  it("returns null for bot profiles", () => {
    const p = makeProfile(stat("pump_s_20", "worse", -0.56, 0.45), ins("yeni_pool_24"), true);
    assert.equal(cardModel(p), null);
  });

  it("builds a warn model for pump worse", () => {
    const m = cardModel(makeProfile(stat("pump_s_20", "worse", -0.56, 0.45)));
    assert.deepEqual(m, {
      label: "Pump chaser",
      mood: "warn",
      intro: "My trading mirror says",
      stats: [{ title: "When I bought after a pump", these: -0.56, others: 0.45 }],
      buys: 63,
      shortWallet: "1y3V…Uy9w",
    });
  });

  it("builds an ok model for pump better", () => {
    const m = cardModel(makeProfile(stat("pump_s_20", "better", 0.4, 0.05)));
    assert.deepEqual(m, {
      label: "Momentum rider",
      mood: "ok",
      intro: "My trading mirror says",
      stats: [{ title: "When I bought after a pump", these: 0.4, others: 0.05 }],
      buys: 63,
      shortWallet: "1y3V…Uy9w",
    });
  });

  it("picks the strongest finding by |diffPts| and uses the new-pool title when newPool wins", () => {
    const m = cardModel(
      makeProfile(
        stat("pump_s_20", "worse", -0.56, 0.45),
        stat("yeni_pool_24", "better", 3.59, 0.05),
      ),
    );
    assert.deepEqual(m, {
      label: "Early pool hunter",
      mood: "ok",
      intro: "My trading mirror says",
      stats: [{ title: "When I bought pools under a day old", these: 3.59, others: 0.05 }],
      buys: 63,
      shortWallet: "1y3V…Uy9w",
    });

    const mWorse = cardModel(
      makeProfile(
        stat("pump_s_20", "no_difference", -0.1, -0.08),
        stat("yeni_pool_24", "worse", -0.82, -0.15),
      ),
    );
    assert.equal(mWorse?.label, "Early pool chaser");
    assert.equal(mWorse?.mood, "warn");
    assert.deepEqual(mWorse?.stats, [{ title: "When I bought pools under a day old", these: -0.82, others: -0.15 }]);
  });

  it("builds a none model with pump stat when pump is no_difference with both medians", () => {
    const m = cardModel(makeProfile(stat("pump_s_20", "no_difference", -0.12, -0.09), ins("yeni_pool_24")));
    assert.deepEqual(m, {
      label: "No clear pattern",
      mood: "none",
      intro: "My trading mirror says",
      stats: [{ title: "When I bought after a pump", these: -0.12, others: -0.09 }],
      buys: 63,
      shortWallet: "1y3V…Uy9w",
    });
  });

  it("builds a none model with empty stats when insufficient or pump lacks medians", () => {
    const mIns = cardModel(makeProfile(ins("pump_s_20"), ins("yeni_pool_24")));
    assert.deepEqual(mIns, {
      label: "Not enough history yet",
      mood: "none",
      intro: "My trading mirror says",
      stats: [],
      buys: 63,
      shortWallet: "1y3V…Uy9w",
    });

    const mOnlyNewPoolNoDiff = cardModel(makeProfile(ins("pump_s_20"), stat("yeni_pool_24", "no_difference", 0.05, 0.04)));
    assert.equal(mOnlyNewPoolNoDiff?.label, "No clear pattern");
    assert.equal(mOnlyNewPoolNoDiff?.mood, "none");
    assert.deepEqual(mOnlyNewPoolNoDiff?.stats, []);
  });
});
