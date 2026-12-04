# Mood Mirror Implementation Plan (Dec 5–15, 2026)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Engine statistics and signal code is written test-first (superpowers:test-driven-development).

**Goal:** Ship the Mood Mirror Chrome extension and its API by the hackathon deadline. On jup.ag, a trader sees their own de-duplicated, statistically gated history for the token they are about to buy.

**Architecture:** `packages/engine` turns a wallet's CoinGecko onchain trades into a `Profile` (per-user signal stats) and a token into a `TokenContext`. A pure `decidePanel()` combines the two into a panel payload. `apps/api` is one Node process (Hono + `node:sqlite` cache) that holds the CoinGecko key, builds profiles as background jobs and serves `/profile`, `/context` and `/panel`. `apps/extension` (MV3, vanilla TS + esbuild) reads the route and the wallet on jup.ag, asks the API and renders the panel in a Shadow DOM.

**Tech Stack:** Node 24, TypeScript 7 via tsx, node:test, npm workspaces, Hono + @hono/node-server, node:sqlite, esbuild, Chrome MV3.

**Spec:** [`docs/SPEC.md`](../SPEC.md). Technical decisions: [`docs/decisions.md`](../decisions.md) (D1–D7). Research: [`docs/research/`](../research/).

## Global Constraints

- Hard deadline ≈ **2026-12-15 23:59 UTC**; target submission Dec 15 evening (TR). Free Analyst API access ends 2026-12-31.
- Extension permissions: `host_permissions: ["https://jup.ag/*"]` only (SPEC 9). API access via CORS (D4). Never signs, blocks or modifies a transaction.
- The CoinGecko key exists only in the API's environment / the root `.env` (gitignored). Never in `apps/extension`, never in a commit. The pre-commit hook and `npm run check-secrets` must stay green.
- Primary signal `pump_s_20`: token close 24 h before the buy → buy price change **> +20%** (strict), hourly OHLCV. Secondary `yeni_pool_24`: buy's pool younger than **24 h**, shown only when significant in the user's own data, in the user's own direction.
- Statistics (SPEC 7, D6): one buy per token per UTC day (earliest); outcome `r30`; both groups **n ≥ 5** or hidden; BH across the user's tests; significant = **q < 0.10**; always show n.
- Cold start (SPEC 8): when the personal pump stat is hidden, show the aggregate, labeled **"General Mood Mirror data"**: −32 points, n = 50 / 102 buys, 5 wallets (D6).
- Every surface that shows CoinGecko data shows **"Data by CoinGecko API"**.
- Copy is descriptive, never advice: "did X points worse than your other buys (n=N)". The disclaimer "Not financial advice" is in the panel footer and the README.
- Fear & Greed is a context line only, never paired with a performance claim (SPEC 2).
- CoinGecko rate limit: 500 requests/min. One shared `CgClient` per process with `minGapMs = 150` (≤ 400/min).

## Review Focus

1. **The first visit, while the profile builds (30–65 s).** Expect a panel that says "Analyzing your history…" with the live token line, which updates itself when the profile is ready; the swap stays usable the whole time. Pinned by `panel.test.ts › building profile` (T1.5) and `api.test.ts › 202 while building` (T1.6).
2. **A wallet with few or no trades, or a wallet whose pump groups have n < 5.** Expect the labeled cold-start aggregate line, never an empty panel or an error. Pinned by `panel.test.ts › cold start` (T1.5).
3. **A token CoinGecko has no OHLCV for (a pump.fun token minutes old).** Expect the "24h change unavailable" line and no pump tone, no interstitial. Pinned by `context.test.ts › no ohlcv` (T1.4) and `panel.test.ts › unknown change` (T1.5).
4. **jup.ag route edge cases:** client-side URL changes without a reload, a missing `buy` param, `sell == buy`, symbol-style URLs (`/swap/SOL-USDC`), and repeated navigation. Expect exactly one panel, always for the current buy token, and nothing on unsupported routes. Pinned by `route.test.ts` (T2.2).
5. **API down, slow or returning 4xx/5xx; CoinGecko 429.** Expect the extension to hide the panel quietly (one console warning at most) and leave the swap untouched; the API to return 503 with `retryAfter` and not crash. Pinned by `api-client.test.ts › failure` (T2.4) and `api.test.ts › upstream error` (T1.6).

