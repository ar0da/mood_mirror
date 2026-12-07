import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SEED_AGGREGATES } from "../src/aggregate.ts";
import type { TokenContext } from "../src/context.ts";
import { decidePanel, moveText, pctText, type PanelPayload } from "../src/panel.ts";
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
    version: 1, wallet: "W", builtAt: "", asOf: "", tradeCount: 100, buyCount: 50,
    firstTradeAt: "2024-08-17T06:51:01Z", lastTradeAt: "2026-07-24T00:27:35Z",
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
const ready = (pr: Profile, c: TokenContext) => decidePanel({ profile: pr, profileStatus: "ready", ctx: c, aggregates: SEED_AGGREGATES });
/** No technical words in what the user reads first (owner decision 2026-12-05). */
const TECHNICAL = /n=|median|30d|\bq\b|>20%/i;

describe("copy helpers", () => {
  it("moveText reads like speech", () => {
    assert.equal(moveText(-0.56), "down 56%");
    assert.equal(moveText(0.45), "up 45%");
    assert.equal(moveText(0.004), "about flat");
  });
});

describe("decidePanel: token lines", () => {
  it("24h change: up, down, or unavailable", () => {
    const up = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: ctx(), aggregates: SEED_AGGREGATES });
    assert.deepEqual(up.lines[0], { kind: "token", tone: "warn", text: "This token is up 31% today." });
    const down = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: ctx({ change24h: -0.124, pumped: false }), aggregates: SEED_AGGREGATES });
    assert.deepEqual(down.lines[0], { kind: "token", tone: "neutral", text: "This token is down 12% today." });
    const unk = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: ctx({ change24h: null, pumped: null }), aggregates: SEED_AGGREGATES });
    assert.deepEqual(unk.lines[0], { kind: "token", tone: "neutral", text: "Today's price change isn't available." });
  });

  it("SOL, USDC, USDT: no 'isn't available' line when CoinGecko has no 24h change (thin pools, M5 finding 2)", () => {
    for (const mint of ["So11111111111111111111111111111111111111112", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"]) {
      const p = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: ctx({ mint, change24h: null, pumped: null }), aggregates: SEED_AGGREGATES });
      assert.equal(p.lines.filter((l) => l.kind === "token").length, 0, mint);
      assert.equal(p.lines[0].kind, "status", mint);
    }
  });

  it("SOL with a 24h change still shows it", () => {
    const p = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: ctx({ mint: "So11111111111111111111111111111111111111112", change24h: 0.021, pumped: false }), aggregates: SEED_AGGREGATES });
    assert.deepEqual(p.lines[0], { kind: "token", tone: "neutral", text: "This token is up 2% today." });
  });

  it("new pool: 'This pool opened Xh ago.' replaces the unavailable 24h line", () => {
    const p = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: newPool(3.7), aggregates: SEED_AGGREGATES });
    assert.deepEqual(p.lines[0], { kind: "token", tone: "warn", text: "This pool opened 3h ago." });
    assert.equal(p.lines.filter((l) => l.kind === "token").length, 1);
    assert.equal(decidePanel({ profile: null, profileStatus: "no_wallet", ctx: newPool(0.4), aggregates: SEED_AGGREGATES }).lines[0].text, "This pool opened less than an hour ago.");
  });

  it("new pool with a known 24h change shows both token lines, pool first", () => {
    const p = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: newPool(23, { change24h: 0.5, pumped: true }), aggregates: SEED_AGGREGATES });
    assert.deepEqual(p.lines.slice(0, 2).map((l) => l.text), ["This pool opened 23h ago.", "This token is up 50% today."]);
  });
});

