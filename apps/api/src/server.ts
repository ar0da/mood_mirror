// Boot: open the DB on the volume, requeue interrupted jobs, start the worker, listen. Boot time is reported in /health.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { aggregateFrom, type Aggregate } from "@mood-mirror/engine/aggregate";
import { SEED_ROWS } from "@mood-mirror/engine/aggregate-seed";
import { CgClient } from "@mood-mirror/engine/cg";
import { getTokenContext } from "@mood-mirror/engine/context";
import { buildProfile } from "@mood-mirror/engine/pipeline";
import { getPriceChange } from "@mood-mirror/engine/price-change";
import { createApp } from "./app.ts";
import { contribute } from "./contribute.ts";
import { countCall, openDb, purgeStale, readWebsiteRows } from "./db.ts";
import { buildHealth } from "./health.ts";
import { ProfileJobs } from "./jobs.ts";
import { SqliteCache } from "./sqlite-cache.ts";

// Process start, not this line: ES imports (tsx, Hono, the engine) load before any module code runs.
const bootStartedAt = Math.round(Date.now() - process.uptime() * 1000);

const DATA_DIR = process.env.DATA_DIR || "./.data";
const PORT = Number(process.env.PORT || 8787);
const WEBSITE_ORIGIN = process.env.WEBSITE_ORIGIN || "https://ar0da.github.io";
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || `http://localhost:*,chrome-extension://*,${WEBSITE_ORIGIN}`)
  .split(",").map((s) => s.trim()).filter(Boolean);
const CACHE_MAX_BYTES = Number(process.env.CACHE_MAX_BYTES || 350 * 1024 * 1024);

mkdirSync(DATA_DIR, { recursive: true });
const db = openDb(join(DATA_DIR, "mood-mirror.db"));
const cache = new SqliteCache(db, { maxBytes: CACHE_MAX_BYTES, targetBytes: Math.floor(CACHE_MAX_BYTES * (300 / 350)) });
const cg = new CgClient(Infinity, cache, 150); // lifetime budget off; per-build cap is buildProfile's maxCalls
cg.onNetworkCall = () => countCall(db);

const jobs = new ProfileJobs(
  db,
  (wallet, onStep) => buildProfile(cg, wallet, { onProgress: onStep }),
  { onBuilt: () => cache.evictIfNeeded() },
);
const requeued = jobs.recover();
jobs.start();

function computeAggregates(): { pump: Aggregate; newPool: Aggregate } {
  const rows = [...SEED_ROWS, ...readWebsiteRows(db)];
  return {
    pump: aggregateFrom(rows, "pump"),
    newPool: aggregateFrom(rows, "newPool"),
  };
}
let cachedAggregates = computeAggregates();

let readyAt: number | null = null;
const app = createApp({
  jobs,
  context: (mint) => getTokenContext(cg, mint),
  priceChange: (mint, since) => getPriceChange(cg, mint, since),
  contribute: (wallet) => {
    const res = contribute(db, wallet, Date.now());
    if (res.status === 200 && res.added) cachedAggregates = computeAggregates();
    return res;
  },
  aggregates: () => cachedAggregates,
  health: () => buildHealth({ db, cache, jobs, cg, bootStartedAt, readyAt }),
  allowedOrigins: ALLOWED_ORIGINS,
  websiteOrigin: WEBSITE_ORIGIN,
});

purgeStale(db); // privacy policy: 30 days unused → deleted; also hourly below
let lastVacuum = 0;
setInterval(() => {
  purgeStale(db);
  cache.evictIfNeeded();
  if (Date.now() - lastVacuum > 24 * 3_600_000) {
    db.exec("VACUUM");
    lastVacuum = Date.now();
  }
}, 3_600_000).unref();

serve({ fetch: app.fetch, port: PORT }, () => {
  readyAt = Date.now();
  console.log(`mood-mirror api listening on :${PORT} boot readyMs=${readyAt - bootStartedAt} requeuedJobs=${requeued}`);
});