---

## Milestone overview

The order follows the SPEC timeline, except that the stretch days move **after** E2E, README and video (owner request: stretch comes last). Under the SPEC rule "update this file first", the SPEC timeline is updated once the owner approves this order.

| Date | Milestone | Cuttable? |
|---|---|---|
| Dec 5 | **M1** Engine pipeline + API running locally | No |
| Dec 6 | **M2** Extension MVP: route, wallet, passive panel | No |
| Dec 7 | **M3** Popup + cold start; **submit unlisted to the Chrome Web Store** | Popup mini-profile can shrink |
| Dec 8 | **M4** Deploy API with persistent cache; E2E on real jup.ag | No |
| Dec 9 | **M5** "Are you sure?" interstitial | Yes, whole layer |
| Dec 10 | **M6** Skip tracking + "skipping saved you $X" | "$X" part yes |
| Dec 11 | **M7** E2E testing, demo wallets, aggregate report | No |
| Dec 12 | **M8** README, screenshots, demo video v1 (submission-ready) | No |
| Dec 13 | **M9** Stretch A: Jupiter limit-order action *or* signed skip records | Yes |
| Dec 14 | **M10** Stretch B: profile website + share card; re-record video if stretch landed | Yes |
| Dec 15 | **M11** Final checks, submit | No |

**Gate rule:** a stretch milestone starts only if M1–M8 acceptance criteria are all green.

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
  - `const SIG_Q = 0.10`
  - `type Verdict = "worse" | "better" | "no_difference" | "insufficient"`
  - `interface SignalStat extends Comparison { key: SignalKey; q: number | null; verdict: Verdict }`
  - `interface PersonalStats { pump: SignalStat; newPool: SignalStat; nBuys: number; nBuysDedup: number; nBuysWithR30: number }`
  - `function dedupFirstPerTokenDay(buys: BuySignals[]): BuySignals[]`
  - `function verdictOf(c: Comparison, q: number | null): Verdict`
  - `function personalStats(buys: BuySignals[], seed: number): PersonalStats`. It de-duplicates internally, takes `leg.r30` as the value, runs `compare` for `pump_s_20` and `yeni_pool_24`, then applies `bhAdjust` across the two p values.

- [ ] **Step 1: Write failing tests:**
  - `dedup keeps the earliest buy per token per UTC day`: T1 at 10:00 and 15:00 on the same day leaves one buy (10:00); T1 on two different days leaves two; T1 and T2 on the same day leave two.
  - `verdictOf`: nYes = 4 → `"insufficient"`; sufficient, q = 0.05, diffPts = −30 → `"worse"`; q = 0.05, diffPts = +40 → `"better"`; q = 0.2 → `"no_difference"`; q = 0.10 exactly → `"no_difference"` (strict `<`).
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

- [ ] **Step 1: Write failing tests** for `traderTypeOf` covering each precedence branch. One test per branch; build the `PersonalStats` fixtures by hand.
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

**Files:** Create `apps/api/src/{server.ts,app.ts,sqlite-cache.ts,jobs.ts,validate.ts}` and `apps/api/test/api.test.ts`. Modify `apps/api/package.json` (add deps `hono`, `@hono/node-server`; scripts `dev`, `start`, `test`, `typecheck`) and add `apps/api/tsconfig.json`.

