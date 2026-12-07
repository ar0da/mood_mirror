# E2E checklist (M5)

Manual end-to-end checks on real jup.ag, one section per Review Focus item in
[the implementation plan](plans/2026-12-05-mood-mirror-implementation.md#review-focus). Each check names the build and
the API it needs, what to do, and what must happen. Fill in **Result** with the date and pass / fail; link a screenshot
when it shows something the text does not.

**Builds.**
- **Store build:** the v0.1.0 zip from the GitHub Release (or `NODE_ENV=production MM_API_URL=… npm run zip`), loaded
  unpacked. API: production (Railway).
- **Dev build:** `npm --prefix apps/extension run build` (API `http://localhost:8787`, "Are you sure?" layer on).
  API: `npm --prefix apps/api run dev`.

**Test data.**
- Demo wallet "worse": `1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w` (pump "worse", 14 vs 19 buys).
- Demo wallet "better": `CcUZCrGPUgSzR2Uv4f2Tgw7PTeEjuG9AAZ1Jc6QqXpot` (pump "better"); see [Demo wallets](#demo-wallets).
- A pumped token: any token up more than 20% in 24 h (`GET /context/<mint>` → `"pumped": true`).
- jup.ag swap URL: `https://jup.ag/swap?sell=So11111111111111111111111111111111111111112&buy=<mint>`.

Never sign anything. When a wallet prompt opens, cancel it.

## 1. First visit after idle: the API wakes up, then the profile builds

Store build, production API. The API must be asleep (no request for more than 10 minutes) and the wallet must have no
profile yet on production.

| # | Do | Expect | Result |
|---|---|---|---|
| 1.1 | Paste a wallet without a profile in the popup, open a pumped token on jup.ag | "Waking up Mood Mirror…" within about 1.5 s | 2026-12-06 pass (M3a): after 12 idle minutes, production build, the panel showed "Waking up…" briefly; `/health` confirmed a fresh boot at that moment (`boot.readyMs` 198). Wake time over 5 trials: median 1.58 s, max 2.93 s (D3). |
| 1.2 | Wait, do not reload | "Building your profile (~30s)" (the M1 copy "Analyzing your history…" was replaced in M2) with the live token line, then the personal line, no reload needed | 2026-12-07 pass, confirmed by the owner (seen during the M2–M3 runs on jup.ag; no separate log). |
| 1.3 | During the build, type an amount and open the token selector | the swap form stays usable the whole time | 2026-12-07 pass, confirmed by the owner (no separate log). |
| 1.4 | (Optional) restart the Railway service during a build | the build resumes after the restart and the panel finishes on its own | 2026-12-06 pass (M3a): a restart during a build requeued the job, which finished with 28 steps replayed from the cache (D3). |

## 2. A wallet with few or no trades (cold start)

Store build, production API.

| # | Do | Expect | Result |
|---|---|---|---|
| 2.1 | Paste a valid wallet with no trades, open a pumped token | the labeled aggregate line ("Across N wallets we studied…"), never an empty panel or an error | 2026-12-07 pass at the API level (local API, random new wallet `CpeM…wvHm`, 0 trades, 29 calls; QI +42%): "Not enough of your own trades yet. Across the 27 traders we analyzed, buys after a pump were usually down 62% a month later." After the 2026-12-07 aggregate refresh this reads "Across the 55 traders … down 65% …" (`panel.test.ts` checks the sentence against `AGGREGATE_PUMP`). |
| 2.2 | Popup for the same wallet | "Not enough history yet" (or the cold-start label), no chart | 2026-12-07 pass, confirmed by the owner (no separate log). |

## 3. A token CoinGecko has no OHLCV for

Store build, production API.

| # | Do | Expect | Result |
|---|---|---|---|
| 3.1 | Open a pump.fun token minutes old (from jup.ag's newest tokens) | no pump line and no pump tone. The pool is new, so the wallet's new-pool line may show instead of "Today's price change isn't available." (D7) | 2026-12-07 pass (dev build, local API, DERP pool seconds old, wallet HV…zE): "This pool opened less than an hour ago. Your early buys in new pools usually did well: up 359%…", tone "Your style", no pump line |
| 3.2 | Same token with the dev build | no "Are you sure?" layer unless a personal "worse" line applies | 2026-12-07 pass: no Preview button, so `interstitial: false` (Swap not clicked: it would open the wallet prompt) |

## 4. jup.ag route edge cases

Store build, production API.

| # | Do | Expect | Result |
|---|---|---|---|
| 4.1 | Change the buy token with jup.ag's token selector (no page reload) | the panel switches to the new token; exactly one panel | 2026-12-07 pass (DERP → Bonk: "Your style" panel became the neutral BONK panel; one `#mood-mirror-root`) |
| 4.2 | Open `https://jup.ag/swap?sell=So11111111111111111111111111111111111111112` (no `buy`) | jup.ag fills in its default buy token (USDC); one panel for that token, or none | 2026-12-07 pass: jup.ag showed SOL → USDC, one panel |
| 4.3 | Open a URL with `sell` = `buy` | one panel for the buy token jup.ag ends up showing, or none; never two | 2026-12-07 pass: `sell=buy=BONK` was rewritten by jup.ag to `sell=USDC&buy=SOL`; one panel, for SOL (its line matches `/context` for SOL) |
| 4.4 | Open `https://jup.ag/swap/SOL-USDC` | one panel for USDC, or none; never a wrong token | 2026-12-07 pass: SOL → USDC, one panel |
| 4.5 | Navigate back and forth between three tokens several times | always one panel, always for the current buy token | 2026-12-07 pass (QI, WIF, BONK, DERP, USDC, SOL in one tab: one root each time, lines matched the token) |
| 4.6 | Open a non-swap page (Perps, Lend) | no panel | 2026-12-07 pass (Perps: no panel; jup.ag's terms dialog was left unanswered) |

These runs used the dev build with the local API; the route code is the same in the store build.

## 5. API down, slow or failing

Dev build, local API.

| # | Do | Expect | Result |
|---|---|---|---|
| 5.1 | Stop the local API, open a token | the panel hides quietly (at most one console warning); the swap form works | 2026-12-07 pass (BONK: no panel; typing 0.001 SOL gave a quote) |
| 5.2 | Start the API again, change the token | the panel comes back without reloading the extension | 2026-12-07 pass (QI: "Heads-up" panel again; the local API counted the calls) |
| 5.3 | `curl` the API with CoinGecko failing (invalid key in a local run) | `503 {"error":"upstream","retryAfter":30}`, the process keeps running | 2026-12-07 **partial**: `/price-change` → 503 ✓, `/profile` → 202 then the build fails (D13) ✓, the process kept running and the key never reached the log ✓. But `/context` and `/panel` → **200** with null data, so the panel shows "Today's price change isn't available." during an outage and drops the pump line, instead of hiding. Open: see the M5 notes in the plan. **2026-12-07 pass after the fix** (`context.ts` throws on an hourly failure other than 400/404/422): local API, invalid key, fresh data dir, BONK: `/context`, `/panel` and `/price-change` → 503 `{"error":"upstream","retryAfter":30}`; CoinGecko answered 401; `/health` still ok; the key never reached the log. |

CoinGecko 429 is not forced by hand: it is covered by `api.test.ts › upstream error`, `fail-open.test.ts` and the
`CgClient` retry logic.

## Demo wallets

Two wallets with opposite panels on the same pumped token (SPEC demo idea).

| Wallet | Pump verdict (production profile) | Panel on a pumped token | Result |
|---|---|---|---|
| `1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w` | worse, n 14 / 19, q 0.0065 | warn: "…you were usually down 56% a month later. Your other buys: up 45%." Interstitial on | 2026-12-07 pass (API, QI +43%) |
| `CcUZCrGPUgSzR2Uv4f2Tgw7PTeEjuG9AAZ1Jc6QqXpot` | better, +45 pts, n 33 / 40, q 0.038 (228 calls, not budget-limited) | ok: "…usually down 15% a month later, better than your other buys (down 60%). This style has worked better for you." No interstitial | 2026-12-07 pass (API, QI +43%) |

`CcUZ…Xpot` is the only "better" pump wallet in the 30-wallet research sample (SINYAL-TESTI-2). Its new-pool verdict
is "worse", so on a token in a pool under a day old its panel warns too.