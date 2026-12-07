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

## D3. Hosting: one Node server with SQLite on Railway's free plan, not Vercel serverless (2026-12-05, updated the same day)

**Decision:** The API runs as a single Node process (Hono on `@hono/node-server`) with one SQLite file (`node:sqlite`, built into Node 24, no native build) on a Railway volume mounted at `/data`. **Plan: Railway free** (owner decision). Its limits: 0.5 GB RAM, a 0.5 GB volume, and the service sleeps when idle. The design below is built around those three limits.

### Living with a sleeping service

- **All state that matters is in SQLite on the volume:** CoinGecko responses, finished profiles, profile build jobs and the call counters. Memory holds only what a single build needs.
- **Profile jobs are durable.** Table `profile_jobs(wallet PK, status queued|running|done|error, step, attempts, created_at, updated_at, error)`. On boot, every `running` row goes back to `queued` and the queue restarts. A restarted build replays its earlier CoinGecko calls from the response cache, so in practice it resumes where it stopped and makes no new calls for finished steps. After 3 failed attempts a job stays `error` and is retried only on the next request for that wallet.
- **Cold start is measured, not guessed.** The server records `bootStartedAt` (first line of `server.ts`) and `readyAt` (after the DB is open, the stale jobs are requeued and the port is listening) and reports `boot.readyMs` in `/health`. M3a (was M4) measures the full wake-up time as the client sees it (the service is asleep, then one request comes in: time to first byte), 5 trials, and records the median and maximum here.
- **Measured locally (2026-12-05, M1 code, MacBook, warm disk):** process spawn → first `/health` answer: median **83 ms**, max 99 ms over 5 trials; `boot.readyMs` ≈ 52 ms; idle RSS 86 MB. So the process itself starts fast. On Railway the wake-up is dominated by the platform resuming the container, which only M3a (was M4) can measure.
- **Measured on Railway (2026-12-05, M3a, service `mood-mirrorapi-production.up.railway.app`):**
  - Cold profile build (1y3V): about 26 s, 94 CoinGecko calls, peak RSS 113 MB (limit 400).
  - Sleep and wake, 5 trials, each after 11 idle minutes: the service had slept every time (new boot, `uptimeS` 0–1). First byte of `/health`: 2.93, 1.43, 1.58, 1.45 and 2.14 s → **median 1.58 s, max 2.93 s**. `boot.readyMs`: median 180 ms, max 209 ms, so almost all of the wait is Railway resuming the container. The profile and the cached responses were still there every time, so the volume works.
  - What the user sees: the extension shows "Waking up…" after 1.5 s without an answer, so on a wake it shows briefly or not at all. Good enough for the demo; no keep-warm needed.
- **Plan actually received (2026-12-05):** a **Trial** plan with $5 of credit for 30 days (until about 2027-01-04), not the permanent Free plan. The service stays online until the credit or the 30 days run out; then it needs the Hobby plan, or it goes offline. That covers the Dec 15 deadline and the judging that follows. Check the remaining credit in the dashboard once a week.
- **Railway settings live in the dashboard, not in `railway.json`.** Railway has deprecated config-as-code: existing files work until 2027-01-01, but services created after 2026-08-28 cannot opt in. The service was created on 2026-12-05, so its settings were entered by hand: builder Dockerfile at `/apps/api/Dockerfile`, no root directory, no custom start command, watch paths `/apps/api/**`, `/packages/engine/**`, `/package-lock.json`, serverless (sleeping) on, restart on failure, volume at `/data`, variables `COINGECKO_API_KEY` (entered by the owner) and `CACHE_MAX_BYTES=367001600`, one public domain and no TCP proxy. `railway.json` stays in the repo as a record of the same values.
- **Measured build load:** a cold profile build (1y3V…Uy9w, empty cache) took 34 s and 92 CoinGecko calls, with RSS ≈ 100 MB; the DB grew to 0.7 MB for 92 cached responses (gzip). A restart in the middle of a build requeued the job, which finished with 28 steps replayed from the cache.
- **The extension has a loading state for it.** A request that has not answered after 1.5 s shows "Waking up Mood Mirror…" in the panel. The first request after idle gets a 30 s timeout (8 s otherwise) and one retry. While a profile builds, the panel shows "Building your profile (~30s)" under the token line and polls.

### Living with 0.5 GB RAM

