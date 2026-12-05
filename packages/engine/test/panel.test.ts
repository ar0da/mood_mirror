import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AGGREGATE_NEW_POOL, AGGREGATE_PUMP } from "../src/aggregate-data.ts";
import type { TokenContext } from "../src/context.ts";
import { decidePanel, pctText, type PanelPayload } from "../src/panel.ts";
import type { SignalStat, Verdict } from "../src/personal.ts";
import type { Profile } from "../src/pipeline.ts";

/** medYes / medNo are median 30-day returns as fractions (−0.78 = −78%). */
function stat(key: "pump_s_20" | "yeni_pool_24", verdict: Verdict, medYes = -0.5, medNo = 0.2, nYes = 14, nNo = 19): SignalStat {
  return {
    key, verdict, diffPts: (medYes - medNo) * 100, nYes, nNo, q: 0.01, p: 0.01, medYes, medNo, lossYes: 0, lossNo: 0, lossDiffPts: 0,
    sufficient: verdict !== "insufficient",
  };
}
function profile(pump: SignalStat, newPool = stat("yeni_pool_24", "insufficient"), isBot = false): Profile {
  return {
    version: 1, wallet: "W", builtAt: "", asOf: "", tradeCount: 100, buyCount: 50, firstTradeAt: null, lastTradeAt: null,
    capped: false, isBot, traderType: "no_clear_pattern", cgCalls: 0,
    stats: { pump, newPool, nBuys: 50, nBuysDedup: 40, nBuysWithR30: 33 },
  };
}
const AS_OF = "2026-12-05T12:00:00.000Z";
function ctx(over: Partial<TokenContext> = {}): TokenContext {
  return { mint: "M", asOf: AS_OF, change24h: 0.31, pumped: true, oldestPoolCreatedAt: null, isNewPool: false, fearGreed: null, ...over };
}
/** A token whose oldest pool opened `h` hours before AS_OF (no 24h change yet). */
const newPool = (h: number, over: Partial<TokenContext> = {}) =>
  ctx({ change24h: null, pumped: null, isNewPool: true, oldestPoolCreatedAt: new Date(Date.parse(AS_OF) - h * 3_600_000).toISOString(), ...over });
const line = (p: PanelPayload, kind: string) => p.lines.find((l) => l.kind === kind);
const kinds = (p: PanelPayload) => p.lines.map((l) => l.kind);
const ready = (pr: Profile, c: TokenContext) => decidePanel({ profile: pr, profileStatus: "ready", ctx: c });

describe("decidePanel: token lines", () => {
  it("24h change: up, down, or unavailable", () => {
    const up = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: ctx() });
    assert.deepEqual(up.lines[0], { kind: "token", tone: "warn", text: "Up 31% in the last 24h" });
    const down = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: ctx({ change24h: -0.124, pumped: false }) });
    assert.deepEqual(down.lines[0], { kind: "token", tone: "neutral", text: "Down 12% in the last 24h" });
    const unk = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: ctx({ change24h: null, pumped: null }) });
    assert.deepEqual(unk.lines[0], { kind: "token", tone: "neutral", text: "24h change unavailable" });
  });

  it("new pool: 'Pool opened Xh ago' replaces the unavailable 24h line", () => {
    const p = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: newPool(3.7) });
    assert.deepEqual(p.lines[0], { kind: "token", tone: "warn", text: "Pool opened 3h ago" });
    assert.equal(p.lines.filter((l) => l.kind === "token").length, 1);
    assert.equal(decidePanel({ profile: null, profileStatus: "no_wallet", ctx: newPool(0.4) }).lines[0].text, "Pool opened <1h ago");
  });

  it("new pool with a known 24h change shows both token lines, pool first", () => {
    const p = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: newPool(23, { change24h: 0.5, pumped: true }) });
    assert.deepEqual(p.lines.slice(0, 2).map((l) => l.text), ["Pool opened 23h ago", "Up 50% in the last 24h"]);
  });
});

