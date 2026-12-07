# Profile Website (M9) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A GitHub Pages site where anyone pastes a Solana address, sees their Mood Mirror profile and shares it on X. Visitors who tick a consent box add their anonymous per-signal medians to the live cold-start aggregate.

**Architecture:** The engine's static aggregate constants become `aggregateFrom(rows)` over per-wallet rows: a committed seed of the research wallets, plus website contributions stored in SQLite. The API gains `POST /contribute/:wallet`, which only the website origin may call, and computes the live aggregate for `/panel`. `apps/web` is a static esbuild bundle deployed by GitHub Actions and calls the existing `/profile/:wallet`.

**Tech Stack:** TypeScript, Node ≥ 24, `node:test` via tsx, Hono, `node:sqlite` (`DatabaseSync`), esbuild, GitHub Actions Pages.

**Spec:** `docs/superpowers/specs/2026-12-07-profile-website-design.md`. Read it first; this plan argues from it.

## Global Constraints

- Only website users who tick the consent box feed the aggregate. Extension requests never do (D11).
- `aggregate_contributions` has **no wallet column and no IP**. Nothing that identifies a wallet is kept beyond the 30-day profile retention.
- One contribution per profile lifetime (`profiles.contributed_at`). A profile rebuild must **preserve** `contributed_at`.
- At most 300 contributions per UTC day in total. No per-IP daily counter (privacy.md promises IPs stay in memory for 60 s only).
- `POST /contribute/:wallet` requires `Origin: https://ar0da.github.io` **and** `Content-Type: application/json`; otherwise it answers 403.
- A signal is stored only if the wallet's stat has `nYes ≥ 5 && nNo ≥ 5` (`AGG_MIN_N`).
- The seed-only aggregate must equal today's values exactly: pump `{wallets:55, medYes:-0.6514798901261105, medNo:-0.3525517329462814, nYes:1438, nNo:3018}`; new pool `{wallets:52, medYes:-0.9326641722043263, medNo:-0.5038204301267486, nYes:1145, nNo:4249}`.
- Research source files: copy `~/mood_mirror/packages/engine/genis-result.json` and `genis-token-result.json` into `packages/engine/` (git-ignored). Never commit them.
- Consumer copy: no "n=", "median", "30d" or "q" in main text (SPEC "Panel").
- The website contains no wallet-connect code and no signing code.
- Never read or print the CoinGecko key or `.env` values. Do not push; the owner pushes.

## Review Focus

1. **A profile rebuilt after contributing:** the daily rebuild rewrites the `profiles` row. Expect `contributed_at` to survive, and a second contribute to still get 409. (Task 3, test `contributed_at survives a rebuild`.)
2. **Contribute while the profile is still building, or for a wallet never analyzed:** expect 404, not a crash or an empty row. (Task 3, test `no ready profile → 404`.)
3. **Bot or low-data wallets:** `isBot` profiles, or both signals below n 5: expect 200 `{ added: false, reason: "not_enough_data" }` and no row. Bots are never added. (Task 3, test `bot or insufficient → not added`.)
4. **The share link opened by someone else:** `?address=` of a wallet whose profile has expired. The site must rebuild it (shows "Analyzing…"), not show an error. (Task 5, test `profile 202 → building state`.)
5. **An address pasted with spaces or a trailing newline**, or an EVM `0x…` address: trim it, and reject non-Solana input with a clear message before calling the API. (Task 5, test `normalizeAddress`.)

---

### Task 1: Engine: aggregate from per-wallet rows, plus a committed seed

**Files:**
- Modify: `packages/engine/src/aggregate.ts` (add types and `aggregateFrom`, keep `walletWeightedMedians`)
- Modify: `packages/engine/scripts/aggregate.ts` (also write the seed)
- Create (generated): `packages/engine/src/aggregate-seed.ts`
- Test: `packages/engine/test/aggregate.test.ts`

