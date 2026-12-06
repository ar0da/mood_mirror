# Chrome Web Store listing — Mood Mirror v0.1

Texts to paste into the Developer Dashboard. Upload steps: [`SUBMIT.md`](SUBMIT.md). Store strategy: D9 in [`docs/decisions.md`](../../../docs/decisions.md).

## Store listing tab

**Name** (from the manifest): Mood Mirror

**Summary** (the manifest `description`, max 132 characters; the dashboard shows it, no field to fill):
> See your own trading history before you swap on jup.ag. Read-only: never signs, blocks or touches a transaction.

**Category:** Tools
**Language:** English

**Description:**

```
Mood Mirror shows you your own Solana trading history at the moment you are about to buy on jup.ag.

Pick a token on jup.ag and a small panel appears:
• The token's last 24 hours: how much it moved, or how many hours ago its pool opened.
• Your own record in the same situation. For example: "This token is up 42% today. When you bought after a pump like this, you were usually down 56% a month later. Your other buys: up 45%." Every line says how many of your trades it is based on. If a style has worked for you, it says so.
• The market mood (Fear & Greed), as context only.

Your statistics come from your public onchain trades. A line is shown only when your own data passes a significance check (at least 5 buys in each group, a 10-point difference, false discovery rate under 10%). Without enough history of your own, the panel says so and shows general Mood Mirror data instead, clearly labeled.

Read-only by design:
• Never signs, sends, blocks or changes a transaction. It never asks for a signature.
• Runs only on jup.ag.
• Sends only your public wallet address (after you confirm it) and the selected token's address to the Mood Mirror API. Nothing else leaves your browser.
• Open source: https://github.com/ar0da/mood_mirror

How to use: install, open jup.ag, connect your wallet as usual and confirm "Detected … — analyze?". Or paste any wallet address in the Mood Mirror popup. The first analysis takes up to a minute.

Data by CoinGecko API. Not financial advice: Mood Mirror describes your own past behavior; it does not recommend trades.

Privacy policy: https://github.com/ar0da/mood_mirror/blob/main/docs/privacy.md
```

**Icon:** `apps/extension/icons/icon-128.png` (96 px art with 16 px transparent padding).

**Screenshots** (1280×800 PNG, at least 1, up to 5; v0.1 shows only what v0.1 does, so no interstitial):
1. jup.ag swap page with a pumped token; the panel shows the orange personal pump line (wallet 1y3V, for example token `Bn9oW3GVKQdgNJG5w5P53dbuZfUtAehwFAniZYry68T8` while it is up >20%).
2. A token whose pool is younger than 24 h; the green line "This style has worked for you" (wallet 1y3V).
3. The same kind of token with a wallet that has little history: the "Not enough of your own trades yet. Across the 27 traders we analyzed…" line.
4. The panel asking "Detected XXXX…YYYY — analyze?" after connecting a wallet.
5. The popup: active wallet with "(pasted)", the "Detected: … [Use]" row and "profile ready".

Saved as `apps/extension/store/screenshots/01-pump.png`, `02-new-pool-better.png`, `03-cold-start.png`, `04-detected.png`, `05-popup.png`.

**Small promo tile** (440×280): `apps/extension/store/promo/small-tile.png`, rendered from `small-tile.html` (command in `SUBMIT.md`).

## Privacy practices tab

**Single purpose:**
> Show Solana traders their own past trading statistics on jup.ag, for the token they are about to buy, without touching the transaction.

**Permission justifications:**
- `storage`: Keeps the user's chosen wallet address (pasted or detected), dismissed addresses and, when enabled, skip decisions on the device. Nothing in storage is sent anywhere.
- Host permission `https://jup.ag/*`: The extension runs only on jup.ag. It reads the selected token from the page URL, reads the connected wallet's public address with the user's confirmation, and shows a read-only panel on the page.

**Remote code:** No, I am not using remote code. (All JavaScript is in the package; the API returns JSON data only.)

**Data usage — what the extension collects** (tick these):
- **Financial and payment information:** the user's public Solana wallet address, used to read their public trade history.
- **Website content:** the token address from the jup.ag page URL.

Leave everything else unticked (no personally identifiable information, health, authentication, personal communications, location, web history or user activity).

**Certifications** (tick all three):
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** `https://github.com/ar0da/mood_mirror/blob/main/docs/privacy.md`

## Distribution tab

- **Visibility:** Unlisted.
- **Regions:** All regions.
- **Pricing:** Free.
