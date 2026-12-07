import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SignalStat, Verdict } from "@mood-mirror/engine/personal";
import type { Profile } from "@mood-mirror/engine/pipeline";
import { shareText, shareUrl } from "../src/lib/share.ts";

const DEMO_WALLET = "1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w";
const SITE_URL = "https://ar0da.github.io/mood_mirror/";
const FALLBACK = "I checked my own Solana trading habits with Mood Mirror.";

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
  it("1y3V fixture profile contains 'down 56%' and 'up 45%', uses consumer language, and is <= 230 chars", () => {
    const p = makeProfile(stat("pump_s_20", "worse", -0.56, 0.45, 14, 19));
    const text = shareText(p);
    assert.ok(text.includes("down 56%"), `expected 'down 56%' in: ${text}`);
    assert.ok(text.includes("up 45%"), `expected 'up 45%' in: ${text}`);
    assert.doesNotMatch(text, /\bmedian\b/i);
    assert.doesNotMatch(text, /\bn=/i);
    assert.doesNotMatch(text, /\b30d\b/i);
    assert.doesNotMatch(text, /\bq\s*=/i);
    assert.ok(text.length <= 230, `expected <= 230 chars, got ${text.length}`);
  });

  it("picks the strongest finding when both pump and newPool have verdicts", () => {
    const p = makeProfile(
      stat("pump_s_20", "worse", -0.56, 0.45, 14, 19),
      stat("yeni_pool_24", "better", 3.59, 0.05, 7, 25),
    );
    const text = shareText(p);
    assert.ok(text.includes("up 359%"), `expected 'up 359%' in: ${text}`);
    assert.ok(text.length <= 230);
  });

  it("handles pump better (positive and negative medYes) and newPool worse", () => {
    const pBetterPos = makeProfile(stat("pump_s_20", "better", 0.4, 0.05));
    assert.ok(shareText(pBetterPos).includes("up 40%"));
    assert.ok(shareText(pBetterPos).length <= 230);

    const pBetterNeg = makeProfile(stat("pump_s_20", "better", -0.15, -0.6));
    assert.ok(shareText(pBetterNeg).includes("down 15%"));
    assert.ok(shareText(pBetterNeg).includes("down 60%"));
    assert.ok(shareText(pBetterNeg).length <= 230);

    const npWorse = makeProfile(stat("pump_s_20", "no_difference"), stat("yeni_pool_24", "worse", -0.9, -0.1));
    assert.ok(shareText(npWorse).includes("down 90%"));
    assert.ok(shareText(npWorse).includes("down 10%"));
    assert.ok(shareText(npWorse).length <= 230);
  });

  it("returns the fallback line when there is no personal verdict or profile is a bot", () => {
    assert.equal(shareText(makeProfile(ins("pump_s_20"), ins("yeni_pool_24"))), FALLBACK);
    assert.equal(shareText(makeProfile(stat("pump_s_20", "no_difference"), ins("yeni_pool_24"))), FALLBACK);
    assert.equal(shareText(makeProfile(stat("pump_s_20", "worse", -0.56, 0.45), ins("yeni_pool_24"), true)), FALLBACK);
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
