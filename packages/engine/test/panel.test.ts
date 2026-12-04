import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TokenContext } from "../src/context.ts";
import { AGGREGATE_PUMP, decidePanel, type PanelPayload } from "../src/panel.ts";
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
function ctx(over: Partial<TokenContext> = {}): TokenContext {
  return { mint: "M", asOf: "", change24h: 0.31, pumped: true, oldestPoolCreatedAt: null, isNewPool: false, fearGreed: null, ...over };
}
const line = (p: PanelPayload, kind: string) => p.lines.find((l) => l.kind === kind);

describe("decidePanel", () => {
  it("token line first: up, down, or unavailable", () => {
    const up = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: ctx() });
    assert.deepEqual(up.lines[0], { kind: "token", tone: "warn", text: "Up 31% in the last 24h" });
    const down = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: ctx({ change24h: -0.124, pumped: false }) });
    assert.deepEqual(down.lines[0], { kind: "token", tone: "neutral", text: "Down 12% in the last 24h" });
  });

  it("unknown change → unavailable line, no pump tone, no interstitial", () => {
    const p = decidePanel({ profile: profile(stat("pump_s_20", "worse")), profileStatus: "ready", ctx: ctx({ change24h: null, pumped: null }) });
    assert.deepEqual(p.lines[0], { kind: "token", tone: "neutral", text: "24h change unavailable" });
    assert.equal(line(p, "pump")!.tone, "neutral");
    assert.equal(p.interstitial, false);
  });

  it("building profile → status line, no personal or aggregate claims, no interstitial", () => {
    const p = decidePanel({ profile: null, profileStatus: "building", ctx: ctx() });
    assert.equal(p.status, "building");
    assert.equal(line(p, "status")!.text, "Analyzing your history… (first time takes up to a minute)");
    assert.equal(line(p, "pump"), undefined);
    assert.equal(line(p, "cold_start"), undefined);
    assert.equal(p.interstitial, false);
  });

  it("no wallet → asks for an address", () => {
    const p = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: ctx() });
    assert.equal(p.status, "no_wallet");
    assert.equal(line(p, "status")!.text, "Connect a wallet or paste your address in the Mood Mirror popup.");
    assert.equal(p.interstitial, false);
  });

  it("cold start → labeled aggregate line, warn only when pumped, never an interstitial", () => {
    const p = decidePanel({ profile: profile(stat("pump_s_20", "insufficient")), profileStatus: "ready", ctx: ctx() });
    const c = line(p, "cold_start")!;
    assert.equal(c.text, "General Mood Mirror data (5 traders): after a >20% pump, buys had a lower median 30d return than the same traders' other buys (n=50).");
    assert.equal(c.source, "aggregate");
    assert.equal(c.n, AGGREGATE_PUMP.nYes);
    assert.equal(c.tone, "warn");
    assert.equal(p.interstitial, false);
    const calm = decidePanel({ profile: profile(stat("pump_s_20", "insufficient")), profileStatus: "ready", ctx: ctx({ change24h: 0.05, pumped: false }) });
    assert.equal(line(calm, "cold_start")!.tone, "neutral");
  });

  it("worse + pumped → warn line with n and an interstitial", () => {
    const p = decidePanel({ profile: profile(stat("pump_s_20", "worse", -0.78, 0.23, 14, 19)), profileStatus: "ready", ctx: ctx() });
    assert.deepEqual(line(p, "pump"), {
      kind: "pump", tone: "warn", source: "you", n: 14,
      text: "After a >20% pump, your buys returned −78% (median 30d, n=14). Your other buys: +23% (n=19).",
    });
    assert.equal(p.interstitial, true);
  });

  it("worse + not pumped → neutral, no interstitial", () => {
    const p = decidePanel({ profile: profile(stat("pump_s_20", "worse")), profileStatus: "ready", ctx: ctx({ change24h: 0.02, pumped: false }) });
    assert.equal(line(p, "pump")!.tone, "neutral");
    assert.equal(p.interstitial, false);
  });

  it("better → ok tone, 'worked for you', no interstitial", () => {
    const p = decidePanel({ profile: profile(stat("pump_s_20", "better", 0.6, 0.15, 9, 19)), profileStatus: "ready", ctx: ctx() });
    const l = line(p, "pump")!;
    assert.equal(l.text, "After a >20% pump, your buys returned +60% (median 30d, n=9). Your other buys: +15% (n=19). This style has worked for you.");
    assert.equal(l.tone, "ok");
    assert.equal(p.interstitial, false);
  });

  it("no_difference → neutral 'about the same'", () => {
    const p = decidePanel({ profile: profile(stat("pump_s_20", "no_difference", -0.02, 0.004, 12, 19)), profileStatus: "ready", ctx: ctx() });
    assert.equal(line(p, "pump")!.text, "After a >20% pump, your buys returned −2% (median 30d, n=12). Your other buys: 0% (n=19).");
    assert.equal(line(p, "pump")!.tone, "neutral");
    assert.equal(p.interstitial, false);
  });

  it("new pool only when the token is new AND the user's own stat is significant, in the user's direction", () => {
    const worse = profile(stat("pump_s_20", "no_difference"), stat("yeni_pool_24", "worse", -0.5, -0.06, 9, 51));
    const p = decidePanel({ profile: worse, profileStatus: "ready", ctx: ctx({ isNewPool: true }) });
    assert.deepEqual(line(p, "new_pool"), {
      kind: "new_pool", tone: "warn", source: "you", n: 9,
      text: "In pools younger than 24h, your buys returned −50% (median 30d, n=9). Your other buys: −6% (n=51).",
    });
    assert.equal(p.interstitial, true);

    const better = profile(stat("pump_s_20", "no_difference"), stat("yeni_pool_24", "better", 3.4, -0.15, 7, 25));
    const b = decidePanel({ profile: better, profileStatus: "ready", ctx: ctx({ isNewPool: true }) });
    assert.equal(line(b, "new_pool")!.tone, "ok");
    assert.equal(line(b, "new_pool")!.text, "In pools younger than 24h, your buys returned +340% (median 30d, n=7). Your other buys: −15% (n=25). This style has worked for you.");
    assert.equal(b.interstitial, false);

    assert.equal(line(decidePanel({ profile: worse, profileStatus: "ready", ctx: ctx({ isNewPool: false }) }), "new_pool"), undefined);
    const ns = profile(stat("pump_s_20", "no_difference"), stat("yeni_pool_24", "no_difference"));
    assert.equal(line(decidePanel({ profile: ns, profileStatus: "ready", ctx: ctx({ isNewPool: true }) }), "new_pool"), undefined);
  });

  it("bot → no personal stats, explanation line", () => {
    const p = decidePanel({ profile: profile(stat("pump_s_20", "worse"), undefined, true), profileStatus: "ready", ctx: ctx() });
    assert.equal(p.status, "bot");
    assert.equal(line(p, "status")!.text, "This wallet trades like a bot; personal stats are not shown.");
    assert.equal(line(p, "pump"), undefined);
    assert.equal(line(p, "cold_start"), undefined);
    assert.equal(p.interstitial, false);
  });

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
