import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDecision, MAX_DECISIONS, readDecisions, type DecisionRecord } from "../src/lib/skips.ts";

const MINT = "Bn9oW3GVKQdgNJG5w5P53dbuZfUtAehwFAniZYry68T8";
const rec = (i: number, decision: DecisionRecord["decision"] = "skip"): DecisionRecord =>
  ({ mint: MINT, ts: new Date(Date.UTC(2026, 11, 5, 0, i)).toISOString(), decision, amountUsd: null });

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
    assert.deepEqual(readDecisions(stored), [rec(3, "buy_anyway"), { mint: MINT, ts: "2026-12-05T00:01:00.000Z", decision: "skip", amountUsd: null }]);
    assert.deepEqual(readDecisions(undefined), []);
  });

  it("reads newest first even when M2 appended old skips oldest first", () => {
    const stored = [rec(5), { mint: MINT, at: rec(1).ts }, { mint: MINT, at: rec(2).ts }];
    assert.deepEqual(readDecisions(stored).map((r) => r.ts), [rec(5).ts, rec(2).ts, rec(1).ts]);
  });
});
