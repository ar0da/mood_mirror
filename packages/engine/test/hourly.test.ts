import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hourStore, volumeRatioBefore } from "../src/hourly.ts";

const H = 3600;
const T = 1_764_000_000 - (1_764_000_000 % H); // a buy at an hour boundary

/** Hourly candles for the 7 days before T: volume `last24` per hour in the final 24 h, `before` per hour earlier. */
function seed(mint: string, last24: number, before: number, span: [number, number] = [T - 41 * 24 * H, T]) {
  const closes = new Map<number, number>();
  const vols = new Map<number, number>();
  for (let h = 1; h <= 7 * 24; h++) {
    const start = T - h * H;
    closes.set(start, 1);
    vols.set(start, h <= 24 ? last24 : before);
  }
  hourStore.set(mint, {
    closes, vols, starts: [...closes.keys()].sort((a, b) => a - b), spans: [span], requests: 1, calls: 1, noData: false,
  });
}

describe("volumeRatioBefore (24h volume vs the 7-day daily average, closed candles before the buy)", () => {
  it("is 1 for flat volume", () => {
    seed("flat", 1, 1);
    assert.ok(Math.abs(volumeRatioBefore("flat", T)! - 1) < 1e-12);
  });
  it("rises when the last 24h trade more", () => {
    seed("spike", 3, 1); // 24h: 72; 7d: 72 + 144 = 216 → daily avg 30.857
    assert.ok(Math.abs(volumeRatioBefore("spike", T)! - 72 / (216 / 7)) < 1e-12);
  });
  it("is null when the fetched candles do not cover 7 days before the buy", () => {
    seed("short", 1, 1, [T - 3 * 24 * H, T]);
    assert.equal(volumeRatioBefore("short", T), null);
  });
  it("is null for an unknown token or zero volume", () => {
    assert.equal(volumeRatioBefore("unknown", T), null);
    seed("zero", 0, 0);
    assert.equal(volumeRatioBefore("zero", T), null);
  });
});
