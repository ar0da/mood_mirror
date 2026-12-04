// GET /health body (shape fixed in docs/decisions.md D3). No secrets; counts come from indexed columns.
import type { DatabaseSync } from "node:sqlite";
import { callCounts } from "./db.ts";
import type { SqliteCache } from "./sqlite-cache.ts";

export interface HealthDeps {
  db: DatabaseSync;
  cache: SqliteCache;
  jobs: { counts(): { queued: number; running: number; error: number } };
  cg: { calls: number; cacheHits: number };
  bootStartedAt: number;
  readyAt: number | null;
  now?: () => number;
}

const mb = (b: number) => Math.round(b / 1024 / 1024);

export function buildHealth(d: HealthDeps) {
  const now = d.now ?? Date.now;
  const s = d.cache.stats();
  const profiles = Number((d.db.prepare("SELECT count(*) AS n FROM profiles").get() as { n: number }).n);
  const mem = process.memoryUsage();
  return {
    ok: true,
    uptimeS: Math.round((now() - d.bootStartedAt) / 1000),
    boot: { startedAt: new Date(d.bootStartedAt).toISOString(), readyMs: d.readyAt == null ? null : d.readyAt - d.bootStartedAt },
    db: { sizeBytes: s.sizeBytes, maxBytes: d.cache.maxBytes },
    cache: { responses: s.responses, tokens: s.tokens, profiles },
    jobs: d.jobs.counts(),
    coingecko: { callsSinceBoot: d.cg.calls, ...callCounts(d.db, new Date(now())), cacheHitsSinceBoot: d.cg.cacheHits },
    memory: { rssMb: mb(mem.rss), heapUsedMb: mb(mem.heapUsed) },
  };
}