- **One profile build at a time** (job queue concurrency 1). CoinGecko's rate limit makes parallel builds pointless anyway.
- **The engine's in-memory stores are emptied after each build** (`resetStores()`: price, hourly and pool maps). Sharing between users goes through the SQLite response cache, not memory.
- The process is started with `node --max-old-space-size=320` so that V8 garbage-collects before the container is killed. `/health` reports RSS and heap.

### Living with a 0.5 GB volume

- **Response bodies are stored gzip-compressed** (`node:zlib`). JSON from CoinGecko compresses well; the uncompressed research cache was 23 MB for 9 wallets.
- **Size cap with eviction:** soft limit 350 MB (`CACHE_MAX_BYTES`). Above it, responses are evicted by `last_used_at`, oldest first, until the DB is under 300 MB. Finished profiles and job rows are never evicted. Followed by `VACUUM` at most once a day, because SQLite does not shrink the file otherwise.
- **`/health` shows how full it is** (below), so a size problem is visible before it is an outage.

### `/health`

`GET /health` → `200`, no secrets, cheap (counts come from indexed columns):

```json
{
  "ok": true,
  "uptimeS": 512,
  "boot": { "startedAt": "…", "readyMs": 840 },
  "db": { "sizeBytes": 48230400, "maxBytes": 367001600 },
  "cache": { "responses": 3120, "tokens": 412, "profiles": 9 },
  "jobs": { "queued": 0, "running": 1, "error": 0 },
  "coingecko": { "callsSinceBoot": 133, "callsToday": 610, "callsThisMonth": 4210, "cacheHitsSinceBoot": 2875 },
  "memory": { "rssMb": 142, "heapUsedMb": 61 }
}
```

`cache.tokens` = the number of distinct token mints with cached OHLCV (the `responses` table has a `token` column, filled from the request path). The CoinGecko counters live in a `cg_calls(day PK, calls)` table, so they survive sleep. `callsThisMonth` is what to watch against the 500k credits/month quota.

**Why not Vercel + a hosted store (Upstash Redis / Turso / Vercel KV):**

1. **Rate limit is global.** CoinGecko allows 500 requests/min per key. The engine enforces it with an in-process gap between calls. Parallel serverless invocations each get their own limiter, so two concurrent profile builds can produce 429 storms and burn retries. One process gives one limiter for free.
2. **Profile builds are long.** A cold profile takes 30–65 s and 61–139 CoinGecko calls (measured), longer with retries and backoff. On serverless that needs a background-job product and resumable work. In one process it is a job row in SQLite plus polling.
3. **The engine keeps state in memory.** Price, hourly and pool stores are module-level maps shared across wallets, which is how "OHLCV per token shared across users" (SPEC) is achieved cheaply. Serverless would turn each lookup into a network round trip to the store.
4. **Same code locally and in production.** The response cache already maps a request label to a JSON body. Moving it from files to a SQLite table is a small change, and the local dev setup stays identical.

**Cost:** One instance only (fine for a hackathon demo). The first visitor after idle waits for the wake-up. A build can be interrupted by sleep; it then restarts from the cache. Losing the volume is not fatal: the cache is rebuilt from CoinGecko.

**Revisit if:** the measured wake-up (M3a) makes the demo feel broken, in which case keep the service warm during judging or move to a paid plan without sleep; the DB keeps hitting the size cap; RSS gets near 0.5 GB during a build; or traffic needs more than one instance (then Turso/libSQL behind the same `CacheStore` interface).

## D4. The extension talks to the API through CORS, not an extra host permission (2026-12-05)

**Decision:** The extension's background service worker calls the API with `fetch`. The API answers with `Access-Control-Allow-Origin` for the extension's origin (`chrome-extension://<id>`, configured as `ALLOWED_ORIGINS`). The manifest keeps `host_permissions: ["https://jup.ag/*"]` only.

**Why:** SPEC decision 9 limits permissions to `https://jup.ag/*`. Extension pages and service workers may make cross-origin requests to servers that allow them via CORS, with no host permission needed.

**Local storage (owner decision, 2026-12-05):** `chrome.storage.local` with the `"storage"` permission. It shows no install warning, and the popup, the background and the content script all reach it the same way. SPEC decision 9 is about host permissions; `"storage"` does not widen them. The SPEC wording now says "host permissions: only `https://jup.ag/*`".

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
- **When a personal stat counts as a finding (owner decision, 2026-12-05):** all three must hold:
  1. q < 0.10 after BH (the signal test used p < 0.1 on de-duplicated data for panel sentences);
  2. n ≥ 5 in both groups;
  3. |difference| ≥ 10 points (`MIN_DIFF_PTS = 10`), so that small but "significant" differences are not shown as findings.

  If n ≥ 5 holds but q or |difference| does not, the verdict is `no_difference`: neutral wording, no warning.
