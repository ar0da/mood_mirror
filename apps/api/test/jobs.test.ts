import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Profile, ProfileStep } from "@mood-mirror/engine/pipeline";
import { openDb } from "../src/db.ts";
import { ProfileJobs } from "../src/jobs.ts";

const fakeProfile = (wallet: string) => ({ version: 1, wallet, builtAt: "now" }) as unknown as Profile;

/** A build function whose calls can be resolved or rejected by the test. */
function controllable() {
  const calls: { wallet: string; resolve: () => void; reject: (e: Error) => void }[] = [];
  const build = (wallet: string, onStep: (s: ProfileStep) => void) =>
    new Promise<Profile>((resolve, reject) => {
      onStep("trades");
      calls.push({ wallet, resolve: () => resolve(fakeProfile(wallet)), reject });
    });
  return { calls, build };
}
const tick = () => new Promise((r) => setImmediate(r));

describe("ProfileJobs", () => {
  it("queues a build on first request and reports building with the current step", async () => {
    const db = openDb(":memory:");
    const { calls, build } = controllable();
    const jobs = new ProfileJobs(db, build);
    const r = jobs.get("W1");
    assert.equal(r.status, "building");
    await tick();
    assert.equal(calls.length, 1);
    const r2 = jobs.get("W1");
    assert.equal(r2.status, "building");
    assert.equal(r2.status === "building" && r2.step, "trades");
    calls[0].resolve();
    await jobs.drain();
    const r3 = jobs.get("W1");
    assert.equal(r3.status, "ready");
    assert.equal(r3.status === "ready" && r3.profile.wallet, "W1");
  });

  it("running job is requeued on boot", async () => {
    const db = openDb(":memory:");
    db.prepare("INSERT INTO profile_jobs (wallet, status, attempts, created_at, updated_at) VALUES ('W1', 'running', 0, 1, 1)").run();
    const { calls, build } = controllable();
    const jobs = new ProfileJobs(db, build);
    assert.equal(jobs.recover(), 1);
    jobs.start();
    await tick();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].wallet, "W1");
    calls[0].resolve();
    await jobs.drain();
    assert.equal(jobs.get("W1").status, "ready");
  });

  it("one build at a time", async () => {
    const db = openDb(":memory:");
    const { calls, build } = controllable();
    const jobs = new ProfileJobs(db, build);
    jobs.get("W1");
    jobs.get("W2");
    await tick();
    assert.equal(calls.length, 1);
    calls[0].resolve();
    await tick();
    await tick();
    assert.equal(calls.length, 2);
    assert.equal(calls[1].wallet, "W2");
    calls[1].resolve();
    await jobs.drain();
    assert.deepEqual(jobs.counts(), { queued: 0, running: 0, error: 0 });
  });

  it("failed build retried up to 3 attempts then error; the next request requeues it", async () => {
    const db = openDb(":memory:");
    let n = 0;
    const jobs = new ProfileJobs(db, async () => {
      n++;
      throw new Error("HTTP 429");
    });
    jobs.get("W1");
    await jobs.drain();
    assert.equal(n, 3);
    const r = jobs.get("W1");
    assert.equal(r.status, "error");
    assert.equal(r.status === "error" && r.message, "HTTP 429");
    await jobs.drain();
    assert.equal(n, 6); // requeued by the request above
  });

  it("stale profile served while rebuild queued", async () => {
    const db = openDb(":memory:");
    let now = 1_000_000;
    const { calls, build } = controllable();
    const jobs = new ProfileJobs(db, build, { maxAgeMs: 1000, now: () => now });
    jobs.get("W1");
    await tick();
    calls[0].resolve();
    await jobs.drain();
    now += 5000;
    const r = jobs.get("W1");
    assert.equal(r.status, "ready");
    await tick();
    assert.equal(calls.length, 2);
    assert.equal(jobs.get("W1").status, "ready");
    calls[1].resolve();
    await jobs.drain();
  });
});
