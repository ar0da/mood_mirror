import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SignalStat, Verdict } from "@mood-mirror/engine/personal";
import type { Profile } from "@mood-mirror/engine/pipeline";
import { FALLBACK_SHARE_TEXT, MAX_SHARE_CHARS, shareText, shareUrl } from "../src/lib/share.ts";

const DEMO_WALLET = "1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w";
const SITE_URL = "https://ar0da.github.io/mood_mirror/";

function stat(key: "pump_s_20" | "yeni_pool_24", verdict: Verdict, medYes = -0.5, medNo = 0.2, nYes = 14, nNo = 19): SignalStat {
  return {
    key,
    verdict,
    diffPts: (medYes - medNo) * 100,
    nYes,
    nNo,
    q: 0.0065,
    p: 0.0065,
    medYes,
    medNo,
    lossYes: 0.7,
    lossNo: 0.3,
    lossDiffPts: 40,
    sufficient: verdict !== "insufficient",
  };
}

const ins = (key: "pump_s_20" | "yeni_pool_24") => stat(key, "insufficient", 0, 0, 1, 2);

function makeProfile(pump: SignalStat, newPool: SignalStat = ins("yeni_pool_24"), isBot = false): Profile {
  return {
    version: 1,
    wallet: DEMO_WALLET,
    builtAt: "2026-12-07T00:00:00.000Z",
    asOf: "2026-12-07T00:00:00.000Z",
    tradeCount: 261,
    buyCount: 63,
    firstTradeAt: "2024-08-17T00:00:00.000Z",
    lastTradeAt: "2026-07-24T00:00:00.000Z",
    capped: false,
    isBot,
    traderType: isBot ? "bot_like" : "pump_chaser",
    cgCalls: 92,
    stats: { pump, newPool, nBuys: 63, nBuysDedup: 47, nBuysWithR30: 33 },
  };
}

describe("shareText", () => {
  it("1y3V fixture profile matches the pump worse template, uses consumer language, and is <= 230 chars", () => {
    const p = makeProfile(stat("pump_s_20", "worse", -0.56, 0.45, 14, 19));
    const text = shareText(p);
    assert.equal(
      text,
      [
        "🪞 My trading mirror says I'm a Pump chaser 🟠",
        "Buying after a pump: down 56% a month later.",
        "My other buys: up 45%.",
        "Mirror doesn't lie. What's yours? 👇",
      ].join("\n"),
    );
    assert.ok(text.includes("down 56%"));
    assert.ok(text.includes("up 45%"));
    assert.ok(text.includes("\n"));
    assert.doesNotMatch(text, /\bmedian\b/i);
    assert.doesNotMatch(text, /\bn=/i);
    assert.doesNotMatch(text, /\b30d\b/i);
    assert.doesNotMatch(text, /\bq\s*=/i);
    assert.ok(text.length <= MAX_SHARE_CHARS, `expected <= ${MAX_SHARE_CHARS} chars, got ${text.length}`);
  });

  it("picks the strongest finding when both pump and newPool have verdicts and uses 'an' for Early pool labels", () => {
    const p = makeProfile(
      stat("pump_s_20", "worse", -0.56, 0.45, 14, 19),
      stat("yeni_pool_24", "better", 3.59, 0.05, 7, 25),
    );
    const text = shareText(p);
    assert.equal(
      text,
      [
        "🪞 My trading mirror says I'm an Early pool hunter 🟢",
        "Buying pools under a day old: up 359% a month later.",
        "My other buys: up 5%.",
        "Turns out my FOMO works?? What's yours? 👇",
      ].join("\n"),
    );
    assert.ok(text.length <= MAX_SHARE_CHARS);
  });

  it("uses 'a' for Momentum rider and 'an' for Early pool chaser", () => {
    const momentum = shareText(makeProfile(stat("pump_s_20", "better", 0.4, 0.05)));
    assert.equal(
      momentum,
      [
        "🪞 My trading mirror says I'm a Momentum rider 🟢",
        "Buying after a pump: up 40% a month later.",
        "My other buys: up 5%.",
        "Turns out my FOMO works?? What's yours? 👇",
      ].join("\n"),
    );
    assert.ok(momentum.length <= MAX_SHARE_CHARS);

    const earlyChaser = shareText(
      makeProfile(stat("pump_s_20", "no_difference"), stat("yeni_pool_24", "worse", -0.9, -0.1)),
    );
    assert.equal(
      earlyChaser,
      [
        "🪞 My trading mirror says I'm an Early pool chaser 🟠",
        "Buying pools under a day old: down 90% a month later.",
        "My other buys: down 10%.",
        "Mirror doesn't lie. What's yours? 👇",
      ].join("\n"),
    );
    assert.ok(earlyChaser.length <= MAX_SHARE_CHARS);
  });

  it("handles no clear pattern and not enough history variants with newlines", () => {
    const noDiff = shareText(makeProfile(stat("pump_s_20", "no_difference"), ins("yeni_pool_24")));
    assert.equal(
      noDiff,
      [
        "🪞 I asked my trading mirror about my Solana habits.",
        "It says: no clear pattern. Boring or balanced? 🤔",
        "Check yours 👇",
      ].join("\n"),
    );
    assert.ok(noDiff.length <= MAX_SHARE_CHARS);

    const noDiffNewPool = shareText(makeProfile(ins("pump_s_20"), stat("yeni_pool_24", "no_difference")));
    assert.equal(noDiffNewPool, noDiff);

    const insufficient = shareText(makeProfile(ins("pump_s_20"), ins("yeni_pool_24")));
    assert.equal(
      insufficient,
      [
        "🪞 I asked my trading mirror about my Solana habits.",
        "Not enough trades yet to see a pattern. Check yours 👇",
      ].join("\n"),
    );
    assert.ok(insufficient.length <= MAX_SHARE_CHARS);
  });

  it("returns the fallback line for bot profiles", () => {
    assert.equal(
      shareText(makeProfile(stat("pump_s_20", "worse", -0.56, 0.45), ins("yeni_pool_24"), true)),
      FALLBACK_SHARE_TEXT,
    );
  });
});

describe("shareUrl", () => {
  it("builds an X intent URL with encoded text and siteUrl?address=<wallet>", () => {
    const p = makeProfile(stat("pump_s_20", "worse", -0.56, 0.45, 14, 19));
    const url = shareUrl(p, SITE_URL);
    assert.ok(url.startsWith("https://x.com/intent/post?"));
    const parsed = new URL(url);
    assert.equal(parsed.searchParams.get("text"), shareText(p));
    assert.equal(parsed.searchParams.get("url"), `${SITE_URL}?address=${DEMO_WALLET}`);
  });

  it("strips existing query/hash from siteUrl before adding ?address=", () => {
    const p = makeProfile(ins("pump_s_20"));
    const url = shareUrl(p, `${SITE_URL}?address=old#top`);
    const parsed = new URL(url);
    assert.equal(parsed.searchParams.get("url"), `${SITE_URL}?address=${DEMO_WALLET}`);
  });
});
