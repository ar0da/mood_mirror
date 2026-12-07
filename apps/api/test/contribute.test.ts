import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { aggregateFrom, SEED_AGGREGATES } from "@mood-mirror/engine/aggregate";
import { SEED_ROWS } from "@mood-mirror/engine/aggregate-seed";
import type { Profile } from "@mood-mirror/engine/pipeline";
import { createApp, type AppDeps } from "../src/app.ts";
import { contribute, DAILY_CONTRIBUTION_CAP, readWebsiteRows, type ContributeResult } from "../src/contribute.ts";
import { openDb } from "../src/db.ts";
import { ProfileJobs } from "../src/jobs.ts";

const WALLET = "1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w";
const WALLET_2 = "22222222222222222222222222222222";
const WEBSITE = "https://ar0da.github.io";
const EXT = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);

interface StatOverrides {
  nYes?: number;
  nNo?: number;
  medYes?: number | null;
  medNo?: number | null;
  sufficient?: boolean;
}

function makeProfile(
  wallet: string,
  opts: { isBot?: boolean; pump?: StatOverrides; newPool?: StatOverrides } = {},
): Profile {
  const pump = {
    key: "pump_s_20" as const,
    verdict: "worse" as const,
    diffPts: -40,
    nYes: 14,
    nNo: 19,
    q: 0.01,
    p: 0.01,
    medYes: -0.6,
    medNo: -0.2,
    lossYes: 0.8,
    lossNo: 0.5,
    lossDiffPts: 30,
    sufficient: true,
    ...opts.pump,
  };
  const newPool = {
    key: "yeni_pool_24" as const,
    verdict: "worse" as const,
    diffPts: -50,
    nYes: 8,
    nNo: 22,
    q: 0.02,
    p: 0.02,
    medYes: -0.9,
    medNo: -0.4,
    lossYes: 0.9,
    lossNo: 0.6,
    lossDiffPts: 30,
    sufficient: true,
    ...opts.newPool,
  };
  return {
    version: 1,
    wallet,
    builtAt: "2026-12-07T10:00:00.000Z",
    asOf: "2026-12-07T10:00:00.000Z",
    tradeCount: 100,
    buyCount: 50,
    firstTradeAt: "2025-01-01T00:00:00.000Z",
    lastTradeAt: "2026-11-01T00:00:00.000Z",
    capped: false,
    isBot: opts.isBot ?? false,
    traderType: opts.isBot ? "bot_like" : "pump_chaser",
    cgCalls: 10,
    stats: { nBuys: 50, nBuysDedup: 40, nBuysWithR30: 33, pump, newPool },
  } as unknown as Profile;
}

function insertProfile(db: DatabaseSync, profile: Profile, builtAt = NOW) {
  db.prepare("INSERT INTO profiles (wallet, json, built_at) VALUES (?, ?, ?)").run(
    profile.wallet,
    JSON.stringify(profile),
    builtAt,
  );
}

function makeApp(contributeFn: (wallet: string) => ContributeResult, over: Partial<AppDeps> = {}) {
  return createApp({
    jobs: { get: () => ({ status: "building", step: null, startedAt: "" }) },
    context: async () => ({
      mint: "M",
      asOf: "",
      change24h: 0,
      pumped: false,
      oldestPoolCreatedAt: null,
      isNewPool: false,
      fearGreed: null,
    }),
    priceChange: async () => null,
    contribute: contributeFn,
    aggregates: () => SEED_AGGREGATES,
    health: () => ({ ok: true }),
    allowedOrigins: [EXT, WEBSITE],
    websiteOrigin: WEBSITE,
    ...over,
  });
}

