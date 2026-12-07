# Mood Mirror Website — Privacy Notice

_Effective: 2026-12-07. Applies to the Mood Mirror profile website at <https://ar0da.github.io/mood_mirror/> and the Mood Mirror API it talks to. For the Chrome extension, see [`docs/privacy.md`](privacy.md)._

The Mood Mirror website lets you paste any public Solana wallet address to view its trading profile and optionally share it on X. It is read-only by construction: there is no wallet connect and nothing is ever signed. The code is open source: <https://github.com/ar0da/mood_mirror>.

## What the site sends

- **The public Solana wallet address you paste** (or open via `?address=…`). Your browser sends it to our API (`https://mood-mirrorapi-production.up.railway.app`, hosted on [Railway](https://railway.com)) to build or load that wallet's trading profile. To read public onchain trade history and prices, the API forwards the address and bought token mints to the [CoinGecko API](https://www.coingecko.com/en/api) (CoinGecko's own privacy policy applies to those requests).
- Nothing else is sent unless you tick the opt-in contribution checkbox and click **Count me** (below).

## What is stored

**Profile cache (same as the extension):**

- The computed profile (statistics derived from public Solana trades, keyed by wallet address) and the cached CoinGecko responses it was built from are stored in our API's database.
- Profiles, build records and cached responses that have not been used for **30 days** are deleted automatically. To have a server-side profile deleted sooner, open an issue at <https://github.com/ar0da/mood_mirror/issues> with the wallet address.
- To prevent abuse, your IP address is held **in memory only, for 60 seconds** for rate limiting. It is never written to the database.

**Optional anonymous contribution (only if you tick the box and click "Count me"):**

- The checkbox is unticked by default. Nothing is added unless you tick it and click **Count me**.
- When you do, our API copies only your profile's **per-signal results** (typical post-pump and new-pool returns vs. other buys) and **trade counts** into the anonymous aggregate table, with **no address** and no IP. (If the wallet is already in our research dataset, looks bot-like, lacks enough trades, or has already contributed during its current profile lifetime, nothing new is added; a timestamp is recorded on the profile row while that profile exists so it is not counted twice.)
- Contributed rows are **kept indefinitely** and used **only** for the anonymous totals shown to Mood Mirror users ("Across the N traders we analyzed…").
- **Deletion:** because a contributed row stores no address or identifier, it cannot be traced back to a wallet and **cannot be removed on request**. Please consider this before ticking the box.

## Request logs and hosting

- The request-log note in [`docs/privacy.md`](privacy.md) applies here too: our API host's (Railway's) request logs may contain the request path, which includes the wallet address. Those logs are kept by Railway under its own retention rules.
- The static site itself is hosted on [GitHub Pages](https://pages.github.com/), so GitHub's privacy statement applies to loading the page.

## Cookies, analytics and third-party loads

- The site has **no analytics and no cookies**, no ads, no trackers, and does not write to `localStorage` or `sessionStorage`.
- The site loads **no third-party scripts, stylesheets, or web fonts** (it uses system fonts and self-hosted HTML, CSS and JavaScript only).
- **Share on X:** clicking "Share on X" opens `x.com` in a new tab with your headline text and a link containing your public wallet address (`?address=…`). Nothing is sent to X unless you click that link.

## Not financial advice

Mood Mirror describes past onchain trades. It does not give investment advice.

## Changes and contact

Changes to this notice are published in this file; its history is in the repository. Questions: <https://github.com/ar0da/mood_mirror/issues>.