**Interfaces:**
- Consumes: `CgClient`, `CacheStore`, `buildProfile`, `getTokenContext`, `decidePanel`.
- Produces (HTTP, JSON):
  - `GET /health` → `200 { ok: true }`
  - `GET /profile/:wallet` → `200 Profile` | `202 { status: "building", startedAt }` | `400 { error: "invalid_wallet" }` | `503 { error: "upstream", retryAfter }`
  - `GET /context/:mint` → `200 TokenContext` | `400 { error: "invalid_mint" }`
  - `GET /panel?wallet=&mint=` → `200 PanelPayload`. A missing wallet means `no_wallet`; a building profile means `status: "building"`.
  - `function createApp(deps: { cg: CgClient; jobs: ProfileJobs; now?: () => Date }): Hono` (testable without a network)
  - `class SqliteCache implements CacheStore { constructor(path: string) }`, table `responses(key TEXT PRIMARY KEY, status INT, body TEXT, fetched_at INT)`
  - `class ProfileJobs { constructor(build: (wallet: string) => Promise<Profile>, store: SqliteProfileStore, opts?: { concurrency?: 2; maxAgeMs?: 24h }); get(wallet): { status: "ready"; profile } | { status: "building"; startedAt } | { status: "error"; message } }`. One in-flight build per wallet. Serve a stale profile (> 24 h) and rebuild in the background.
  - Validation: base58 `^[1-9A-HJ-NP-Za-km-z]{32,44}$` for both wallet and mint.
  - CORS: allow origins from `ALLOWED_ORIGINS` (comma-separated; `chrome-extension://…`; `http://localhost:*` in dev).
  - Per-IP limit: 60 requests/min → `429`.
  - Env: `COINGECKO_API_KEY`, `DATA_DIR` (default `./.data`), `PORT` (default 8787), `ALLOWED_ORIGINS`.
- [ ] **Step 1: Failing tests** using `app.request()` with a fake `ProfileJobs` and a stub `cg`: `invalid wallet → 400`, `202 while building`, `ready → 200 Profile`, `panel without wallet → no_wallet payload`, `upstream error → 503 with retryAfter`, `CORS header only for allowed origin`, `61st request in a minute → 429`.
- [ ] **Step 2–4:** FAIL → implement → PASS. Then run it manually with `npm run dev -w apps/api` and the curl checks from the M1 acceptance.
- [ ] **Step 5: Commit** `feat(api): profile/context/panel endpoints with SQLite cache and build jobs`

---

## M2 — Extension MVP (Dec 6)

**Scope:** MV3 scaffold, route detection on jup.ag, wallet detection with confirmation, background API client, passive panel.
**Acceptance:** `npm run build -w apps/extension` produces `apps/extension/dist/` that loads unpacked without manifest warnings. On `https://jup.ag/?sell=So111…&buy=<pumped mint>` with Phantom connected, the panel appears within 2 s of the API answering, follows client-side token changes, and shows one panel only. `grep -r "CG-\|x-cg-pro-api-key" apps/extension/dist` is empty.
**Risks:** jup.ag DOM changes; the Wallet Standard event may fire before the MAIN script loads (mitigation: `document_start`, plus re-dispatching `wallet-standard:app-ready`); the isolated world may not see the Navigation API (mitigation: 500 ms `location.href` polling).
**Cut if late:** the DOM-selector fallback for the token (URL only); paste-only wallet input.

### Task 2.1: Scaffold and build
**Files:** `apps/extension/{manifest.json,build.mjs,tsconfig.json,package.json}`, `src/{background.ts,content.ts,wallet-main.ts,popup.ts,popup.html}`.
- Manifest: MV3; `host_permissions: ["https://jup.ag/*"]`; `background.service_worker: "background.js"` (type module); content scripts on `https://jup.ag/*`: `content.js` (isolated, `document_idle`) and `wallet-main.js` (`"world": "MAIN"`, `document_start`); `action.default_popup`. `permissions` per open question Q2.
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
- The content script accepts messages only with `event.source === window`, the right `source` and a base58 address. The first time it sees an address it asks inside the panel: "Detected 4Xk…9a — analyze?" (Yes / Use another address). The confirmed address is stored (Q2).
- [ ] Manual check with Phantom and with no wallet. Commit `feat(extension): wallet detection with user confirmation`.