describe("decidePanel: profile states", () => {
  it("building → token line plus 'Building your profile (~30s)', no claims, no interstitial", () => {
    const p = decidePanel({ profile: null, profileStatus: "building", ctx: ctx() });
    assert.equal(p.status, "building");
    assert.deepEqual(kinds(p), ["token", "status"]);
    assert.equal(line(p, "status")!.text, "Building your profile (~30s)");
    assert.equal(p.interstitial, false);
  });

  it("no wallet → asks for an address", () => {
    const p = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: ctx() });
    assert.equal(p.status, "no_wallet");
    assert.equal(line(p, "status")!.text, "Connect a wallet or paste your address in the Mood Mirror popup.");
    assert.equal(p.interstitial, false);
  });

  it("bot → no personal stats, explanation line", () => {
    const p = ready(profile(stat("pump_s_20", "worse"), undefined, true), ctx());
    assert.equal(p.status, "bot");
    assert.equal(line(p, "status")!.text, "This wallet trades like a bot; personal stats are not shown.");
    assert.equal(line(p, "pump"), undefined);
    assert.equal(line(p, "cold_start"), undefined);
    assert.equal(p.interstitial, false);
  });
});

describe("decidePanel: personal signals (pump and new pool weigh the same)", () => {
  it("pump worse + pumped token → warn line with both medians, interstitial", () => {
    const p = ready(profile(stat("pump_s_20", "worse", -0.78, 0.23, 14, 19)), ctx());
    assert.deepEqual(line(p, "pump"), {
      kind: "pump", tone: "warn", source: "you", n: 14,
      text: "After a >20% pump, your buys returned −78% (median 30d, n=14). Your other buys: +23% (n=19).",
    });
    assert.equal(p.interstitial, true);
  });

  it("pump finding is not shown when the token did not pump (or the change is unknown)", () => {
    const pr = profile(stat("pump_s_20", "worse"));
    assert.equal(line(ready(pr, ctx({ change24h: 0.02, pumped: false })), "pump"), undefined);
    const unk = ready(pr, ctx({ change24h: null, pumped: null }));
    assert.equal(line(unk, "pump"), undefined);
    assert.equal(unk.interstitial, false);
  });

  it("better → ok tone, 'worked for you', no interstitial", () => {
    const p = ready(profile(stat("pump_s_20", "better", 0.6, 0.15, 9, 19)), ctx());
    const l = line(p, "pump")!;
    assert.equal(l.text, "After a >20% pump, your buys returned +60% (median 30d, n=9). Your other buys: +15% (n=19). This style has worked for you.");
    assert.equal(l.tone, "ok");
    assert.equal(p.interstitial, false);
  });

  it("no_difference fails the display rule → no line for that signal", () => {
    const p = ready(profile(stat("pump_s_20", "no_difference", -0.02, 0.004, 12, 19)), ctx());
    assert.equal(line(p, "pump"), undefined);
    assert.equal(line(p, "cold_start"), undefined);
    assert.equal(p.interstitial, false);
  });

  it("new pool worse → warn line and an interstitial even though the token did not pump", () => {
    const pr = profile(stat("pump_s_20", "no_difference"), stat("yeni_pool_24", "worse", -0.5, -0.06, 9, 51));
    const p = ready(pr, newPool(5));
    assert.deepEqual(line(p, "new_pool"), {
      kind: "new_pool", tone: "warn", source: "you", n: 9,
      text: "In pools younger than 24h, your buys returned −50% (median 30d, n=9). Your other buys: −6% (n=51).",
    });
    assert.equal(p.interstitial, true);
    assert.equal(line(ready(pr, ctx({ isNewPool: false })), "new_pool"), undefined);
  });

  it("new pool better → ok, no interstitial", () => {
    const pr = profile(stat("pump_s_20", "no_difference"), stat("yeni_pool_24", "better", 3.4, -0.15, 7, 25));
    const p = ready(pr, newPool(5));
    assert.equal(line(p, "new_pool")!.tone, "ok");
    assert.equal(line(p, "new_pool")!.text, "In pools younger than 24h, your buys returned +340% (median 30d, n=7). Your other buys: −15% (n=25). This style has worked for you.");
    assert.equal(p.interstitial, false);
  });

  it("both signals apply → both lines, pump first; any 'you' warn triggers the interstitial", () => {
    const pr = profile(stat("pump_s_20", "better", 0.6, 0.1, 9, 19), stat("yeni_pool_24", "worse", -0.5, -0.06, 9, 51));
    const p = ready(pr, newPool(20, { change24h: 0.4, pumped: true }));
    assert.deepEqual(kinds(p), ["token", "token", "pump", "new_pool"]);
    assert.equal(p.interstitial, true);
  });

  it("neither signal applies to the token → token line and context only", () => {
    const pr = profile(stat("pump_s_20", "worse"), stat("yeni_pool_24", "worse"));
    const p = ready(pr, ctx({ change24h: 0.05, pumped: false, fearGreed: { value: 40, label: "Fear", day: "2026-12-05" } }));
    assert.deepEqual(kinds(p), ["token", "context"]);
    assert.equal(p.interstitial, false);
  });
});

