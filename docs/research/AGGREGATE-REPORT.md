# Aggregate report: pump and new-pool effect across 67 wallets (M5, 2026-12-07)

Combined sample from two night runs of `packages/engine/scripts/genis-kesif.ts`, with the same rules and pipeline and no wallet in common. Pooled tests use the `sinyal-test-2.ts` method: each buy's 30-day return minus the wallet's own median, labels shuffled within each wallet, 2,000 permutations, de-duplicated buys only. The two product tests are BH-adjusted together. With 2,000 permutations the smallest possible p is 0.0005, so "q < 0.001" below is that floor. Per-wallet verdicts use the D6 rule (q < 0.10, n ≥ 5 per group, |difference| ≥ 10 points). No new API calls: the numbers come from the result files.

## Pre-registered rule and outcome

The rule was written in the implementation plan (M5) before the second run: if the pooled pump effect on the combined sample is in the same direction (worse) with q < 0.05, `AGGREGATE_PUMP` and `AGGREGATE_NEW_POOL` are regenerated from the combined sample; otherwise the current values stay.

**Outcome: met.** The pooled pump effect on 67 wallets is −14 points, q < 0.001. `src/aggregate-data.ts` was regenerated from both files (`npx tsx scripts/aggregate.ts genis-result.json genis-token-result.json`).

| | Before (30 wallets, `top_traders`) | After (67 wallets, both sources) |
|---|---|---|
| Pump, flagged vs other buys (wallet-weighted median r30) | −62% vs −35% (27 wallets) | **−65% vs −35% (55 wallets)** |
| New pool, flagged vs other buys | −93% vs −50% (27 wallets) | **−93% vs −50% (52 wallets)** |

The panel's cold-start sentence becomes "Across the 55 traders we analyzed, buys after a pump were usually down 65% a month later."

## The two runs

| Run | Candidate source | Candidates | Pre-filtered | Fully analyzed | Passed | Calls | Calls per passed wallet |
|---|---|---|---|---|---|---|---|
| 2026-12-06 (night 1) | `top_traders` of 17 memecoins (50 per token) | 452 | 317 | 135 | 30 | 8,665 | 289 |
| 2026-12-07 (night 2) | recent trades of 15 memecoins (14 of them also night-1 seeds) (`token_trades`, ≈1,190 snapshot wallets) | 773 | 629 | 144 | 37 | 12,468 | 337 |

- Night 2 excluded every wallet and pre-filtered address of the three earlier runs (night 1 and both source tests). It ended at 02:15 TR because the candidates ran out: 12,468 of the 15,000 budget calls were used, with 583 cache hits.
- Night 2 drop reasons. Pre-filter: probe 364, pnl 221, bot 44. Full analysis: too young 83, bot 12, de-duplicated buys out of range 11, too costly 1.
- Median de-duplicated buys per passed wallet: 128 (night 1) and 142 (night 2).

## Results per source and combined

| | `top_traders` (30) | `token_trades` (37) | **Combined (67)** |
|---|---|---|---|
| **Pump >20% in 24h:** pooled difference vs own median | −20 pts (725 / 1,103 buys) | −12 pts (745 / 2,366) | **−14 pts (1,470 / 3,469)** |
| q | < 0.001 | < 0.001 | **< 0.001** |
| Verdicts: worse / better / no difference / insufficient | 10 / 1 / 16 / 3 | 20 / 0 / 8 / 9 | **30 / 1 / 24 / 12** |
| Wallet-weighted median r30, flagged vs other | −62% vs −35% (27) | −70% vs −36% (28) | **−65% vs −35% (55)** |
| **New pool <24h:** pooled difference vs own median | −20 pts (572 / 1,818) | −8 pts (594 / 3,247) | **−12 pts (1,166 / 5,065)** |
| q | < 0.001 | < 0.001 | **< 0.001** |
| Verdicts: worse / better / no difference / insufficient | 18 / 0 / 9 / 3 | 17 / 0 / 8 / 12 | **35 / 0 / 17 / 15** |
| Wallet-weighted median r30, flagged vs other | −93% vs −50% (27) | −95% vs −51% (25) | **−93% vs −50% (52)** |

The buy counts are flagged / other. Wallet counts in brackets are wallets with at least 5 buys in both groups.

## What this says

- **Both signals hold in both sources.** Among the wallets with enough data, the pump effect points the same way in 30 of 55, and the opposite way in 1. For new pool it is 35 of 52, with 0 opposite.
- **Ordinary buyers show the same pattern, somewhat smaller.** Recent buyers of the same kind of memecoins have a smaller pooled difference: −12 vs −20 points for pump, −8 vs −20 for new pool. Their wallet-weighted medians are almost the same as the top traders'. More of their wallets get the "worse" verdict (20 of 37 for pump, against 10 of 30). The night-1 doubt that top traders distort the direction does not hold.
- **The aggregate barely moves** (−62% → −65%), but it now rests on 55 wallets instead of 27, from two different sources.

## Biases and limits

- **Survivorship.** The candidates are wallets that traded memecoins that are still live and liquid today: 18 seed tokens in all, chosen from CoinGecko's `solana-meme-coins` category with a launch after 2025-01-01 and over $500k 24h volume. Tokens that died, and the wallets that only traded them, are under-represented. This probably makes all returns look better than they were, in both groups.
- **Source.** `top_traders` are the most successful or most active wallets of each token. `token_trades` is a snapshot of whoever traded in the last hours, which favors wallets that are active now. Neither source is a random sample of Jupiter users. Both are memecoin traders, which is the product's target user.
- **Filters.** Bots, very active wallets, wallets younger than 6 months and wallets with too few or too many de-duplicated buys are excluded. The aggregate describes careful human memecoin traders, not every wallet.
- **Mostly the same seed tokens.** 14 of night 2's 15 seed tokens were also seeds in night 1. The gap between sources therefore comes mostly from the traders, not from the seed list. The seed token only picks the wallet: each wallet's whole buy history counts, across every token it bought.
- **The return window is fixed at 30 days** (`r30`), from CoinGecko hourly and daily OHLCV. Buys newer than 30 days, and tokens without OHLCV (404), have no `r30` and are left out.
- **Signals 3 to 21 were not re-tested** on the combined sample. This report covers only the two product signals the pre-registered rule names. The other signals stay as reported in [`SINYAL-TESTI-2.md`](SINYAL-TESTI-2.md).

## Reproduce

From `packages/engine`, with the two result files (git-ignored, kept locally):

```
npx tsx scripts/kaynak-karsilastir.ts genis-result.json genis-token-result.json
npx tsx scripts/aggregate.ts genis-result.json genis-token-result.json
```

The pooled q values come from the same `compare()` and `bhAdjust()` functions in `src/stats.ts` that `sinyal-test-2.ts` uses, run over both files' passed wallets.
