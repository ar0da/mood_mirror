# Mood Mirror — Product Spec (single source of truth)

> Last updated: 2026-12-05. This file replaces scattered notes. When a decision changes, update this file first.
> Hackathon: CoinGecko × Superteam "Long Tail" (Solana). Track: **Consumer Apps**. Submission deadline: **2026-12-15 evening (TR)**; hard deadline ≈ 2026-12-15 23:59 UTC — verify on the Superteam page.

## One line
A read-only Chrome extension that shows a Solana trader **their own history** right before they swap on jup.ag: "This token is up 42% today. When you bought after a pump like this, you were usually down 56% a month later. Your other buys: up 45%." — Based on 14 of your trades.

## Why (problem)
- Retail memecoin traders mostly lose; losses come from behavior (chasing pumps), and people don't see their own pattern at the moment of decision.
- Sponsor's own research: CoinGecko Research (2026-05-07) — most Pump.fun traders closed most months at a loss (Apr 2024 – end 2025).
- Competitors either profile wallets after the fact (SLIP, WRAP, SKIMMED — none won prizes) or apply generic rules at swap time (Mushin: blocks trades, revenge-trading only). **Nobody shows the user's own, personalized outcome data at the swap moment on a Solana DEX.**

## Core decisions (tested, do not reopen without new data)
1. **One product, one submission, Consumer Apps.** Extension first; profile website only if time remains.
2. **"Mood" = the user's own behavior, not the market's.** Fear & Greed index is a context line only (it did not separate outcomes; no "extreme greed" days in the last 12 months).
3. **Two personal signals of equal weight (updated 2026-12-05 after SINYAL-TESTI-2):**
   - **Pump chasing:** hourly OHLCV, token up **>+20% in the 24h before the buy**.
   - **New pool:** the pool is younger than 24h.

   The panel shows a signal only when it applies to the selected token **and** the user's own data passes the display rule (D6: q < 0.10, n ≥ 5 in both groups, |diff| ≥ 10 points). If both apply, it shows both, in the user's own direction ("worse", or "this style has worked for you").
   - Evidence (night run 2026-12-06, 30 wallets): pump −20 points, new pool −20 points vs own median, pooled (q <0.001).
   - New pool was significant in the same direction in 18 of 27 wallets with enough data, none opposite; pump in 11 of 27, one opposite. (5-wallet run: −28 / −36.)
   - Direction can differ per user: 1y3V pump −101 / new pool +355.
4. **Every personal warning triggers the interstitial,** whichever signal it comes from. Aggregate (cold-start) lines never do.
5. **Dropped signals (not shown in the panel):** revenge trading, night trading, buy streaks, F&G zones, and from SINYAL-TESTI-2 `token_greed`, `size_spike`, `fg_percentile` and `fg_change_7d`. `token_greed` adds nothing beyond pump. `size_spike` went the other way. The F&G variants showed no separation. F&G stays a context line only.
6. **Personalization is the feature:** if the user's post-pump buys historically did fine, the panel does **not** warn (or says "this style has worked for you").
7. **Statistics rules:** one buy per token per day (de-duplicated), compare to the user's own median, sample size always shown in plain words (basis line, e.g. "Based on 14 of your trades"), hide stats with n<5, Benjamini-Hochberg across tests.
8. **Cold start:** if the user has n<5 for a signal that applies to the token, show the aggregate for that signal, clearly marked as other traders' data ("Not enough of your own trades yet. Across the N traders we analyzed…"). It shows both groups' medians, wallet-weighted: median per wallet first, then the median across wallets, so that no single wallet dominates.
9. **Never blocks, never signs, never touches the transaction.** Read-only, open source, minimum permissions — host permissions: only `https://jup.ag/*` (the `storage` API permission for local skip history does not widen this).
10. **CoinGecko API key lives only on the backend.** Never in the extension or frontend (leaked key = disqualification).

