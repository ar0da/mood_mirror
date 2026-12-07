# M9 — Profile website + consenting contributions to the aggregate (design)

Date: 2026-12-07. Owner decisions are marked **(owner)**; everything else is a builder-level call marked *(call)*.

## Intent

Let anyone see their Mood Mirror profile without installing the extension, and share it on X. The goal is reach: shares bring new users, and every consenting visitor makes the "Across the N traders we analyzed…" numbers in the extension a little bigger and more convincing (N → N+1) **(owner)**.

## Goals

1. A static site at `https://ar0da.github.io/mood_mirror/`: paste a Solana address, the profile is built (or loaded), and the result is shown the way the popup shows it: style, pump and new-pool comparisons, the one-month chart and the basis.
2. A **"Share on X"** button that opens an X post with the person's own headline numbers in the text, plus a link to the site.
3. An **opt-in consent checkbox**: "Add my result, without my address, to the anonymous totals shown to other Mood Mirror users." If it is ticked, the API adds this wallet's per-signal medians to the aggregate.
4. The extension's cold-start line uses the **live** aggregate: the research wallets plus consenting website wallets.

## Non-goals

- Personalized share images. Everyone gets the same static `og:image` **(owner)**. A per-user card can come later (it would need a server-rendered page).
- Signed skip records (the original M9 "Stretch B"): dropped *(call; the owner didn't ask for it)*.
- Wallet connect on the site: paste only *(call: no wallet code on the site, so it's read-only by construction)*.
- Any change to the extension.

## Anti-goals (a failure even if it works)

- **Extension users' data ever reaching the aggregate.** Only website users who ticked the box count **(owner, D11)**. This keeps the extension's privacy policy and the Chrome Web Store declarations untouched.
- Storing a wallet address, or anything that identifies a wallet, beyond the existing 30-day profile retention.
- One person inflating N: the same wallet counted twice within a profile's lifetime, or a script pushing many wallets.
- A consent checkbox that is ticked by default, or a contribution sent without a click on it.

## Constraints

- Hard deadline about 2026-12-15 23:59 UTC; M9 has about one day.
- The API runs on Railway's free plan: 0.5 GB RAM, one worker, the service sleeps when idle. Profile builds take 30–65 s and are queued (FIFO, one at a time).
- A push to `main` redeploys Railway only when `apps/api/**` or `packages/engine/**` changes. This milestone does change them.
- The CoinGecko key stays on the backend. The site only calls our API.
- The repo is public. GitHub Pages is **not enabled yet**: the owner enables it (Settings › Pages › Source: GitHub Actions).

## Approaches considered

1. **Serve the site from the API on Railway**, with a per-user share image (`/card/<address>.png`). Personal numbers would show in the X preview. It needs an image renderer and a server-rendered page, and the Railway service sleeping can make the first preview miss its image.
2. **Static site on GitHub Pages** that calls the API, with one generic share image. Simplest; personal numbers appear in the text of the post only. **Chosen (owner):** "every user could have the same for now".
3. A separate Railway service for the site: the same result as 1 with a second deploy. Dropped.

## Decided design

### Website (`apps/web`)

- Plain TypeScript + HTML/CSS, bundled with esbuild like the extension *(call: no framework, matching the repo)*. The extension's visual style is reused (dark, the same orb, colors and fonts), and the popup's profile rendering is reused where practical.
- Built by a GitHub Actions workflow (`.github/workflows/pages.yml`) that runs on pushes to `main` touching `apps/web/**`, builds `apps/web/dist` and deploys it to Pages. The API URL is baked in at build time (`MM_API_URL`, the Railway URL), as in the extension.
- One page, with the address in the URL hash or query (`?address=<wallet>`) so a shared link opens straight to that profile *(call)*.
  - Empty state: an address field, "Analyze", one line on what Mood Mirror is, links to the Chrome Web Store and the README.
  - Building state: the API answers 202 while the profile builds. Poll `/profile/:wallet` every 3 s with the step text ("Waking up…", "Analyzing your history…"); give up with a friendly message after 3 minutes.
  - Ready state: the profile, the consent checkbox (unticked) with a "Count me" button that sends the contribution, and "Share on X".
  - Errors: invalid address, too few trades ("not enough trades to show a profile yet"), API down (503 or network).
- **Share on X:** `https://x.com/intent/post?text=…&url=…`. The text is built from the profile's headline (style name plus the strongest personal comparison, for example "When I bought after a pump I was usually down 56% a month later. Other buys: up 45%."), with a fallback line when there is no personal verdict *(call)*. The `url` is the site link **with** `?address=`. A short note next to the button says: "Your link contains your public wallet address."
- `og:title`, `og:description` and one static `og:image` (1200×630 PNG, made once from an HTML template the same way `store/promo/small-tile.html` was), plus `twitter:card=summary_large_image`.
- A link to the website privacy notice (below), shown next to the checkbox.

### API (`apps/api`)

- `ALLOWED_ORIGINS` gains `https://ar0da.github.io` (the Railway environment variable plus the default in `server.ts`).
- **`POST /contribute/:wallet`** (no body). The server, never the client, takes the numbers from the wallet's built profile:
  - 404 if there's no ready profile; 409 if this profile has already contributed; 429 when a limit is hit; 200 with the new aggregate otherwise.
  - **Once per profile lifetime (owner, option A):** a `contributed_at` column on the `profiles` row. While the profile exists (until 30 days unused), the wallet can't contribute again. After the profile is deleted, the wallet could count again. That is accepted.
  - **Limits** *(call, after review)*: at most 300 contributions in total per day, counted from `aggregate_contributions.day`, on top of the existing in-memory 60 requests/min per IP. There is **no per-IP daily counter**: `docs/privacy.md` promises the IP is held in memory for 60 s only, and an in-memory daily counter would reset whenever Railway sleeps anyway. Each contribution also needs a real built profile (one build at a time, 30–65 s each) with n ≥ 5 in both groups, which already throttles scripted flooding.
  - **Only our website can trigger it** *(call, after review)*: the request must carry `Content-Type: application/json` (so browsers send a CORS preflight) and an `Origin` header equal to the website origin. Anything else gets 403. CORS `allowMethods` gains `POST` only for this route.
  - **Research wallets are not counted twice** *(call, after review)*: the seed file also holds the SHA-256 of each research wallet's address (all 67 are public research subjects; a hash is used only so the repo doesn't list them in plain text). A contribution from one of them answers 200 with "already counted in our research data" and stores nothing.
  - Only signals where the wallet has n ≥ 5 in both groups are stored (the same rule as `walletWeightedMedians`). A wallet with neither is answered 200 with "not enough data to add", and nothing is stored.
- **New table `aggregate_contributions`** `(id INTEGER PK, day TEXT /* YYYY-MM-DD */, source TEXT /* 'website' */, pump_med_yes REAL NULL, pump_med_no REAL NULL, pump_n_yes INT NULL, pump_n_no INT NULL, new_pool_med_yes REAL NULL, new_pool_med_no REAL NULL, new_pool_n_yes INT NULL, new_pool_n_no INT NULL)`. **No wallet column**, no IP. It is not subject to the 30-day deletion.

### Engine (`packages/engine`)

- The aggregate becomes a median over **per-wallet medians** rather than over raw series:
  - A new committed seed file, `aggregate-seed.ts`, holds the research wallets' per-signal medians and counts with **no addresses** (plus the address hashes above, kept separate from the medians and in a different order, so a hash can't be matched to a row). It is generated by `scripts/aggregate.ts` from `genis-result.json` and `genis-token-result.json`. These files are git-ignored and are **not in this checkout**: copy them from the owner's other clone at `~/mood_mirror/packages/engine/` (read-only source; do not commit them).
  - The review confirmed that `walletWeightedMedians` already takes per-wallet medians first, so the median of the seed rows reproduces today's constants exactly.
  - `aggregateFrom(rows)` returns `Aggregate` for pump and new pool: the median of the `med_yes` values, the median of the `med_no` values, the summed n's and the wallet count.
  - With only seed rows, the result must equal today's `AGGREGATE_PUMP` / `AGGREGATE_NEW_POOL` exactly (a test pins this: 55 wallets, −65% vs −35%; 52 wallets, −93% vs −50%).