**Interfaces:**
- Produces:
  - `interface SignalRow { medYes: number; medNo: number; nYes: number; nNo: number }`
  - `interface WalletRow { pump: SignalRow | null; newPool: SignalRow | null; source: "research" | "website" }`
  - `interface Aggregate { wallets; medYes; medNo; nYes; nNo; fromWebsite?: number }` (adds the optional field)
  - `aggregateFrom(rows: WalletRow[], signal: "pump" | "newPool"): Aggregate`: the median of `medYes` and the median of `medNo` over rows where that signal is non-null; `nYes`/`nNo` summed; `wallets` = the count; `fromWebsite` = the count with `source === "website"` (omit it when 0).
  - `walletRowFromSeries(series: { r30: (number|null)[]; flagsPump: (boolean|null)[]; flagsNewPool: (boolean|null)[] }, source): WalletRow`: per-wallet medians using the same filtering as `walletWeightedMedians` (null when either group < `AGG_MIN_N`).
  - `aggregate-seed.ts` exports `SEED_ROWS: WalletRow[]` (shuffled, no addresses), `RESEARCH_WALLET_HASHES: string[]` (sorted SHA-256 hex of each analyzed research address) and `SEED_SOURCE: string`.

- [ ] **Step 1: Copy the research files.** `cp ~/mood_mirror/packages/engine/genis-result.json ~/mood_mirror/packages/engine/genis-token-result.json packages/engine/`, then `git status` shows no new tracked files (they are ignored).
- [ ] **Step 2: Write the failing tests** in `aggregate.test.ts`:
  - `seed reproduces today's constants`: `aggregateFrom(SEED_ROWS,"pump")` deep-equals the pump object in Global Constraints, and `"newPool"` equals the new-pool object (no `fromWebsite` key).
  - `one website row adds one wallet`: `aggregateFrom([...SEED_ROWS, {pump:{medYes:-0.1,medNo:0.2,nYes:6,nNo:9},newPool:null,source:"website"}],"pump")` has `wallets === 56`, `nYes === 1444`, `fromWebsite === 1`; the new-pool `wallets` stays 52.
  - `seed has no addresses`: no string in `JSON.stringify(SEED_ROWS)` matches `/[1-9A-HJ-NP-Za-km-z]{32,44}/`; `RESEARCH_WALLET_HASHES.length === 67`, and each entry matches `/^[0-9a-f]{64}$/`.
- [ ] **Step 3: Run** `npm test -w packages/engine`. Expect FAIL (`aggregateFrom` is not defined).
- [ ] **Step 4: Implement** the types and the two functions in `aggregate.ts`. Extend `scripts/aggregate.ts` to also write `src/aggregate-seed.ts` (rows shuffled with a fixed seed so regeneration is stable; hashes via `node:crypto` `createHash("sha256")` over every `ok*` wallet address, sorted). Run `cd packages/engine && npx tsx scripts/aggregate.ts genis-result.json genis-token-result.json`.
- [ ] **Step 5: Run** `npm test -w packages/engine && npm run typecheck -w packages/engine`. Expect PASS. `aggregate-data.ts` must be unchanged by the regeneration (`git diff --stat` shows only `aggregate-seed.ts` and the sources).
- [ ] **Step 6: Commit** `feat(engine): per-wallet aggregate rows and a committed research seed`.

### Task 2: Engine: `decidePanel` takes the aggregate

**Files:**
- Modify: `packages/engine/src/panel.ts` (`PanelInput`, `coldStartLine`)
- Delete: `packages/engine/src/aggregate-data.ts` (replace imports; drop the generation from `scripts/aggregate.ts`)
- Test: `packages/engine/test/panel.test.ts`

**Interfaces:**
- Consumes: `aggregateFrom` and `SEED_ROWS` (Task 1).
- Produces: `PanelInput` gains `aggregates: { pump: Aggregate; newPool: Aggregate }` (required). `export const SEED_AGGREGATES = { pump: aggregateFrom(SEED_ROWS,"pump"), newPool: aggregateFrom(SEED_ROWS,"newPool") }` in `aggregate.ts`, which existing tests and callers use.

