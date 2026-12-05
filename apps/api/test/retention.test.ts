import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { openDb, purgeStale, RETENTION_MS } from "../src/db.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 5);
const OLD = NOW - 31 * DAY;
const RECENT = NOW - 2 * DAY;

function seed() {
  const db = openDb(":memory:");
  const profile = db.prepare("INSERT INTO profiles (wallet, json, built_at) VALUES (?, '{}', ?)");
  profile.run("oldWallet", OLD);
  profile.run("recentWallet", RECENT);
  const job = db.prepare("INSERT INTO profile_jobs (wallet, status, attempts, created_at, updated_at) VALUES (?, ?, 1, ?, ?)");
  job.run("oldWallet", "done", OLD, OLD);
  job.run("recentWallet", "done", RECENT, RECENT);
  job.run("oldQueued", "queued", OLD, OLD);
  const resp = db.prepare("INSERT INTO responses (key, status, body, bytes, fetched_at, last_used_at) VALUES (?, 200, x'00', 1, ?, ?)");
  resp.run("/onchain/networks/solana/wallets/oldWallet/trades", OLD, OLD);
  resp.run("/onchain/networks/solana/wallets/recentWallet/trades", OLD, RECENT);
  return db;
}
const keys = (db: ReturnType<typeof openDb>, sql: string) => (db.prepare(sql).all() as { k: string }[]).map((r) => r.k).sort();

describe("purgeStale: data unused for 30 days is deleted (privacy policy)", () => {
  it("the retention period is 30 days", () => assert.equal(RETENTION_MS, 30 * DAY));

  it("deletes old profiles, finished jobs and responses; keeps recent ones", () => {
    const db = seed();
    assert.deepEqual(purgeStale(db, NOW), { profiles: 1, jobs: 1, responses: 1 });
    assert.deepEqual(keys(db, "SELECT wallet AS k FROM profiles"), ["recentWallet"]);
    assert.deepEqual(keys(db, "SELECT key AS k FROM responses"), ["/onchain/networks/solana/wallets/recentWallet/trades"]);
  });

  it("never deletes a job that is queued or running", () => {
    const db = seed();
    purgeStale(db, NOW);
    assert.deepEqual(keys(db, "SELECT wallet AS k FROM profile_jobs"), ["oldQueued", "recentWallet"]);
  });
});
