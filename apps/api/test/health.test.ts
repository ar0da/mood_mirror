import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { countCall, openDb } from "../src/db.ts";
import { buildHealth } from "../src/health.ts";
import { SqliteCache } from "../src/sqlite-cache.ts";

describe("buildHealth", () => {
  it("has every field from docs/decisions.md D3", () => {
    const db = openDb(":memory:");
    const cache = new SqliteCache(db, { maxBytes: 1000, targetBytes: 900 });
    cache.set("/onchain/networks/solana/tokens/EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm/ohlcv/hour?limit=30", { status: 200, body: {}, fetchedAt: 1 });
    db.prepare("INSERT INTO profiles (wallet, json, built_at) VALUES ('w', '{}', 1)").run();
    countCall(db);
    const h = buildHealth({
      db, cache,
      jobs: { counts: () => ({ queued: 1, running: 0, error: 2 }) },
      cg: { calls: 7, cacheHits: 11 },
      bootStartedAt: Date.parse("2026-12-05T10:00:00Z"),
      readyAt: Date.parse("2026-12-05T10:00:00.840Z"),
      now: () => Date.parse("2026-12-05T10:01:00.000Z"),
    }) as any;
    assert.equal(h.ok, true);
    assert.equal(h.uptimeS, 60);
    assert.deepEqual(h.boot, { startedAt: "2026-12-05T10:00:00.000Z", readyMs: 840 });
    assert.ok(h.db.sizeBytes > 0);
    assert.equal(h.db.maxBytes, 1000);
    assert.deepEqual(h.cache, { responses: 1, tokens: 1, profiles: 1 });
    assert.deepEqual(h.jobs, { queued: 1, running: 0, error: 2 });
    assert.equal(h.coingecko.callsSinceBoot, 7);
    assert.equal(h.coingecko.cacheHitsSinceBoot, 11);
    assert.equal(typeof h.coingecko.callsToday, "number");
    assert.equal(typeof h.coingecko.callsThisMonth, "number");
    assert.equal(typeof h.memory.rssMb, "number");
    assert.equal(typeof h.memory.heapUsedMb, "number");
  });

  it("readyMs is null until the server is listening", () => {
    const db = openDb(":memory:");
    const h = buildHealth({
      db, cache: new SqliteCache(db), jobs: { counts: () => ({ queued: 0, running: 0, error: 0 }) }, cg: { calls: 0, cacheHits: 0 },
      bootStartedAt: 0, readyAt: null,
    }) as any;
    assert.equal(h.boot.readyMs, null);
  });
});
