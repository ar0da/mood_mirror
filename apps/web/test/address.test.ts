import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeAddress, shortAddress } from "../src/lib/address.ts";

const DEMO_WALLET = "1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w";

describe("normalizeAddress", () => {
  it("trims spaces and newlines around a valid Solana address", () => {
    assert.equal(normalizeAddress(`  ${DEMO_WALLET}\n`), DEMO_WALLET);
    assert.equal(normalizeAddress(`\t ${DEMO_WALLET} \r\n`), DEMO_WALLET);
  });

  it("rejects EVM 0x addresses", () => {
    assert.equal(normalizeAddress("0x742d35Cc6634C0532925a3b844Bc454e4438f44e"), null);
    assert.equal(normalizeAddress("0xabc123"), null);
  });

  it("rejects empty, whitespace, too-short, too-long, and non-base58 inputs", () => {
    assert.equal(normalizeAddress(""), null);
    assert.equal(normalizeAddress("   \n\t "), null);
    assert.equal(normalizeAddress("1".repeat(31)), null);
    assert.equal(normalizeAddress("1".repeat(45)), null);
    // Forbidden base58 characters: 0, O, I, l
    assert.equal(normalizeAddress(`0${"1".repeat(39)}`), null);
    assert.equal(normalizeAddress(`O${"1".repeat(39)}`), null);
    assert.equal(normalizeAddress(`I${"1".repeat(39)}`), null);
    assert.equal(normalizeAddress(`l${"1".repeat(39)}`), null);
  });

  it("accepts boundary base58 lengths (32 and 44)", () => {
    assert.equal(normalizeAddress("1".repeat(32)), "1".repeat(32));
    assert.equal(normalizeAddress("1".repeat(44)), "1".repeat(44));
  });
});

describe("shortAddress", () => {
  it("formats as first 4 … last 4", () => {
    assert.equal(shortAddress(DEMO_WALLET), "1y3V…Uy9w");
  });
});
