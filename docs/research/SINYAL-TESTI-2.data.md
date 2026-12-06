# SINYAL-TESTI-2 — generated tables

Generated 2026-12-05T22:18:04.298Z by `packages/engine/scripts/sinyal-test-2.ts` from `genis-result.json` (step 3 run at 2026-12-05T21:19:15.897Z).

Wallets: 30. De-duplicated buys: 4351 (with r30: 2425). Permutations: 2000, labels shuffled within wallet. BH across all 21 tests.

API: step 3 8665 network calls; step 4 holders_chart 250 calls (337 tokens requested, 337 with data, 333 skipped for budget; 1614 buys got a holder-growth value). Total 8915.

## All 21 signals (pooled, de-duplicated, vs own median)

| # | Signal | Set | Diff (pts) | n yes/no | p | q | Wallets: sig. same dir / opposite / sufficient |
|---|---|---|---|---|---|---|---|
| 1 | pump (günlük mum) >+%20 | old | −18 | 692/1330 | <0.001 | <0.001 | 12 / 0 / 28 |
| 2 | pump (günlük mum) >+%50 | old | −23 | 422/1600 | <0.001 | <0.001 | 12 / 0 / 24 |
| 3 | pump (günlük mum) >+%100 | old | −23 | 291/1731 | <0.001 | <0.001 | 12 / 0 / 20 |
| 4 | pump (saatlik, tam 24 sa) >+%20 | old | −20 | 725/1103 | <0.001 | <0.001 | 11 / 1 / 27 |
| 5 | pump (saatlik, tam 24 sa) >+%50 | old | −22 | 477/1351 | <0.001 | <0.001 | 12 / 1 / 24 |
| 6 | pump (saatlik, tam 24 sa) >+%100 | old | −24 | 338/1490 | <0.001 | <0.001 | 12 / 1 / 20 |
| 7 | yeni pool <1 sa | old | −13 | 208/2182 | <0.001 | <0.001 | 3 / 0 / 10 |
| 8 | yeni pool <6 sa | old | −18 | 387/2003 | <0.001 | <0.001 | 15 / 0 / 20 |
| 9 | yeni pool <24 sa | old | −20 | 572/1818 | <0.001 | <0.001 | 18 / 0 / 27 |
| 10 | endeks_3 korku (<45) | old | +8 | 918/1507 | <0.001 | <0.001 | 10 / 2 / 28 |
| 11 | token_greed: top quartile of (24h change, 24h/7d volume, holder growth) | new | −18 | 455/1383 | <0.001 | <0.001 | 8 / 1 / 27 |
| 12 | size_spike: buy > 3× own median buy (USD) | new | +10 | 597/1828 | <0.001 | <0.001 | 8 / 1 / 23 |
| 13 | endeks_3 açgözlülük (>55) | old | −4 | 734/1691 | 0.006 | 0.010 | 4 / 0 / 22 |
| 14 | seri alım 15 dk'da 3.+ | old | +8 | 66/2359 | 0.101 | 0.143 | 3 / 0 / 5 |
| 15 | gece 00–06 yerel | old | −3 | 644/1781 | 0.102 | 0.143 | 1 / 0 / 27 |
| 16 | fg_percentile: F&G in the top 20% of its last 90 days | new | +3 | 753/1639 | 0.117 | 0.153 | 4 / 2 / 26 |
| 17 | revenge 4 sa | old | −2 | 578/1847 | 0.182 | 0.225 | 3 / 0 / 25 |
| 18 | gece en sessiz 6 sa | old | −2 | 170/2255 | 0.443 | 0.517 | 0 / 1 / 11 |
| 19 | revenge 30 dk | old | +1 | 294/2131 | 0.535 | 0.592 | 2 / 2 / 21 |
| 20 | fg_change_7d: F&G up > 15 points in 7 days | new | −1 | 148/2271 | 0.822 | 0.863 | 0 / 1 / 10 |
| 21 | revenge 60 dk | old | 0 | 363/2062 | 1.000 | 1.000 | 0 / 0 / 23 |

## Raw medians (for the cold-start copy)

| Signal | Flagged median r30 (n) | Other buys median r30 (n) |
|---|---|---|
| pump_s_20 | −66% (725) | −37% (1103) |
| yeni_pool_24 | −92% (572) | −48% (1818) |
| token_greed | −68% (455) | −43% (1383) |

## Product signals per wallet (personalStats: own BH over 2 tests, q < 0.10, n ≥ 5, |diff| ≥ 10)

- pump_s_20: {"no_difference":16,"insufficient":3,"worse":10,"better":1}
- yeni_pool_24: {"worse":18,"no_difference":9,"insufficient":3}