### Task 2.4: Background API client
**Files:** `src/lib/api-client.ts`, `test/api-client.test.ts`, `src/background.ts`.
- Produces: `async function fetchPanel(apiUrl: string, wallet: string | null, mint: string, fetchImpl = fetch): Promise<PanelPayload | null>` (null on any failure; 8 s timeout). The background answers `{ type: "panel", wallet, mint }` messages from the content script, caches by `wallet|mint` for 60 s, and re-polls every 5 s while `status === "building"` (max 3 min).
- Tests: `200 → payload`; `500 → null`; `timeout → null`; `network error → null`; `building → caller polls` (fake timers).
- [ ] TDD cycle. Commit `feat(extension): background API client`.

### Task 2.5: Panel rendering
**Files:** `src/content/panel.ts`, `src/content/panel.css` (inlined into the shadow root).
- Produces: `function renderPanel(host: HTMLElement, p: PanelPayload | null): void` (null removes the panel). It renders lines in order with tone colors, the footer "Data by CoinGecko API · Not financial advice", and a close button (hidden until the next route change).
- Placement: a fixed-position card, bottom-right, not inside jup.ag's React tree (one host `div#mood-mirror-root` on `document.body`).
- [ ] Manual check on 3 tokens (pumped, flat, no OHLCV). Commit `feat(extension): passive panel`.

---

## M3 — Popup, cold start, Chrome Web Store submission (Dec 7)

**Scope:** the popup shows the detected or pasted address, the trader type with the strongest stat and the skip history (empty until M6). Cold start is already in `decidePanel` (T1.5): verify it end-to-end. Package the extension and submit it as **unlisted**.
**Acceptance:** the popup works with no wallet (paste flow), a detected wallet, and a building profile. The store submission is sent (screenshot of "Pending review"). The privacy disclosure states that only the public wallet address and the token mint are sent, to our API.
**Risks:** store review can take days or weeks (that is why we submit early); a listing needs icons, screenshots and a privacy policy URL (put the policy in the README "Trust and permissions" section, hosted on GitHub).
**Cut if late:** the trader-type label (show the strongest stat only).

- Task 3.1 `src/popup.ts`: address input (validated with the same base58 regex), `GET /profile/:wallet` through the background, `TraderType` → label map (`pump_chaser: "Pump chaser"`, `momentum_rider: "Momentum rider"`, `new_pool_hunter: "Early pool hunter"`, `bot_like: "Bot-like activity"`, `not_enough_data: "Not enough history yet"`, `no_clear_pattern: "No clear pattern"`). Commit.
- Task 3.2 Packaging: `npm run zip -w apps/extension` builds with the production `MM_API_URL` and zips `dist/`. Store listing assets go in `apps/extension/store/`. Submit. Commit.

## M4 — Deploy and E2E on real jup.ag (Dec 8)

**Scope:** confirm host pricing and volume support (D3); `apps/api/Dockerfile` (node:24-slim, `npm ci --workspaces`, `tsx src/server.ts`); `DATA_DIR=/data` on the volume; set `COINGECKO_API_KEY` and `ALLOWED_ORIGINS` (store ID + unpacked ID) in the host's secret store; health check `/health`.
**Acceptance:** a cold `/profile` for a demo wallet completes on the host; a restart keeps the cache (the second build makes < 10 CoinGecko calls); the extension built with the production URL works on real jup.ag for 3 tokens; `npm run check-secrets` is green.
**Risks:** the host needs a card or paid plan (owner decision, Q3); cold-start latency on the host.
**Cut if late:** nothing. Fallback host: Fly.io, then Render without a disk (cache lost on restart, acceptable for the demo).

## M5 — "Are you sure?" interstitial (Dec 9) — cuttable