- **Cold-start aggregate (updated 2026-12-05, owner decision):**
  - **Calculation:** wallet-weighted (`walletWeightedMedians()` in `aggregate.ts`). For each wallet with n ≥ 5 in both groups, take the median `r30` of flagged buys and of other buys; then take the median of those per-wallet medians across wallets. This stops one large wallet from dominating; 7Pyp alone held 44% of the pooled buys.
  - **Signals:** there is one aggregate per signal (`pump_s_20`, `yeni_pool_24`).
  - **Data file:** `src/aggregate-data.ts` is generated by `scripts/aggregate.ts` from one or more result files, pooled (now `genis-result.json` + `genis-token-result.json`).
  - **Current values** (2026-12-07, both night runs, 67 analyzed wallets; `docs/research/AGGREGATE-REPORT.md`, pre-registered rule met):
    - pump: −65% vs −35% (55 wallets);
    - new pool: −93% vs −50% (52 wallets).
  - Earlier values: night run 2026-12-06 (30 wallets): pump −62% vs −35% (27 wallets), new pool −93% vs −50% (27 wallets). 5 wallets: pump −56% vs −32% (4 wallets), new pool −87% vs −43% (5 wallets).
  - **Refresh:** when a later run adds wallets.

## D8. Panel signals: pump and new pool weigh the same; one interstitial rule (2026-12-05)

**Decision (owner, after SINYAL-TESTI-2):**
- **Lines for a ready profile, non-bot.** Each signal is considered only if it applies to the selected token: pump when `pumped` (>20% in 24h), new pool when `isNewPool` (oldest pool younger than 24h). For each applicable signal:
  - **Verdict `worse` / `better`:** a personal line with both groups' medians and n (warn / ok).
  - **Verdict `insufficient`:** the cold-start aggregate line for that signal (source `aggregate`).
  - **Verdict `no_difference`:** no line.

  When both signals apply, both lines are shown, pump first. When neither applies, only the token line(s) and the context line are shown.
- **Interstitial:** it opens when any line has `source: "you"` and tone `warn`. Aggregate lines never trigger it.
- **Token line:**
  - For a new pool: "Pool opened Xh ago" (whole hours rounded down, "<1h" below one hour).
  - Otherwise, and also when a new pool has a known 24h change: the 24h change.
- **F&G:** a neutral context line only.
- **Signals kept out of the panel:** `token_greed`, `size_spike` and the F&G variants (`fg_percentile`, `fg_change_7d`). Research code stays in `signals2.ts`.

**Why:**
- In SINYAL-TESTI-2, new pool was at least as strong as pump (−36 vs −28 points) and the most consistent across wallets (4 of 5).
- `token_greed` separated exactly as well as pump on the same buys and added nothing beyond it.
- `size_spike` was significant in the "better" direction.
- The F&G variants showed nothing.

## D7. Live "new pool" context uses the token's oldest pool (2026-12-05)

**Decision:** At swap time the route (and so the pool) Jupiter will use is unknown. `/context/:mint` reports the token as "new pool" when its **oldest** known pool was created less than 24 h ago, that is, when the token itself is younger than 24 h.

**Why:** It is the conservative reading. A token that has traded for weeks gets a fresh pool now and then; that should not count as an early entry.

**Revisit:** after M1, if the research definition (the pool of each historical buy) gives different results from this live definition on the demo wallets.

## D9. Chrome Web Store: two small submissions, final permissions from the first (2026-12-05)

**Decision (owner):**
- **Order:** the API is deployed first (Railway, D3) and the real "Waking up…" state is tested on a sleeping service. Then the production build, then the store submission. The store build talks to the production API only.
- **API URL is a build setting.** `MM_API_URL` is required for a production build (the build fails without it). A dev build keeps `http://localhost:8787`.
- **v0.1, submitted unlisted by Dec 8 at the latest:** wallet detection, profile, passive panel and popup. The interstitial code and skip tracking are in v0.1 but switched off by one build setting, `MM_INTERSTITIAL` (off in v0.1).
- **v0.2, submitted by Dec 11 at the latest:** only that setting turned on, plus small fixes. The update stays small so its review stays short.
- **Permissions are final from v0.1:** `host_permissions: ["https://jup.ag/*"]` and the `storage` permission. No permission or host is added later. Raydium and pump.fun support are therefore out of the MVP.
- **No obfuscation, no minification.** The store description links the public repo.
- **Fallback:** every submitted version is also a zip on a GitHub Release, and the README has unpacked install steps.

