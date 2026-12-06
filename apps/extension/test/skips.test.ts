import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDecision, decisionsFor, MAX_DECISIONS, readDecisions, savingsText, sinceText, type DecisionRecord } from "../src/lib/skips.ts";

const MINT = "Bn9oW3GVKQdgNJG5w5P53dbuZfUtAehwFAniZYry68T8";
const W1 = "1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w";
const W2 = "4Xk7nuyWJSxHF7c1WX2CQ7AHFa2nPFYYg84xL5nPhY9a";
const rec = (i: number, decision: DecisionRecord["decision"] = "skip", wallet: string | null = W1): DecisionRecord =>
  ({ mint: MINT, wallet, ts: new Date(Date.UTC(2026, 11, 5, 0, i)).toISOString(), decision, amountUsd: null });

describe("decision log (skip / buy anyway), kept on the device", () => {
  it("adds the newest decision first", () => {
    const list = addDecision(addDecision([], rec(1)), rec(2, "buy_anyway"));
    assert.deepEqual(list.map((r) => r.decision), ["buy_anyway", "skip"]);
  });

  it("keeps at most MAX_DECISIONS, dropping the oldest", () => {
    let list: DecisionRecord[] = [];
    for (let i = 0; i < MAX_DECISIONS + 5; i++) list = addDecision(list, rec(i));
    assert.equal(list.length, MAX_DECISIONS);
    assert.equal(list[0].ts, rec(MAX_DECISIONS + 4).ts);
  });

  it("reads the stored list, converting M2's { mint, at } skips and dropping malformed entries", () => {
    const stored = [rec(3, "buy_anyway"), { mint: MINT, at: "2026-12-05T00:01:00.000Z" }, { mint: "<x>", ts: "bad" }, null];
    assert.deepEqual(readDecisions(stored), [rec(3, "buy_anyway"), { mint: MINT, wallet: null, ts: "2026-12-05T00:01:00.000Z", decision: "skip", amountUsd: null }]);
    assert.deepEqual(readDecisions(undefined), []);
  });

  it("keeps the wallet a decision was made with; a missing or malformed wallet reads as null", () => {
    const stored = [rec(3), { ...rec(2), wallet: "<x>" }, { mint: MINT, ts: rec(1).ts, decision: "skip", amountUsd: null }];
    assert.deepEqual(readDecisions(stored).map((r) => r.wallet), [W1, null, null]);
  });

  it("shows only the active wallet's decisions; none without a wallet, and none recorded before wallets were kept", () => {
    const list = [rec(4, "skip", W2), rec(3), rec(2, "skip", null), rec(1, "buy_anyway")];
    assert.deepEqual(decisionsFor(list, W1), [rec(3), rec(1, "buy_anyway")]);
    assert.deepEqual(decisionsFor(list, W2), [rec(4, "skip", W2)]);
    assert.deepEqual(decisionsFor(list, null), []);
  });

  it("reads newest first even when M2 appended old skips oldest first", () => {
    const stored = [rec(5), { mint: MINT, at: rec(1).ts }, { mint: MINT, at: rec(2).ts }];
    assert.deepEqual(readDecisions(stored).map((r) => r.ts), [rec(5).ts, rec(2).ts, rec(1).ts]);
  });
});

describe("how a skipped token moved since (per skip)", () => {
  it("a fall reads as down; a rise is shown honestly as a missed gain", () => {
    assert.equal(sinceText(-0.4), "down 40% since");
    assert.equal(sinceText(0.12), "up 12% since (missed)");
    assert.equal(sinceText(0.001), "about flat since");
  });
});

describe('"Skipping saved you $X", per $100 in each skipped token (amounts are not read yet)', () => {
  it("one token that fell 40% → saved $40 of $100", () => {
    assert.equal(savingsText([-0.4]), "Skipping saved you $40: $100 in the token you skipped would be $60 now.");
  });
  it("one token that rose 25% → no saving claimed; the missed gain is shown", () => {
    assert.equal(savingsText([0.25]), "Skipping cost you $25 in missed gains: $100 in the token you skipped would be $125 now.");
  });
  it("sums over every priced skip: −40% and +10% → $170 of $200, saved $30", () => {
    assert.equal(savingsText([-0.4, 0.1]), "Skipping saved you $30: $100 in each of the 2 tokens you skipped would be $170 now.");
  });
  it("under half a dollar either way → about even", () => {
    assert.equal(savingsText([0.003]), "About even so far: $100 in the token you skipped would be $100 now.");
  });
  it("no priced skip → null (the popup shows the list alone)", () => {
    assert.equal(savingsText([]), null);
  });
});
