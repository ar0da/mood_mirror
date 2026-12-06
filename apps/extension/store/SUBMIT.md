# Submitting Mood Mirror to the Chrome Web Store

Owner does the account and the payment; everything to paste or upload is in [`listing.md`](listing.md).

## Before you start (must be true)

- [ ] The API is deployed on Railway and `https://<railway-domain>/health` answers `"ok":true` (M3a).
- [ ] `docs/privacy.md` is on `main` on GitHub, so the privacy policy URL opens:
      <https://github.com/ar0da/mood_mirror/blob/main/docs/privacy.md>
- [ ] The production zip is built and tested unpacked on jup.ag (M3b):
      ```
      cd ~/mood_mirror
      MM_API_URL=https://<railway-domain> npm run zip -w apps/extension
      ```
      Output: `apps/extension/release/mood-mirror-0.1.0.zip`. The build stops if `MM_API_URL` is missing, not https, or localhost.
- [ ] Screenshots are in `apps/extension/store/screenshots/` (1280×800 PNG, list in `listing.md`).

## Steps

1. **Developer account (owner).** Open <https://chrome.google.com/webstore/devconsole>, sign in with the Google account that will own the item, accept the agreement and pay the one-time $5 fee. Fill the publisher name and verify the contact email when asked. Google may require 2-Step Verification on the account.
2. **New item.** Click **New item** → upload `apps/extension/release/mood-mirror-0.1.0.zip`. The dashboard reads the name, version, summary, permissions and icon from the zip.
3. **Store listing tab.** Paste the description, pick the category and language from `listing.md`. Upload:
   - Store icon: `apps/extension/icons/icon-128.png`
   - Screenshots: `apps/extension/store/screenshots/*.png`
   - Small promo tile (440×280): `apps/extension/store/promo/small-tile.png`. Source: `small-tile.html` next to it; to re-render (a throwaway headless profile, your own Chrome is untouched):
     ```
     cd ~/mood_mirror/apps/extension/store/promo
     "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --user-data-dir="$(mktemp -d)" \
       --disable-extensions --hide-scrollbars --force-device-scale-factor=1 --window-size=440,280 \
       --screenshot="$PWD/small-tile.png" "file://$PWD/small-tile.html"
     ```
   - Homepage / support URL: `https://github.com/ar0da/mood_mirror`
4. **Privacy practices tab.** Paste the single purpose and the two permission justifications, answer "No" to remote code, tick the two data types and the three certifications, and paste the privacy policy URL, all from `listing.md`.
5. **Distribution tab.** Visibility **Unlisted**, all regions, free.
6. **Submit for review.** Click **Submit for review**. When asked, let it publish automatically after approval.
7. **Report back:** a screenshot of the "Pending review" status and the **item ID** (the 32-letter ID in the dashboard URL). The ID goes in the README and is how the store build is recognized.

## After submission

- The same zip goes on a GitHub Release `v0.1.0` (Claude prepares it; the push needs your approval), and the README's unpacked install steps point to it.
- **v0.2 (by Dec 11):** `MM_API_URL=https://<railway-domain> MM_INTERSTITIAL=1 npm run zip -w apps/extension` after bumping `version` in `manifest.json` to `0.2.0`; upload it on the item's **Package** tab and submit again. No new permission or host (D9).
- Review emails go to the developer account's email. A rejection names the policy; send it to Claude as is.
