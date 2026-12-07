import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { aggregateFrom, walletRowFromSeries, walletWeightedMedians } from "../src/aggregate.ts";
import { RESEARCH_WALLET_HASHES, SEED_ROWS } from "../src/aggregate-seed.ts";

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

describe("aggregateFrom and research seed", () => {
  it("seed reproduces today's constants", () => {
    const pump = aggregateFrom(SEED_ROWS, "pump");
    const newPool = aggregateFrom(SEED_ROWS, "newPool");
    assert.deepEqual(pump, {
      wallets: 55,
      medYes: -0.6514798901261105,
      medNo: -0.3525517329462814,
      nYes: 1438,
      nNo: 3018,
    });
    assert.deepEqual(newPool, {
      wallets: 52,
      medYes: -0.9326641722043263,
      medNo: -0.5038204301267486,
      nYes: 1145,
      nNo: 4249,
    });
    assert.equal("fromWebsite" in pump, false);
    assert.equal("fromWebsite" in newPool, false);
  });

  it("one website row adds one wallet", () => {
    const rows = [
      ...SEED_ROWS,
      { pump: { medYes: -0.1, medNo: 0.2, nYes: 6, nNo: 9 }, newPool: null, source: "website" as const },
    ];
    const pump = aggregateFrom(rows, "pump");
    assert.equal(pump.wallets, 56);
    assert.equal(pump.nYes, 1444);
    assert.equal(pump.fromWebsite, 1);

    const newPool = aggregateFrom(rows, "newPool");
    assert.equal(newPool.wallets, 52);
    assert.equal("fromWebsite" in newPool, false);
  });

  it("seed has no addresses", () => {
    assert.equal(/[1-9A-HJ-NP-Za-km-z]{32,44}/.test(JSON.stringify(SEED_ROWS)), false);
    assert.equal(RESEARCH_WALLET_HASHES.length, 67);
    for (const h of RESEARCH_WALLET_HASHES) {
      assert.match(h, /^[0-9a-f]{64}$/);
    }
    assert.equal(new Set(RESEARCH_WALLET_HASHES).size, 67);
    assert.deepEqual(RESEARCH_WALLET_HASHES, [...RESEARCH_WALLET_HASHES].sort());
  });

  it("empty rows → nulls and no fromWebsite key", () => {
    const agg = aggregateFrom([], "pump");
    assert.deepEqual(agg, { wallets: 0, medYes: null, medNo: null, nYes: 0, nNo: 0 });
    assert.equal("fromWebsite" in agg, false);
  });
});

describe("walletRowFromSeries", () => {
  it("computes per-signal medians independently and drops signals below minN", () => {
    const row = walletRowFromSeries(
      {
        r30: [-0.4, -0.2, -0.3, -0.5, -0.1, 0.1, 0.2, 0.3, 0.4, 0.5, null, 9],
        flagsPump: [true, true, true, true, true, false, false, false, false, false, true, null],
        flagsNewPool: [true, true, true, true, false, false, false, false, false, false, true, null],
      },
      "website",
    );
    assert.deepEqual(row, {
      pump: { medYes: -0.3, medNo: 0.3, nYes: 5, nNo: 5 },
      newPool: null,
      source: "website",
    });
  });
});