| Wallet | Dedup buys (r30) | pump_s_20 | yeni_pool_24 |
|---|---|---|---|
| `HKqe…sZPS` | 71 (63) | no_difference −17 (27/33, q 0.259) | worse −44 (9/53, q 0.059) |
| `FBEm…bvz9` | 114 (23) | no_difference +10 (5/12, q 0.581) | no_difference −54 (6/17, q 0.206) |
| `Au1G…LK4i` | 68 (49) | no_difference −14 (7/38, q 0.236) | worse −52 (5/44, q 0.070) |
| `7r7e…b3ne` | 55 (3) | insufficient −92 (1/1, q —) | insufficient −32 (1/2, q —) |
| `HmxM…KiGV` | 193 (117) | worse −39 (30/31, q 0.043) | worse −20 (53/64, q 0.002) |
| `HXpJ…pBpC` | 128 (96) | worse −63 (35/47, q <0.001) | worse −43 (17/79, q 0.020) |
| `9Mxi…WQp8` | 89 (37) | no_difference −29 (9/16, q 0.361) | no_difference −13 (12/25, q 0.620) |
| `EfVh…SreE` | 123 (103) | no_difference −32 (29/58, q 0.165) | no_difference −12 (20/83, q 0.345) |
| `7Pyp…uz8R` | 304 (169) | worse −37 (55/51, q 0.005) | worse −33 (65/97, q 0.002) |
| `5XhX…C3BT` | 238 (123) | no_difference −2 (62/41, q 0.728) | worse −39 (19/102, q 0.009) |
| `CvvX…oKev` | 335 (116) | worse −26 (26/43, q 0.013) | no_difference −13 (46/69, q 0.140) |
| `339r…UKz7` | 131 (89) | no_difference +7 (43/28, q 0.703) | no_difference −7 (12/75, q 0.703) |
| `ED37…R8rP` | 63 (52) | no_difference −7 (10/36, q 0.635) | no_difference +11 (5/45, q 0.635) |
| `GkdY…Atac` | 57 (33) | no_difference −29 (20/13, q 0.129) | insufficient +42 (2/28, q —) |
| `7fCX…yciA` | 119 (93) | no_difference −40 (22/65, q 0.249) | no_difference −36 (7/73, q 0.249) |
| `AyYK…3XdT` | 125 (82) | no_difference +2 (6/33, q 0.876) | worse −60 (9/73, q <0.001) |
| `6pqQ…WrCp` | 153 (138) | worse −34 (54/71, q 0.006) | worse −38 (14/124, q 0.060) |
| `DM8Z…Fz58` | 186 (147) | no_difference −15 (66/63, q 0.122) | worse −36 (25/122, q 0.040) |
| `FmNP…QzE9` | 57 (24) | no_difference −11 (8/10, q 0.672) | no_difference −30 (7/17, q 0.301) |
| `FFU8…nofZ` | 56 (29) | insufficient −12 (9/4, q —) | worse −46 (16/13, q 0.010) |
| `DebE…9J91` | 136 (40) | worse −49 (8/14, q 0.007) | worse −73 (10/30, q <0.001) |
| `8dw7…5uow` | 161 (108) | worse −53 (25/42, q 0.004) | worse −33 (51/56, q 0.004) |
| `35Ux…f6HV` | 116 (47) | insufficient −18 (3/36, q —) | insufficient −46 (2/44, q —) |
| `CcUZ…Xpot` | 182 (106) | better +32 (34/43, q 0.066) | worse −39 (26/80, q 0.059) |
| `Cyod…zGqs` | 239 (103) | no_difference −3 (21/59, q 0.884) | worse −46 (22/81, q 0.035) |
| `2Fsk…B6rQ` | 244 (185) | worse −30 (60/104, q <0.001) | worse −44 (23/160, q 0.001) |
| `DnuW…suXM` | 228 (77) | no_difference −2 (15/30, q 0.907) | worse −28 (30/47, q 0.040) |
| `3MaA…9LSd` | 85 (82) | worse −66 (18/43, q <0.001) | worse −57 (22/60, q 0.006) |
| `D8QU…XkGM` | 97 (57) | worse −77 (11/18, q 0.011) | worse −28 (31/26, q 0.015) |
| `BsCk…BqXS` | 198 (34) | no_difference −42 (6/20, q 0.262) | no_difference −44 (5/29, q 0.262) |

## token_greed vs pump_s_20

- Buys where both are known: 2008. token_greed flags 501, pump flags 780, both 435.
- Same rows: token_greed −18 (n 453/1372, p <0.001) vs pump −20 (n 722/1103, p <0.001).
- token_greed among non-pump buys: +19 (n 55/1048, p 0.018).
- pump among buys token_greed did not flag: −13 (n 324/1048, p <0.001).