**Why:**
- Review takes from hours to a week. Every update is reviewed again. A new developer account and a crypto theme can make it longer.
- A new permission or host in an update triggers a stricter review and can disable the installed extension until the user accepts it.
- Readable code and a public repo make the read-only claim checkable for reviewers and judges.

**Consequences:**
- Everything the extension needs for v0.2 must already be in v0.1: the swap-button selector (needs a funded test wallet before the v0.1 submission), the swap guard, skip recording and the popup's skip list. Server-side work (for example the `/price-change` endpoint behind "skipping saved you $X") can still ship any time, because the API is not reviewed.
- A stretch goal that changes the extension (M8 "Place a limit order lower") would need a third submission. It ships on the GitHub Release first; the store gets it only if review time allows.
- `ALLOWED_ORIGINS` on Railway stays `chrome-extension://*` instead of the store ID plus one unpacked ID (the earlier M4 plan). An unpacked install from the GitHub Release gets a different ID on every machine, so a pinned list would break the fallback. CORS does not protect a public GET API anyway (curl ignores it); the per-IP rate limit does.

## D10. Panel placement: fixed corner, opened as a badge where the card would cover the swap form (2026-12-05)

**Decision (owner):** The panel sits in a fixed corner, bottom-left by default. "Move to other corner" switches it to bottom-right, and the user can minimize it to a one-line badge; both choices are kept in `chrome.storage.local` (`panelCorner`, `panelCollapsed`). The panel never reads jup.ag's DOM to find the swap form. It reads only the window width:

- **Right corner, window narrower than 1360px:** the panel opens as the badge instead of the card.
- **Left corner, window narrower than 1040px:** the panel opens as the badge.
- **Window narrower than 1040px:** the badge moves to the left corner, whatever the stored corner, and stacks to at most 176px wide, so it fits in jup.ag's left sidebar column (about 192px).

Clicking the badge still opens the card (the user asked for it); Minimize returns to the badge. The stored preference is not changed by these rules. A pending question ("Detected … — analyze?") or note always opens the card.

**Why:**
- Following the swap form in the DOM (the first proposal) ties the panel to jup.ag's markup; the token is also read only from the URL for the same reason. A wrong guess would put the panel in the wrong place without anyone noticing.
- Measured on jup.ag on 2026-12-05 (swap page, sidebar open): at 1280px the form spans x≈480–990, so the 320px card in the left corner (x 16–336) is clear but the right corner (x 944–1264) covers the right side of the Buy field and the Swap button. At 1024px the form starts at x≈352 (left card clear by 16px). At 800px the form starts at x≈272 and reaches the right edge, and at 700px height the Swap button is near the bottom, so only the sidebar column is free. The thresholds were chosen from these measurements with a margin.

**Revisit when:** jup.ag changes its layout (sidebar width, form width or position, or the width at which the sidebar collapses). Re-measure at 1440, 1280, 1024 and 800px, update `CARD_FITS` and `NARROW` in `apps/extension/src/content/ui.ts`, and update this entry. Below the width where jup.ag hides its sidebar, no free space is guaranteed; the user can still minimize or move the badge.

## D11. Only consenting website users feed the aggregate; extension users never do (2026-12-06)

**Decision (owner):** the cold-start aggregate ("Across the N traders we analyzed…") may grow from real users, but only from wallets analyzed on the future profile website (SPEC part C) with an explicit consent checkbox. Extension users are never included.

- **What is stored:** for each consenting wallet, only the per-signal medians and counts that `walletWeightedMedians()` needs. No wallet address, so it is kept beyond the 30-day retention of profiles.
- **Why extension users are excluded:** the extension's privacy policy and Chrome Web Store data declarations say the data is used only to show the user their own statistics. Keeping them unchanged keeps the v0.1 review simple and keeps our word to extension users.
- **Before the website collects anything:** its own privacy notice (what, why, how long, no address); its origin added to the API's `ALLOWED_ORIGINS` (today only `chrome-extension://*`); one record per wallet; a per-source daily limit against someone flooding the aggregate with many wallets.
- **Bias:** people who analyze themselves are a self-selected group; record the source of every aggregate refresh (research run or website) in `AGGREGATE_SOURCE`.

