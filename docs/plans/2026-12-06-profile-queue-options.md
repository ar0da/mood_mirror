# Profile build queue: options for later (2026-12-06)

**Status: deferred (owner).** Nothing here is implemented. Revisit when real users arrive and builds become a bottleneck (see "When to revisit"). Analysis only; source as of `affc772`.

## Today

- `apps/api/src/jobs.ts`: durable SQLite queue, one worker, `ORDER BY created_at` FIFO. No priority, no per-client share, no queue cap. `recover()` puts `running` back to `queued` on boot. One worker because of 0.5 GB RAM (D3).
- Cold build: 92 CoinGecko calls in 34 s (D3). Trades step scans every 30-day window from 2024-08-14 (29 windows on 2026-12-06), about 13 s. Prices step (budget `maxCalls` 250, D12) is most of the rest.
- `apps/api/src/server.ts`: one shared `CgClient(Infinity, cache, 150)`. `/context` and `/panel?mint` use the same pacer and the same global `cg.calls`; `canSpend` in `pipeline.ts` reads `cg.calls`, so `/context` traffic during a build eats that build's budget.
- Effect: with N new users at once, the N-th waits about N × 34 s.

## Findings (verified in source and with a stub-fetch script, no real CoinGecko calls)

1. **The bottleneck is network latency, not the pacer.** 92 calls / 34 s ≈ 370 ms per call against a 150 ms floor (≈ 160 calls/min observed vs ≈ 400/min ceiling). Calls are awaited one by one. Stub: 6 serial calls at 300 ms latency took 305 ms each. So D3's "the rate limit makes parallel builds pointless" does not hold.
2. **Existing bug: the pacer is not safe under concurrency.** `cg.ts` computes `wait`, sleeps, and only then sets `last`, so callers waiting at the same time see the same old `last` and fire together. Stub: 6 concurrent calls fired at offsets `[0, 150, 151, 151, 151, 151]` ms. Today this already happens when `/context` overlaps a build. Fix: reserve the slot before sleeping (`at = max(now, next); next = at + gap; sleep(at - now)`). **Fixed 2026-12-06 (M4)**, with a test in `cg-cache.test.ts`.
3. **Two workers would silently corrupt builds as the code stands.** `priceStore`, `hourStore` and `poolCreated` are module-level maps, and `resetStores()` empties all three at the end of every build. Build A finishing would wipe build B's prices mid-build, and `enrich` would run on empty stores. `cg.scope` is global too.
4. **`stopAfterEmpty` never fires for a wallet with no trades.** The rule needs `seen && streak >= k` (`trades.ts`), and `seen` stays false, so all 29 windows are scanned. Research (SINYAL-TESTI.md) advises against window-count early stop for real wallets (k = 6 lost 91% of Ait7's data).
5. **Queued jobs never expire.** `purgeStale` deletes only `done` and `error` rows, so a flooded queue survives restarts and sleep.

## Options

| # | Option | Gain | Risk | RAM | Effort |
|---|---|---|---|---|---|
| 1 | Priority: wallets with no profile before 24 h stale rebuilds. No schema change: `LEFT JOIN profiles … ORDER BY p.wallet IS NOT NULL, j.created_at` | A waiting first-time user never queues behind stale rebuilds (the stale profile is still served) | Low. Stale rebuilds can starve under a steady flood of new wallets. No help against abuse (attacker wallets are "new" too) | 0 | ~1 h |
| 2 | Two workers | Queue drains ~2× faster (~320 calls/min, under the 400/min pacer and CoinGecko's 500/min) | Needs per-build stores (engine refactor), option 5, the pacer fix and per-build scope. Any store leak gives silently wrong profiles. Without option 4, abuse burns quota twice as fast | +15–25 MB per build (D3: idle 86 MB, build peak 100–113 MB) | ~1 day |
| 3a | Early stop for empty wallets (new rule, e.g. stop after 12 empty windows from the newest) | 29 → ~12 calls, only for empty or random addresses (mostly attacker cost) | A wallet that traded only long ago gets `not_enough_data`; conflicts with D13's "incomplete history fails the build" | 0 | ~1 h |
| 3b | Fetch trade windows 3–4 at a time (needs the pacer fix) | Trades step ~13 s → ~5 s, about 8 s (~25%) off a cold build | Low. Process results in window order so `maxTrades`/`capped` behave the same; a few wasted calls on bot wallets | a few MB in flight | ~3 h |
| 3c | Prices per token in a pool of 3 (needs option 5) | Prices ~22 s → ~9 s; with 3b a cold build ~34 s → ~15 s, N-th user waits ≈ N × 15 s | Medium. Budget can overshoot by up to 2 tokens' calls; which older tokens are dropped can vary between runs. D12's newest-first order holds at start time | negligible | ~½ day |
| 4 | Queue cap and per-source limit: `source` (IP) column (`ALTER TABLE` guarded by `PRAGMA table_info`), max 3 queued per IP, ~100 global, round-robin across sources (`ROW_NUMBER() OVER (PARTITION BY source ORDER BY created_at)`), expire old queued jobs. Over the cap: new `busy` state, `/profile` → 429 + `retryAfter`, `/panel` shows the panel without a profile instead of 503. Add a daily `callsToday` ceiling next to it (~1 h more) | A flood no longer pushes a real user behind the whole backlog. Closes security audit run-1 leads 1–2 | Users behind one NAT share the per-IP cap. How far `X-Forwarded-For` can be trusted on Railway is still an owner check (audit report) | 0 | ~4 h |
| 5 | Per-build call counter: move pacer state into a shared object; `cg.child(scope)` shares pacer, cache and key with its own `calls` and `scope`; `buildProfile` uses the child for `canSpend` and `cgCalls` | Same wallet gets the same `budgetLimited` regardless of `/context` traffic; accurate `cgCalls`; fixes the pacer bug in the same change. Prerequisite for 2 and 3c | Low, additive | 0 | ~3 h |

## Recommended order when revisited

1. Option 5 together with the pacer fix.
2. Option 1.
3. Option 4, with the daily call ceiling.
4. Option 3b.
5. Measure with stub fetch, then decide on 3c.

Skip 2 and 3a for now: 3b and 3c reach the pacer ceiling with less risk, and option 4 handles the empty-wallet cost.

Every step changes `apps/api/**` or `packages/engine/**`, so a push redeploys Railway. Prove each with tests in the style of `apps/api/test/jobs.test.ts` (stub fetch, `COINGECKO_API_KEY=test-dummy-key`, no real CoinGecko or production traffic); `npm test --workspaces` stays green.

## When to revisit

- `/health` shows `jobs.queued` above ~3 for long stretches, or users see "Building your profile (~30s)" for more than a minute or two.
- Earlier, and option 4 first, if `/health` shows abuse: `jobs.queued` or `callsToday` jumping well above the normal baseline.
- The pacer bug (finding 2) is a small standalone fix that does not have to wait.