- [ ] **Step 1: Failing test** `cold start details mention website users`: with `aggregates.pump.fromWebsite = 3` and `wallets = 58`, the cold-start line text contains "Across the 58 traders", and its `details` contain "55 from our research runs, 3 from website users". With `fromWebsite` absent, `details` contain no "website".
- [ ] **Step 2: Run** `npm test -w packages/engine`. Expect FAIL.
- [ ] **Step 3: Implement.** Thread `aggregates` through `decidePanel` → `signalLine` → `coldStartLine`. Update every existing test and caller to pass `SEED_AGGREGATES`. Existing cold-start text is unchanged when `fromWebsite` is absent.
- [ ] **Step 4: Run** `npm test && npm run typecheck` (whole repo, which catches the API caller). Expect PASS.
- [ ] **Step 5: Commit** `refactor(engine): decidePanel takes the aggregate; source split in details`.

### Task 3: API: `POST /contribute/:wallet` and its storage

**Files:**
- Modify: `apps/api/src/db.ts` (table, column migration, prepared statements)
- Create: `apps/api/src/contribute.ts` (`contribute()` logic, pure over the db)
- Modify: `apps/api/src/app.ts` (route, CORS `POST`, guard), `apps/api/src/server.ts` (default `ALLOWED_ORIGINS` adds `https://ar0da.github.io`; wiring)
- Test: `apps/api/test/contribute.test.ts`

**Interfaces:**
- Consumes: `RESEARCH_WALLET_HASHES` (Task 1), `Profile` (`stats.pump`, `stats.newPool`, `isBot`).
- Produces:
  - Table `aggregate_contributions(id INTEGER PRIMARY KEY, day TEXT NOT NULL, source TEXT NOT NULL, pump_med_yes REAL, pump_med_no REAL, pump_n_yes INTEGER, pump_n_no INTEGER, new_pool_med_yes REAL, new_pool_med_no REAL, new_pool_n_yes INTEGER, new_pool_n_no INTEGER)`. Add `profiles.contributed_at INTEGER` with an `ALTER TABLE … ADD COLUMN` guarded by a `PRAGMA table_info` check.
  - `contribute(db, wallet: string, nowMs: number): ContributeResult`, where `type ContributeResult = { status: 200; added: true } | { status: 200; added: false; reason: "research_wallet" | "not_enough_data" } | { status: 404 } | { status: 409 } | { status: 429 }`
  - `readWebsiteRows(db): WalletRow[]` (for Task 4).
  - `AppDeps` gains `contribute: (wallet: string) => ContributeResult` and `websiteOrigin: string`.

- [ ] **Step 1: Failing tests** in `contribute.test.ts` (in-memory DB as in `jobs.test.ts`; a ready-profile fixture as in `api.test.ts`):
  - `no ready profile → 404`.
  - `first contribution → 200 added, row has no wallet`: `SELECT * FROM aggregate_contributions` has 1 row, and no column value equals the wallet.
  - `second time → 409`.
  - `contributed_at survives a rebuild`: contribute, run the same upsert the job worker uses to save a rebuilt profile, then contribute → 409.
  - `research wallet → 200 not added`: a fixture wallet whose SHA-256 is injected into the hash set → `reason: "research_wallet"`, 0 rows.
  - `bot or insufficient → not added`: `isBot: true` → `not_enough_data`; both stats with `nYes 4` → `not_enough_data`; only pump sufficient → a row with `new_pool_*` NULL.
  - `daily cap → 429`: with 300 rows for today's `day`, the next → 429.
  - Route tests (via `createApp`): missing or other `Origin` → 403; `Content-Type: text/plain` → 403; a correct origin + JSON → 200. An OPTIONS preflight from `https://ar0da.github.io` with `Access-Control-Request-Method: POST` → allowed; from `https://evil.example` → no allow-origin header.