**Scope:** with a funded test wallet, find stable attributes of jup.ag's main swap button. Capture its click (capture phase) only when `payload.interstitial` is true. Show the panel as a modal with "Buy anyway" (re-dispatches the click once, with a bypass flag) and "Skip" (cancels and records the skip). Without a known selector, the layer stays off and the passive panel is unchanged.
**Acceptance:** with a pumped token and a "worse" profile, clicking Swap shows the modal; "Buy anyway" opens the wallet signing prompt (we never sign); "Skip" leaves no transaction. With `interstitial: false` the click passes through untouched (verify that no listener intercepts it).
**Risks:** the selector is unknown until tested with a funded wallet (SPEC open risk); a double-dispatched click.
**Cut if late:** the whole layer. The product works without it (SPEC).

## M6 — Skip tracking and "skipping saved you $X" (Dec 10)

**Scope:** `src/lib/skips.ts`: `record({ mint, ts, decision: "skip" | "buy_anyway", amountUsd: number | null })` in local storage (Q2), shown in the popup. API: `GET /price-change?mint=&since=<unix>` → `{ priceThen, priceNow, change }` (hourly OHLCV, cached). Popup: "Skipping saved you $X" = Σ over skips with a known amount of `amountUsd × −change` when the change is negative, shown with n.
**Acceptance:** unit tests for the savings formula (a skip on a token that fell 40% with $50 → saved $20; a token that rose → counts as $0 saved and is shown honestly as "missed +Y%"); the popup lists skips.
**Cut if late:** the "$X" computation (keep the skip list).

## M7 — E2E, demo wallets, aggregate report (Dec 11)

**Scope:** a manual E2E checklist (`docs/e2e-checklist.md`) covering all five Review Focus items on real jup.ag. Pick 2 demo wallets: one with a significant "worse" pump stat, one with "better" (the SPEC demo idea). Rerun the aggregate with more human wallets (target ≥ 10, bots excluded) via `scripts/sinyal-test.ts`, write `docs/research/AGGREGATE-REPORT.md`, and update `AGGREGATE_PUMP` if the result is still significant (otherwise keep the old values and note why).
**Acceptance:** checklist all pass; two demo wallets with opposite panels; the report is committed.
**Risks:** few human wallets with enough data (SPEC open risk); survivorship bias stated in the report.

## M8 — README, screenshots, demo video v1 (Dec 12)

**Scope:** fill every _TODO_ in `README.md` (setup, "How CoinGecko API is used", "How Solana is used", trust and permissions with the MAIN-world explanation, 2–4 screenshots/GIFs, live demo link, unpacked install steps). Record a demo video of 3 minutes or less whose climax is the real jup.ag page, a real pumped token and the panel appearing; show both demo wallets.
**Acceptance:** a fresh clone and the README steps work on a clean machine profile; the video link is public; after this milestone the project is submittable as is.

## M9 — Stretch A (Dec 13) — only if M1–M8 are green

Pick one (owner decision, Q4): **(a)** "Skip → place a limit order lower" via the Jupiter Trigger API (verify the docs first; the extension only opens Jupiter's own UI prefilled, never signs), or **(b)** signed skip records (the website batch-signs with the wallet).

## M10 — Stretch B (Dec 14) — only if M1–M8 are green

Profile website (`apps/web`): paste an address → profile, an OG share card and "Share on X". If M9 or M10 landed, re-record the video.

## M11 — Final checks and submission (Dec 15)

`npm test`, `npm run typecheck` and `npm run check-secrets` are green; the repo is public; `.env.example` is present; the README is complete; the video and demo links work in a private browser window; the Chrome Web Store status is noted in the README. Submit on the Superteam page before the evening (TR); the hard deadline is ≈ 23:59 UTC.

---

## Open questions for the owner

- **Q1. Significance threshold:** q < 0.10 after BH (D6)?
- **Q2. Local storage:** the `"storage"` permission (no install warning) or IndexedDB (no permission)?
- **Q3. Host:** OK to pay about $5/month (Railway Hobby or Fly.io) for a persistent volume?
- **Q4. Stretch A:** the limit order or signed skip records?
- **Q5. Timeline change:** move the stretch days after E2E/README/video (this plan), and update the SPEC timeline to match?
