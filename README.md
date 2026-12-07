# Mood Mirror

A read-only Chrome extension that shows a Solana trader **their own history** right before they swap on [jup.ag](https://jup.ag):

> "This token is up 42% today. When you bought after a pump like this, you were usually down 56% a month later. Your other buys: up 45%."
> — Based on 14 of your trades

Built for the CoinGecko × Superteam "Long Tail" hackathon, Consumer Apps track. Product decisions: [`docs/SPEC.md`](docs/SPEC.md).

> **Status:** v0.1.0 is published (unlisted) on the [Chrome Web Store](https://chromewebstore.google.com/detail/deajiffhdimffbhidijpmpnkmdlhceko) (item ID `deajiffhdimffbhidijpmpnkmdlhceko`). v0.2.0 ("Are you sure?" confirmation and skip savings) is submitted to the store and in review; both v0.1.0 and v0.2.0 zips are on [GitHub Releases](https://github.com/ar0da/mood_mirror/releases).

## Demo

- Demo video (2 min): <https://youtu.be/J1aC9_XKELg>
- Website: <https://ar0da.github.io/mood_mirror/> — see any wallet's profile and share it
- Install from the Chrome Web Store (unlisted; v0.1.0 live, v0.2.0 in review): <https://chromewebstore.google.com/detail/deajiffhdimffbhidijpmpnkmdlhceko>
- Install without the store (same build as the store version, talks to the hosted API):
  1. Download `mood-mirror-<version>.zip` from the latest [GitHub Release](https://github.com/ar0da/mood_mirror/releases).
  2. Unzip it into a folder you keep (Chrome loads the extension from that folder every time).
  3. Open `chrome://extensions`, turn on **Developer mode** (top right), click **Load unpacked** and pick the folder.
  4. Open [jup.ag](https://jup.ag), connect your wallet and confirm "Detected … — analyze?", or paste an address in the Mood Mirror popup (toolbar icon).
- Privacy policy: [`docs/privacy.md`](docs/privacy.md)

## Screenshots

![Personal pump warning panel on jup.ag](docs/media/01-panel-pump.png)
*Passive panel on jup.ag showing a trader's own post-pump warning for the selected token.*

![Are you sure interstitial before a swap](docs/media/02-are-you-sure.png)
*"Are you sure?" confirmation shown after clicking Swap when a personal warning applies.*

![Popup mini-profile and skip savings](docs/media/03-popup.png)
*Toolbar popup with the wallet's mini-profile, one-month return chart and "Skipping saved you $X" history.*

![Panel for a wallet that does better on pumps](docs/media/04-panel-better.png)
*Personalization on a pumped token: a wallet whose post-pump buys worked gets a positive note instead of a warning.*

## How it works

On [jup.ag](https://jup.ag), a tiny MAIN-world script (`apps/extension/src/wallet-main.ts`) reads only the connected wallet's public address via Wallet Standard (falling back to `window.phantom.solana.publicKey`) and passes it with `window.postMessage` to the isolated content script (`apps/extension/src/content.ts`). The content script watches the jup.ag URL for the selected buy token (`?buy=` or `/tokens/<mint>`), renders the panel in a closed Shadow DOM, installs the optional Swap-button confirmation (`interstitial.ts`), and asks the MV3 background service worker (`background.ts`) for panel data. The background worker (also used by `popup.ts`) calls the Hono backend API (`apps/api`, hosted on Railway with a persistent SQLite volume) over HTTPS and CORS. The API runs `@mood-mirror/engine` inside a single-worker SQLite job queue: it fetches Solana DEX trades, daily/hourly OHLCV, pool creation times and Fear & Greed from the CoinGecko Analyst API, caches gzip-compressed responses in SQLite, computes de-duplicated 30-day returns with Benjamini–Hochberg permutation tests (`q < 0.10`, `n ≥ 5` per group, `|diff| ≥ 10` percentage points), and returns the panel payload—falling back to a wallet-weighted aggregate from 67 analyzed wallets (where post-pump buys were about 14 points worse, `q < 0.001`; see [`docs/research/AGGREGATE-REPORT.md`](docs/research/AGGREGATE-REPORT.md)) when the user lacks enough trades.

```mermaid
flowchart LR
  MAIN["MAIN-world wallet detector (wallet-main.ts)"]
  CS["Content script and Shadow DOM UI (content.ts)"]
  POP["Toolbar popup (popup.ts)"]
  BG["Background service worker (background.ts)"]
  API["API on Railway (Hono + SQLite + engine)"]
  CG["CoinGecko Analyst API"]

  MAIN -->|"window.postMessage (public address)"| CS
  CS -->|"chrome.runtime.sendMessage"| BG
  POP -->|"chrome.runtime.sendMessage"| BG
  BG -->|"HTTPS + CORS (/panel, /profile, /price-change)"| API
  API -->|"x-cg-pro-api-key (trades, OHLCV, pools, F&G)"| CG
```

## Setup

Requirements: Node.js ≥ 24, npm ≥ 11, a CoinGecko API key (Analyst plan).

```bash
git clone https://github.com/ar0da/mood_mirror.git
cd mood_mirror
npm install                     # also installs the pre-commit secret check
cp .env.example .env            # then put your key in .env (never commit it)
npm test
npm run typecheck
```

### Run the API locally

Set `COINGECKO_API_KEY` in `.env` (see [`.env.example`](.env.example)) or in your shell environment. Optional runtime variables in `apps/api/src/server.ts`: `PORT` (default `8787`), `DATA_DIR` (default `./.data`), `ALLOWED_ORIGINS` (default `http://localhost:*,chrome-extension://*`), and `CACHE_MAX_BYTES` (default 350 MB).

```bash
npm run dev -w apps/api         # listens on :8787 (use `npm run start -w apps/api` for the 320 MB heap cap)
curl http://localhost:8787/health
```

### Build and load the extension

From the repo root (or `npm run build` inside `apps/extension`):

```bash
npm run build -w apps/extension
```

This bundles the extension into `apps/extension/dist` without minification or obfuscation. Build flags (defined in [`apps/extension/build-config.mjs`](apps/extension/build-config.mjs)):

- `MM_API_URL` — API base URL baked in at build time (dev default: `http://localhost:8787`; required non-localhost `https://` URL when `NODE_ENV=production`).
- `MM_DEV=1|0` — enables the dev-only "Preview" button in the panel (default `1` in dev, `0` when `NODE_ENV=production`).
- `MM_INTERSTITIAL=1|0` — toggles the "Are you sure?" swap confirmation and popup skip list (default `1` from v0.2; set `0` to match v0.1).

To package a production zip (`apps/extension/release/mood-mirror-<version>.zip`, runs with `NODE_ENV=production`):

```bash
MM_API_URL=https://<your-api-host> npm run zip -w apps/extension
```

Load the local build in Chrome: open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select `apps/extension/dist`.

### Install from a GitHub Release zip

If you do not want to run the API or build locally, download `mood-mirror-<version>.zip` from [GitHub Releases](https://github.com/ar0da/mood_mirror/releases), unzip it into a folder you keep, and load that folder via **Load unpacked** in `chrome://extensions` (with **Developer mode** enabled). Release builds already point to the hosted API.

## How the CoinGecko API is used

All CoinGecko requests go through `CgClient` (`packages/engine/src/cg.ts`) against `https://pro-api.coingecko.com/api/v3` using `x-cg-pro-api-key`, exclusively from the backend API.

| Endpoint | Where | Purpose |
|---|---|---|
| `GET /onchain/networks/solana/wallets/{wallet}/trades` | `trades.ts` | Wallet DEX trade history since 2024-08-14 in 30-day windows (`per_page=300`, `cursor` pagination, up to 3,000 trades; splits into 7-day windows on HTTP 408). |
| `GET /onchain/networks/solana/tokens/{mint}/ohlcv/day` | `prices.ts` | Daily USD closes (`limit=1000`, `before_timestamp`) to compute 30-day returns (`r30`) after historical buys. |
| `GET /onchain/networks/solana/tokens/{mint}/ohlcv/hour` | `hourly.ts`, `context.ts`, `price-change.ts` | Hourly USD candles (`aggregate=1`): 24 h pre-buy price change for historical pump classification, live 24 h change for `/context` and `/panel`, and skip-time vs. current price for `/price-change` ("Skipping saved you $X"). |
| `GET /onchain/networks/solana/pools/multi/{addresses}` | `pools.ts` | Batch lookup (up to 30 pools per call) for `pool_created_at` on historical buys to detect `<24h` new-pool entries. |
| `GET /onchain/networks/solana/tokens/{mint}/pools` | `context.ts` | Token pools (`page=1`) to find the oldest known pool creation time for live new-pool status. |
| `GET /global/fear_and_greed_chart?days=max` | `sentiment.ts` | Daily Crypto Fear & Greed Index for the neutral "Market mood" context line. |

- **Caching and TTLs (`cg.ts`, `sqlite-cache.ts`):** HTTP 200, 400, 404, and 422 responses are stored gzip-compressed in SQLite and shared across users. Immutable history is cached indefinitely (until 30-day unused retention or LRU eviction above the 350 MB soft limit down to 300 MB): trade windows older than 1 h, hourly OHLCV older than 2 h, daily OHLCV older than 48 h, and pool metadata. Fresh data uses short TTLs: 5 min for live hourly OHLCV (shared by `/context`, `/panel`, and `/price-change`), 10 min for the latest trade window, 6 h for recent daily OHLCV and Fear & Greed, and up to 1 h for cached 4xx responses. Finished profiles refresh at most once every 24 h.
- **Rate limits and budgets:** The single API process spaces CoinGecko network calls by at least 150 ms (staying within the 500 RPM Analyst limit) and retries HTTP 408, 429, and 5xx up to 5 times with exponential backoff (respecting `Retry-After`). Profile builds run sequentially in SQLite with a 250-call per-build cap spent token-by-token (newest buys first, after reserving pool calls); an incomplete trade history fails the build rather than overwriting a valid profile.
- **Fail-safe on OHLCV failures:** If CoinGecko fails (any non-400/404/422 error) while fetching live hourly OHLCV, `/context/:mint`, `/panel`, and `/price-change` return HTTP `503` instead of claiming there is no pump, and the extension quietly hides the panel.
- **Key isolation:** `COINGECKO_API_KEY` exists only on the backend server (and is scrubbed from error logs); it is never shipped in the extension.

Data by [CoinGecko API](https://www.coingecko.com/en/api).

## How Solana is used

- **Behavioral data from onchain DEX trades:** Every profile is built directly from the trader's public Solana DEX swaps—classified into buys and sells against base assets (SOL, LSTs, stablecoins, and wrapped BTC in `packages/engine/src/bases.json`), de-duplicated to one buy per token per UTC day, and scored on 30-day outcomes. Across our 67-wallet research dataset, post-pump buys performed about 14 percentage points worse than each wallet's own median (`q < 0.001`; [`docs/research/AGGREGATE-REPORT.md`](docs/research/AGGREGATE-REPORT.md)).
- **Inside the Jupiter swap flow:** The extension runs on [jup.ag](https://jup.ag), reading the selected buy mint from the swap (`?buy=<mint>`) or token (`/tokens/<mint>`) URL and displaying the user's own history before they commit. When a personal warning applies (v0.2+), clicking Swap opens an "Are you sure?" prompt where the trader can proceed unchanged or skip.
- **Wallet Standard detection:** The MAIN-world script discovers the connected Solana wallet passively via Wallet Standard (`wallet-standard:register-wallet`, `wallet-standard:app-ready`, `accounts[0].address`, and `standard:events` change notifications), with a fallback to `window.phantom.solana.publicKey`. It never calls `connect` or requests a signature, and users always confirm the detected address (or paste any Solana address in the popup) before analysis begins.

## Trust and permissions

- **Read-only by design:** Mood Mirror never builds, signs, sends, or modifies a transaction and never asks for a wallet signature. In the v0.2+ "Are you sure?" layer, "Buy anyway" forwards your own Swap click unchanged and "Skip" cancels that click. Shipped bundles are unminified and unobfuscated.
- **Minimal permissions (`apps/extension/manifest.json`):** Only one host permission—`https://jup.ag/*`—plus `storage` (`chrome.storage.local`) for saved/dismissed wallet addresses, panel placement, and local skip decisions. The background service worker calls the API over CORS, so no extra host permission is needed.
- **Why the MAIN-world script exists:** Wallet extensions expose Wallet Standard objects (and legacy `window.phantom.solana`) only in the page's JavaScript world (`world: "MAIN"`), which an isolated content script cannot read. `wallet-main.ts` reads only the public address and posts it via `window.postMessage` on the same origin; `wallet-bridge.ts` checks the message source, origin, and base58 address format, and nothing is sent until you confirm the address.
- **What leaves the browser:** Only (1) the public Solana wallet address you confirm or paste, (2) the buy token mint read from the jup.ag URL, and (3) in v0.2+, the token mint and timestamp of each skip displayed in the popup so `/price-change` can compute "Skipping saved you $X" (without your wallet address or decision label). No private keys, seed phrases, signatures, balances, transaction contents, cookies, analytics, or browsing history outside jup.ag are collected.
- **Backend-only API key:** The CoinGecko API key lives only on the backend API; the extension never sees it.
- **Anonymous aggregate (website only):** The profile website offers an unticked opt-in checkbox to add per-signal results (without a wallet address) to the anonymous totals shown to Mood Mirror users ([`docs/privacy-website.md`](docs/privacy-website.md)); extension users never contribute.
- Full details and retention rules: [`docs/privacy.md`](docs/privacy.md).

## Roadmap

- **"Place a limit order lower"** (planned): a button in the panel and the "Are you sure?" layer that opens Jupiter's own limit-order page with the token selected and, after a pump, a suggested price at the pre-pump level. You review and sign on jup.ag; the extension stays read-only and never builds or signs anything.

## Repository layout

```
packages/engine     profile engine (trade classification, signals, statistics)
apps/api            backend API: /profile, /context, /panel, /price-change, /health
apps/extension      Chrome extension (Manifest V3)
apps/web            static profile website (GitHub Pages)
docs/               spec, research reports, plans, decisions
```

## Disclaimer

Mood Mirror describes your own past trades. It is not financial advice.

## License

[MIT](LICENSE)
