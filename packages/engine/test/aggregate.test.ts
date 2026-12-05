import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { walletWeightedMedians } from "../src/aggregate.ts";

const w = (yes: number[], no: number[]) => ({
  r30: [...yes, ...no, null],
  flags: [...yes.map(() => true), ...no.map(() => false), true],
});

describe("walletWeightedMedians: median per wallet first, then the median across wallets", () => {
  it("one big wallet does not dominate", () => {
    const big = w(Array(100).fill(-0.9), Array(100).fill(0.5));
    const a = w([-0.1, -0.1, -0.1, -0.1, -0.1], [0, 0, 0, 0, 0]);
    const b = w([-0.2, -0.2, -0.2, -0.2, -0.2], [0.1, 0.1, 0.1, 0.1, 0.1]);
    const r = walletWeightedMedians([big, a, b]);
    assert.equal(r.wallets, 3);
    assert.equal(r.medYes, -0.2);
    assert.equal(r.medNo, 0.1);
    assert.equal(r.nYes, 110);
    assert.equal(r.nNo, 110);
  });
  it("skips wallets with fewer than 5 buys with r30 in either group; null flags and null r30 are ignored", () => {
    const small = w([-0.5, -0.5, -0.5, -0.5], [0, 0, 0, 0, 0]);
    const ok = w([-0.3, -0.3, -0.3, -0.3, -0.3], [0.2, 0.2, 0.2, 0.2, 0.2]);
    ok.r30.push(9); ok.flags.push(null as unknown as boolean);
    const r = walletWeightedMedians([small, ok]);
    assert.deepEqual(r, { wallets: 1, medYes: -0.3, medNo: 0.2, nYes: 5, nNo: 5 });
  });
  it("no eligible wallet → nulls", () => {
    assert.deepEqual(walletWeightedMedians([]), { wallets: 0, medYes: null, medNo: null, nYes: 0, nNo: 0 });
  });
});
