import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseJupRoute } from "../src/lib/route.ts";

const SOL = "So11111111111111111111111111111111111111112";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

describe("parseJupRoute", () => {
  it("swap page: buy mint from ?buy=", () => {
    assert.deepEqual(parseJupRoute(`https://jup.ag/?sell=${SOL}&buy=${BONK}`), { page: "swap", buyMint: BONK, sellMint: SOL });
  });
  it("token page: mint from the path", () => {
    assert.deepEqual(parseJupRoute(`https://jup.ag/tokens/${BONK}`), { page: "token", buyMint: BONK, sellMint: null });
  });
  it("swap page under /swap with the same query → same result", () => {
    assert.deepEqual(parseJupRoute(`https://jup.ag/swap?sell=${SOL}&buy=${BONK}`), { page: "swap", buyMint: BONK, sellMint: SOL });
  });
  it("swap without buy → null buy mint", () => {
    assert.deepEqual(parseJupRoute(`https://jup.ag/?sell=${SOL}`), { page: "swap", buyMint: null, sellMint: SOL });
  });
  it("non-base58 buy (a symbol) → null", () => {
    assert.equal(parseJupRoute(`https://jup.ag/?sell=${SOL}&buy=SOL`).buyMint, null);
  });
  it("symbol-style swap URLs are unsupported", () => {
    assert.deepEqual(parseJupRoute("https://jup.ag/swap/SOL-USDC"), { page: "other", buyMint: null, sellMint: null });
  });
  it("tolerates a trailing slash, extra params and a hash", () => {
    assert.equal(parseJupRoute(`https://jup.ag/tokens/${BONK}/`).buyMint, BONK);
    assert.equal(parseJupRoute(`https://jup.ag/?ref=x&buy=${BONK}&sell=${SOL}#a`).buyMint, BONK);
  });
  it("sell == buy → still the buy mint", () => {
    assert.equal(parseJupRoute(`https://jup.ag/?sell=${BONK}&buy=${BONK}`).buyMint, BONK);
  });
  it("other hosts, other paths and garbage → other", () => {
    assert.equal(parseJupRoute(`https://example.com/?buy=${BONK}`).page, "other");
    assert.equal(parseJupRoute("https://jup.ag/perps").page, "other");
    assert.equal(parseJupRoute("not a url").page, "other");
  });
});
