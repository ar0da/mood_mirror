import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TokenContext } from "../src/context.ts";
import { AGGREGATE_PUMP, decidePanel, type PanelPayload } from "../src/panel.ts";
import type { SignalStat, Verdict } from "../src/personal.ts";
import type { Profile } from "../src/pipeline.ts";

function stat(key: "pump_s_20" | "yeni_pool_24", verdict: Verdict, diffPts = -32, nYes = 14): SignalStat {
  return {
    key, verdict, diffPts, nYes, nNo: 19, q: 0.01, p: 0.01, medYes: 0, medNo: 0, lossYes: 0, lossNo: 0, lossDiffPts: 0,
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
    assert.equal(c.text, "General Mood Mirror data: buys into tokens that pumped >20% in the last 24h did 32 points worse than the same traders' other buys (n=50).");
    assert.equal(c.source, "aggregate");
    assert.equal(c.n, AGGREGATE_PUMP.nYes);
    assert.equal(c.tone, "warn");
    assert.equal(p.interstitial, false);
    const calm = decidePanel({ profile: profile(stat("pump_s_20", "insufficient")), profileStatus: "ready", ctx: ctx({ change24h: 0.05, pumped: false }) });
    assert.equal(line(calm, "cold_start")!.tone, "neutral");
  });

  it("worse + pumped → warn line with n and an interstitial", () => {
    const p = decidePanel({ profile: profile(stat("pump_s_20", "worse", -101.1, 14)), profileStatus: "ready", ctx: ctx() });
    assert.deepEqual(line(p, "pump"), {
      kind: "pump", tone: "warn", source: "you", n: 14,
      text: "Your buys into tokens that pumped >20% in the last 24h did 101 points worse than your other buys (n=14).",
    });
    assert.equal(p.interstitial, true);
  });

  it("worse + not pumped → neutral, no interstitial", () => {
    const p = decidePanel({ profile: profile(stat("pump_s_20", "worse")), profileStatus: "ready", ctx: ctx({ change24h: 0.02, pumped: false }) });
    assert.equal(line(p, "pump")!.tone, "neutral");
    assert.equal(p.interstitial, false);
  });

  it("better → ok tone, 'worked for you', no interstitial", () => {
    const p = decidePanel({ profile: profile(stat("pump_s_20", "better", 45, 9)), profileStatus: "ready", ctx: ctx() });
    const l = line(p, "pump")!;
    assert.equal(l.text, "Your buys into tokens that pumped >20% in the last 24h did 45 points better than your other buys (n=9). This style has worked for you.");
    assert.equal(l.tone, "ok");
    assert.equal(p.interstitial, false);
  });

  it("no_difference → neutral 'about the same'", () => {
    const p = decidePanel({ profile: profile(stat("pump_s_20", "no_difference", -4, 12)), profileStatus: "ready", ctx: ctx() });
    assert.equal(line(p, "pump")!.text, "Your buys into tokens that pumped >20% in the last 24h did about the same as your other buys (n=12).");
    assert.equal(line(p, "pump")!.tone, "neutral");
    assert.equal(p.interstitial, false);
  });

  it("new pool only when the token is new AND the user's own stat is significant, in the user's direction", () => {
    const worse = profile(stat("pump_s_20", "no_difference"), stat("yeni_pool_24", "worse", -44, 9));
    const p = decidePanel({ profile: worse, profileStatus: "ready", ctx: ctx({ isNewPool: true }) });
    assert.deepEqual(line(p, "new_pool"), {
      kind: "new_pool", tone: "warn", source: "you", n: 9,
      text: "Your buys in pools younger than 24h did 44 points worse than your other buys (n=9).",
    });
    assert.equal(p.interstitial, true);

    const better = profile(stat("pump_s_20", "no_difference"), stat("yeni_pool_24", "better", 355, 7));
    const b = decidePanel({ profile: better, profileStatus: "ready", ctx: ctx({ isNewPool: true }) });
    assert.equal(line(b, "new_pool")!.tone, "ok");
    assert.equal(line(b, "new_pool")!.text, "Your buys in pools younger than 24h did 355 points better than your other buys (n=7). This style has worked for you.");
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
