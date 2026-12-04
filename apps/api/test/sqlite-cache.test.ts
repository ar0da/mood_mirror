import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { callCounts, countCall, openDb } from "../src/db.ts";
import { SqliteCache } from "../src/sqlite-cache.ts";

const MINT = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";

describe("SqliteCache", () => {
  it("round-trips a body through gzip", () => {
    const db = openDb(":memory:");
    const c = new SqliteCache(db);
    const body = { data: { attributes: { ohlcv_list: [[1, 2, 3, 4, 5, 6]] } }, text: "ü→" };
    c.set("/x", { status: 200, body, fetchedAt: 123 });
    assert.deepEqual(c.get("/x"), { status: 200, body, fetchedAt: 123 });
    const row = db.prepare("SELECT body, bytes FROM responses WHERE key = ?").get("/x") as { body: Uint8Array; bytes: number };
    assert.equal(row.body[0], 0x1f); // gzip magic
    assert.equal(row.body[1], 0x8b);
    assert.equal(row.bytes, row.body.length);
  });

  it("returns null for a missing key", () => assert.equal(new SqliteCache(openDb(":memory:")).get("/nope"), null));

  it("fills the token column from /tokens/{mint}/ paths and counts distinct OHLCV tokens", () => {
    const db = openDb(":memory:");
    const c = new SqliteCache(db);
    c.set(`/onchain/networks/solana/tokens/${MINT}/ohlcv/hour?limit=30`, { status: 200, body: {}, fetchedAt: 1 });
    c.set(`/onchain/networks/solana/tokens/${MINT}/ohlcv/day?limit=1000`, { status: 200, body: {}, fetchedAt: 1 });
    c.set("/global/fear_and_greed_chart?days=max", { status: 200, body: {}, fetchedAt: 1 });
    const row = db.prepare("SELECT token FROM responses WHERE key LIKE '%ohlcv/hour%'").get() as { token: string };
    assert.equal(row.token, MINT);
    const s = c.stats();
    assert.equal(s.responses, 3);
    assert.equal(s.tokens, 1);
    assert.ok(s.sizeBytes > 0);
  });

  it("evicts least recently used responses until under the target", () => {
    const db = openDb(":memory:");
    const big = { s: "x".repeat(5000) + Math.random() }; // gzip shrinks this a lot; sizes stay comparable
    const c = new SqliteCache(db, { maxBytes: 1, targetBytes: 0 });
    for (let i = 0; i < 5; i++) c.set(`/k${i}`, { status: 200, body: big, fetchedAt: i });
    const one = (db.prepare("SELECT bytes FROM responses WHERE key='/k0'").get() as { bytes: number }).bytes;
    const c2 = new SqliteCache(db, { maxBytes: one * 3, targetBytes: one * 2 });
    db.prepare("UPDATE responses SET last_used_at = CAST(substr(key, 3) AS INTEGER)").run(); // k0 oldest … k4 newest
    const removed = c2.evictIfNeeded();
    assert.equal(removed, 3);
    const left = (db.prepare("SELECT key FROM responses ORDER BY key").all() as { key: string }[]).map((r) => r.key);
    assert.deepEqual(left, ["/k3", "/k4"]);
  });

  it("does nothing when under the cap", () => {
    const db = openDb(":memory:");
    const c = new SqliteCache(db);
    c.set("/a", { status: 200, body: {}, fetchedAt: 1 });
    assert.equal(c.evictIfNeeded(), 0);
  });

  it("never evicts profiles or jobs", () => {
    const db = openDb(":memory:");
    db.prepare("INSERT INTO profiles (wallet, json, built_at) VALUES ('w', '{}', 1)").run();
    db.prepare("INSERT INTO profile_jobs (wallet, status, attempts, created_at, updated_at) VALUES ('w', 'done', 0, 1, 1)").run();
    const c = new SqliteCache(db, { maxBytes: 1, targetBytes: 0 });
    c.set("/a", { status: 200, body: { a: 1 }, fetchedAt: 1 });
    c.evictIfNeeded();
    assert.equal((db.prepare("SELECT count(*) n FROM profiles").get() as { n: number }).n, 1);
    assert.equal((db.prepare("SELECT count(*) n FROM profile_jobs").get() as { n: number }).n, 1);
  });
});

describe("CoinGecko call counters", () => {
  it("count per UTC day and per month, persisted in the DB", () => {
    const db = openDb(":memory:");
    countCall(db, new Date("2026-12-05T01:00:00Z"));
    countCall(db, new Date("2026-12-05T23:00:00Z"));
    countCall(db, new Date("2026-12-04T12:00:00Z"));
    countCall(db, new Date("2026-11-30T12:00:00Z"));
    assert.deepEqual(callCounts(db, new Date("2026-12-05T12:00:00Z")), { callsToday: 2, callsThisMonth: 3 });
  });
});