describe("contribute() storage logic", () => {
  it("no ready profile → 404", () => {
    const db = openDb(":memory:");
    assert.deepEqual(contribute(db, WALLET, NOW, new Set()), { status: 404 });
    const rows = db.prepare("SELECT * FROM aggregate_contributions").all();
    assert.equal(rows.length, 0);
  });

  it("first contribution → 200 added, row has no wallet", () => {
    const db = openDb(":memory:");
    insertProfile(db, makeProfile(WALLET));
    const res = contribute(db, WALLET, NOW, new Set());
    assert.deepEqual(res, { status: 200, added: true });

    const rows = db.prepare("SELECT * FROM aggregate_contributions").all() as Record<string, unknown>[];
    assert.equal(rows.length, 1);
    const row = rows[0];
    assert.equal("wallet" in row, false);
    for (const val of Object.values(row)) {
      assert.notEqual(val, WALLET);
    }
    assert.equal(row.day, "2026-12-07");
    assert.equal(row.source, "website");
    assert.equal(row.pump_med_yes, -0.6);
    assert.equal(row.pump_med_no, -0.2);
    assert.equal(row.pump_n_yes, 14);
    assert.equal(row.pump_n_no, 19);
    assert.equal(row.new_pool_med_yes, -0.9);
    assert.equal(row.new_pool_med_no, -0.4);
    assert.equal(row.new_pool_n_yes, 8);
    assert.equal(row.new_pool_n_no, 22);

    const pRow = db.prepare("SELECT contributed_at FROM profiles WHERE wallet = ?").get(WALLET) as {
      contributed_at: number | null;
    };
    assert.equal(pRow.contributed_at, NOW);

    assert.deepEqual(readWebsiteRows(db), [
      {
        pump: { medYes: -0.6, medNo: -0.2, nYes: 14, nNo: 19 },
        newPool: { medYes: -0.9, medNo: -0.4, nYes: 8, nNo: 22 },
        source: "website",
      },
    ]);
  });

  it("second time → 409", () => {
    const db = openDb(":memory:");
    insertProfile(db, makeProfile(WALLET));
    assert.deepEqual(contribute(db, WALLET, NOW, new Set()), { status: 200, added: true });
    assert.deepEqual(contribute(db, WALLET, NOW + 1000, new Set()), { status: 409 });
    assert.equal(db.prepare("SELECT * FROM aggregate_contributions").all().length, 1);
  });

  it("contributed_at survives a rebuild", async () => {
    const db = openDb(":memory:");
    let clock = NOW;
    const jobs = new ProfileJobs(db, async (w) => makeProfile(w), { maxAgeMs: 1000, now: () => clock });
    jobs.get(WALLET);
    await jobs.drain();

    assert.deepEqual(contribute(db, WALLET, clock, new Set()), { status: 200, added: true });

    // Advance past maxAgeMs so jobs.get() triggers a rebuild using the real upsert in jobs.ts
    clock += 5000;
    assert.equal(jobs.get(WALLET).status, "ready");
    await jobs.drain();

    assert.deepEqual(contribute(db, WALLET, clock, new Set()), { status: 409 });
    assert.equal(db.prepare("SELECT * FROM aggregate_contributions").all().length, 1);
  });

  it("research wallet → 200 not added and does not set contributed_at", () => {
    const db = openDb(":memory:");
    insertProfile(db, makeProfile(WALLET_2));
    const hash = createHash("sha256").update(WALLET_2).digest("hex");
    const res = contribute(db, WALLET_2, NOW, new Set([hash]));
    assert.deepEqual(res, { status: 200, added: false, reason: "research_wallet" });
    assert.equal(db.prepare("SELECT * FROM aggregate_contributions").all().length, 0);
    const pRow = db.prepare("SELECT contributed_at FROM profiles WHERE wallet = ?").get(WALLET_2) as {
      contributed_at: number | null;
    };
    assert.equal(pRow.contributed_at, null);

    // Same wallet with default RESEARCH_WALLET_HASHES (not a research wallet) succeeds
    assert.deepEqual(contribute(db, WALLET_2, NOW), { status: 200, added: true });
    assert.equal(db.prepare("SELECT * FROM aggregate_contributions").all().length, 1);
  });

  it("bot or insufficient → not added; only pump sufficient → new_pool_* NULL", () => {
    // 1. Bot profile → not_enough_data, no row, contributed_at stays null
    {
      const db = openDb(":memory:");
      insertProfile(db, makeProfile(WALLET, { isBot: true }));
      assert.deepEqual(contribute(db, WALLET, NOW, new Set()), {
        status: 200,
        added: false,
        reason: "not_enough_data",
      });
      assert.equal(db.prepare("SELECT * FROM aggregate_contributions").all().length, 0);
      const pRow = db.prepare("SELECT contributed_at FROM profiles WHERE wallet = ?").get(WALLET) as {
        contributed_at: number | null;
      };
      assert.equal(pRow.contributed_at, null);
    }

    // 2. Both stats with nYes 4 → not_enough_data, no row, contributed_at stays null
    {
      const db = openDb(":memory:");
      insertProfile(
        db,
        makeProfile(WALLET, {
          pump: { nYes: 4, nNo: 10, sufficient: false },
          newPool: { nYes: 4, nNo: 10, sufficient: false },
        }),
      );
      assert.deepEqual(contribute(db, WALLET, NOW, new Set()), {
        status: 200,
        added: false,
        reason: "not_enough_data",
      });
      assert.equal(db.prepare("SELECT * FROM aggregate_contributions").all().length, 0);
      const pRow = db.prepare("SELECT contributed_at FROM profiles WHERE wallet = ?").get(WALLET) as {
        contributed_at: number | null;
      };
      assert.equal(pRow.contributed_at, null);
    }

    // 3. Only pump sufficient → row stored with new_pool_* NULL
    {
      const db = openDb(":memory:");
      insertProfile(
        db,
        makeProfile(WALLET, {
          pump: { nYes: 5, nNo: 5, medYes: -0.5, medNo: -0.1, sufficient: true },
          newPool: { nYes: 4, nNo: 20, medYes: -0.8, medNo: -0.3, sufficient: false },
        }),
      );
      assert.deepEqual(contribute(db, WALLET, NOW, new Set()), { status: 200, added: true });
      const rows = db.prepare("SELECT * FROM aggregate_contributions").all() as Record<string, unknown>[];
      assert.equal(rows.length, 1);
      assert.equal(rows[0].pump_med_yes, -0.5);
      assert.equal(rows[0].pump_med_no, -0.1);
      assert.equal(rows[0].pump_n_yes, 5);
      assert.equal(rows[0].pump_n_no, 5);
      assert.equal(rows[0].new_pool_med_yes, null);
      assert.equal(rows[0].new_pool_med_no, null);
      assert.equal(rows[0].new_pool_n_yes, null);
      assert.equal(rows[0].new_pool_n_no, null);

      assert.deepEqual(readWebsiteRows(db), [
        {
          pump: { medYes: -0.5, medNo: -0.1, nYes: 5, nNo: 5 },
          newPool: null,
          source: "website",
        },
      ]);
    }
  });

  it("daily cap → 429 on today's day; next UTC day allowed", () => {
    const db = openDb(":memory:");
    const ins = db.prepare(
      `INSERT INTO aggregate_contributions (day, source, pump_med_yes, pump_med_no, pump_n_yes, pump_n_no)
       VALUES (?, 'website', -0.5, -0.2, 10, 10)`,
    );
    for (let i = 0; i < DAILY_CONTRIBUTION_CAP; i++) ins.run("2026-12-07");

    insertProfile(db, makeProfile(WALLET));
    assert.deepEqual(contribute(db, WALLET, NOW, new Set()), { status: 429 });

    // Next UTC day succeeds
    const nextDay = Date.UTC(2026, 11, 8, 0, 0, 1);
    assert.deepEqual(contribute(db, WALLET, nextDay, new Set()), { status: 200, added: true });
  });

  it("migrates an existing profiles table without contributed_at idempotently", () => {
    const dir = mkdtempSync(join(tmpdir(), "mm-migrate-"));
    const dbPath = join(dir, "old.db");
    try {
      const legacy = new DatabaseSync(dbPath);
      legacy.exec(`
        CREATE TABLE profiles (
          wallet TEXT PRIMARY KEY,
          json TEXT NOT NULL,
          built_at INTEGER NOT NULL
        );
      `);
      legacy.prepare("INSERT INTO profiles (wallet, json, built_at) VALUES (?, ?, ?)").run(
        WALLET,
        JSON.stringify(makeProfile(WALLET)),
        NOW,
      );
      legacy.close();

      const db1 = openDb(dbPath);
      assert.deepEqual(contribute(db1, WALLET, NOW, new Set()), { status: 200, added: true });
      db1.close();

      // Re-opening does not fail when contributed_at already exists
      const db2 = openDb(dbPath);
      assert.deepEqual(contribute(db2, WALLET, NOW, new Set()), { status: 409 });
      db2.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("POST /contribute/:wallet route & CORS", () => {
  it("invalid wallet → 400 (checked before Origin / Content-Type guard)", async () => {
    const a = makeApp(() => ({ status: 200, added: true }));
    const r = await a.request("/contribute/not-a-wallet!", { method: "POST" });
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), { error: "invalid_wallet" });
  });

  it("missing or other Origin → 403", async () => {
    const a = makeApp(() => ({ status: 200, added: true }));
    const missing = await a.request(`/contribute/${WALLET}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    assert.equal(missing.status, 403);

    const evil = await a.request(`/contribute/${WALLET}`, {
      method: "POST",
      headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
    });
    assert.equal(evil.status, 403);

    // Even an allowed extension origin cannot trigger /contribute (D11)
    const ext = await a.request(`/contribute/${WALLET}`, {
      method: "POST",
      headers: { Origin: EXT, "Content-Type": "application/json" },
    });
    assert.equal(ext.status, 403);
  });

  it("Content-Type: text/plain or missing → 403", async () => {
    const a = makeApp(() => ({ status: 200, added: true }));
    const plain = await a.request(`/contribute/${WALLET}`, {
      method: "POST",
      headers: { Origin: WEBSITE, "Content-Type": "text/plain" },
    });
    assert.equal(plain.status, 403);

    const missing = await a.request(`/contribute/${WALLET}`, {
      method: "POST",
      headers: { Origin: WEBSITE },
    });
    assert.equal(missing.status, 403);
  });

  it("correct Origin + JSON → 200 and maps 404/409/429/not-added results", async () => {
    const db = openDb(":memory:");
    insertProfile(db, makeProfile(WALLET));
    const compute = () => {
      const rows = [...SEED_ROWS, ...readWebsiteRows(db)];
      return { pump: aggregateFrom(rows, "pump"), newPool: aggregateFrom(rows, "newPool") };
    };
    let cached = compute();
    const a = makeApp(
      (w) => {
        const res = contribute(db, w, NOW, new Set());
        if (res.status === 200 && res.added) cached = compute();
        return res;
      },
      { aggregates: () => cached },
    );
    const headers = { Origin: WEBSITE, "Content-Type": "application/json" };

    // 404 when no profile
    const r404 = await a.request(`/contribute/${WALLET_2}`, { method: "POST", headers });
    assert.equal(r404.status, 404);
    assert.deepEqual(await r404.json(), { error: "profile_not_found" });

    // 200 added (with charset param on Content-Type too) returns fresh wallet counts
    const r200 = await a.request(`/contribute/${WALLET}`, {
      method: "POST",
      headers: { Origin: WEBSITE, "Content-Type": "application/json; charset=utf-8" },
      body: "{}",
    });
    assert.equal(r200.status, 200);
    assert.deepEqual(await r200.json(), {
      added: true,
      wallets: {
        pump: SEED_AGGREGATES.pump.wallets + 1,
        newPool: SEED_AGGREGATES.newPool.wallets + 1,
      },
    });

    // 409 second time
    const r409 = await a.request(`/contribute/${WALLET}`, { method: "POST", headers });
    assert.equal(r409.status, 409);
    assert.deepEqual(await r409.json(), { error: "already_contributed" });

    // 200 not added (research_wallet)
    const aRes = makeApp(() => ({ status: 200, added: false, reason: "research_wallet" }));
    const rRes = await aRes.request(`/contribute/${WALLET}`, { method: "POST", headers });
    assert.equal(rRes.status, 200);
    assert.deepEqual(await rRes.json(), {
      added: false,
      reason: "research_wallet",
      wallets: {
        pump: SEED_AGGREGATES.pump.wallets,
        newPool: SEED_AGGREGATES.newPool.wallets,
      },
    });

    // 429 daily cap
    const aCap = makeApp(() => ({ status: 429 }));
    const r429 = await aCap.request(`/contribute/${WALLET}`, { method: "POST", headers });
    assert.equal(r429.status, 429);
    assert.deepEqual(await r429.json(), { error: "daily_limit" });
  });

  it("OPTIONS preflight: allowed for website origin with POST, blocked for evil origin", async () => {
    const a = makeApp(() => ({ status: 200, added: true }));
    const ok = await a.request(`/contribute/${WALLET}`, {
      method: "OPTIONS",
      headers: {
        Origin: WEBSITE,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Content-Type",
      },
    });
    assert.equal(ok.status, 204);
    assert.equal(ok.headers.get("access-control-allow-origin"), WEBSITE);
    assert.ok(ok.headers.get("access-control-allow-methods")?.includes("POST"));
    assert.ok(ok.headers.get("access-control-allow-headers")?.toLowerCase().includes("content-type"));

    const evil = await a.request(`/contribute/${WALLET}`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://evil.example",
        "Access-Control-Request-Method": "POST",
      },
    });
    assert.equal(evil.headers.get("access-control-allow-origin"), null);
  });
});
