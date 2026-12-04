# SINYAL-TESTI-2 — generated tables

Generated 2026-12-04T23:44:45.777Z by `packages/engine/scripts/sinyal-test-2.ts` from `genis-result.json` (step 3 run at 2026-12-04T23:40:17.499Z).

Wallets: 5. De-duplicated buys: 685 (with r30: 393). Permutations: 2000, labels shuffled within wallet. BH across all 21 tests.

API: step 3 529 network calls; step 4 holders_chart 100 calls (100 tokens requested, 100 with data, 0 skipped for budget; 231 buys got a holder-growth value). Total 629.

## All 21 signals (pooled, de-duplicated, vs own median)

| # | Signal | Set | Diff (pts) | n yes/no | p | q | Wallets: sig. same dir / opposite / sufficient |
|---|---|---|---|---|---|---|---|
| 1 | pump (günlük mum) >+%20 | old | −26 | 120/203 | <0.001 | 0.001 | 2 / 0 / 5 |
| 2 | pump (günlük mum) >+%50 | old | −34 | 80/243 | <0.001 | 0.001 | 2 / 0 / 3 |
| 3 | pump (günlük mum) >+%100 | old | −39 | 54/269 | <0.001 | 0.001 | 3 / 0 / 3 |
| 4 | pump (saatlik, tam 24 sa) >+%20 | old | −28 | 72/126 | <0.001 | 0.001 | 1 / 0 / 4 |
| 5 | pump (saatlik, tam 24 sa) >+%50 | old | −38 | 50/148 | <0.001 | 0.001 | 2 / 0 / 2 |
| 6 | pump (saatlik, tam 24 sa) >+%100 | old | −39 | 37/161 | <0.001 | 0.001 | 2 / 0 / 2 |
| 7 | yeni pool <6 sa | old | −33 | 67/318 | <0.001 | 0.001 | 2 / 0 / 2 |
| 8 | yeni pool <24 sa | old | −36 | 100/285 | <0.001 | 0.001 | 4 / 0 / 5 |
| 9 | token_greed: top quartile of (24h change, 24h/7d volume, holder growth) | new | −27 | 52/147 | <0.001 | 0.002 | 1 / 0 / 3 |
| 10 | size_spike: buy > 3× own median buy (USD) | new | +19 | 114/279 | <0.001 | 0.002 | 2 / 0 / 4 |
| 11 | yeni pool <1 sa | old | −30 | 40/345 | 0.003 | 0.006 | 1 / 0 / 1 |
| 12 | endeks_3 açgözlülük (>55) | old | −6 | 191/202 | 0.070 | 0.123 | 1 / 0 / 4 |
| 13 | endeks_3 korku (<45) | old | +9 | 89/304 | 0.107 | 0.173 | 2 / 1 / 5 |
| 14 | gece 00–06 yerel | old | −7 | 132/261 | 0.161 | 0.241 | 0 / 0 / 5 |
| 15 | revenge 60 dk | old | +9 | 57/336 | 0.204 | 0.285 | 0 / 0 / 4 |
| 16 | revenge 30 dk | old | +10 | 45/348 | 0.219 | 0.287 | 0 / 0 / 4 |
| 17 | seri alım 15 dk'da 3.+ | old | +8 | 21/372 | 0.502 | 0.620 | 1 / 0 / 1 |
| 18 | gece en sessiz 6 sa | old | +4 | 44/349 | 0.544 | 0.634 | 1 / 0 / 2 |
| 19 | fg_percentile: F&G in the top 20% of its last 90 days | new | +2 | 156/225 | 0.586 | 0.648 | 0 / 0 / 4 |
| 20 | revenge 4 sa | old | 0 | 89/304 | 1.000 | 1.000 | 0 / 0 / 4 |
| 21 | fg_change_7d: F&G up > 15 points in 7 days | new | 0 | 27/365 | 1.000 | 1.000 | 0 / 0 / 1 |

## Raw medians (for the cold-start copy)

| Signal | Flagged median r30 (n) | Other buys median r30 (n) |
|---|---|---|
| pump_s_20 | −73% (72) | −36% (126) |
| yeni_pool_24 | −88% (100) | −44% (285) |
| token_greed | −69% (52) | −39% (147) |

## Product signals per wallet (personalStats: own BH over 2 tests, q < 0.10, n ≥ 5, |diff| ≥ 10)

- pump_s_20: {"no_difference":3,"worse":1,"insufficient":1}
- yeni_pool_24: {"worse":4,"no_difference":1}

| Wallet | Dedup buys (r30) | pump_s_20 | yeni_pool_24 |
|---|---|---|---|
| `HKqe…sZPS` | 71 (61) | no_difference −17 (27/31, q 0.254) | worse −44 (9/51, q 0.053) |
| `FBEm…bvz9` | 114 (22) | no_difference +10 (5/11, q 0.695) | no_difference −55 (6/16, q 0.257) |
| `Au1G…LK4i` | 68 (49) | no_difference −14 (7/38, q 0.236) | worse −52 (5/44, q 0.070) |
| `HXpJ…pBpC` | 128 (93) | worse −62 (33/46, q <0.001) | worse −43 (16/77, q 0.020) |
| `7Pyp…uz8R` | 304 (168) | insufficient — (0/0, q —) | worse −34 (64/97, q <0.001) |

## token_greed vs pump_s_20

- Buys where both are known: 228. token_greed flags 58, pump flags 81, both 47.
- Same rows: token_greed −28 (n 52/146, p <0.001) vs pump −28 (n 72/126, p <0.001).
- token_greed among non-pump buys: +20 (n 10/116, p 0.149).
- pump among buys token_greed did not flag: −16 (n 30/116, p 0.034).
