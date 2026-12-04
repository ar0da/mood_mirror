# SINYAL-TESTI-2: expanded sample and four pre-registered signals

Date: 2026-12-05 (data as of 2026-12-04 ≈23:45 UTC). Scripts: `packages/engine/scripts/genis-kesif.ts` (sample) and
`packages/engine/scripts/sinyal-test-2.ts` (tests). Generated tables: [`SINYAL-TESTI-2.data.md`](SINYAL-TESTI-2.data.md).

## TL;DR

- **The sample target was not reached.** 5 human wallets were analyzed. The target was 15–20, with a budget of 2000 calls. Most candidates from `top_traders` lists are bots or too active. A wallet that passes costs about 70–280 calls.
- **New pool <24h is the most consistent signal across wallets.** Pooled, it is −36 points vs own median (q 0.001). It is significant in the same direction in 4 of 5 wallets, and in none in the opposite direction.
- **Pump >20% holds pooled** (daily −26, hourly −28; q 0.001). It is significant in only 1–2 of the 4–5 wallets with enough data. No wallet shows it in the opposite direction.
- **token_greed does not beat the pump signal.** On the same buys, both give −28. Among buys that were not pumps, token_greed adds nothing (+20, n 10, p 0.15). Pump keeps an effect among buys that token_greed did not flag (−16, p 0.034).
- **size_spike is significant, but in the opposite direction to "greed".** Buys larger than 3× the user's median did +19 points better (q 0.002).
- **The F&G signals show nothing.** fg_percentile is +2 (q 0.65) and fg_change_7d is 0 (q 1.0).

## Sample (step 3)

**Tokens.** Taken from the CoinGecko category `solana-meme-coins` (`/coins/markets`, top 100 by market cap). Each token needed 24h volume ≥ $500k and a launch on or after 2025-01-01. The launch date is the first point of `/coins/{id}/market_chart?days=max`. The 10 tokens: TRUMP, USELESS, MELANIA, TROLL, NEET, ZCAT, BIRB, SI, VINE and ANSEM.

The first attempt used the on-chain pool list sorted by 24h volume, and it was dropped. It was full of spam pools only a few hours old (one was a look-alike "USDT"). Its `pool_created_at` is also unreliable: old SOL/USDC pools show 2026-05-01.

**Candidates.** 5 wallets from the earlier sample, plus `top_traders` (50 per token) with 3–500 trades on that token. That gave 233 candidates, taken round-robin across tokens.

**Rules**, in order:
1. pnl pre-filter (1 call): 20–600 tokens, at least 60 buys, at most 3000 trades.
2. Bot pre-check on the latest 300 trades (1 call).
3. Full trade history:
   - stop at 3000 trades;
   - apply the bot rule;
   - first trade at least 6 months ago (before 2026-06-05);
   - 50–500 de-duplicated buys (token+day);
   - at most 250 bought tokens.

**Result:** 76 of the 233 candidates were screened before the budget ran out.

| Outcome | Wallets |
|---|---|
| pnl pre-filter: too few or too many tokens | 32 |
| pnl pre-filter: > 3000 trades | 19 |
| bot rule | 11 |
| 50–500 de-duplicated buys not met | 8 (incl. Ait7 41, 1y3V 47, DcgV 11) |
| first trade < 6 months ago | 1 |
| **analyzed** | **5** (HKqe, FBEm, Au1G, HXpJ, 7Pyp) |

Ait7 and 1y3V, from the earlier sample, fail the 50–500 rule (41 and 47 de-duplicated buys), so they are not part of this sample. They are still used as demo wallets.

**Budget.** About 1930 unique requests were made for steps 3 and 4, counted from cache files written since the start of step 3:
- **Discarded token selection:** about 250 requests, made before the first token list was dropped.
- **Run stopped for being too costly:** about 880 requests, made before the cheap pre-filters existed. The responses stayed in the cache and were reused.
- **Final run:** 529 requests.
- **holders_chart:** 100 requests.
- **Demo panels:** 27 requests.

## Method (step 4)