- [ ] **Step 2: Run** `npm test -w apps/api`. Expect FAIL.
- [ ] **Step 3: Implement.** The profile-save upsert in `jobs.ts`/`db.ts` must not overwrite `contributed_at` (use `INSERT … ON CONFLICT(wallet) DO UPDATE SET json=excluded.json, built_at=excluded.built_at`). Retention deletes the profile row and with it `contributed_at`; that is accepted (spec option A). Insert the row and set `contributed_at` in one transaction.
- [ ] **Step 4: Run** `npm test -w apps/api && npm run typecheck -w apps/api`. Expect PASS.
- [ ] **Step 5: Commit** `feat(api): POST /contribute for consenting website users (D11)`.

### Task 4: API: live aggregate in `/panel`

**Files:**
- Modify: `apps/api/src/server.ts`, `apps/api/src/app.ts`
- Test: `apps/api/test/api.test.ts`

**Interfaces:**
- Consumes: `readWebsiteRows` (Task 3), `aggregateFrom`, `SEED_ROWS` (Task 1), `PanelInput.aggregates` (Task 2).
- Produces: `AppDeps.aggregates: () => { pump: Aggregate; newPool: Aggregate }`. The server caches the value in memory and recomputes it after each `added: true` contribution and on boot.

- [ ] **Step 1: Failing test** `panel cold start uses live aggregate`: deps whose `aggregates()` returns pump `wallets: 56, fromWebsite: 1` → the `/panel` cold-start text contains "Across the 56 traders".
- [ ] **Step 2: Run.** Expect FAIL.
- [ ] **Step 3: Implement** the wiring. The `/contribute` route response includes `{ added, reason?, wallets: { pump, newPool } }` from the fresh aggregate, so the site can show "You're trader #N".
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expect PASS.
- [ ] **Step 5: Commit** `feat(api): cold-start line uses research + website aggregate`.

### Task 5: Website (`apps/web`)

