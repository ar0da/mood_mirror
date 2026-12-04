import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BASES, classify, SOL, USDC } from "../src/classify.ts";
import type { Trade } from "../src/trades.ts";

const X = "XtokenMint1111111111111111111111111111111pump";
const WBTC = "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh";
const CBBTC = "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij";

let n = 0;
function trade(from: string, to: string, over: Partial<Trade> = {}): Trade {
  n++;
  return {
    id: `t${n}`, pool_address: `pool${n}`, pool_dex: "raydium", block_number: n,
    block_timestamp: "2025-03-01T12:00:00Z", tx_hash: `tx${n}`, tx_from_address: "wallet",
    kind: BASES.has(from) ? "buy" : "sell",
    from_token_address: from, to_token_address: to,
    from_token_amount: "1", to_token_amount: "1000",
    price_from_in_usd: "150", price_to_in_usd: "0.15", volume_in_usd: "150",
    is_anomalous: false, ...over,
  };
}

describe("classify", () => {
  it("turns base → token into one buy leg priced in USD", () => {
    const { legs } = classify([trade(SOL, X)]);
    assert.equal(legs.length, 1);
    assert.equal(legs[0].side, "buy");
    assert.equal(legs[0].token, X);
    assert.equal(legs[0].priceUsd, 0.15);
    assert.equal(legs[0].day, "2025-03-01");
  });

  it("turns token → base into one sell leg", () => {
    const { legs } = classify([trade(X, USDC, { price_from_in_usd: "0.2" })]);
    assert.equal(legs.length, 1);
    assert.equal(legs[0].side, "sell");
    assert.equal(legs[0].priceUsd, 0.2);
  });

  it("ignores base → base swaps", () => {
    const { legs, stats } = classify([trade(SOL, USDC)]);
    assert.equal(legs.length, 0);
    assert.equal(stats.baseToBaseIgnored, 1);
  });

  it("collapses a multi-hop route to its net flow", () => {
    const a = trade(SOL, USDC, { tx_hash: "hop" });
    const b = trade(USDC, X, { tx_hash: "hop", from_token_amount: "1000" });
    a.to_token_amount = "1000";
    const { legs, stats } = classify([a, b]);
    assert.equal(stats.multiHopCollapsed, 1);
    assert.equal(legs.length, 1);
    assert.equal(legs[0].side, "buy");
    assert.equal(legs[0].token, X);
    assert.equal(legs[0].source, "multihop");
  });

  it("treats WBTC and cbBTC as base tokens (verified mints, see src/bases.json)", () => {
    for (const btc of [WBTC, CBBTC]) {
      assert.ok(BASES.has(btc), `${btc} missing from BASES`);
      const { legs } = classify([trade(SOL, btc), trade(btc, SOL)]);
      assert.equal(legs.length, 0);
    }
  });
});