## Product parts
### A. Chrome extension (MVP, priority)
- **Reads token:** swap page URL `https://jup.ag/?sell=<mint>&buy=<mint>` → `buy`; token page `https://jup.ag/tokens/<mint>` → path. jup.ag is a SPA: listen to URL changes (history API / navigation API, fallback polling). Fallback selector: `aria-label="Select token"` + `data-asset-variant="selector"` (sell first, buy second). Do not use dynamic ids (`base-ui-_r_xx_`) or Tailwind classes.
- **Reads wallet:** tiny MAIN-world script → Wallet Standard (`wallet-standard:app-ready` register callback; first wallet with accounts), fallback `window.phantom.solana.publicKey`; fallback: paste address in popup. Ask the user to confirm: "Detected 4Xk…9a — analyze?". Only the public address is read.
- **Panel (passive):** appears when a buy token is selected. It shows:
  - **Consumer language (owner decision 2026-12-05):** the main text has no "n=", "median", "30d" or "q". "Median" reads "usually", "30d" reads "a month later". Each personal or aggregate line also carries a **basis** (sample size in plain words) and **details** (medians, both n, the comparison group, q, the period) for a "How is this calculated?" section. The decision rules (D6, D8) are unchanged.
  - **Token line:** "This token is up {x}% today." or "This pool opened {h}h ago." A fact that a personal line already states is not repeated.
  - **Personal lines:** pump and/or new pool, as in decision 3. Pump: "This token is up {x}% today. When you bought after a pump like this, you were usually down {a}% a month later. Your other buys: up {b}%." New pool (warn): "This pool opened {h}h ago. Your buys in pools this new were usually down {a}% a month later. Your other buys: {b}." New pool (ok): "… Your early buys in new pools usually did well: up {a}% a month later. This style has worked for you." Up/down follows the sign.
  - **Cold-start line:** "Not enough of your own trades yet. Across the {w} traders we analyzed, buys after a pump were usually down {a}% a month later." Basis: "Based on {n} trades from {w} traders".
  - **Context line:** "Market mood: {label}" (Fear & Greed; the index value is in details).
  - **"Data by CoinGecko API"** and "Not financial advice".

  While the profile is being built, the panel shows the token line and "Building your profile (~30s)". The profile build starts as soon as a wallet is detected and confirmed.
- **"Are you sure?" interstitial (layer on top):** capture the main swap button click, show panel first; "Buy anyway" lets the click through, "Skip" cancels. Swap button attributes still unknown (test wallet had no balance) — must be discovered with a funded wallet. Product must work without this layer. Ships in v0.1 switched off by a build setting and is turned on in v0.2 (D9).
- **Popup:** detected/pasted address (both kept; switch between them; a pasted address is never overwritten by detection; Clear forgets both), mini profile (trader type + strongest stat), skip history.
- **Skip tracking:** store skip / buy-anyway decisions locally; later compute "skipping saved you $X" from CoinGecko prices.

### B. Backend API
- Wraps the existing profile engine (`engine/*`).
- `GET /profile/:wallet` → computed profile (cached server-side; first build ~30–65 s, 61–139 CoinGecko calls).
- `GET /context/:mint` → live 24h change (hourly OHLCV), pool age, F&G today.
- `GET /panel?wallet=&mint=` → the exact panel payload (decides what to show / hide by the statistics rules).
- Cache: profiles, OHLCV per token (shared across users), F&G series. Must work on the chosen host (Vercel serverless has no persistent disk → use a hosted store, or a small Node server with SQLite).

### C. Profile website + share card (only if time)
- Paste address / connect wallet → profile, shareable OG image card, "Share on X".
- Possible later: "mirror-checked swap" page with Jupiter Plugin (wallet connected → skip records can be signed).

