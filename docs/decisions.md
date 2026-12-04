# Technical decisions

Product decisions live in [SPEC.md](SPEC.md) and are not repeated here. This file records the technical choices made to implement them, newest last. Each entry: decision, why, what it costs, and when to revisit.

---

## D1. Monorepo with npm workspaces (2026-12-05)

**Decision:** npm workspaces: `packages/engine`, `apps/api`, `apps/extension`.

**Why:** Node 24 ships npm 11; the engine already had an npm lockfile; pnpm is not installed on the dev machine. pnpm's advantages (strict hoisting, disk savings) do not matter for three small packages, and every extra tool costs setup time in an 11-day project.

**Cost:** Looser dependency hoisting than pnpm. Acceptable.

## D2. TypeScript run directly with tsx; tests on node:test (2026-12-05)

**Decision:** No build step for the engine or the API: both run `.ts` files through `tsx`. Tests use the built-in `node:test` runner via `tsx --test`. Type checking is a separate `tsc` run (`npm run typecheck`).

**Why:** The engine was written this way and works. Node's own type stripping cannot run it, because `cg.ts` uses constructor parameter properties. A bundler is needed only for the extension (D5).

## D3. Hosting: one long-running Node server with SQLite, not Vercel serverless (2026-12-05)

**Decision:** The API runs as a single Node process (Hono on `@hono/node-server`) with a SQLite file (`node:sqlite`, built into Node 24, no native build) on a persistent volume. Default host: **Railway** (Hobby plan, volume mounted at `/data`); fallback **Fly.io** with a volume. The pricing and volume support of both are verified on Dec 8, before deploying (milestone M4).

**Why not Vercel + a hosted store (Upstash Redis / Turso / Vercel KV):**

1. **Rate limit is global.** CoinGecko allows 500 requests/min per key. The engine enforces it with an in-process gap between calls. Parallel serverless invocations each get their own limiter, so two concurrent profile builds can produce 429 storms and burn retries. One process gives one limiter for free.
2. **Profile builds are long.** A cold profile takes 30–65 s and 61–139 CoinGecko calls (measured), longer with retries and backoff. On serverless that needs a background-job product and resumable work. In one process it is an in-memory job plus polling.
3. **The engine keeps state in memory.** Price, hourly and pool stores are module-level maps shared across wallets, which is how "OHLCV per token shared across users" (SPEC) is achieved cheaply. Serverless would turn each lookup into a network round trip to the store.
4. **Same code locally and in production.** The response cache already maps a request label to a JSON body. Moving it from files to a SQLite table is a small change, and the local dev setup stays identical.

**Cost:** One instance only (fine for a hackathon demo). Needs a host with a persistent volume, likely a paid plan of around $5/month (to confirm). Losing the volume is not fatal: the cache is rebuilt from CoinGecko.

**Revisit if:** the host has no usable volume (then use Turso/libSQL behind the same `CacheStore` interface), or traffic needs more than one instance.

## D4. The extension talks to the API through CORS, not an extra host permission (2026-12-05)

**Decision:** The extension's background service worker calls the API with `fetch`. The API answers with `Access-Control-Allow-Origin` for the extension's origin (`chrome-extension://<id>`, configured as `ALLOWED_ORIGINS`). The manifest keeps `host_permissions: ["https://jup.ag/*"]` only.

**Why:** SPEC decision 9 limits permissions to `https://jup.ag/*`. Extension pages and service workers may make cross-origin requests to servers that allow them via CORS, with no host permission needed.

**Open point:** Skip tracking needs local storage. `chrome.storage.local` needs the `"storage"` permission, which does not show an install warning. The alternative is IndexedDB in the service worker, which needs no permission. Owner to choose; see the plan's open questions.

## D5. Extension: vanilla TypeScript + esbuild, UI in a Shadow DOM (2026-12-05)

**Decision:** No UI framework. esbuild (already installed as a dependency of tsx) bundles `background.ts`, `content.ts`, `wallet-main.ts` (MAIN world) and `popup.ts`. A static `manifest.json` lives in the repo. The panel renders inside a closed Shadow DOM attached to a host element on jup.ag.

**Why:** The UI is one panel, one confirmation layer and one popup. A framework adds bundle size and build configuration for no gain. The Shadow DOM isolates the panel from jup.ag's Tailwind styles, and it keeps the panel's styles from leaking into the page.

## D6. Statistics rules as code (2026-12-05)

These implement SPEC decision 7. The thresholds below are not in the SPEC, so they are recorded here:

- **Unit:** one buy per token per UTC day, the earliest one ("de-duplicated", as in the signal test).
- **Outcome:** 30-day return from the buy price to the daily close 30 days later (`r30`). Buys younger than 30 days are excluded.
- **Comparison:** median `r30` of flagged buys minus the median of the user's other buys, in points (`compare()` in `stats.ts`, 2000 seeded permutations, two-sided).
- **Minimum n:** both groups must have n ≥ 5, or the stat is hidden (decision 7) and the cold-start aggregate is shown instead (decision 8).
- **Multiple testing:** Benjamini–Hochberg across the tests run for one user (`pump_s_20`, `yeni_pool_24`).
- **Significance:** q < 0.10. This is the threshold the signal test used for panel sentences (p < 0.1 on de-duplicated data), now applied after BH. *Proposed. Needs owner confirmation; see the plan's open questions.*
- **Cold-start aggregate:** pooled, de-duplicated `pump_s_20` from the signal test: −32 points, n = 50 flagged / 102 other buys, 5 wallets, q = 0.025. To be refreshed by the aggregate report (milestone M7).

## D7. Live "new pool" context uses the token's oldest pool (2026-12-05)

**Decision:** At swap time the route (and so the pool) Jupiter will use is unknown. `/context/:mint` reports the token as "new pool" when its **oldest** known pool was created less than 24 h ago, that is, when the token itself is younger than 24 h.

**Why:** It is the conservative reading. A token that has traded for weeks gets a fresh pool now and then; that should not count as an early entry.

**Revisit:** after M1, if the research definition (the pool of each historical buy) gives different results from this live definition on the demo wallets.
