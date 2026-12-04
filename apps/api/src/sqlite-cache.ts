// CoinGecko response cache in SQLite: gzip bodies, LRU eviction under a size cap (0.5 GB volume, D3).
import type { DatabaseSync } from "node:sqlite";
import { gunzipSync, gzipSync } from "node:zlib";
import type { CacheEntry, CacheStore } from "@mood-mirror/engine/cg";
import { dbSizeBytes } from "./db.ts";

const MB = 1024 * 1024;
const TOKEN_RE = /\/tokens\/([1-9A-HJ-NP-Za-km-z]{32,44})\//;
const CATEGORY_RE = /\/(ohlcv\/hour|ohlcv\/day|trades|pools|pnl|fear_and_greed_chart)/;

export interface CacheOptions {
  maxBytes?: number;
  targetBytes?: number;
}

export class SqliteCache implements CacheStore {
  readonly maxBytes: number;
  private targetBytes: number;

  constructor(private db: DatabaseSync, opts: CacheOptions = {}) {
    this.maxBytes = opts.maxBytes ?? 350 * MB;
    this.targetBytes = opts.targetBytes ?? 300 * MB;
  }

  get(key: string): CacheEntry | null {
    const row = this.db.prepare("SELECT status, body, fetched_at FROM responses WHERE key = ?").get(key) as
      | { status: number; body: Uint8Array; fetched_at: number }
      | undefined;
    if (!row) return null;
    this.db.prepare("UPDATE responses SET last_used_at = ? WHERE key = ?").run(Date.now(), key);
    return { status: row.status, body: JSON.parse(gunzipSync(row.body).toString("utf8")), fetchedAt: row.fetched_at };
  }

  set(key: string, e: CacheEntry): void {
    const body = gzipSync(JSON.stringify(e.body));
    this.db
      .prepare(
        `INSERT INTO responses (key, category, token, status, body, bytes, fetched_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET category = excluded.category, token = excluded.token, status = excluded.status,
           body = excluded.body, bytes = excluded.bytes, fetched_at = excluded.fetched_at, last_used_at = excluded.last_used_at`,
      )
      .run(key, CATEGORY_RE.exec(key)?.[1] ?? null, TOKEN_RE.exec(key)?.[1] ?? null, e.status, body, body.length, e.fetchedAt, Date.now());
  }

  private usedBytes(): number {
    return Number((this.db.prepare("SELECT COALESCE(SUM(bytes), 0) AS n FROM responses").get() as { n: number }).n);
  }

  /** Above maxBytes (sum of stored bodies), delete least recently used responses until at or under targetBytes. */
  evictIfNeeded(): number {
    let used = this.usedBytes();
    if (used <= this.maxBytes) return 0;
    const rows = this.db.prepare("SELECT key, bytes FROM responses ORDER BY last_used_at ASC").all() as { key: string; bytes: number }[];
    const del = this.db.prepare("DELETE FROM responses WHERE key = ?");
    let removed = 0;
    for (const r of rows) {
      if (used <= this.targetBytes) break;
      del.run(r.key);
      used -= r.bytes;
      removed++;
    }
    return removed;
  }

  stats(): { responses: number; tokens: number; sizeBytes: number } {
    const r = this.db.prepare("SELECT count(*) AS n FROM responses").get() as { n: number };
    const t = this.db
      .prepare("SELECT count(DISTINCT token) AS n FROM responses WHERE token IS NOT NULL AND category LIKE 'ohlcv/%'")
      .get() as { n: number };
    return { responses: Number(r.n), tokens: Number(t.n), sizeBytes: dbSizeBytes(this.db) };
  }
}
