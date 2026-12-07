// SQLite on the Railway volume: everything that must survive the service sleeping (D3).
import { DatabaseSync } from "node:sqlite";
import type { SignalRow, WalletRow } from "@mood-mirror/engine/aggregate";

export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS responses (
      key TEXT PRIMARY KEY,
      category TEXT,
      token TEXT,
      status INTEGER NOT NULL,
      body BLOB NOT NULL,
      bytes INTEGER NOT NULL,
      fetched_at INTEGER NOT NULL,
      last_used_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS responses_token ON responses(token);
    CREATE INDEX IF NOT EXISTS responses_last_used ON responses(last_used_at);
    CREATE TABLE IF NOT EXISTS profiles (
      wallet TEXT PRIMARY KEY,
      json TEXT NOT NULL,
      built_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS profile_jobs (
      wallet TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      step TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      error TEXT
    );
    CREATE TABLE IF NOT EXISTS cg_calls (
      day TEXT PRIMARY KEY,
      calls INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS aggregate_contributions (
      id INTEGER PRIMARY KEY,
      day TEXT NOT NULL,
      source TEXT NOT NULL,
      pump_med_yes REAL,
      pump_med_no REAL,
      pump_n_yes INTEGER,
      pump_n_no INTEGER,
      new_pool_med_yes REAL,
      new_pool_med_no REAL,
      new_pool_n_yes INTEGER,
      new_pool_n_no INTEGER
    );
    CREATE INDEX IF NOT EXISTS aggregate_contributions_day ON aggregate_contributions(day);
  `);
  const profileCols = db.prepare("PRAGMA table_info(profiles)").all() as { name: string }[];
  if (!profileCols.some((c) => c.name === "contributed_at")) {
    db.exec("ALTER TABLE profiles ADD COLUMN contributed_at INTEGER");
  }
  return db;
}

interface ContributionDbRow {
  pump_med_yes: number | null;
  pump_med_no: number | null;
  pump_n_yes: number | null;
  pump_n_no: number | null;
  new_pool_med_yes: number | null;
  new_pool_med_no: number | null;
  new_pool_n_yes: number | null;
  new_pool_n_no: number | null;
}

function toSignalRow(medYes: number | null, medNo: number | null, nYes: number | null, nNo: number | null): SignalRow | null {
  if (medYes == null || medNo == null || nYes == null || nNo == null) return null;
  return { medYes, medNo, nYes, nNo };
}

/** Anonymous per-wallet medians contributed by consenting website users (D11). */
export function readWebsiteRows(db: DatabaseSync): WalletRow[] {
  const rows = db
    .prepare(
      `SELECT pump_med_yes, pump_med_no, pump_n_yes, pump_n_no,
              new_pool_med_yes, new_pool_med_no, new_pool_n_yes, new_pool_n_no
       FROM aggregate_contributions
       WHERE source = 'website'`,
    )
    .all() as unknown as ContributionDbRow[];
  return rows.map((r) => ({
    pump: toSignalRow(r.pump_med_yes, r.pump_med_no, r.pump_n_yes, r.pump_n_no),
    newPool: toSignalRow(r.new_pool_med_yes, r.new_pool_med_no, r.new_pool_n_yes, r.new_pool_n_no),
    source: "website",
  }));
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/** One real CoinGecko call (not a cache hit). */
export function countCall(db: DatabaseSync, now = new Date()): void {
  db.prepare("INSERT INTO cg_calls (day, calls) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET calls = calls + 1").run(dayOf(now));
}

export function callCounts(db: DatabaseSync, now = new Date()): { callsToday: number; callsThisMonth: number } {
  const today = dayOf(now);
  const t = db.prepare("SELECT calls FROM cg_calls WHERE day = ?").get(today) as { calls: number } | undefined;
  const m = db.prepare("SELECT COALESCE(SUM(calls), 0) AS n FROM cg_calls WHERE day LIKE ?").get(today.slice(0, 7) + "-%") as { n: number };
  return { callsToday: t?.calls ?? 0, callsThisMonth: Number(m.n) };
}

/** Privacy policy: wallet data unused for this long is deleted. A profile in use is rebuilt every 24 h, so `built_at` tracks use. */
export const RETENTION_MS = 30 * 86_400_000;

/** Deletes profiles, finished jobs and cached responses unused for RETENTION_MS. Queued or running jobs stay. */
export function purgeStale(db: DatabaseSync, now = Date.now()): { profiles: number; jobs: number; responses: number } {
  const cutoff = now - RETENTION_MS;
  const n = (sql: string) => Number(db.prepare(sql).run(cutoff).changes);
  return {
    profiles: n("DELETE FROM profiles WHERE built_at < ?"),
    jobs: n("DELETE FROM profile_jobs WHERE updated_at < ? AND status IN ('done', 'error')"),
    responses: n("DELETE FROM responses WHERE last_used_at < ?"),
  };
}

/** File size as SQLite sees it (page_count × page_size). */
export function dbSizeBytes(db: DatabaseSync): number {
  const pc = db.prepare("PRAGMA page_count").get() as { page_count: number };
  const ps = db.prepare("PRAGMA page_size").get() as { page_size: number };
  return Number(pc.page_count) * Number(ps.page_size);
}