describe("decidePanel: cold start (user lacks data for a signal that applies)", () => {
  it("pump: wallet-weighted aggregate line, labeled, never an interstitial", () => {
    const p = ready(profile(stat("pump_s_20", "insufficient")), ctx());
    const c = line(p, "cold_start")!;
    assert.equal(c.text, `General Mood Mirror data (${AGGREGATE_PUMP.wallets} wallets): after a >20% pump, buys returned ${pctText(AGGREGATE_PUMP.medYes)} (median 30d). Other buys: ${pctText(AGGREGATE_PUMP.medNo)}.`);
    assert.equal(c.source, "aggregate");
    assert.equal(c.tone, "warn");
    assert.equal(c.n, AGGREGATE_PUMP.nYes);
    assert.equal(p.interstitial, false);
  });

  it("new pool: its own aggregate line", () => {
    const p = ready(profile(stat("pump_s_20", "insufficient")), newPool(2));
    const lines = p.lines.filter((l) => l.kind === "cold_start");
    assert.equal(lines.length, 1);
    assert.equal(lines[0].text, `General Mood Mirror data (${AGGREGATE_NEW_POOL.wallets} wallets): in pools younger than 24h, buys returned ${pctText(AGGREGATE_NEW_POOL.medYes)} (median 30d). Other buys: ${pctText(AGGREGATE_NEW_POOL.medNo)}.`);
    assert.equal(p.interstitial, false);
  });

  it("not shown when the signal does not apply to the token", () => {
    const p = ready(profile(stat("pump_s_20", "insufficient")), ctx({ change24h: 0.05, pumped: false }));
    assert.equal(line(p, "cold_start"), undefined);
  });
});

describe("decidePanel: fixed parts", () => {
  it("Fear & Greed is a neutral context line, last", () => {
    const p = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: ctx({ fearGreed: { value: 62, label: "Greed", day: "2026-12-04" } }) });
    assert.deepEqual(p.lines.at(-1), { kind: "context", tone: "neutral", text: "Fear & Greed: 62 (Greed)" });
  });

  it("attribution and disclaimer always present", () => {
    for (const s of ["ready", "building", "no_wallet"] as const) {
      const p = decidePanel({ profile: s === "ready" ? profile(stat("pump_s_20", "worse")) : null, profileStatus: s, ctx: ctx() });
      assert.equal(p.attribution, "Data by CoinGecko API");
      assert.equal(p.disclaimer, "Not financial advice");
      assert.equal(p.mint, "M");
    }
  });
});