## Data (CoinGecko Analyst API, verified)
| Need | Endpoint | Notes |
|---|---|---|
| Wallet trades | `/onchain/networks/solana/wallets/{a}/trades` | max 30-day window, 300/page, `next_cursor`; 408 → shrink to 7 days. History ≥ Feb 2024 |
| Wallet PnL | `/onchain/wallets/{a}/pnl?networks=solana` | buy/sell counts double-count swaps |
| Token OHLCV | `/onchain/networks/solana/tokens/{mint}/ohlcv/{hour,day}` | 98% coverage incl. pump.fun; ≤1000 candles/call |
| Pools (age) | `/onchain/networks/solana/pools/multi/{addresses}` | batch |
| Fear & Greed | `/global/fear_and_greed_chart?days=max` | daily, from 2024-08-14; today's value published next day ~03:00 UTC |
| Base tokens | `engine/bases.json` | 19 verified; **add WBTC and cbBTC** |
Rate: 500 RPM, 500k credits/month. Free Analyst access ends 2026-12-31.

## Solana usage (for README)
- All behavioral data is Solana onchain DEX activity (via CoinGecko onchain).
- Extension lives in the Solana DEX swap flow (Jupiter).
- Wallet detection via Wallet Standard.
- Stretch: signed skip records (batch-signed on the website, optional periodic hash onchain); "Skip → place limit order lower" by opening jup.ag's own limit-order page prefilled with the token and a lower price (no signing or transaction flow in the extension; verify the URL format first, fall back to opening the page with the right token); SAS attestation of behavior profile.

## Submission requirements
- Public GitHub repo, no secrets, `.env.example`.
- README: setup, "How CoinGecko API is used", "How Solana is used", 2–4 screenshots/GIFs, trust/permissions section (read-only, why the MAIN-world script exists).
- Live demo link (Chrome Web Store unlisted and/or unpacked build + install steps).
- ≤3 min demo video (public link). Climax: real jup.ag page, real pumped token, panel appears.
- "Data by CoinGecko API" attribution wherever data is shown.

## Demo idea
Two wallets, same pumped token, two different panels (one warns, one says "this has worked for you") → shows personalization.

## Open risks
- Small validation sample (3 wallets with meaningful comparisons) → test more real human wallets; find 2 demo wallets.
- Swap button selector unknown until tested with a funded wallet.
- Chrome Web Store review may take days–weeks, and every update is reviewed again → submit v0.1 unlisted by Dec 8, keep v0.2 small (D9); provide a zip on a GitHub Release and unpacked install steps.
- Survivorship bias: tokens that died on the bonding curve have no OHLCV → real effect likely worse than measured.
- Must not read as financial advice: descriptive language, disclaimer.

## Timeline
| Date | Milestone |
|---|---|
| Dec 5 | Repo, docs, plan; migrate engine; backend API (`/profile`, `/context`, `/panel`) running locally; extension MVP (URL listener, wallet detection, passive panel) |
| Dec 6 | Deploy API on Railway; test "Waking up…" on a really sleeping service; production build (API URL as a build setting) |
| Dec 7 | Popup mini-profile; swap-button selector (funded test wallet), swap guard and skip recording, all behind the interstitial setting (off); privacy policy and store listing |
| Dec 8 at the latest | **Submit v0.1 unlisted to the Chrome Web Store** (wallet, profile, passive panel) |
| Dec 9 | "Saved you $X" endpoint (server only); end-to-end on real jup.ag with the production API |
| Dec 10 | E2E testing, demo wallets, aggregate "Mood Mirror report" |
| Dec 11 at the latest | **Submit v0.2:** interstitial setting on + skip tracking, small fixes only |
| Dec 12 | README, screenshots, demo video (submission-ready) |
| Dec 13 | Stretch A: "place a limit order lower" — opens jup.ag's own limit-order UI prefilled; the user signs on jup.ag |
| Dec 14 | Stretch B: signed skip records (on the profile website, with the share card); re-record video if a stretch landed |
| Dec 15 | Final checks, submit |

Stretch work starts only when everything through Dec 12 is done (order changed 2026-12-05: E2E, README and video before the stretch goals). Store strategy (2026-12-05, D9): deploy before the store build; two small submissions; permissions final from v0.1; the store build talks to the production API only.
