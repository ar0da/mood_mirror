# Mood Mirror — Product Spec (single source of truth)

> Last updated: 2026-12-05. This file replaces scattered notes. When a decision changes, update this file first.
> Hackathon: CoinGecko × Superteam "Long Tail" (Solana). Track: **Consumer Apps**. Submission deadline: **2026-12-15 evening (TR)**; hard deadline ≈ 2026-12-15 23:59 UTC — verify on the Superteam page.

## One line
A read-only Chrome extension that shows a Solana trader **their own history** right before they swap on jup.ag: "Your buys into tokens that pumped >20% in the last 24h did 32 points worse than your other buys (n=15). Sure?"

## Why (problem)
- Retail memecoin traders mostly lose; losses come from behavior (chasing pumps), and people don't see their own pattern at the moment of decision.
- Sponsor's own research: CoinGecko Research (2026-05-07) — most Pump.fun traders closed most months at a loss (Apr 2024 – end 2025).
- Competitors either profile wallets after the fact (SLIP, WRAP, SKIMMED — none won prizes) or apply generic rules at swap time (Mushin: blocks trades, revenge-trading only). **Nobody shows the user's own, personalized outcome data at the swap moment on a Solana DEX.**

## Core decisions (tested, do not reopen without new data)
1. **One product, one submission, Consumer Apps.** Extension first; profile website only if time remains.
2. **"Mood" = the user's own behavior, not the market's.** Fear & Greed index is a context line only (it did not separate outcomes; no "extreme greed" days in the last 12 months).
3. **Primary signal: pump chasing.** Hourly OHLCV, token up **>+20% in the 24h before the buy**. Measured vs the user's own baseline: −32 points median 30d return, q=0.025 (signal test, 5 wallets).
4. **Secondary signal: new pool (<24h)** — personal only; direction differs per user (−44 vs +355 points). Show only if significant in the user's own data, with the user's own direction.
5. **Dropped signals:** revenge trading, night trading, buy streaks, F&G zones — no separation after de-duplication (q 0.5–0.9).
6. **Personalization is the feature:** if the user's post-pump buys historically did fine, the panel does **not** warn (or says "this style has worked for you").
7. **Statistics rules:** one buy per token per day (de-duplicated), compare to the user's own median, always show n, hide stats with n<5, Benjamini-Hochberg across tests.
8. **Cold start:** if the user has n<5, show an aggregate stat clearly labeled "general Mood Mirror data".
9. **Never blocks, never signs, never touches the transaction.** Read-only, open source, minimum permissions — host permissions: only `https://jup.ag/*` (the `storage` API permission for local skip history does not widen this).
10. **CoinGecko API key lives only on the backend.** Never in the extension or frontend (leaked key = disqualification).

## Product parts
### A. Chrome extension (MVP, priority)
- **Reads token:** swap page URL `https://jup.ag/?sell=<mint>&buy=<mint>` → `buy`; token page `https://jup.ag/tokens/<mint>` → path. jup.ag is a SPA: listen to URL changes (history API / navigation API, fallback polling). Fallback selector: `aria-label="Select token"` + `data-asset-variant="selector"` (sell first, buy second). Do not use dynamic ids (`base-ui-_r_xx_`) or Tailwind classes.
- **Reads wallet:** tiny MAIN-world script → Wallet Standard (`wallet-standard:app-ready` register callback; first wallet with accounts), fallback `window.phantom.solana.publicKey`; fallback: paste address in popup. Ask the user to confirm: "Detected 4Xk…9a — analyze?". Only the public address is read.
- **Panel (passive):** appears when a buy token is selected. Shows: token's 24h change (live), the user's personal pump stat (relative, with n), optional new-pool stat, F&G context line, "Data by CoinGecko API".
- **"Are you sure?" interstitial (layer on top):** capture the main swap button click, show panel first; "Buy anyway" lets the click through, "Skip" cancels. Swap button attributes still unknown (test wallet had no balance) — must be discovered with a funded wallet. Product must work without this layer.
- **Popup:** detected/pasted address, mini profile (trader type + strongest stat), skip history.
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
- Chrome Web Store review may take days–weeks → submit unlisted early; provide unpacked build.
- Survivorship bias: tokens that died on the bonding curve have no OHLCV → real effect likely worse than measured.
- Must not read as financial advice: descriptive language, disclaimer.

## Timeline
| Date | Milestone |
|---|---|
| Dec 5 | Repo, docs, plan; migrate engine; backend API (`/profile`, `/context`, `/panel`) running locally |
| Dec 6 | Extension MVP: URL listener, wallet detection, passive panel calling the API |
| Dec 7 | Popup + cold-start stat; **submit unlisted to Chrome Web Store** |
| Dec 8 | Deploy API with persistent cache; end-to-end on real jup.ag |
| Dec 9 | Swap-button interstitial (funded test wallet) |
| Dec 10 | Skip tracking + "saved you $X" |
| Dec 11 | E2E testing, demo wallets, aggregate "Mood Mirror report" |
| Dec 12 | README, screenshots, demo video (submission-ready) |
| Dec 13 | Stretch A: "place a limit order lower" — opens jup.ag's own limit-order UI prefilled; the user signs on jup.ag |
| Dec 14 | Stretch B: signed skip records (on the profile website, with the share card); re-record video if a stretch landed |
| Dec 15 | Final checks, submit |

Stretch work starts only when everything through Dec 12 is done (order changed 2026-12-05: E2E, README and video before the stretch goals).
