import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { median } from "../src/metrics.ts";
import { bhAdjust, compare, MIN_GROUP_N } from "../src/stats.ts";

describe("median", () => {
  it("returns null for an empty list", () => assert.equal(median([]), null));
  it("returns the middle value for odd n", () => assert.equal(median([3, 1, 2]), 2));
  it("averages the two middle values for even n", () => assert.equal(median([4, 1, 3, 2]), 2.5));
  it("sorts numerically, not lexically", () => assert.equal(median([10, 9, 100]), 10));
});

describe("bhAdjust (Benjamini–Hochberg)", () => {
  it("computes step-up q values", () => {
    const q = bhAdjust([0.01, 0.04, 0.03, 0.005]);
    const expected = [0.02, 0.04, 0.04, 0.02];
    q.forEach((v, i) => assert.ok(Math.abs(v! - expected[i]) < 1e-12, `q[${i}]=${v}`));
  });
  it("keeps nulls as null and does not count them as tests", () => {
    assert.deepEqual(bhAdjust([null, 0.01]), [null, 0.01]);
  });
});

describe("compare", () => {
  const yes = [-0.5, -0.4, -0.6, -0.3, -0.45];
  const no = [0.2, 0.1, 0.3, 0.25, 0.15];
  const values = [...yes, ...no];
  const flags = [...yes.map(() => true), ...no.map(() => false)];

  it("uses MIN_GROUP_N = 5 (spec: hide stats with n<5)", () => assert.equal(MIN_GROUP_N, 5));

  it("reports medians, the difference in points and loss rates", () => {
    const c = compare(values, flags, 1);
    assert.equal(c.nYes, 5);
    assert.equal(c.nNo, 5);
    assert.equal(c.medYes, -0.45);
    assert.equal(c.medNo, 0.2);
    assert.ok(Math.abs(c.diffPts! - -65) < 1e-9);
    assert.equal(c.lossYes, 1);
    assert.equal(c.lossNo, 0);
    assert.equal(c.sufficient, true);
  });

  it("gives a small, seed-reproducible permutation p for fully separated groups", () => {
    // 8 vs 8: with 5 vs 5 the median-difference statistic is too coarse (p ≈ 0.05 even at full separation)
    const v = [-0.8, -0.7, -0.6, -0.5, -0.4, -0.3, -0.2, -0.1, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
    const f = v.map((x) => x < 0);
    const a = compare(v, f, 42);
    const b = compare(v, f, 42);
    assert.equal(a.p, b.p);
    assert.ok(a.p! < 0.01, `p=${a.p}`);
  });

  it("gives a large p when groups do not differ", () => {
    const v = [0.1, 0.2, 0.3, 0.4, 0.5, 0.1, 0.2, 0.3, 0.4, 0.5];
    const f = [true, true, true, true, true, false, false, false, false, false];
    assert.ok(compare(v, f, 7).p! > 0.5);
  });

  it("skips the test (p = null) when a group has fewer than 5", () => {
    const c = compare([...yes.slice(0, 4), ...no], [...flags.slice(1)], 1);
    assert.equal(c.nYes, 4);
    assert.equal(c.sufficient, false);
    assert.equal(c.p, null);
  });

  it("drops null values, null flags and non-finite values", () => {
    const c = compare([...values, null, 0.1, Infinity], [...flags, true, null, false], 1);
    assert.equal(c.nYes, 5);
    assert.equal(c.nNo, 5);
  });
});