**Implemented 2026-12-07 (M9):** `POST /contribute/:wallet` stores only per-signal medians and counts in `aggregate_contributions` (no wallet address, no IP). Deduplication is one contribution per profile lifetime via `profiles.contributed_at` (after a profile is deleted after 30 days unused, the wallet could count again, which is accepted). Rate protection is a 300/day total cap (`aggregate_contributions.day`, `DAILY_CONTRIBUTION_CAP = 300`) with no per-IP daily counter so IPs stay in memory for 60 s only, matching `docs/privacy.md`. Requests must carry `Origin: https://ar0da.github.io` and `Content-Type: application/json` (anything else gets 403). Research wallets are excluded by SHA-256 hash in `packages/engine/src/aggregate-seed.ts` (bot profiles and wallets without `n ≥ 5` in both groups are also not added). The unused `AGGREGATE_SOURCE` constant was removed; instead `Aggregate.fromWebsite` tracks website contributions per signal and the cold-start "How is this calculated?" details show the split ("X from our research runs, Y from website users" when `fromWebsite > 0`).

## D12. Profile builds spend the call budget token by token (2026-12-06)

**Problem (found in the production restart test):** a build fetched daily prices for every token first and hourly prices after. For wallets with many tokens, the daily prices used the whole 250-call budget, so no buy had an hourly price and the pump signal was always `insufficient`. 9 of the 30 research wallets need more than 250 calls. Example `CvvXhh…oKev` (248 tokens): production gave pump 0/0; the research run (539 calls) gave pump "worse", q = 0.013.

**Decision (owner):** fix the order, not the budget (`fetchPricesByToken` in `packages/engine/src/pipeline.ts`).

- Tokens are fetched newest buy first, daily and hourly prices together. When the budget runs out, whole older tokens are dropped, so every fetched token has both prices.
- Only buys that can have a 30-day return are fetched (buy day + 30 ≤ yesterday). Tokens that were only sold and buys younger than 30 days cost nothing.
- No hourly call for a buy without a close 30 days later. About 3 in 4 tokens of such wallets are memecoins GeckoTerminal no longer serves (404).
- Pool lookups are reserved out of `maxCalls` before prices.
- The profile carries `budgetLimited: true` when tokens were dropped.
- Result for `CvvXhh…oKev` at 250 calls: 74 buys with a 30-day return (was 49), pump "worse" −43 pts, q = 0.041; new pool "worse" −26 pts, q = 0.065.
- `maxCalls` stays 250.
- **Known gap:** the budget counts calls per attempt; a build restarted mid-way can spend up to 250 more calls (finished steps replay from cache).

**Later improvement (not now, owner):** one hourly request with `before_timestamp` = buy + 30 days covers about 41 days (1000 hours), so the same response has both the price 24 hours before the buy and the price 30 days after. That would remove the daily request and roughly halve the cost per token. Cost: the 30-day return would come from an hourly close instead of the daily close that the research and the aggregate used, so compare both on a few wallets before switching.

## D13. An incomplete trade history fails the build (2026-12-06)

**Problem (security audit run-1, lead 3):** when a trades window request failed (quota exhausted, outage, 401/403, a 408 after the 7-day split), `fetchWalletTrades` recorded the error and skipped the window, and `buildProfile` ignored the errors. The worker stored the result as `done` and overwrote any earlier good profile. In a full outage that profile had `tradeCount 0`, so for 24 hours the panel showed "Not enough of your own trades yet" in place of the user's own pump line. Reproduced in `apps/api/test/fail-open.test.ts` and against a local API run with an invalid key.

**Decision:** `buildProfile` throws when `tr.errors` is not empty. The job retries (up to 3 attempts; successful windows replay from cache), then becomes `error`.

- A previously stored profile stays in place and is still served as ready.
- A wallet with no profile gets the error state (`503`, retried on the next request) instead of a wrong one.
- **Cost:** a wallet with a window that fails on every attempt (for example a persistent 408 on a 7-day sub-window) no longer gets a partial profile. Watch `jobs.error` in `/health`.