- `decidePanel` takes the aggregate as an argument instead of importing the constants *(call)*. The API computes it from seed + `aggregate_contributions` and caches it in memory, recomputing after each contribution.
- **Recording the source (D11)** *(call, after review)*: `Aggregate` gains an optional `fromWebsite: number` (per signal, since pump and new pool qualify different wallets). The cold-start line's "How is this calculated?" details add "X from our research runs, Y from website users" when Y > 0. The static `AGGREGATE_SOURCE` constant, which nothing imports, is removed. `/health` is unchanged.

### Privacy

- New `docs/privacy-website.md` (linked from the site): what is sent (the address you paste, to our API, to build the profile); what is stored (the profile, deleted after 30 days unused, the same as the extension); and, **only if you tick the box**, your per-signal medians and trade counts kept indefinitely without your address in the anonymous totals, used only to show those totals. The request-log note applies too. Deletion: an anonymous row can't be traced back to a wallet, so it can't be removed on request, and the notice says this before you tick the box.
- `docs/privacy.md` (the extension's policy) stays as it is, except for one line: "Website users can choose to contribute; extension users never do."
- D11 in `docs/decisions.md` gets the "once per profile lifetime" rule and the limits.

### Tests (builder writes them test-first)

- Engine: the seed-only aggregate equals today's constants; one added row changes N by 1 and moves the medians as expected; rows below n ≥ 5 are ignored.
- API: contribute without the website `Origin` or JSON content type → 403; a research-wallet hash → 200 "already counted", nothing stored; contribute without a profile → 404; with one → 200 and N+1; a second time → 409; the daily limit → 429; the stored row has no wallet field; the CORS preflight from `https://ar0da.github.io` passes and another origin fails.
- Web: unit tests for the share-text builder and address validation. Manual E2E on the deployed Pages site: analyze and share with demo wallet 1y3V. Its contribution must answer "already counted in our research data" (it is a research wallet). Test a real N+1 against a **local** API and DB only, so production totals stay clean. Production gets its first real contribution from a real user.

## Left to the builder

File layout inside `apps/web`, the exact copy (consumer language as in SPEC: no "n=", "median", "q"), the polling details, the og:image artwork, and how much of the popup's rendering code is shared versus copied.

## Owner steps

1. Enable GitHub Pages: Settings › Pages › Source: **GitHub Actions**.
2. Add `https://ar0da.github.io` to `ALLOWED_ORIGINS` in the Railway variables (or rely on the new default).
3. Approve the push to `main`, which redeploys the API.
