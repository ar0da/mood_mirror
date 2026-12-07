// Security audit lead 3 (run-1): an upstream outage during a rebuild must not replace a good stored profile
// with an empty one that is then served as ready for 24 h. Expected to FAIL until buildProfile stops failing open.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { SEED_AGGREGATES } from "@mood-mirror/engine/aggregate";
import { CgClient, type CacheEntry, type CacheStore } from "@mood-mirror/engine/cg";
import { decidePanel } from "@mood-mirror/engine/panel";
import { buildProfile, type Profile } from "@mood-mirror/engine/pipeline";
import { openDb } from "../src/db.ts";
import { ProfileJobs } from "../src/jobs.ts";

const W = "11111111111111111111111111111111";
const H = 3_600_000;

class MemCache implements CacheStore {
  m = new Map<string, CacheEntry>();
  get(k: string) {
    return this.m.get(k) ?? null;
  }
  set(k: string, e: CacheEntry) {
    this.m.set(k, e);
  }
}

/** A stored profile with a personal finding: this user tends to lose after pumps. */
function goodProfile(): Profile {
  const pump = {
    key: "pump_s_20" as const, verdict: "worse" as const, diffPts: -70, nYes: 14, nNo: 19, q: 0.01, p: 0.01,
    medYes: -0.5, medNo: 0.2, lossYes: 0, lossNo: 0, lossDiffPts: 0, sufficient: true,
  };
  const newPool = { ...pump, key: "yeni_pool_24" as const, verdict: "insufficient" as const, sufficient: false };
  return {
    version: 1, wallet: W, builtAt: "", asOf: "", tradeCount: 100, buyCount: 50,
    firstTradeAt: "2024-08-17T06:51:01Z", lastTradeAt: "2026-07-24T00:27:35Z",
    capped: false, isBot: false, traderType: "no_clear_pattern", cgCalls: 0,
    stats: { pump, newPool, nBuys: 50, nBuysDedup: 40, nBuysWithR30: 33 },
  } as Profile;
}

const pumpedCtx = {
  mint: "M", asOf: "2026-12-05T12:00:00.000Z", change24h: 0.31, pumped: true,
  oldestPoolCreatedAt: null, isNewPool: false, fearGreed: null,
};

describe("upstream outage during a profile rebuild (audit lead 3)", () => {
  const realFetch = globalThis.fetch;
  const realKey = process.env.COINGECKO_API_KEY;
  let calls = 0;

  beforeEach(() => {
    process.env.COINGECKO_API_KEY = "test-dummy-key"; // never the real key; no request leaves the process
    calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response('{"status":{"error_message":"quota"}}', { status: 403 });
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.COINGECKO_API_KEY;
    else process.env.COINGECKO_API_KEY = realKey;
  });

  it("keeps the good stored profile and records the build as failed", async () => {
    const db = openDb(":memory:");
    const t0 = Date.now();
    db.prepare("INSERT INTO profiles (wallet, json, built_at) VALUES (?, ?, ?)").run(W, JSON.stringify(goodProfile()), t0 - 25 * H);
    const before = decidePanel({ profile: goodProfile(), profileStatus: "ready", ctx: pumpedCtx, aggregates: SEED_AGGREGATES });
    assert.ok(before.lines.some((l) => l.source === "you"), "fixture: the good profile shows a personal line");

    const cg = new CgClient(Infinity, new MemCache(), 0);
    const jobs = new ProfileJobs(db, (w, s) => buildProfile(cg, w, { onProgress: s }), { now: () => t0 });
    assert.equal(jobs.get(W).status, "ready"); // stale (25 h): served and re-queued
    await jobs.drain();
    assert.ok(calls > 0, "the rebuild hit the (stubbed) upstream");

    const job = db.prepare("SELECT status, error FROM profile_jobs WHERE wallet = ?").get(W) as { status: string; error: string | null };
    const after = jobs.get(W);
    const stored = after.status === "ready" ? after.profile : null;
    const panel = decidePanel({ profile: stored, profileStatus: "ready", ctx: pumpedCtx, aggregates: SEED_AGGREGATES });
    console.log(`  upstream calls=${calls} job=${job.status} tradeCount=${stored?.tradeCount} lines=${panel.lines.map((l) => `${l.kind}/${l.source}: ${l.text}`).join(" | ")}`);

    assert.equal(stored?.tradeCount, 100, "the good profile must not be overwritten by an empty one");
    assert.notEqual(job.status, "done", "a build whose every upstream call failed must not be recorded as done");
    assert.ok(panel.lines.some((l) => l.source === "you"), "the user's personal line must survive an outage");
  });
});