**Files:**
- Create: `apps/web/package.json` (`build`, `test`, `typecheck`, like the extension), `apps/web/build.mjs` (esbuild; `MM_API_URL` is required and must be https in production, as in the extension's `build-config.mjs`), `apps/web/tsconfig.json`, `apps/web/src/index.html`, `apps/web/src/main.ts`, `apps/web/src/lib/share.ts`, `apps/web/src/lib/address.ts`, `apps/web/src/styles.css`
- Test: `apps/web/test/share.test.ts`, `apps/web/test/address.test.ts`, `apps/web/test/flow.test.ts`

**Interfaces:**
- Consumes: `GET /profile/:wallet` (200 profile, 202 `{status:"building",step}`, 400, 503), `POST /contribute/:wallet` (Task 3/4), `miniProfile` from `@mood-mirror/engine/panel` (the same rendering data the popup uses).
- Produces:
  - `normalizeAddress(input: string): string | null`: trim; return the address if it is base58 with 32–44 chars, else null.
  - `shareText(profile: Profile): string`: the headline from `miniProfile`'s strongest personal comparison, in consumer language, for example "When I bought after a pump I was usually down 56% a month later. Other buys: up 45%." Fallback when there is no personal verdict: "I checked my own Solana trading habits with Mood Mirror." Always at most 230 chars.
  - `shareUrl(profile: Profile, siteUrl: string): string`: `https://x.com/intent/post?text=<enc>&url=<siteUrl>?address=<wallet>`.
  - `loadProfile(api: string, wallet: string, fetchFn, sleepFn): AsyncGenerator<ViewState>`, with `type ViewState = {kind:"building"; step: string|null} | {kind:"ready"; profile: Profile} | {kind:"error"; message: string}`. It polls every 3 s and gives up after 3 min.

- [ ] **Step 1: Failing tests:**
  - `normalizeAddress`: `"  1y3V…(full demo address)\n"` → the trimmed address; `"0xabc…"` → null; `""` → null.
  - `shareText` for the 1y3V fixture profile contains "down 56%" and "up 45%", has no "median" or "n=", and is ≤ 230 chars; a no-verdict profile → the fallback line.
  - `shareUrl` encodes the text and includes `?address=<wallet>`.
  - `profile 202 → building state`: a fake fetch returning 202 then 200 yields `building` then `ready`; a fake fetch that is always 202 yields `error` after the 3-min mark (fake clock).
- [ ] **Step 2: Run** `npm test -w apps/web`. Expect FAIL.
- [ ] **Step 3: Implement** the libs, then `main.ts` and `index.html`:
  - Empty, building, ready and error states as in the spec.
  - The consent checkbox is **unticked** by default; the "Count me" button is disabled until it is ticked. The button sends `fetch(api+"/contribute/"+w, {method:"POST", headers:{"Content-Type":"application/json"}, body:"{}"})` and shows "Added. You're one of N traders now." / "Already counted in our research data." / "Already counted." (409).
  - "Share on X" with the address note; links to the Chrome Web Store, the README and `privacy-website.md`.
  - `og:*` and `twitter:card=summary_large_image` meta with `og:image` = `og.png`.
  - Reuse the extension's colors and orb from `apps/extension/src` CSS.
- [ ] **Step 4: Run** `npm test -w apps/web && npm run typecheck -w apps/web && MM_API_URL=https://mood-mirrorapi-production.up.railway.app npm run build -w apps/web`. Expect PASS, and `apps/web/dist/index.html` exists. Open `dist/index.html` against a **local** API (`npm run dev -w apps/api` with `ALLOWED_ORIGINS` including the local origin) and check the four states by hand.
- [ ] **Step 5: Commit** `feat(web): profile website with consent and Share on X`.

### Task 6: Deploy, share image, privacy and docs

**Files:**
- Create: `.github/workflows/pages.yml` (on push to `main` with paths `apps/web/**` and `packages/engine/src/**`, plus `workflow_dispatch`; Node 24; `npm ci`; build `apps/web` with `MM_API_URL=https://mood-mirrorapi-production.up.railway.app`; `actions/upload-pages-artifact` from `apps/web/dist`; `actions/deploy-pages`)
- Create: `apps/web/src/og.html` and `apps/web/src/og.png` (1200×630; rendered once with headless Chrome as in `apps/extension/store/SUBMIT.md` for the promo tile)
- Create: `docs/privacy-website.md` (content as in the spec's Privacy section)
- Modify: `docs/privacy.md` (add one line: "Website users can choose to contribute; extension users never do."), `docs/decisions.md` D11 (add once-per-profile-lifetime, the 300/day cap, the origin + JSON guard, research-wallet exclusion), `README.md` (a "Website" link under Demo; remove nothing), `docs/plans/2026-12-05-mood-mirror-implementation.md` (M9 status)

- [ ] **Step 1: Validate the workflow** with `npx --yes action-validator .github/workflows/pages.yml` (or, if unavailable, `python3 -c "import yaml,sys;yaml.safe_load(open(sys.argv[1]))" .github/workflows/pages.yml`). Expect no errors.
- [ ] **Step 2: Render og.png** and check it is 1200×630 (`sips -g pixelWidth -g pixelHeight`), then look at it.
- [ ] **Step 3: Write the docs.** `grep -n "extension users never" docs/privacy.md` finds the new line, and `privacy-website.md` states "no address", "kept indefinitely", "cannot be removed on request".
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run check-secrets`. Expect all PASS.
- [ ] **Step 5: Commit** `feat(web): Pages deploy, share image, website privacy notice`.

**Owner, after the tasks (not the implementer):** enable Pages (Settings › Pages › Source: GitHub Actions); make sure Railway's `ALLOWED_ORIGINS` variable includes `https://ar0da.github.io`; approve the push (this redeploys the API); E2E on the live site with 1y3V (expect "Already counted in our research data").