describe("decidePanel: profile states", () => {
  it("building → token line plus 'Building your profile (~30s)', no claims, no interstitial", () => {
    const p = decidePanel({ profile: null, profileStatus: "building", ctx: ctx(), aggregates: SEED_AGGREGATES });
    assert.equal(p.status, "building");
    assert.deepEqual(kinds(p), ["token", "status"]);
    assert.equal(line(p, "status")!.text, "Building your profile (~30s)");
    assert.equal(p.interstitial, false);
  });

  it("no wallet → asks for an address", () => {
    const p = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: ctx(), aggregates: SEED_AGGREGATES });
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
  it("pump worse + pumped token → one warn line that also states the token's move, basis, details, interstitial", () => {
    const p = ready(profile(stat("pump_s_20", "worse", -0.78, 0.23, 14, 19)), ctx());
    const l = line(p, "pump")!;
    assert.equal(l.text, "This token is up 31% today. When you bought after a pump like this, you were usually down 78% a month later. Your other buys: up 23%.");
    assert.equal(l.tone, "warn");
    assert.equal(l.source, "you");
    assert.equal(l.n, 14);
    assert.equal(l.basis, "Based on 14 of your trades");
    assert.match(l.details![0], /−78% for your 14 buys made after the token rose more than 20% in 24 hours, \+23% for your 19 other buys/);
    assert.match(l.details![1], /−101 percentage points.*q = 0\.010/);
    assert.match(l.details![2], /from 2024-08 to 2026-07/);
    assert.doesNotMatch(l.text, TECHNICAL);
    assert.deepEqual(kinds(p), ["pump"], "the token's 24h move is not repeated in a separate line");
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
    assert.equal(l.text, "This token is up 31% today. When you bought after a pump like this, you were usually up 60% a month later. Your other buys: up 15%. This style has worked for you.");
    assert.equal(l.tone, "ok");
    assert.equal(p.interstitial, false);
  });

  it("better but still a loss → says 'better than your other buys', never 'did well'", () => {
    const l = line(ready(profile(stat("pump_s_20", "better", -0.05, -0.4, 9, 19)), ctx()), "pump")!;
    assert.match(l.text, /usually down 5% a month later, better than your other buys \(down 40%\)/);
  });

  it("no_difference fails the display rule → no line for that signal", () => {
    const p = ready(profile(stat("pump_s_20", "no_difference", -0.02, 0.004, 12, 19)), ctx());
    assert.equal(line(p, "pump"), undefined);
    assert.equal(line(p, "cold_start"), undefined);
    assert.equal(p.interstitial, false);
  });

  it("new pool worse → warn line with the pool's age, and an interstitial even though the token did not pump", () => {
    const pr = profile(stat("pump_s_20", "no_difference"), stat("yeni_pool_24", "worse", -0.5, -0.06, 9, 51));
    const p = ready(pr, newPool(5));
    const l = line(p, "new_pool")!;
    assert.equal(l.text, "This pool opened 5h ago. Your buys in pools this new were usually down 50% a month later. Your other buys: down 6%.");
    assert.equal(l.tone, "warn");
    assert.equal(l.basis, "Based on 9 of your trades");
    assert.doesNotMatch(l.text, TECHNICAL);
    assert.deepEqual(kinds(p), ["new_pool"], "the pool's age is not repeated in a separate line");
    assert.equal(p.interstitial, true);
    assert.equal(line(ready(pr, ctx({ isNewPool: false })), "new_pool"), undefined);
  });

  it("new pool better → ok, no interstitial", () => {
    const pr = profile(stat("pump_s_20", "no_difference"), stat("yeni_pool_24", "better", 3.4, -0.15, 7, 25));
    const p = ready(pr, newPool(5));
    assert.equal(line(p, "new_pool")!.tone, "ok");
    assert.equal(line(p, "new_pool")!.text, "This pool opened 5h ago. Your early buys in new pools usually did well: up 340% a month later. This style has worked for you.");
    assert.equal(p.interstitial, false);
  });

  it("both signals apply → both lines, pump first; any 'you' warn triggers the interstitial", () => {
    const pr = profile(stat("pump_s_20", "better", 0.6, 0.1, 9, 19), stat("yeni_pool_24", "worse", -0.5, -0.06, 9, 51));
    const p = ready(pr, newPool(20, { change24h: 0.4, pumped: true }));
    assert.deepEqual(kinds(p), ["pump", "new_pool"]);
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
  it("pump: plain-words aggregate line, basis in traders, never an interstitial; the token line stays", () => {
    const p = ready(profile(stat("pump_s_20", "insufficient")), ctx());
    const c = line(p, "cold_start")!;
    assert.equal(c.text, `Not enough of your own trades yet. Across the ${SEED_AGGREGATES.pump.wallets} traders we analyzed, buys after a pump were usually ${moveText(SEED_AGGREGATES.pump.medYes)} a month later.`);
    assert.equal(c.basis, `Based on ${SEED_AGGREGATES.pump.nYes} trades from ${SEED_AGGREGATES.pump.wallets} traders`);
    assert.match(c.details![0], new RegExp(`${pctText(SEED_AGGREGATES.pump.medNo)} for ${SEED_AGGREGATES.pump.nNo} other buys`));
    assert.match(c.details![1], /Wallet-weighted/);
    assert.doesNotMatch(c.text, TECHNICAL);
    assert.equal(c.source, "aggregate");
    assert.equal(c.tone, "warn");
    assert.equal(c.n, SEED_AGGREGATES.pump.nYes);
    assert.deepEqual(kinds(p), ["token", "cold_start"]);
    assert.equal(p.interstitial, false);
  });

  it("new pool: its own aggregate line", () => {
    const p = ready(profile(stat("pump_s_20", "insufficient")), newPool(2));
    const lines = p.lines.filter((l) => l.kind === "cold_start");
    assert.equal(lines.length, 1);
    assert.equal(lines[0].text, `Not enough of your own trades yet. Across the ${SEED_AGGREGATES.newPool.wallets} traders we analyzed, buys in pools under a day old were usually ${moveText(SEED_AGGREGATES.newPool.medYes)} a month later.`);
    assert.equal(p.interstitial, false);
  });

  it("not shown when the signal does not apply to the token", () => {
    const p = ready(profile(stat("pump_s_20", "insufficient")), ctx({ change24h: 0.05, pumped: false }));
    assert.equal(line(p, "cold_start"), undefined);
  });

  it("cold start details mention website users", () => {
    const withWebsite = decidePanel({
      profile: profile(stat("pump_s_20", "insufficient")),
      profileStatus: "ready",
      ctx: ctx(),
      aggregates: {
        pump: { ...SEED_AGGREGATES.pump, wallets: 58, fromWebsite: 3 },
        newPool: SEED_AGGREGATES.newPool,
      },
    });
    const c = line(withWebsite, "cold_start")!;
    assert.match(c.text, /Across the 58 traders/);
    assert.ok(c.details!.some((d) => d.includes("55 from our research runs, 3 from website users")));
    assert.doesNotMatch(c.text, TECHNICAL);

    const seedOnly = decidePanel({
      profile: profile(stat("pump_s_20", "insufficient")),
      profileStatus: "ready",
      ctx: ctx(),
      aggregates: SEED_AGGREGATES,
    });
    const cs = line(seedOnly, "cold_start")!;
    assert.ok(cs.details!.every((d) => !/website/i.test(d)));
  });
});

describe("decidePanel: fixed parts", () => {
  it("Fear & Greed is a neutral 'Market mood' context line, last, with the index in details", () => {
    const p = decidePanel({ profile: null, profileStatus: "no_wallet", ctx: ctx({ fearGreed: { value: 62, label: "Greed", day: "2026-12-04" } }), aggregates: SEED_AGGREGATES });
    const l = p.lines.at(-1)!;
    assert.equal(l.kind, "context");
    assert.equal(l.tone, "neutral");
    assert.equal(l.text, "Market mood: Greed");
    assert.match(l.details![0], /62\/100 \(Greed\) on 2026-12-04/);
  });

  it("every personal and aggregate line carries a basis (sample size in plain words)", () => {
    const cases = [
      ready(profile(stat("pump_s_20", "worse")), ctx()),
      ready(profile(stat("pump_s_20", "insufficient")), newPool(3)),
      ready(profile(stat("pump_s_20", "better", 0.6, 0.1, 9, 19), stat("yeni_pool_24", "worse", -0.5, -0.06, 9, 51)), newPool(3, { change24h: 0.4, pumped: true })),
    ];
    for (const p of cases) for (const l of p.lines.filter((x) => x.source)) assert.match(l.basis ?? "", /^Based on \d+ /);
  });

  it("attribution and disclaimer always present", () => {
    for (const s of ["ready", "building", "no_wallet"] as const) {
      const p = decidePanel({ profile: s === "ready" ? profile(stat("pump_s_20", "worse")) : null, profileStatus: s, ctx: ctx(), aggregates: SEED_AGGREGATES });
      assert.equal(p.attribution, "Data by CoinGecko API");
      assert.equal(p.disclaimer, "Not financial advice");
      assert.equal(p.mint, "M");
    }
  });
});
