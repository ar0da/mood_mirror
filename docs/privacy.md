# Mood Mirror — Privacy Policy

_Effective: 2026-12-07 (version 0.2.0). Applies to the Mood Mirror Chrome extension and the Mood Mirror API it talks to. Version 0.1.0 did not send item 3 below._

Mood Mirror shows Solana traders their own trading history on jup.ag before they swap. It never signs, sends or changes a transaction, and it never asks for a signature. When your own history says a buy is risky, it may ask "Are you sure?" after you press Swap: "Buy anyway" passes your own click on unchanged, "Skip" cancels that click. The decision is always yours. The code is open source: <https://github.com/ar0da/mood_mirror>.

## What data is collected

Only three pieces of data leave your browser:

1. **Your public wallet address.** It is used only after you confirm it ("Detected 4Xk…9a — analyze?") or paste it into the extension's popup.
2. **The token mint address** of the token selected as "buy" on jup.ag. It is read from the page URL.
3. **For each "Skip" shown in the popup: the token mint and the time of the skip.** The popup uses them to show how the price moved since then ("Skipping saved you $X"). Your wallet address and your decision are not sent with them.

Mood Mirror does **not** collect private keys, seed phrases, signatures, balances, transaction contents, your name, your email, browsing history outside jup.ag, cookies, or analytics. It has no ads and no trackers.

## Why it is collected

- **Wallet address:** to build your trading profile from your **public** onchain trade history. A wallet address and its trades are already public on the Solana blockchain.
- **Token mint:** to show the token's recent price change and pool age, and to decide which of your own statistics apply to it.
- **Skip mint and time:** to read the token's price at the time of the skip and now, from public price data.

The data is used for this single purpose only.

Website users can choose to contribute; extension users never do.

## Where it goes

- **Mood Mirror API:** your browser sends the wallet address, token mints and skip times to our API, which is hosted on [Railway](https://railway.com). The API holds the CoinGecko API key; the extension never does.
- **CoinGecko API:** to read public data, the API sends your wallet address (for your trades), token mints (for prices and pools) and, for a skip, the start of the hour it happened in (to ask for the price at that time) to the [CoinGecko API](https://www.coingecko.com/en/api). CoinGecko's own privacy policy applies to those requests.
- Nothing else. The data is never sold or shared with anyone else.

## How long it is kept

**On our API:**
- Your computed profile (statistics derived from your public trades, keyed by wallet address) and the cached CoinGecko responses it was built from are stored in a database on the server. The price data for a skip is cached the same way, keyed by token mint and hour, not by wallet.
- A profile in use is rebuilt at most once a day. Profiles, build records and cached responses that have not been used for **30 days** are deleted automatically.
- To prevent abuse, your IP address is held **in memory only, for 60 seconds** (rate limiting). It is not written to the database.
- Our host's request logs may contain the request path, which includes the wallet address, the token mint and, for a skip, its time. Those logs are kept by Railway under its own retention rules.

**In your browser** (`chrome.storage.local`):
- The pasted and the detected wallet addresses, which one is active, and the addresses you dismissed. Never sent anywhere except as described above.
- Your "Skip" and "Buy anyway" decisions (token mint, time and the wallet that was active). The list itself stays in your browser; only the mint and time of each skip shown in the popup are sent, as described above.

**Clear** in the popup removes the wallet addresses; uninstalling the extension removes all local data. To have your server-side profile deleted before the 30 days are up, open an issue at <https://github.com/ar0da/mood_mirror/issues> with your wallet address. A wallet address is public data, so the issue reveals nothing new.

## Permissions and the page script

- **`https://jup.ag/*`** (host permission): the extension runs only on jup.ag, to read the selected token and show the panel.
- **`storage`**: to keep the local data listed above.
- **Page (MAIN-world) script:** a wallet extension such as Phantom exposes the connected wallet only inside the page's own JavaScript context, which a normal content script cannot see. A small script therefore runs in the page. It **only reads the connected wallet's public address**, through the Wallet Standard `accounts` list (and the wallet's own account-change event) or Phantom's `publicKey`. It does not call `connect`, does not request any signature, and does not read or change any transaction. It passes the address to the extension with `window.postMessage` on the same page origin, and the extension accepts only well-formed public addresses from that same window. The address is used only after you confirm it.

## Limited Use

The use of information received by Mood Mirror complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements:
- data is used only to provide the single purpose described above;
- it is not transferred to others, except to CoinGecko as needed to provide that purpose;
- it is not used for advertising, and it is not sold;
- it is not used to determine creditworthiness or for lending;
- no human reads it, except with your consent (for example, a deletion request you send), for security, or to comply with the law.

## Not financial advice

Mood Mirror describes your own past behavior. It does not give investment advice.

## Changes and contact

Changes to this policy are published in this file; its history is in the repository. Questions: <https://github.com/ar0da/mood_mirror/issues>.
