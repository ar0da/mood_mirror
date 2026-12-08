# Mood Mirror Implementation Plan (Dec 5–15, 2026)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Engine statistics and signal code is written test-first (superpowers:test-driven-development).

**Goal:** Ship the Mood Mirror Chrome extension and its API by the hackathon deadline. On jup.ag, a trader sees their own de-duplicated, statistically gated history for the token they are about to buy.

**Architecture:** `packages/engine` turns a wallet's CoinGecko onchain trades into a `Profile` (per-user signal stats) and a token into a `TokenContext`. A pure `decidePanel()` combines the two into a panel payload. `apps/api` is one Node process on Railway's free plan (Hono, with `node:sqlite` on a volume holding the response cache, profiles and durable build jobs). It holds the CoinGecko key, builds profiles one at a time, survives sleep and wake, and serves `/health`, `/profile`, `/context` and `/panel`. `apps/extension` (MV3, vanilla TS + esbuild) reads the route and the wallet on jup.ag, asks the API and renders the panel in a Shadow DOM.

**Tech Stack:** Node 24, TypeScript 7 via tsx, node:test, npm workspaces, Hono + @hono/node-server, node:sqlite, esbuild, Chrome MV3.

**Spec:** [`docs/SPEC.md`](../SPEC.md). Technical decisions: [`docs/decisions.md`](../decisions.md) (D1–D9). Research: [`docs/research/`](../research/).

## Current state (handoff, 2026-12-07 end of session)

Read this first; the milestone sections below hold the details.

- **Done: M1–M7.** About 5 days ahead of the timeline.
  - **v0.1.0** approved and published unlisted on the Chrome Web Store (item `deajiffhdimffbhidijpmpnkmdlhceko`); GitHub Release `v0.1.0`.
  - **v0.2.0** ("Are you sure?" layer on, "Skipping saved you $X" in the popup) submitted to the store as an update on 2026-12-07, **approved and live on 2026-12-08**. GitHub Release `v0.2.0` published (tag on `e6ab34c`, same zip, SHA-256 `e7069ca8…fa80e`). Checked on real jup.ag by the owner (1y3V on POIS: warn line, "Are you sure?", Skip, popup list).
  - **API** on Railway (`https://mood-mirrorapi-production.up.railway.app`), deployed from `main` at `b7cc601`; later pushes were docs and extension only.
  - **M5:** E2E checklist all pass (`docs/e2e-checklist.md`); demo wallets `1y3V…Uy9w` (pump worse) and `CcUZ…Xpot` (pump better); aggregate report `docs/research/AGGREGATE-REPORT.md` (67 wallets from two night runs; pump −14 points, q < 0.001; `AGGREGATE_PUMP` now −65% vs −35%, 55 wallets).
  - **Fixes on 2026-12-07 (owner decisions):** a CoinGecko failure on hourly OHLCV now makes `/context` and `/panel` answer 503 (the panel hides); SOL, USDC and USDT no longer show "Today's price change isn't available."
  - **M7 (2026-12-07):** README complete (no TODOs left); screenshots in `docs/media/` (made by `npm run capture` in `apps/extension`, Playwright with a read-only fake wallet whose sign methods throw); demo video <https://youtu.be/J1aC9_XKELg> (2:00, ElevenLabs voice "Jessica"). Video work files (narration, voice clips, mux/TTS scripts) are kept out of the repo by owner decision, in the owner's `~/Desktop/mood-mirror-video/`; `npm run capture -- --video --pace 17` re-records the silent take (git-ignored). The panel's 24h change differs from jup.ag's token card because that card shows a longer window (checked: our +27.4% vs Jupiter 24h +28.9%, 7d +56.7%).
- **M8 skipped** (owner decision 2026-12-07): listed as planned in the README "Roadmap" section instead.
- **Next:** optional M9, then M10 (final checks, submit by Dec 15).
- **Open, small:**
  - If the store rejects v0.2, the review email names the policy; fix and resubmit.
  - Store screenshot 3 refreshed in M7 (`apps/extension/store/screenshots/03-cold-start.png`, "55 traders … down 65%"); upload it to the store listing after the v0.2 review.
  - Option (a) of M5 finding 2 (most liquid pool for SOL/USDC 24h change) is deferred: only if time allows.
