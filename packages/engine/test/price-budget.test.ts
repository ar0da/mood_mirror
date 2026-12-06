import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { CgClient } from "../src/cg.ts";
import type { Leg } from "../src/classify.ts";
import { fetchPricesByToken, resetStores } from "../src/pipeline.ts";
import { priceStore } from "../src/prices.ts";

const H = 3600;
const DAY_S = 86_400;

/**
 * Every network call costs 1. Daily: 60 closes of 1 ending at before_timestamp. Hourly: 48 closes of 1.
 * Tokens in `dead` answer 404, as GeckoTerminal does for many old memecoins.
 */
function stubCg(dead: string[] = []) {
  const cg = {
    calls: 0,
    async get(path: string, params: Record<string, string | number | undefined>) {
      cg.calls++;
      if (dead.some((t) => path.includes(`/tokens/${t}/`))) {
        return { ok: false, status: 404, body: { status: { error_code: 404 } }, fromCache: false, label: path };
      }
      const before = Number(params.before_timestamp);
      const step = path.includes("/ohlcv/hour") ? H : DAY_S;
      const n = step === H ? 48 : 60;
      const ohlcv_list = Array.from({ length: n }, (_, i) => {
        const ts = Math.floor(before / step) * step - i * step;
        return [ts, 1, 1, 1, 1, 10];
      });
      return { ok: true, status: 200, body: { data: { attributes: { ohlcv_list } } }, fromCache: false, label: path };
    },
  };
  return cg as typeof cg & CgClient;
}

const buy = (token: string, ts: string): Leg => ({
  side: "buy", token, priceUsd: 2, amount: 1, volumeUsd: 2, ts, day: ts.slice(0, 10),
  txHash: `${token}-${ts}`, source: "single", counterToken: "SOL", pool: `pool-${token}`,
});

// A 30-day return needs buy day + 30 ≤ yesterday, so with YESTERDAY 2026-12-05 the last usable buy day is 2026-11-05.
const legs = [buy("OLD", "2026-09-01T12:00:00Z"), buy("MID", "2026-10-01T12:00:00Z"), buy("NEW", "2026-10-20T12:00:00Z")];
const YESTERDAY = "2026-12-05";

describe("fetchPricesByToken", () => {
  beforeEach(() => resetStores());

  it("a spent budget drops whole tokens, oldest buy first, and keeps both prices for the tokens it did fetch", async () => {
    const cg = stubCg();
    const r = await fetchPricesByToken(cg, legs, YESTERDAY, () => cg.calls < 4);

    assert.deepEqual([...priceStore.keys()].sort(), ["MID", "NEW"]);
    assert.equal(r.hourlyPump.get(legs[2]), 1); // bought at 2, 24 hours earlier 1 → +100%
    assert.equal(r.hourlyPump.get(legs[1]), 1);
    assert.equal(r.hourlyPump.has(legs[0]), false);
    assert.equal(r.tokensSkipped, 1);
    assert.equal(r.budgetLimited, true);
  });

  it("with enough budget every token gets both prices and the result is not budget-limited", async () => {
    const cg = stubCg();
    const r = await fetchPricesByToken(cg, legs, YESTERDAY, () => cg.calls < 100);

    assert.equal(priceStore.size, 3);
    for (const l of legs) assert.equal(r.hourlyPump.get(l), 1);
    assert.equal(r.tokensSkipped, 0);
    assert.equal(r.budgetLimited, false);
    assert.equal(cg.calls, 6);
  });

  it("spends nothing on buys too recent for a 30-day return or on tokens that were only sold", async () => {
    const cg = stubCg();
    const recent = buy("RECENT", "2026-11-20T12:00:00Z");
    const sold: Leg = { ...buy("SOLD", "2026-09-10T12:00:00Z"), side: "sell" };
    const r = await fetchPricesByToken(cg, [...legs, recent, sold], YESTERDAY, () => cg.calls < 100);

    assert.equal(cg.calls, 6);
    assert.deepEqual([...priceStore.keys()].sort(), ["MID", "NEW", "OLD"]);
    assert.equal(r.hourlyPump.has(recent), false);
    assert.equal(r.tokensSkipped, 0);
  });

  it("makes no hourly call for a buy that cannot have a 30-day return (token has no daily prices)", async () => {
    const cg = stubCg(["DEAD"]);
    const dead = buy("DEAD", "2026-09-15T12:00:00Z");
    const r = await fetchPricesByToken(cg, [...legs, dead], YESTERDAY, () => cg.calls < 100);

    assert.equal(cg.calls, 7); // 3 × (daily + hourly) + 1 daily for DEAD
    assert.equal(r.hourlyPump.get(dead), null);
  });
});