- One buy per token per UTC day (the earliest); outcome r30.
- Each buy's value is r30 minus the wallet's own median r30. The permutation test (2000 permutations) shuffles labels within each wallet.
- Benjamini–Hochberg adjustment across all 21 tests: the earlier 17 plus the 4 new ones.
- **The 4 signals were fixed before the run. No other variants were tried.**
  - `token_greed`: per wallet, the top quartile of a composite score. The score is the mean percentile rank of three values: the price change in the 24 h before the buy (hourly OHLCV), the 24 h volume divided by the 7-day daily average (hourly OHLCV), and holder growth between the last two `holders_chart` points before the buy day (weekly with `days=max`). A buy needs at least 2 of the 3 values. `holders_chart` was requested for the 100 tokens where both price values were known; 231 buys got a holder value.
  - `fg_percentile`: the F&G value on the buy day falls in the top 20% of the last 90 days (at least 60 days of data).
  - `fg_change_7d`: F&G rose by more than 15 points over the previous 7 days.
  - `size_spike`: the buy's USD size is more than 3× the wallet's median buy.
- **The only extra API calls were `holders_chart`** (100). Everything else was already fetched in step 3.

## Results

| Signal | Diff vs own median (pts) | n yes/no | q | Significant wallets: same dir / opposite / with enough data |
|---|---|---|---|---|
| **new pool <24h** (product) | **−36** | 100/285 | **0.001** | **4 / 0 / 5** |
| pump >20%, hourly (product) | −28 | 72/126 | 0.001 | 1 / 0 / 4 |
| pump >20%, daily candle | −26 | 120/203 | 0.001 | 2 / 0 / 5 |
| **token_greed** (new) | −27 | 52/147 | 0.002 | 1 / 0 / 3 |
| **size_spike** (new) | **+19** | 114/279 | 0.002 | 2 / 0 / 4 |
| **fg_percentile** (new) | +2 | 156/225 | 0.648 | 0 / 0 / 4 |
| **fg_change_7d** (new) | 0 | 27/365 | 1.000 | 0 / 0 / 1 |

All 21 rows are in the data file. The rest repeat SINYAL-TESTI: stronger pumps and newer pools give larger negative differences, and the night, revenge, streak and index signals are not significant.

**Raw medians (pooled):**
- After a >20% pump (hourly): −73% (n 72). Other buys: −36% (n 126).
- In pools younger than 24h: −88% (n 100). Other buys: −44% (n 285).

**Product verdicts per wallet** (the panel rule: own BH over the 2 tests, q < 0.10, n ≥ 5 in both groups, |diff| ≥ 10):
- **Pump:** 1 worse (HXpJ: −62, 33/46), 3 no difference, 1 insufficient. For 7Pyp, the hourly prices were cut by the per-wallet call cap.
- **New pool:** 4 worse (HKqe −44, Au1G −52, HXpJ −43, 7Pyp −34), 1 no difference (FBEm).

### token_greed vs pump

There are 228 buys where both are known. token_greed flags 58 of them, pump flags 81, and 47 are flagged by both. The two overlap heavily.

| Comparison | Diff | n | p |
|---|---|---|---|
| token_greed, same rows | −28 | 52/146 | <0.001 |
| pump >20% (hourly), same rows | −28 | 72/126 | <0.001 |
| token_greed among buys that were **not** pumps | +20 | 10/116 | 0.149 |
| pump among buys token_greed did **not** flag | −16 | 30/116 | 0.034 |

**Answer: no.** token_greed does not separate better than the pump signal alone. Its effect comes from the pump component, and pump keeps an effect after token_greed is removed.

## Caveats

- **Only 5 wallets.** Per-wallet consistency is weak evidence at this size.
- **7Pyp dominates the pool.** It holds 304 of 685 de-duplicated buys and 168 of 393 with r30. Its pump flags are missing because hourly prices were skipped at the per-wallet call cap.
- **The sample is biased toward top traders** of large 2025+ memecoins. Most `top_traders` entries are bots or very active wallets. Finding 15–20 humans would take an estimated 3000–5000 more calls at the yield seen here (about 1 human per 15 candidates screened).
- **size_spike moves in the "better" direction.** This is one pre-registered test and is not explained here. It should not drive the product without replication.

## What this means for the panel (for the owner to decide)

- **The new-pool signal is at least as strong as pump and more consistent across wallets.** The panel could lead with whichever of the two applies to the token, instead of always leading with pump.
- **token_greed should not replace pump.** It adds complexity, `holders_chart` calls, and no separation.
- **The F&G signals should stay context only.** That matches the current panel.
- **The cold-start copy can now show both groups' medians** from this sample, for example "after a >20% pump: −73% vs −36%". It needs a note that the source is 5 traders.