- **Local only (git-ignored):** `packages/engine/genis-result.json` and `genis-token-result.json` (the aggregate's source data), `apps/extension/release/*.zip`.
- **CoinGecko usage:** about 1,500 production calls this month (`/health`) plus about 12,500 for the second night run; the monthly limit is 500,000.
- **Rules that still hold:** never touch the CoinGecko key; edit files with Edit/Write; commit and push only when the owner asks; a push to `main` deploys Railway only when `apps/api/**` or `packages/engine/**` changed; never sign a wallet prompt (cancel it).

## Global Constraints

- Hard deadline ≈ **2026-12-15 23:59 UTC**; target submission Dec 15 evening (TR). Free Analyst API access ends 2026-12-31.
- Extension permissions: `host_permissions: ["https://jup.ag/*"]` only (SPEC 9). API access via CORS (D4). Never signs, blocks or modifies a transaction.
- The CoinGecko key exists only in the API's environment / the root `.env` (gitignored). Never in `apps/extension`, never in a commit. The pre-commit hook and `npm run check-secrets` must stay green.
- Primary signal `pump_s_20`: token close 24 h before the buy → buy price change **> +20%** (strict), hourly OHLCV. Secondary `yeni_pool_24`: buy's pool younger than **24 h**, shown only when significant in the user's own data, in the user's own direction.
- Statistics (SPEC 7, D6): one buy per token per UTC day (earliest); outcome `r30`; both groups **n ≥ 5** or hidden; BH across the user's tests; a finding (worse/better) needs **q < 0.10 AND n ≥ 5 in both groups AND |diff| ≥ 10 points**; sample size always shown in plain words (`basis`).
- Cold start (SPEC 8): when the personal pump stat is hidden, show the aggregate, labeled **"General Mood Mirror data"**: −32 points, n = 50 / 102 buys, 5 wallets (D6).
- Every surface that shows CoinGecko data shows **"Data by CoinGecko API"**.
- Copy is descriptive, never advice: "did X points worse than your other buys (n=N)". The disclaimer "Not financial advice" is in the panel footer and the README.
- Fear & Greed is a context line only, never paired with a performance claim (SPEC 2).
- `packages/engine/src/profile.ts` is legacy (research scripts only). Nothing in `apps/` imports it.
- CoinGecko rate limit: 500 requests/min. One shared `CgClient` per process with `minGapMs = 150` (≤ 400/min).
- Host: Railway free plan (D3). **0.5 GB RAM** → one build at a time, engine stores reset after each build, `--max-old-space-size=320`. **0.5 GB volume** → gzip bodies, soft cap 350 MB with LRU eviction down to 300 MB. **The service sleeps** → everything that must survive is in SQLite, `running` jobs are requeued on boot, and the extension has a "Waking up…" state.

## Review Focus

1. **The first visit after idle: the API is asleep, then the profile builds (30–65 s), and the service may even sleep mid-build.** Expect "Waking up Mood Mirror…", then "Analyzing your history…" with the live token line, then the profile, with no manual reload. An interrupted build resumes on its own. The swap stays usable the whole time. Pinned by `panel.test.ts › building profile` (T1.5), `api.test.ts › 202 while building` and `jobs.test.ts › running job is requeued on boot` (T1.6), and `api-client.test.ts › slow first response → waking state` (T2.4).
2. **A wallet with few or no trades, or a wallet whose pump groups have n < 5.** Expect the labeled cold-start aggregate line, never an empty panel or an error. Pinned by `panel.test.ts › cold start` (T1.5).
3. **A token CoinGecko has no OHLCV for (a pump.fun token minutes old).** Expect the "24h change unavailable" line and no pump tone, no interstitial. Pinned by `context.test.ts › no ohlcv` (T1.4) and `panel.test.ts › unknown change` (T1.5).
4. **jup.ag route edge cases:** client-side URL changes without a reload, a missing `buy` param, `sell == buy`, symbol-style URLs (`/swap/SOL-USDC`), and repeated navigation. Expect exactly one panel, always for the current buy token, and nothing on unsupported routes. Pinned by `route.test.ts` (T2.2).
5. **API down, slow or returning 4xx/5xx; CoinGecko 429.** Expect the extension to hide the panel quietly (one console warning at most) and leave the swap untouched; the API to return 503 with `retryAfter` and not crash. Pinned by `api-client.test.ts › failure` (T2.4) and `api.test.ts › upstream error` (T1.6).

---

## Milestone overview

The order follows the SPEC timeline. The stretch days come **after** E2E, README and video (owner decision, 2026-12-05; the SPEC timeline is updated to match).

**Reordered 2026-12-05 (owner, D9):** the old M3 (popup + store submission) and M4 (deploy) are merged into one release milestone, deploy first. The extension parts of the old M5 (interstitial) and M6 (skip tracking) move into v0.1 behind the `MM_INTERSTITIAL` build setting, because v0.2 may only flip that setting. Milestones after M3 are renumbered.

| Date | Milestone | Cuttable? |
|---|---|---|
| Dec 5 | **M1** Engine pipeline + API running locally | No |
| Dec 5 | **M2** Extension MVP: route, wallet, passive panel (done ahead of Dec 6) | No |
| Dec 6–8 | **M3** Release v0.1: (a) deploy + real wake test, (b) production build, (c) popup mini-profile, (d) interstitial + skip recording behind the setting (off), (e) **submit v0.1 unlisted by Dec 8** | (c) can shrink; (d) see M3 |
| Dec 9 | **M4** "Skipping saved you $X" endpoint (server only) + E2E on real jup.ag with the production API | "$X" part yes |
| Dec 10 | **M5** E2E testing, demo wallets, aggregate report | No |
| Dec 11 at the latest | **M6** Release v0.2: interstitial setting on + small fixes | No |
| Dec 12 | **M7** README, screenshots, demo video v1 (submission-ready) | No |
| Dec 13 | **M8** Stretch A: "Place a limit order lower" via jup.ag's own prefilled limit-order UI | Yes |
| Dec 14 | **M9** Stretch B: signed skip records on a minimal profile website + share card; re-record video if a stretch landed | Yes |
| Dec 15 | **M10** Final checks, submit | No |

**Gate rule:** a stretch milestone starts only if M1–M7 acceptance criteria are all green.

---

## M1 — Engine pipeline + local API (Dec 5)

**Scope:** cache store with TTLs, personal statistics, `buildProfile`, `getTokenContext`, `decidePanel`, and the API serving all three endpoints locally.
**Acceptance:** `npm test` green. `npm run dev -w apps/api`, then:
- `curl localhost:8787/profile/1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w` returns 202, then 200 within 90 s. With `asOf=2026-12-04T22:05:00Z` it reproduces the signal test within tolerance: pump_s_20 diff ≈ −101 (±15 points, n ±2 of 14/19) and yeni_pool_24 ≈ +355 (direction and verdict match).
- `curl localhost:8787/panel?wallet=…&mint=…` returns a payload that matches `PanelPayload`.
**Risks:** pipeline extraction drifts from the research numbers (mitigated by the regression check above); cold-cache cost per wallet above 139 calls (cap with `maxCalls`).
**Cut if late:** the `asOf` regression run (keep the unit tests); tune TTLs later.

### Task 1.1: Pluggable cache with TTL in `CgClient`

**Files:** Modify `packages/engine/src/cg.ts`, `packages/engine/src/trades.ts` (`windows()`). Test: `packages/engine/test/cg-cache.test.ts`.

**Interfaces:**
- Produces:
  - `interface CacheEntry { status: number; body: unknown; fetchedAt: number }`
  - `interface CacheStore { get(key: string): CacheEntry | null; set(key: string, e: CacheEntry): void }`
  - `class FileCache implements CacheStore { constructor(dir: string) }`: the current file format plus `fetchedAt`; files without it read as `fetchedAt: 0`.
  - `function ttlMs(label: string, category: Category, now: number): number` (`Infinity` = forever)
  - `new CgClient(budget = 600, cache: CacheStore = new FileCache(defaultCacheDir()), minGapMs = 150)`. Existing scripts keep working unchanged.

- [ ] **Step 1: Write failing tests** `ttlMs`:
  - `trades` with `to` older than now − 1 h → `Infinity`; `to` within the last hour → `10 * 60_000`
  - `ohlcv_hour` with `before_timestamp` < now − 2 h → `Infinity`; without `before_timestamp` or a recent one → `5 * 60_000`
  - `ohlcv` (day) with `before_timestamp` < now − 2 days → `Infinity`; otherwise `6 * 3_600_000`
  - `pools` → `Infinity`; `sentiment` → `6 * 3_600_000`; `pnl` and `discovery` → `24 * 3_600_000`
  - In `CgClient.get`, a cached non-2xx entry (400/404/422) older than 1 h is refetched. Test it with an in-memory `CacheStore` and a stubbed `globalThis.fetch`. Also assert that `fetch` is not called on a fresh hit.
- [ ] **Step 2: Run** `npm test -w packages/engine` and expect FAIL (`ttlMs` not exported).
- [ ] **Step 3: Implement.** `get()` treats an entry as a hit when `now - fetchedAt < ttlMs(...)`. Also round `windows()` `endMs` down to 10 minutes, so the newest trades window has a stable cache key for 10 minutes.
- [ ] **Step 4: Run** tests and expect PASS; `npm run typecheck` clean.
- [ ] **Step 5: Commit** `feat(engine): pluggable response cache with per-endpoint TTLs`

### Task 1.2: Personal statistics (`personal.ts`), test-first

**Files:** Create `packages/engine/src/personal.ts`. Test: `packages/engine/test/personal.test.ts`.

**Interfaces:**
- Consumes: `BuySignals` and `SignalKey` (`signals.ts`); `compare`, `bhAdjust`, `Comparison` (`stats.ts`).
- Produces:
  - `const SIG_Q = 0.10`, `const MIN_DIFF_PTS = 10`
  - `type Verdict = "worse" | "better" | "no_difference" | "insufficient"`
  - `interface SignalStat extends Comparison { key: SignalKey; q: number | null; verdict: Verdict }`
  - `interface PersonalStats { pump: SignalStat; newPool: SignalStat; nBuys: number; nBuysDedup: number; nBuysWithR30: number }`
  - `function dedupFirstPerTokenDay(buys: BuySignals[]): BuySignals[]`
  - `function verdictOf(c: Comparison, q: number | null): Verdict`
  - `function personalStats(buys: BuySignals[], seed: number): PersonalStats`. It de-duplicates internally, takes `leg.r30` as the value, runs `compare` for `pump_s_20` and `yeni_pool_24`, then applies `bhAdjust` across the two p values.

- [ ] **Step 1: Write failing tests:**
  - `dedup keeps the earliest buy per token per UTC day`: T1 at 10:00 and 15:00 on the same day leaves one buy (10:00); T1 on two different days leaves two; T1 and T2 on the same day leave two.
  - `verdictOf`: nYes = 4 → `"insufficient"`; sufficient, q = 0.05, diffPts = −30 → `"worse"`; q = 0.05, diffPts = +40 → `"better"`; q = 0.2 → `"no_difference"`; q = 0.10 exactly → `"no_difference"` (strict `<`); q = 0.01, diffPts = −9.9 → `"no_difference"`; q = 0.01, diffPts = −10 → `"worse"` (`|diff| ≥ 10` inclusive); q = 0.01, diffPts = +10 → `"better"`.
  - `personalStats` on 8 flagged buys with r30 −0.8…−0.1 and 8 others with +0.1…+0.8, where all `yeni_pool_24` are null: `pump.verdict === "worse"`, `newPool.verdict === "insufficient"`, `pump.q === pump.p` (one test in the BH family).
  - Buys with `r30 === null` are not counted in n.
- [ ] **Step 2: Run** and expect FAIL. **Step 3: Implement.** **Step 4: Run** and expect PASS.
- [ ] **Step 5: Commit** `feat(engine): per-user signal statistics with BH and verdicts`

### Task 1.3: `buildProfile` pipeline

**Files:** Create `packages/engine/src/pipeline.ts` and `packages/engine/scripts/profile.ts` (CLI: `npm run profile -w packages/engine -- <wallet> [--as-of=ISO]`). Modify `packages/engine/src/metrics.ts` (`enrich` gets a `now: Date = new Date()` parameter) and `trades.ts` (`fetchWalletTrades` gets an `opts.endMs`). Test: `packages/engine/test/pipeline.test.ts`.

**Interfaces:**
- Consumes: Task 1.1 and Task 1.2; `fetchWalletTrades`, `botSignal`, `classify`, `ensurePrices`, `enrich`, `ensurePools`, `priceHoursBefore`, `computeSignals`, `loadSentiment`.
- Produces:
  - `type TraderType = "bot_like" | "pump_chaser" | "momentum_rider" | "new_pool_hunter" | "not_enough_data" | "no_clear_pattern"`
  - `interface Profile { version: 1; wallet: string; builtAt: string; asOf: string; tradeCount: number; buyCount: number; firstTradeAt: string | null; lastTradeAt: string | null; capped: boolean; isBot: boolean; stats: PersonalStats; traderType: TraderType; cgCalls: number }`
  - `type ProfileStep = "trades" | "prices" | "hourly" | "pools" | "stats"`
  - `function traderTypeOf(stats: PersonalStats, isBot: boolean): TraderType`. Precedence: bot_like > pump_chaser (pump worse) > momentum_rider (pump better) > new_pool_hunter (newPool better) > not_enough_data (both insufficient) > no_clear_pattern.
  - `async function buildProfile(cg: CgClient, wallet: string, opts?: { asOf?: Date; maxTrades?: number /* 3000 */; maxCalls?: number /* 250 */; tz?: string /* "UTC" */; onProgress?: (s: ProfileStep) => void }): Promise<Profile>`
  - `function resetStores(): void`: clears `priceStore`, `hourStore` and `poolCreated`. `buildProfile` calls it in a `finally` block (0.5 GB RAM, D3).

- [ ] **Step 1: Write failing tests** for `traderTypeOf` covering each precedence branch. One test per branch; build the `PersonalStats` fixtures by hand. Also `resetStores empties all three stores`.
- [ ] **Step 2: Run** and expect FAIL. **Step 3: Implement.** Port the per-wallet flow of `scripts/sinyal-test.ts` `processWallet` (lines 118–200): trades → bot check → classify → daily prices per bought token (from `firstBuyDay − 1` to `asOf`) → `enrich(…, asOf)` → pools → hourly 24 h-before price for each buy (stop spending when `cg.calls − start ≥ maxCalls − 20`) → `computeSignals` → `personalStats(buys, hash(wallet))`. For bot-like wallets, skip the prices, pools and hourly steps and return insufficient stats (this saves calls).
- [ ] **Step 4: Run** unit tests and expect PASS. Then run the regression: `npm run profile -w packages/engine -- 1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w --as-of=2026-12-04T22:05:00Z` and `… HKqeFUrjncNpoc9PmiMe8hXGewCd75T5NhKuLTdKsZPS …`. Compare with `docs/research/SINYAL-TESTI.md` (1y3V: pump −101, 14/19; new pool +355, 7/25. HKqe: new pool −44, 9/51) within the M1 tolerance. Record the output in the commit message.
- [ ] **Step 5: Commit** `feat(engine): buildProfile pipeline and profile CLI`

### Task 1.4: `getTokenContext`

**Files:** Create `packages/engine/src/context.ts`. Test: `packages/engine/test/context.test.ts` (stubbed `CgClient`).

**Interfaces:**
- Produces:
  - `interface TokenContext { mint: string; asOf: string; change24h: number | null; pumped: boolean | null; oldestPoolCreatedAt: string | null; isNewPool: boolean | null; fearGreed: { value: number; label: string; day: string } | null }`
  - `async function getTokenContext(cg: CgClient, mint: string, now?: Date): Promise<TokenContext>`
- Data: `change24h` = last hourly close / close of the candle ≥ 24 h earlier − 1 (`/ohlcv/hour?aggregate=1&limit=30`); `null` when there is no OHLCV or the candle 24 h earlier is missing or older than 30 h (stale). `pumped = change24h > 0.2`. Pool age comes from `/onchain/networks/solana/tokens/{mint}/pools`, using the minimum `pool_created_at` (D7); verify the response shape with one real call first. Fear & Greed: the latest point of the existing sentiment series (published the next day around 03:00 UTC, so it may be yesterday's value; return its `day`).

- [ ] **Step 1: Failing tests:** `no ohlcv → change24h null, pumped null`; `+25% → pumped true`; `+20% exactly → pumped false`; `oldest pool 3 h old → isNewPool true`; `stale 24h candle → null`.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit** `feat(engine): live token context`

### Task 1.5: `decidePanel`, test-first

**Files:** Create `packages/engine/src/panel.ts`. Test: `packages/engine/test/panel.test.ts`.

**Interfaces:**
- Produces:
  - `const AGGREGATE_PUMP = { diffPts: -32, nYes: 50, nNo: 102, wallets: 5, q: 0.025, source: "docs/research/SINYAL-TESTI.md" }`
  - `interface PanelLine { kind: "token" | "pump" | "new_pool" | "cold_start" | "context" | "status"; tone: "warn" | "ok" | "neutral"; text: string; n?: number; source?: "you" | "aggregate" }`
  - `interface PanelPayload { mint: string; status: "ready" | "building" | "no_wallet" | "bot"; lines: PanelLine[]; interstitial: boolean; attribution: "Data by CoinGecko API"; disclaimer: "Not financial advice" }`
  - `function decidePanel(input: { profile: Profile | null; profileStatus: "ready" | "building" | "no_wallet"; ctx: TokenContext }): PanelPayload`
- Rules (exact copy; `{d}` = `Math.round(|diffPts|)`):
  - The `token` line is always first: `"Up {x}% in the last 24h"` or `"Down {x}%…"` (x rounded), or `"24h change unavailable"`. Tone `warn` if `pumped`, else `neutral`.
  - `pump` line when the pump verdict is not insufficient:
    - worse: `"Your buys into tokens that pumped >20% in the last 24h did {d} points worse than your other buys (n={nYes})."` Tone `warn` if `ctx.pumped`, else `neutral`.
    - better: `"…did {d} points better than your other buys (n={nYes}). This style has worked for you."` Tone `ok`.
    - no_difference: `"…did about the same as your other buys (n={nYes})."` Tone `neutral`.
  - `cold_start` line when the pump verdict is insufficient and the status is ready: `"General Mood Mirror data: buys into tokens that pumped >20% in the last 24h did 32 points worse than the same traders' other buys (n=50)."` Tone `warn` if `ctx.pumped`, else `neutral`; source `aggregate`.
  - `new_pool` line only when `ctx.isNewPool` and the newPool verdict is worse or better; same template with `"in pools younger than 24h"`.
  - `context` line: `"Fear & Greed: {value} ({label})"`, tone neutral, only when `fearGreed` is present.
  - `status` line when building: `"Analyzing your history… (first time takes up to a minute)"`. When no_wallet: `"Connect a wallet or paste your address in the Mood Mirror popup."` When bot: `"This wallet trades like a bot; personal stats are not shown."`
  - `interstitial = ctx.pumped === true && (pump verdict worse || (ctx.isNewPool && newPool verdict worse))`. It is never true while building, for no_wallet, or on cold start.
- [ ] **Step 1: Failing tests,** one per rule above. Name them: `building profile`, `cold start`, `unknown change`, `worse + pumped → warn + interstitial`, `worse + not pumped → neutral, no interstitial`, `better → ok, no interstitial`, `new pool only when significant`, `bot`, `attribution always present`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(engine): panel decision rules`

### Task 1.6: API server

**Files:** Create `apps/api/src/{server.ts,app.ts,db.ts,sqlite-cache.ts,jobs.ts,health.ts,validate.ts}` and `apps/api/test/{api.test.ts,jobs.test.ts,sqlite-cache.test.ts}`. Modify `apps/api/package.json` (add deps `hono`, `@hono/node-server`; scripts `dev`, `start` = `node --max-old-space-size=320 --import tsx src/server.ts`, `test`, `typecheck`) and add `apps/api/tsconfig.json`.

**Interfaces:**
- Consumes: `CgClient`, `CacheStore`, `buildProfile`, `resetStores`, `getTokenContext`, `decidePanel`.
- Produces: the schema (`db.ts`, `openDb(path: string): DatabaseSync`, idempotent `CREATE TABLE IF NOT EXISTS`):
  - `responses(key TEXT PK, category TEXT, token TEXT NULL, status INT, body BLOB /* gzip */, bytes INT, fetched_at INT, last_used_at INT)`, with indexes on `token` and `last_used_at`
  - `profiles(wallet TEXT PK, json TEXT, built_at INT)`
  - `profile_jobs(wallet TEXT PK, status TEXT /* queued|running|done|error */, step TEXT NULL, attempts INT, created_at INT, updated_at INT, error TEXT NULL)`
  - `cg_calls(day TEXT PK /* YYYY-MM-DD UTC */, calls INT)`
- Produces (HTTP, JSON):
  - `GET /health` → `200` with the shape in D3 (`ok, uptimeS, boot, db, cache, jobs, coingecko, memory`)
  - `GET /profile/:wallet` → `200 Profile` | `202 { status: "building", startedAt }` | `400 { error: "invalid_wallet" }` | `503 { error: "upstream", retryAfter }`
  - `GET /context/:mint` → `200 TokenContext` | `400 { error: "invalid_mint" }`
  - `GET /panel?wallet=&mint=` → `200 PanelPayload`. A missing wallet means `no_wallet`; a building profile means `status: "building"`.
  - `function createApp(deps: { cg: CgClient; jobs: ProfileJobs; now?: () => Date }): Hono` (testable without a network)
  - `class SqliteCache implements CacheStore { constructor(db: DatabaseSync, opts?: { maxBytes?: 350 MB; targetBytes?: 300 MB }); evictIfNeeded(): number /* rows removed */; stats(): { responses: number; tokens: number; sizeBytes: number } }`. `set` gzips the body and fills `token` from the label (`/tokens/{mint}/` paths), `get` gunzips it and bumps `last_used_at`. `CgClient` reports each network call to a `onNetworkCall()` hook that increments `cg_calls` for today.
  - `class ProfileJobs { constructor(db: DatabaseSync, build: (wallet: string, onStep: (s: ProfileStep) => void) => Promise<Profile>, opts?: { maxAttempts?: 3; maxAgeMs?: 24h }); recover(): number /* running → queued, returns count */; get(wallet): { status: "ready"; profile } | { status: "building"; step: ProfileStep | null; startedAt } | { status: "error"; message }; counts(): { queued; running; error } }`. Concurrency 1; the worker takes the oldest `queued` row; one row per wallet. A stale profile (> 24 h) is served while a rebuild is queued. Each step change is written to `profile_jobs.step`.
  - `server.ts` boot order: record `bootStartedAt` → `openDb(DATA_DIR/mood-mirror.db)` → `jobs.recover()` → start the worker → listen → record `readyAt` and log `boot readyMs=…`. `evictIfNeeded()` runs after every finished build and once an hour; `VACUUM` at most once a day.
  - Validation: base58 `^[1-9A-HJ-NP-Za-km-z]{32,44}$` for both wallet and mint.
  - CORS: allow origins from `ALLOWED_ORIGINS` (comma-separated; `chrome-extension://…`; `http://localhost:*` in dev).
  - Per-IP limit: 60 requests/min → `429` (`/health` is exempt).
  - Env: `COINGECKO_API_KEY`, `DATA_DIR` (default `./.data`, `/data` on Railway), `PORT` (default 8787), `ALLOWED_ORIGINS`, `CACHE_MAX_BYTES`.
- [ ] **Step 1: Failing tests:**
  - `api.test.ts` uses `app.request()` with a fake `ProfileJobs` and a stub `cg`: `invalid wallet → 400`, `202 while building (includes step)`, `ready → 200 Profile`, `panel without wallet → no_wallet payload`, `upstream error → 503 with retryAfter`, `CORS header only for allowed origin`, `61st request in a minute → 429`, `/health has every D3 field and no key`.
  - `jobs.test.ts` (in-memory `:memory:` DB, fake `build`): `running job is requeued on boot` (insert a `running` row, `recover()` returns 1, the worker builds it); `one build at a time` (two wallets queued; the second starts after the first resolves); `failed build retried up to 3 attempts then error`; `stale profile served while rebuild queued`.
  - `sqlite-cache.test.ts`: `round-trips a body through gzip`; `token column filled from /tokens/{mint}/ohlcv/hour`; `evicts oldest last_used_at until under target` (with a tiny `maxBytes`); `profiles and jobs untouched by eviction`; `cg_calls increments per network call, not per cache hit`.
- [ ] **Step 2–4:** FAIL → implement → PASS. Then run it manually with `npm run dev -w apps/api` and the curl checks from the M1 acceptance. Kill the process during a build, restart it, and check that the job finishes with few or no new CoinGecko calls (`/health` → `coingecko.callsSinceBoot`).
- [ ] **Step 5: Commit** `feat(api): profile/context/panel endpoints with SQLite cache and build jobs`

---

## M2 — Extension MVP (Dec 6)

**Scope:** MV3 scaffold, route detection on jup.ag, wallet detection with confirmation, background API client, passive panel.
**Acceptance:** `npm run build -w apps/extension` produces `apps/extension/dist/` that loads unpacked without manifest warnings. On `https://jup.ag/?sell=So111…&buy=<pumped mint>` with Phantom connected, the panel appears within 2 s of the API answering, follows client-side token changes, and shows one panel only. `grep -r "CG-\|x-cg-pro-api-key" apps/extension/dist` is empty.
**Risks:** jup.ag DOM changes; the Wallet Standard event may fire before the MAIN script loads (mitigation: `document_start`, plus re-dispatching `wallet-standard:app-ready`); the isolated world may not see the Navigation API (mitigation: 500 ms `location.href` polling).
**Cut if late:** the DOM-selector fallback for the token (URL only); paste-only wallet input.

**Owner notes added after M1 (2026-12-05):**
- **Warm the profile early.** As soon as a wallet is detected and confirmed (or pasted), the background calls `GET /profile/:wallet` once to start the build, before any token is selected. By the time the user picks a token, the profile should be ready.
- **Status copy while building:** "Building your profile (~30s)". The token line (24h change) is still shown above it. This replaces the M1 copy "Analyzing your history… (first time takes up to a minute)" in `decidePanel`; change it at the start of M2, test-first.
- **Panel copy (changed after M1):** findings show both groups' medians, e.g. "After a >20% pump, your buys returned −78% (median 30d, n=14). Your other buys: +23% (n=19)." The plan's T1.5 wording above is historical.
- **Panel copy, consumer language (owner decision 2026-12-05, replaces the note above):** no "n=", "median", "30d" or "q" in the main text; "usually" and "a month later" instead. Each personal and aggregate line has `basis` ("Based on 14 of your trades" / "Based on 214 trades from 5 traders") and `details` (medians, both n, comparison group, q, period) for a "How is this calculated?" section. A token fact that a personal line already states is not repeated as its own line. Decision rules unchanged. Exact copy: SPEC "Panel".
- **The main panel signal may change after `docs/research/SINYAL-TESTI-2.md`.** Start M2 only after the owner has reviewed it. (Reviewed: D8.)

**How M2 was built (2026-12-05), where it differs from the tasks below:**
- **Polling for a building profile moved from the background to the content script** (`pollWhileBuilding`, cancelled on route change). An MV3 service worker can be stopped between polls; the tab cannot.
- **Profile warm-up:** the background calls `GET /profile/:wallet` whenever `chrome.storage.local.wallet` changes. A wallet confirmed in the panel and a wallet pasted in the popup take the same path.
- **The DOM-selector fallback for the token was cut,** as the plan allowed. The token comes from the URL only.
- **Interstitial skeleton (owner request, ahead of the old M5, now M3d):** `content/interstitial.ts` holds the click guard (capture phase, "Buy anyway" re-sends one click, "Skip" records `{mint, at}` in `chrome.storage.local.skips`) and the modal. `SWAP_BUTTON_SELECTOR` is `null` until M3d, so no click listener is installed. Dev builds (`MM_DEV`, the default unless `NODE_ENV=production`) show a "Preview 'Are you sure?' (dev)" button when `interstitial` is true.
- **Pasted and detected wallets are kept apart (owner decision after the manual test).** In the manual test, a pasted address was overwritten: Phantom's connected wallet was detected on every page load, the panel asked again, and "Yes" replaced the pasted one. `src/lib/wallet-store.ts` now stores `pastedWallet`, `detectedWallet`, the active `wallet` and its `walletSource`. While a pasted wallet is active, a newly connected wallet is only remembered, without a question. The popup shows the active wallet with its source and a "Use" button for the other saved one. "Clear" (was "Forget") removes both addresses and the dismissed list, so jup.ag asks again.
- **Smoke test on real jup.ag (headless Edge with the unpacked build, local API, wallet 1y3V):** exactly one panel; it follows `history.pushState` token changes. For a token up 83% in 24h, it shows the warn line "After a >20% pump, your buys returned −56% …". The dev preview opens the modal. No page exceptions.

### Task 2.1: Scaffold and build
**Files:** `apps/extension/{manifest.json,build.mjs,tsconfig.json,package.json}`, `src/{background.ts,content.ts,wallet-main.ts,popup.ts,popup.html}`.
- Manifest: MV3; `host_permissions: ["https://jup.ag/*"]`; `background.service_worker: "background.js"` (type module); content scripts on `https://jup.ag/*`: `content.js` (isolated, `document_idle`) and `wallet-main.js` (`"world": "MAIN"`, `document_start`); `action.default_popup`; `permissions: ["storage"]` (D4).
- `build.mjs`: esbuild bundles each entry to `dist/`, copies the manifest, HTML and icons, and injects `MM_API_URL` (`--define`) from the env (default `http://localhost:8787`).
- [ ] Build, load unpacked, confirm there are no errors on `chrome://extensions`. Commit `feat(extension): MV3 scaffold and build`.

### Task 2.2: Route parsing (test-first) and the URL watcher
**Files:** `src/lib/route.ts`, `test/route.test.ts`, `src/content/url-watch.ts`.
- Produces: `function parseJupRoute(url: string): { page: "swap" | "token" | "other"; buyMint: string | null; sellMint: string | null }` and `function watchUrl(cb: (url: string) => void): () => void` (Navigation API when available, plus 500 ms polling; fires only on change).
- Tests: `?sell=A&buy=B → swap, B`; `/tokens/B → token, B`; `/?sell=A → swap, null`; `buy` not base58 (`SOL`) → `null`; `/swap/SOL-USDC → other`; trailing slash or extra params are tolerated; `sell == buy → swap, B`.
- DOM fallback (cuttable, used only when the URL gives no `buyMint` on a swap page): read the second `[aria-label="Select token"][data-asset-variant="selector"]` element (sell is first, buy second; SPEC). Never use the `base-ui-_r_xx_` ids or Tailwind classes. Checked manually.
- [ ] TDD cycle. Commit `feat(extension): jup.ag route parsing and URL watcher`.

### Task 2.3: Wallet detection (MAIN world) and confirmation
**Files:** `src/wallet-main.ts`, `src/content/wallet-bridge.ts`.
- The MAIN script listens for `wallet-standard:register-wallet` and dispatches `wallet-standard:app-ready` with a `register` callback. It picks the first wallet with `accounts.length > 0`, falling back to `window.phantom?.solana?.publicKey?.toBase58()`. It posts `{ source: "mood-mirror", type: "wallet", address }` via `window.postMessage(…, location.origin)`. It reads only the public address and calls no wallet method except reading `accounts`.
- The content script accepts messages only with `event.source === window`, the right `source` and a base58 address. The first time it sees an address it asks inside the panel: "Detected 4Xk…9a — analyze?" (Yes / Use another address). The confirmed address is stored in `chrome.storage.local`.
- [ ] Manual check with Phantom and with no wallet. Commit `feat(extension): wallet detection with user confirmation`.

### Task 2.4: Background API client
**Files:** `src/lib/api-client.ts`, `test/api-client.test.ts`, `src/background.ts`.
- Produces: `async function fetchPanel(apiUrl: string, wallet: string | null, mint: string, opts?: { fetchImpl?: typeof fetch; onWaking?: () => void }): Promise<PanelPayload | null>` (null on any failure). Timeouts: 30 s for the first request after 10 minutes without a successful API answer (the service may be asleep, D3), 8 s otherwise; one retry after a timeout or a 502/503. `onWaking` fires if no answer has arrived after 1.5 s. The background answers `{ type: "panel", wallet, mint }` messages from the content script, pushes a `{ type: "panel-state", state: "waking" }` message to the tab on `onWaking`, caches by `wallet|mint` for 60 s, and re-polls every 5 s while `status === "building"` (max 3 min).
- Tests: `200 → payload`; `500 → null`; `timeout → null`; `network error → null`; `slow first response → waking state` (fake timers: answer at 4 s → `onWaking` called once, payload returned); `fast response → no waking state`; `first request after idle uses the 30 s timeout`; `building → caller polls`.
- [ ] TDD cycle. Commit `feat(extension): background API client`.

### Task 2.5: Panel rendering
**Files:** `src/content/panel.ts`, `src/content/panel.css` (inlined into the shadow root).
- Produces: `function renderPanel(host: HTMLElement, p: PanelPayload | null): void` (null removes the panel) and `function renderLoading(host: HTMLElement, state: "waking" | "loading"): void` (a compact card with a spinner: "Waking up Mood Mirror…" or "Loading…"; replaced by `renderPanel`). It renders lines in order with tone colors, the footer "Data by CoinGecko API · Not financial advice", and a close button (hidden until the next route change).
- Placement: a fixed-position card, bottom-right, not inside jup.ag's React tree (one host `div#mood-mirror-root` on `document.body`).
- [x] Manual check on 3 tokens (pumped, flat, no OHLCV): done on the production zip in the M4 E2E (QI, BONK, USDC), 2026-12-07. Commit `feat(extension): passive panel`.

---

## M3 — Release v0.1 to the Chrome Web Store (Dec 6–8; submit by Dec 8 at the latest)

Old M3 (popup, store) and M4 (deploy) merged, deploy first; the extension parts of the old M5 and M6 pulled in behind a build setting (D9). Steps in this order:

### M3a — Deploy the API and test a real wake (Dec 6)

**Scope:** Railway free plan (D3). `apps/api/Dockerfile` (node:24-slim, `npm ci --workspaces`, `npm run start -w apps/api`); a 0.5 GB volume mounted at `/data`, `DATA_DIR=/data`; set `COINGECKO_API_KEY` (the owner enters it in Railway; it never passes through the repo or the agent) and `CACHE_MAX_BYTES=367001600` in Railway variables; `ALLOWED_ORIGINS` keeps its default `chrome-extension://*` (D9); health check `/health`; app sleeping on.
**Acceptance:**
- A cold `/profile` for a demo wallet completes on Railway; peak `memory.rssMb` in `/health` during the build stays under 400.
- **Sleep and wake:** after the service sleeps, the cache and profiles are still there (the second build of the same wallet makes < 10 CoinGecko calls; `cache.profiles` unchanged).
- **Interrupted build:** redeploy or restart in the middle of a build; after the restart the job resumes and finishes (`jobs.running` goes 1 → 0, the profile appears).
- **Cold start measured:** 5 trials of service asleep → `curl -w '%{time_starttransfer}'` on `/health`; record the median and maximum wake time plus `boot.readyMs` in D3. The extension's "Waking up…" state is visible on a real wake.
- `npm run check-secrets` is green.

**Risks:** wake-up too slow for a good first impression (mitigation: the waking state; during judging, keep the service warm or move to a paid plan, per D3 "Revisit"); free-plan limits differ from what we assumed (check the Railway dashboard on the day); the volume fills up (watch `db.sizeBytes`).
**Cut if late:** nothing. Fallback if Railway's free plan does not work: Fly.io with a volume, or Render without a disk (cache lost on restart, acceptable for the demo).

**Status 2026-12-05:** deployed at `https://mood-mirrorapi-production.up.railway.app`. Done: cold profile (26 s, peak RSS 113 MB), sleep and wake ×5 (median 1.58 s, max 2.93 s, data kept; numbers in D3), `check-secrets` green. Still to do: the interrupted-build test (restart during a build), and seeing "Waking up…" in the extension on a real wake.

**Status 2026-12-06:** interrupted build done on Railway: a restart during a build requeued the job, which finished with 28 steps replayed from the cache (D3). Real wake seen in the extension: after 12 idle minutes the owner opened a jup.ag token page with the production build, the panel showed "Waking up…" briefly, and `/health` confirmed a fresh boot at that moment (`boot.readyMs` 198). **M3a done.**

### M3b — Production build (Dec 6)

**Scope:** `build.mjs`: a production build (`NODE_ENV=production`) fails unless `MM_API_URL` is set to an `https://` URL; a dev build keeps `http://localhost:8787`. New build setting `MM_INTERSTITIAL` (default: on in dev, **off** in production for v0.1). `npm run zip -w apps/extension` builds for production and writes `apps/extension/release/mood-mirror-<version>.zip`. No minification, no obfuscation (D9).
**Acceptance:** the production zip contains the Railway URL and no `localhost`; it shows no Preview button and installs no swap guard; it works on real jup.ag for 3 tokens with the production API.

### M3c — Popup mini-profile (Dec 7)

**Scope:** the popup shows the active wallet (pasted or detected, switchable, done in M2), the trader type with the strongest stat and the skip history (hidden while `MM_INTERSTITIAL` is off). Cold start is already in `decidePanel` (T1.5): verify it end-to-end.
**Acceptance:** the popup works with no wallet (paste flow), a detected wallet, and a building profile.
**Cut if late:** the trader-type label (show the strongest stat only).

- **Done 2026-12-05, differs from Task 3.1:** the label comes from `miniProfile()` in `packages/engine/src/panel.ts`, not from `traderType`: pump and new pool weigh the same (D8), so the strongest finding (larger |difference|) of either signal picks the label, and a "worse" new-pool finding gets a new label, **"Early pool chaser"** (`traderTypeOf` ignores it). The stat line uses the panel's own wording.
- Task 3.1 `src/popup.ts`: `GET /profile/:wallet` through the background, `TraderType` → label map (`pump_chaser: "Pump chaser"`, `momentum_rider: "Momentum rider"`, `new_pool_hunter: "Early pool hunter"`, `bot_like: "Bot-like activity"`, `not_enough_data: "Not enough history yet"`, `no_clear_pattern: "No clear pattern"`). Commit.

### M3d — Interstitial and skip recording, behind the setting (Dec 7)

v0.2 may only flip `MM_INTERSTITIAL` (D9), so all of this ships in v0.1, switched off.
**Scope:**
- With a funded test wallet, find stable attributes of jup.ag's main swap button (`SWAP_BUTTON_SELECTOR`). Capture its click (capture phase) only when `MM_INTERSTITIAL` is on and `payload.interstitial` is true. Show the panel as a modal with "Buy anyway" (re-dispatches the click once, with a bypass flag) and "Skip" (cancels and records the skip).
- `src/lib/skips.ts`: `record({ mint, ts, decision: "skip" | "buy_anyway", amountUsd: number | null })` in `chrome.storage.local`. The popup lists skips and shows "Skipping saved you $X" from `GET /price-change` (endpoint in M4; the popup shows the list alone while the endpoint is missing).
- Savings formula: Σ over skips with a known amount of `amountUsd × −change` when the change is negative, shown with n.
**Acceptance:** with the setting on (dev build): a pumped token and a "worse" profile → clicking Swap shows the modal; "Buy anyway" opens the wallet signing prompt (we never sign); "Skip" leaves no transaction. With `interstitial: false`, or with the setting off, the click passes through untouched (verify that no listener is installed). Unit tests for the savings formula (a skip on a token that fell 40% with $50 → saved $20; a token that rose → $0 saved, shown honestly as "missed +Y%").
**Risks:** the selector is unknown until tested with a funded wallet (SPEC open risk), and the funded wallet must be available before the v0.1 submission; a double-dispatched click.
**Cut if late:** if the selector is not found by Dec 8, v0.1 still ships with the guard off; v0.2 then carries the selector too and is a bigger update.
**Done 2026-12-05 (selector):** `button[type="submit"][data-slot="asset-form-action"]`, found with a funded wallet. Manually verified on the Market tab (dev build, wallet 1y3V pasted, funded wallet connected): a pumped token → the modal opens; Skip → no wallet prompt; Buy anyway → the wallet's confirm prompt (cancelled); BONK (`interstitial: false`) → the click passes and the wallet prompt opens directly. **Not tested:** the Limit and DCA tabs (a limit order needs at least $10; the test wallet had less). The same `data-slot` may be used there, so the modal may also open for limit orders; decide when tested.
**Done 2026-12-06 (skips):** skip recording (`content.ts` writes `{ mint, ts, decision, amountUsd: null }` to `chrome.storage.local.skips`, newest first, at most 200) and the popup's decision list (shown only when `MM_INTERSTITIAL` is on). The "$X" line came in M4.

### M3e — Store package and submission (Dec 7–8)

**Scope:** privacy policy page (`docs/privacy.md`, served by GitHub Pages or read on GitHub), store listing texts and assets in `apps/extension/store/` (short and long description, 128 px icon, 1280×800 screenshots), the production zip from M3b. The owner creates the developer account and pays the fee; the agent prepares the upload checklist (`apps/extension/store/SUBMIT.md`). The same zip goes on a GitHub Release `v0.1.0`; the README gets unpacked install steps.
**Acceptance:** the submission is sent as **unlisted** (screenshot of "Pending review"). The privacy disclosure states that only the public wallet address and the token mint are sent, to our API (and from there to CoinGecko).
**Risks:** review can take hours to a week (D9).
**Status 2026-12-06:** submitted for review as unlisted; item ID `deajiffhdimffbhidijpmpnkmdlhceko`. Uploaded: `mood-mirror-0.1.0.zip` (production build, `MM_API_URL` = the Railway API, interstitial off; a rebuild from `main` gave identical contents), five screenshots, the 440×280 small promo tile, test instructions with the public demo wallet 1y3V. Publisher declared as a non-trader (EU DSA; free, no monetization). Still to do: GitHub Release `v0.1.0` with the same zip.
**Status 2026-12-07:** v0.1.0 approved for publishing on the Chrome Web Store (owner).

## M4 — "Skipping saved you $X" endpoint and production E2E (Dec 9)

**Scope:** API: `GET /price-change?mint=&since=<unix>` → `{ priceThen, priceNow, change }` (hourly OHLCV, cached). Server only: no store review needed. E2E of v0.1 (unpacked production build) on real jup.ag with the production API.
**Acceptance:** endpoint tests; the dev build's popup shows "$X" for recorded skips.
**Cut if late:** the "$X" computation (keep the skip list).
**Status 2026-12-06:** endpoint done (`packages/engine/src/price-change.ts`, route in `apps/api/src/app.ts`). priceNow uses the same hourly request as `/context` (shared 5 min cache). priceThen is the close of the last candle that had closed at the skip, asked with `before_timestamp` = the skip's hour boundary, so it is cached for good and skips in the same hour share it. No candle within 6 h before the skip, or no OHLCV → 404 `no_data`; upstream failure → 503. Checked against CoinGecko locally (BONK, 2 days: 2 calls, then cache hits). Also fixed the `cg.ts` pacer under concurrency (found in the queue-options note): the slot is reserved before sleeping, so concurrent calls keep the gap and their order.
**Owner decision 2026-12-06 ("$X" without amounts):** `amountUsd` is still always null (the swap amount is not read from jup.ag), so the M3d formula Σ `amountUsd × −change` would always say $0. The popup instead shows each skip's move ("down 40% since", "up 12% since (missed)") and a total per $100 in each skipped token: "Skipping saved you $X: $100 in each of the N tokens you skipped would be $Y now" (or "cost you $X in missed gains"). Only the 10 newest decisions are priced. A real-amount sum can be added to the same line once the amount is read.
**Owner decision 2026-12-06 (decisions per wallet):** each record now keeps the wallet whose profile triggered the layer, and the popup shows only the active wallet's decisions (none without a wallet; records from before this change have no wallet and are not shown).
**Verified 2026-12-06:** the dev build's popup (local API) showed "Skipping cost you $9 in missed gains: $100 in each of the 2 tokens you skipped would be $209 now" for two skips (WIF up 12%, BONK down 3%).
**Production E2E 2026-12-07 (done):** the v0.1.0 store zip, unpacked, against the Railway API (after the M4 deploy), on real jup.ag with a funded wallet connected:
- BONK (not pumped): "This token is up 7% today." and the market mood line.
- USDC (no usable data): "Today's price change isn't available." Cause: CoinGecko's token OHLCV uses a thin USDC/ACR pool (11 candles in 15 h), so there is no candle 24 h back. The code's honesty rule is right; other tokens whose top pool is odd can do the same (note for M5).
- QI (pumped, +45%): "Heads-up" with the personal finding ("usually down 56% a month later", based on 14 trades).
- No Preview button on any page. Swap on QI with an amount: no modal, the wallet's confirm prompt opened directly (cancelled), so no swap guard is installed.
- Popup: profile, chart and "63 buys analyzed"; no "Are you sure?" section.
UI note for `ui-polish`: one large value (new pools +359%) sets the chart axis to ±500%, which shrinks the pump finding (−56%), the main warning, to a dot.

## M5 — E2E, demo wallets, aggregate report (Dec 10)

**Scope:** a manual E2E checklist (`docs/e2e-checklist.md`) covering all five Review Focus items on real jup.ag. Pick 2 demo wallets: one with a significant "worse" pump stat, one with "better" (the SPEC demo idea). Rerun the aggregate with more human wallets (target ≥ 10, bots excluded) via `scripts/sinyal-test.ts`, write `docs/research/AGGREGATE-REPORT.md`, and update `AGGREGATE_PUMP` if the result is still significant (otherwise keep the old values and note why). New aggregate values are in the API, so they reach the store version without a new submission.
**Acceptance:** checklist all pass; two demo wallets with opposite panels; the report is committed.
**Risks:** few human wallets with enough data (SPEC open risk); survivorship bias stated in the report.
**Pre-registered 2026-12-07, before the second night run (owner):** the 30-wallet night run (2026-12-06, `top_traders`) already met the ≥ 10 target. A second run adds ordinary buyers: `CANDIDATE_SOURCE=token_trades`, 15,000-call budget, every wallet of the three earlier runs excluded, results in `genis-token-result.json`. Rule: if the pooled pump effect on the combined sample (both sources) is in the same direction (worse) with q < 0.05, `AGGREGATE_PUMP` / `AGGREGATE_NEW_POOL` are regenerated from the combined sample; otherwise the current values stay and the report says why. The report shows each source alone and combined, per-wallet counts (same / opposite direction), and states the survivorship and source biases.
**Status 2026-12-07 (night):**
- Second night run started ≈01:00 TR (`genis-kesif.ts`, `token_trades`, 15,000 calls, `STOP_AT` 08:00 TR, under `caffeinate -i`). Output: `packages/engine/genis-token-result.json`; log: the session scratchpad `night2.log`. Exclusions: every wallet and prefilter address of `genis-result.json`, `kaynak-token-result.json` and `kaynak-sol-result.json` (164 + 479). 15 tokens gave ≈1,190 snapshot wallets.
- **Done 2026-12-07:** the run ended at 02:15 TR when the candidates ran out (773 screened, 37 passed, 12,468 calls). Combined with night 1 (67 wallets): pump −14 points pooled, q < 0.001, worse in 30 wallets and better in 1 (out of 55 with enough data); new pool −12 points, worse in 35, better in 0. **Rule met:** `src/aggregate-data.ts` regenerated from both files (pump −65% vs −35%, 55 wallets; new pool −93% vs −50%, 52 wallets); `scripts/aggregate.ts` now takes several result files. Report: `docs/research/AGGREGATE-REPORT.md`. The new values reach production when `packages/engine` is pushed (Railway deploy).
- Demo wallets confirmed on production: `1y3V…Uy9w` (pump worse) and `CcUZ…Xpot` (pump better, 228 calls, not budget-limited); opposite panels on QI (+43%). See `docs/e2e-checklist.md`.
- E2E checklist: 2.1, 3, 4, 5.1, 5.2 pass. Left: 1 (needs the API asleep and the store build), 2.2 (popup, owner).
- **2026-12-07:** 1.1 and 1.4 marked pass from the M3a records; 1.2, 1.3 and 2.2 marked pass on the owner's confirmation. Every item passes except 5.3 (partial: open decision 1 below).
**Open decisions for the owner (found in the E2E, 2026-12-07):**
1. **Done 2026-12-07 (owner chose the proposed fix):** `change24h()` now throws on an hourly failure other than 400/404/422, so `/context` and `/panel` answer 503 and the extension hides the panel; check 5.3 passes. Server only, no extension change. Original finding: **CoinGecko outage → `/context` and `/panel` answer 200, not 503** (check 5.3). `change24h()` in `packages/engine/src/context.ts` treats any non-OK hourly answer as "no data", so during an outage, a 429 storm or with a bad key the panel says "Today's price change isn't available." and the pump line and the interstitial silently disappear. Review Focus 5 expects a 503 and a hidden panel. Proposed: throw on an hourly failure other than 400/404/422 (as `price-change.ts` already does), so the API answers 503; pool age and Fear & Greed keep degrading to null. Server only, ≈20 min with tests.
2. **Done 2026-12-07 (owner chose option c; option a only if time allows):** for SOL, USDC and USDT, `decidePanel` leaves out the "Today's price change isn't available." line (`MAJOR_MINTS` in `panel.ts`); a real 24h change is still shown. Server only. `/price-change` is unaffected in practice: the interstitial needs a pump, so these tokens get no skips. Original finding: **SOL and USDC never show a 24h change.** CoinGecko's token OHLCV picks a thin or spam pool: SOL from SOL/MONERO (17 candles in 24.8 h), USDC from USDC/ACR (11 candles in 15 h), so there is no candle 24 h back. Affects the two most-bought tokens on Jupiter (`/price-change` too); memecoins are fine. Options: (a) pick the most liquid pool ourselves from `/tokens/{mint}/pools` (already fetched for pool age) and ask the pool OHLCV with `token=<mint>`, for `/context` and `/price-change` only, ≈1–2 h plus a real-data check; (b) leave it as a known limit in the README and the report; (c) hide the token line for SOL, USDC and USDT.

## M6 — Release v0.2 (Dec 11 at the latest)

**Scope:** `MM_INTERSTITIAL` on in the production build, the version bumped to 0.2.0, and only small fixes found in M4–M5. No new permission, host or feature (D9). Same zip on a GitHub Release `v0.2.0`.
**Acceptance:** the diff from v0.1.0 to v0.2.0 in `apps/extension` is the setting, the version and small fixes; the update is submitted.
**Privacy declarations before submitting v0.2 (owner, 2026-12-06; do not forget):** with the layer on, the popup sends each skip's token mint and decision time to our API (`GET /price-change?mint=&since=`), and the API passes the time to CoinGecko as `before_timestamp`. The wallet and the decision itself are not sent. v0.1 does not do this (the popup's decision list is off).
- [x] `docs/privacy.md`: line "Your "Skip" and "Buy anyway" decisions (token mint and time) … never sent anywhere" is no longer true. Say that the list stays in the browser, but the mint and time of each shown skip are sent to the API (and the time to CoinGecko) to compute "Skipping saved you $X"; add it to "What is sent" and to the request-log note (the path now includes the time). Done 2026-12-07; the intro also explains the "Are you sure?" layer ("Skip" cancels the user's own click), since "never blocks a transaction" no longer fits.
- [x] Store "Privacy practices" tab (`apps/extension/store/listing.md`): decide whether the skip time counts as **User activity**; if yes, tick it and update the text in `listing.md` before pasting. Re-check that the certifications still hold. Owner decision 2026-12-07: **tick User activity**. `listing.md` updated (description, `storage` justification, data usage); certifications still hold.
- [x] Push `docs/privacy.md` to `main` before submitting, so the policy URL shows the new text. (2026-12-07, before the v0.2 submission.)

**Status 2026-12-07:** v0.1.0 approved and published unlisted; GitHub Release `v0.1.0` done. For v0.2: `manifest.json` version `0.2.0`; the interstitial is now on by default in every build (`build-config.mjs`; `MM_INTERSTITIAL=0` rebuilds v0.1); the manifest summary no longer says "blocks" ("Never signs or changes a transaction; you always decide."). `release/mood-mirror-0.2.0.zip` built and checked: Railway URL, no `localhost`, dev Preview off (`devPreview: false`), `interstitial=true`. Source diff from `v0.1.0` in `apps/extension`: build setting, version, summary, the M4 popup ("Skipping saved you $X", decisions per wallet) and store texts. Owner steps: `apps/extension/store/SUBMIT.md` › v0.2. **Checked on real jup.ag (owner, 2026-12-07):** the v0.2.0 production build (`dist/` of the zip build) with wallet 1y3V on POIS (+31%): orange personal pump line, "Are you sure?" on Swap, "Skip" cancelled the click with no wallet prompt, and the popup listed the skip with its price change. Works as intended.
**Status 2026-12-07 (later):** v0.2.0 submitted to the Chrome Web Store as an update (owner), with the v0.2 description, `storage` and host justifications and User activity ticked. GitHub Release `v0.2.0` (same zip, SHA-256 `e7069ca8…fa80e`, tag on `e6ab34c`) prepared as a draft; published on the owner's approval.

## M7 — README, screenshots, demo video v1 (Dec 12)

**Scope:** fill every _TODO_ in `README.md` (setup, "How CoinGecko API is used", "How Solana is used", trust and permissions with the MAIN-world explanation, 2–4 screenshots/GIFs, live demo link, unpacked install steps). Record a demo video of 3 minutes or less whose climax is the real jup.ag page, a real pumped token and the panel appearing; show both demo wallets.
**Acceptance:** a fresh clone and the README steps work on a clean machine profile; the video link is public; after this milestone the project is submittable as is.

## M8 — Stretch A: "Place a limit order lower" (Dec 13) — only if M1–M7 are green

**Status 2026-12-07: skipped (owner decision).** Mentioned as planned in the README "Roadmap" section.

It changes the extension, so it would need a third store submission (D9): it ships on a GitHub Release first, and goes to the store only if review time allows.


**Scope:** a "Place a limit order lower" button in the panel and the interstitial. It opens jup.ag's **own** limit-order UI in a new tab, prefilled with the token and a lower price; the user reviews and signs on jup.ag. The extension adds **no signing, no transaction building and no wallet call**. The read-only promise (SPEC 9) stays intact.
**Steps:** first verify jup.ag's limit-order page URL format and any prefill parameters (token pair, price, amount) by hand in the browser. Record the findings in `docs/research/JUP-LIMIT-URL.md`. Then implement `function limitOrderUrl(mint: string, suggestedPrice: number | null): string` in `src/lib/limit-url.ts`, with tests on the verified formats. Suggested price: the token's close 24 h ago when `pumped` (the pre-pump level); otherwise no price.
**Fallback:** if prefilling is not supported, open the limit-order page with the right token only.
**Acceptance:** the button opens the correct page with the token selected (and the price filled, if supported); nothing is signed or sent by the extension.

## M9 — Stretch B: signed skip records (Dec 14) — only if M1–M7 are green

**Scope:** a minimal profile website (`apps/web`): paste or connect an address → profile, an OG share card and "Share on X". On the website, not in the extension, the user can batch-sign their skip records with their wallet (a message signature, no transaction). The extension stays read-only. If M8 or M9 landed, re-record the video.

**Status 2026-12-07:** profile website + consenting aggregate contributions (`docs/superpowers/specs/2026-12-07-profile-website-design.md`; signed skip records dropped) implemented on branch `m9-profile-website`, not yet pushed. Owner steps after merge/push: enable GitHub Pages (Settings › Pages › Source: GitHub Actions) and verify Railway's `ALLOWED_ORIGINS` includes `https://ar0da.github.io`. Production E2E uses demo wallet `CcUZ` (a research wallet, so "Count me" answers "Already counted in our research data." without changing totals; do **not** use `1y3V` for that, as it is not a research wallet).

## M10 — Final checks and submission (Dec 15)

`npm test`, `npm run typecheck` and `npm run check-secrets` are green; the repo is public; `.env.example` is present; the README is complete; the video and demo links work in a private browser window; the Chrome Web Store status is noted in the README. Submit on the Superteam page before the evening (TR); the hard deadline is ≈ 23:59 UTC.

---

## Open questions for the owner

- ~~**Q1. Significance threshold:**~~ Decided: q < 0.10 AND n ≥ 5 in both groups AND |diff| ≥ 10 points (D6).
- ~~**Q2. Local storage:**~~ Decided: `chrome.storage.local` with the `"storage"` permission (D4); SPEC 9 wording clarified.
- ~~**Q3. Host:**~~ Decided: Railway free plan (D3).
- ~~**Q4. Stretch A:**~~ Decided: limit order through jup.ag's own prefilled UI (M8); signed skip records are Stretch B (M9).
- ~~**Q5. Timeline change:**~~ Approved; SPEC timeline updated.
