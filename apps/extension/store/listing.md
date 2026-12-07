# Chrome Web Store listing — Mood Mirror v0.2

Texts to paste into the Developer Dashboard. v0.2 (2026-12-07) turns on the "Are you sure?" layer and the skip list in the popup; the texts below were updated for it (summary, description, storage justification, data usage). v0.1.0 was approved and published unlisted on 2026-12-07. Upload steps: [`SUBMIT.md`](SUBMIT.md). Store strategy: D9 in [`docs/decisions.md`](../../../docs/decisions.md).

## Store listing tab

**Name** (from the manifest): Mood Mirror

**Summary** (the manifest `description`, max 132 characters; the dashboard shows it, no field to fill):
> See your own trading history before you swap on jup.ag. Never signs or changes a transaction; you always decide.

**Category:** Tools
**Language:** English

**Description:**

```
Mood Mirror shows you your own Solana trading history at the moment you are about to buy on jup.ag.

Pick a token on jup.ag and a small panel appears:
• The token's last 24 hours: how much it moved, or how many hours ago its pool opened.
• Your own record in the same situation. For example: "This token is up 42% today. When you bought after a pump like this, you were usually down 56% a month later. Your other buys: up 45%." Every line says how many of your trades it is based on. If a style has worked for you, it says so.
• The market mood (Fear & Greed), as context only.

When your own history shows that buys like this one usually went badly for you, Mood Mirror asks "Are you sure?" after you press Swap. "Buy anyway" continues with your own click, unchanged. "Skip" cancels it. The popup lists your skips and how the price moved since: "Skipping saved you $X".

Your statistics come from your public onchain trades. A line is shown only when your own data passes a significance check (at least 5 buys in each group, a 10-point difference, false discovery rate under 10%). Without enough history of your own, the panel says so and shows general Mood Mirror data instead, clearly labeled. It never asks "Are you sure?" on general data.

Safe by design:
• Never signs, sends or changes a transaction. It never asks for a signature. The decision is always yours.
• Runs only on jup.ag.
• Sends only your public wallet address (after you confirm it), the selected token's address and, for each skip shown in the popup, that token's address and the time of the skip to the Mood Mirror API.
• Open source: https://github.com/ar0da/mood_mirror

How to use: install, open jup.ag, connect your wallet as usual and confirm "Detected … — analyze?". Or paste any wallet address in the Mood Mirror popup. The first analysis takes up to a minute.

Data by CoinGecko API. Not financial advice: Mood Mirror describes your own past behavior; it does not recommend trades.

Privacy policy: https://github.com/ar0da/mood_mirror/blob/main/docs/privacy.md
```

**Icon:** `apps/extension/icons/icon-128.png` (96 px art with 16 px transparent padding).

**Screenshots** (1280×800 PNG, at least 1, up to 5). The v0.1 set below is still accurate for v0.2, except that screenshot 3 shows the old aggregate ("27 traders … down 62%"; now 55 and 65%). Optional for v0.2: replace one with the "Are you sure?" layer or the popup's skip list (M7).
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
- `storage`: Keeps the user's chosen wallet address (pasted or detected), dismissed addresses and the user's "Skip" / "Buy anyway" decisions on the device. The decision list stays on the device; only the token address and time of each skip shown in the popup are sent to the Mood Mirror API, to show the price change since the skip.
- Host permission `https://jup.ag/*`: The extension runs only on jup.ag. It reads the selected token from the page URL, reads the connected wallet's public address with the user's confirmation, and shows a panel on the page. When the user's own history flags a risky buy, it asks "Are you sure?" after the Swap click; it never signs or changes the transaction.

**Remote code:** No, I am not using remote code. (All JavaScript is in the package; the API returns JSON data only.)

**Data usage — what the extension collects** (tick these):
- **Financial and payment information:** the user's public Solana wallet address, used to read their public trade history.
- **Website content:** the token address from the jup.ag page URL.
- **User activity** (new in v0.2, owner decision 2026-12-07): the time of each "Skip" the user chose in the "Are you sure?" layer, sent with that token's address when the popup shows the skip. Declared to be safe: the time comes from the user's click.

Leave everything else unticked (no personally identifiable information, health, authentication, personal communications, location or web history).

**Certifications** (tick all three; re-checked for v0.2: the skip time goes only to our API and, as an hour, to CoinGecko for the same purpose):
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** `https://github.com/ar0da/mood_mirror/blob/main/docs/privacy.md`

## Distribution tab

- **Visibility:** Unlisted.
- **Regions:** All regions.
- **Pricing:** Free.
