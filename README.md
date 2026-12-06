# Mood Mirror

A read-only Chrome extension that shows a Solana trader **their own history** right before they swap on [jup.ag](https://jup.ag):

> "This token is up 42% today. When you bought after a pump like this, you were usually down 56% a month later. Your other buys: up 45%."
> — Based on 14 of your trades

Built for the CoinGecko × Superteam "Long Tail" hackathon, Consumer Apps track. Product decisions: [`docs/SPEC.md`](docs/SPEC.md).

> **Status:** work in progress. Sections marked _TODO_ are filled in as milestones land (see [`docs/plans/`](docs/plans/)).

## Demo

- Demo video (≤3 min): _TODO_
- Install from the Chrome Web Store (unlisted, in review since 2026-12-06; the link works once the review passes): <https://chromewebstore.google.com/detail/deajiffhdimffbhidijpmpnkmdlhceko>
- Install without the store (same build as the store version, talks to the hosted API):
  1. Download `mood-mirror-<version>.zip` from the latest [GitHub Release](https://github.com/ar0da/mood_mirror/releases).
  2. Unzip it into a folder you keep (Chrome loads the extension from that folder every time).
  3. Open `chrome://extensions`, turn on **Developer mode** (top right), click **Load unpacked** and pick the folder.
  4. Open [jup.ag](https://jup.ag), connect your wallet and confirm "Detected … — analyze?", or paste an address in the Mood Mirror popup (toolbar icon).
- Privacy policy: [`docs/privacy.md`](docs/privacy.md)

## Screenshots

_TODO: 2–4 screenshots/GIFs (panel on jup.ag, "Are you sure?" interstitial, popup)._

## How it works

_TODO: one paragraph + diagram (extension → API → CoinGecko)._

## Setup

Requirements: Node.js ≥ 24, npm ≥ 11, a CoinGecko API key (Analyst plan).

```bash
git clone https://github.com/ar0da/mood_mirror.git
cd mood_mirror
npm install                     # also installs the pre-commit secret check
cp .env.example .env            # then put your key in .env (never commit it)
npm test
```

_TODO: running the API locally, building and loading the extension._

## How the CoinGecko API is used

_TODO: endpoints and what each is used for (wallet trades, token OHLCV, pools, Fear & Greed), caching, rate limits._

Data by [CoinGecko API](https://www.coingecko.com/en/api).

## How Solana is used

_TODO: Solana onchain DEX activity as the behavioral data source, the extension in the Jupiter swap flow, wallet detection via Wallet Standard._

## Trust and permissions

_TODO: read-only, never signs or touches a transaction, `https://jup.ag/*` host permission only, why the MAIN-world script exists, what data leaves the browser (only the public wallet address and token mint), API key only on the backend._

## Repository layout

```
packages/engine     profile engine (trade classification, signals, statistics)
apps/api            backend API: /profile, /context, /panel
apps/extension      Chrome extension (Manifest V3)
docs/               spec, research reports, plans, decisions
```

## Disclaimer

Mood Mirror describes your own past trades. It is not financial advice.

## License

[MIT](LICENSE)
