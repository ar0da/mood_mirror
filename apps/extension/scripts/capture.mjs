// Reproducible Playwright capture script for Mood Mirror README screenshots,
// Chrome Web Store cold-start screenshot, and optional continuous demo video.
//
// Usage (from apps/extension):
//   npm run capture                     # screenshots only
//   npm run capture -- --video          # screenshots + docs/media/demo-raw.{webm,mp4} + demo-scenes.json
//   npm run capture -- --video --pace 16 # hold each scene at least 16s for narration
//   npm run capture -- --mint <MINT>    # pin a specific pumped token mint
//   npm run capture -- --headed         # run with a visible browser window
//
// Safety: uses a fake read-only Wallet Standard wallet that exposes only a public
// address and connect/events features. Every sign* or transaction feature throws.
// Never signs or submits a transaction.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT_DIR = path.resolve(__dirname, "..");
const REPO_DIR = path.resolve(EXT_DIR, "../..");
const DIST_DIR = path.join(EXT_DIR, "dist");
const MEDIA_DIR = path.join(REPO_DIR, "docs/media");
const STORE_COLD_START_PATH = path.join(EXT_DIR, "store/screenshots/03-cold-start.png");

const API_URL = (process.env.MM_API_URL || "https://mood-mirrorapi-production.up.railway.app").replace(/\/+$/, "");
const SOL_MINT = "So11111111111111111111111111111111111111112";

// Public demo wallets (see docs/e2e-checklist.md) and a deterministic 0-trade Solana address for cold-start.
const WALLET_WORSE = "1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w";
const WALLET_BETTER = "CcUZCrGPUgSzR2Uv4f2Tgw7PTeEjuG9AAZ1Jc6QqXpot";
const WALLET_COLD_START = "48e3yXnxacAxzbheyd4myKh6qKF29i4qSXbuNJwwhF4n";

const VIEWPORT = { width: 1280, height: 800 };

function parseArgs(argv) {
  const opts = { video: false, headed: false, mint: process.env.MM_MINT || null, paceSec: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--video") opts.video = true;
    else if (a === "--headed") opts.headed = true;
    else if (a === "--mint" && argv[i + 1]) opts.mint = argv[++i];
    else if (a.startsWith("--mint=")) opts.mint = a.slice("--mint=".length);
    else if (a === "--pace" && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (!Number.isFinite(n) || n <= 0) throw new Error(`Invalid --pace value: ${argv[i]}`);
      opts.paceSec = n;
    } else if (a.startsWith("--pace=")) {
      const raw = a.slice("--pace=".length);
      const n = Number(raw);
      if (!Number.isFinite(n) || n <= 0) throw new Error(`Invalid --pace value: ${raw}`);
      opts.paceSec = n;
    }
  }
  return opts;
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

/** Find a token currently up >20% in 24h whose pool is >24h old (so CcUZ…Xpot shows its green "better" panel). */
async function resolvePumpedToken(explicitMint) {
  if (explicitMint) {
    const ctx = await fetchJson(`${API_URL}/context/${explicitMint}`);
    if (!ctx.pumped) {
      throw new Error(`Token ${explicitMint} is not currently pumped (change24h=${ctx.change24h}).`);
    }
    return { mint: explicitMint, symbol: explicitMint.slice(0, 6), ctx };
  }

  const trending = await fetchJson("https://datapi.jup.ag/v1/assets/toptrending/24h");
  const list = Array.isArray(trending) ? trending : trending.assets || trending.tokens || [];
  const now = Date.now();
  const candidates = list
    .filter((t) => {
      const chg = t.stats24h?.priceChange ?? 0;
      const poolAgeMs = t.firstPool?.createdAt ? now - Date.parse(t.firstPool.createdAt) : 0;
      const liq = t.liquidity ?? 0;
      return chg >= 25 && chg <= 500 && poolAgeMs > 30 * 3600 * 1000 && liq >= 20_000;
    })
    .sort((a, b) => Math.abs((a.stats24h?.priceChange ?? 0) - 60) - Math.abs((b.stats24h?.priceChange ?? 0) - 60));

  for (const c of candidates.slice(0, 8)) {
    try {
      const ctx = await fetchJson(`${API_URL}/context/${c.id}`);
      if (ctx.pumped === true && ctx.isNewPool === false) {
        return { mint: c.id, symbol: c.symbol || c.id.slice(0, 6), ctx };
      }
    } catch {
      // try next candidate
    }
  }
  throw new Error("Could not find a currently pumped (>20% 24h, pool >24h old) token from jup.ag trending.");
}

async function ensureProfileReady(wallet, mint) {
  for (let i = 0; i < 40; i++) {
    const p = await fetchJson(`${API_URL}/panel?mint=${mint}&wallet=${wallet}`);
    if (p.status === "ready") return p;
    if (i === 0) console.log(`Warming API profile for ${wallet.slice(0, 4)}…${wallet.slice(-4)} (status=${p.status})…`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`Timed out waiting for API profile for ${wallet}`);
}

/**
 * Page init script: registers a fake read-only Wallet Standard wallet.
 * Exposes only a public address (with decoded 32-byte publicKey) and connect/disconnect/events.
 * Jupiter's Wallet Standard adapter requires solana:signTransaction / solana:signAndSendTransaction
 * keys to list the wallet, so those and any sign/transaction features are present ONLY as throwing
 * stubs that immediately throw and trip window.__mmSignAttempted. Nothing can ever be signed.
 */
function installFakeWalletScript({ initialAddress, walletName }) {
  const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  function decodeBase58(str) {
    const bytes = [0];
    for (const ch of str) {
      let carry = ALPHABET.indexOf(ch);
      if (carry < 0) throw new Error(`Invalid base58 character: ${ch}`);
      for (let i = 0; i < bytes.length; i++) {
        carry += bytes[i] * 58;
        bytes[i] = carry & 0xff;
        carry >>= 8;
      }
      while (carry > 0) {
        bytes.push(carry & 0xff);
        carry >>= 8;
      }
    }
    for (const ch of str) {
      if (ch === "1") bytes.push(0);
      else break;
    }
    const raw = new Uint8Array(bytes.reverse());
    if (raw.length === 32) return raw;
    const out = new Uint8Array(32);
    out.set(raw.slice(-32), Math.max(0, 32 - raw.length));
    return out;
  }

  const ICON =
    "data:image/svg+xml;base64," +
    btoa(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><radialGradient id="g" cx="35%" cy="30%" r="70%"><stop offset="0%" stop-color="#fff"/><stop offset="40%" stop-color="#a78bfa"/><stop offset="100%" stop-color="#141628"/></radialGradient></defs><circle cx="16" cy="16" r="14" fill="url(#g)" stroke="#fff" stroke-width="1.5"/></svg>',
    );

  const STORAGE_KEY = "__mm_demo_wallet_addr";
  let activeAddress = null;
  try {
    activeAddress = sessionStorage.getItem(STORAGE_KEY) || initialAddress || null;
  } catch {
    activeAddress = initialAddress || null;
  }
  let accounts = [];
  const listeners = new Set();

  const makeAccount = (address) =>
    Object.freeze({
      address,
      publicKey: decodeBase58(address),
      chains: ["solana:mainnet"],
      features: ["standard:connect", "standard:disconnect", "standard:events"],
    });

  const emitChange = () => {
    for (const l of listeners) {
      try {
        l({ accounts });
      } catch {
        // ignore listener errors
      }
    }
  };

  window.__mmSignAttempted = null;
  const rejectSign = (featureName) => () => {
    window.__mmSignAttempted = featureName;
    throw new Error(`Read-only fake wallet: ${featureName} is disabled and cannot sign.`);
  };

  const baseFeatures = {
    "standard:connect": {
      version: "1.0.0",
      connect: async () => {
        accounts = activeAddress ? [makeAccount(activeAddress)] : [];
        emitChange();
        return { accounts };
      },
    },
    "standard:disconnect": {
      version: "1.0.0",
      disconnect: async () => {
        accounts = [];
        emitChange();
      },
    },
    "standard:events": {
      version: "1.0.0",
      on: (event, listener) => {
        if (event === "change") listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    // Required keys for Jupiter's Wallet Standard adapter detection; every method unconditionally throws.
    "solana:signTransaction": {
      version: "1.0.0",
      supportedTransactionVersions: ["legacy", 0],
      signTransaction: rejectSign("solana:signTransaction"),
    },
    "solana:signAndSendTransaction": {
      version: "1.0.0",
      supportedTransactionVersions: ["legacy", 0],
      signAndSendTransaction: rejectSign("solana:signAndSendTransaction"),
    },
    "solana:signMessage": {
      version: "1.0.0",
      signMessage: rejectSign("solana:signMessage"),
    },
    "solana:signIn": {
      version: "1.0.0",
      signIn: rejectSign("solana:signIn"),
    },
  };

  const features = new Proxy(baseFeatures, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && !(prop in target) && /sign|transaction/i.test(prop)) {
        return {
          version: "1.0.0",
          [prop]: rejectSign(prop),
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  const wallet = {
    version: "1.0.0",
    name: walletName,
    icon: ICON,
    chains: ["solana:mainnet"],
    get accounts() {
      return accounts;
    },
    features,
  };

  const register = (api) => {
    try {
      api?.register?.(wallet);
    } catch {
      // ignore
    }
  };
  window.addEventListener("wallet-standard:app-ready", (ev) => register(ev.detail));
  try {
    window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: register }));
  } catch {
    // ignore
  }

  window.__mmDemoWallet = {
    setAddress(addr) {
      activeAddress = addr || null;
      try {
        if (activeAddress) sessionStorage.setItem(STORAGE_KEY, activeAddress);
        else sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
      accounts = activeAddress ? [makeAccount(activeAddress)] : [];
      emitChange();
    },
    disconnect() {
      accounts = [];
      emitChange();
    },
  };
}

// --- CDP helpers for Mood Mirror's closed Shadow DOM (#mood-mirror-root) ---

function getAttr(node, name) {
  if (!node.attributes) return null;
  for (let i = 0; i < node.attributes.length; i += 2) {
    if (node.attributes[i] === name) return node.attributes[i + 1];
  }
  return null;
}

function findNode(node, predicate) {
  if (predicate(node)) return node;
  for (const child of [...(node.children || []), ...(node.shadowRoots || [])]) {
    const hit = findNode(child, predicate);
    if (hit) return hit;
  }
  return null;
}

function collectVisibleText(node) {
  if (node.nodeName === "STYLE" || node.nodeName === "SCRIPT") return "";
  if (node.nodeType === 3) return node.nodeValue || "";
  return [...(node.children || []), ...(node.shadowRoots || [])].map(collectVisibleText).join(" ");
}

async function getMoodMirrorRoot(cdp) {
  const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
  return findNode(root, (n) => getAttr(n, "id") === "mood-mirror-root");
}

async function getPanelText(cdp) {
  const mm = await getMoodMirrorRoot(cdp);
  if (!mm) return "";
  return collectVisibleText(mm).replace(/\s+/g, " ").trim();
}

async function waitForPanelText(cdp, pattern, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    last = await getPanelText(cdp);
    if (pattern.test(last)) return last;
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Timed out waiting for Mood Mirror panel matching ${pattern}. Last text: "${last}"`);
}

async function clickPanelButton(page, cdp, dataKey, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const mm = await getMoodMirrorRoot(cdp);
    const btn = mm ? findNode(mm, (n) => getAttr(n, "data-k") === dataKey) : null;
    if (btn) {
      const box = await cdp.send("DOM.getBoxModel", { backendNodeId: btn.backendNodeId });
      const q = box.model.content;
      const cx = (q[0] + q[2] + q[4] + q[6]) / 4;
      const cy = (q[1] + q[3] + q[5] + q[7]) / 4;
      await page.mouse.click(cx, cy);
      return;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for Mood Mirror button [data-k="${dataKey}"]`);
}

async function assertNoSignAttempt(page) {
  const attempted = await page.evaluate(() => window.__mmSignAttempted ?? null).catch(() => null);
  if (attempted) {
    throw new Error(`SAFETY ABORT: sign/transaction feature "${attempted}" was invoked!`);
  }
}

async function dismissJupBanners(page) {
  // Dismiss optional promotional banners above the swap card if present so the form sits cleanly in frame.
  await page
    .evaluate(() => {
      const form = document.querySelector('input[name="fromValue"]')?.closest("form");
      const formTop = form ? form.getBoundingClientRect().top : 300;
      for (const btn of document.querySelectorAll("button")) {
        const r = btn.getBoundingClientRect();
        if (r.width > 0 && r.width <= 34 && r.height > 0 && r.height <= 34 && r.top > 56 && r.top < formTop && r.left > 400 && r.left < 1050) {
          if (btn.querySelector("svg") && !btn.innerText.trim()) btn.click();
        }
      }
    })
    .catch(() => {});
}

async function connectFakeWalletOnJup(page, walletName) {
  const connectBtns = page.getByRole("button", { name: /^Connect$/i });
  await connectBtns.last().waitFor({ state: "visible", timeout: 20_000 });
  await connectBtns.last().click();

  const demoBtn = page.getByRole("button", { name: new RegExp(walletName, "i") }).first();
  await demoBtn.waitFor({ state: "visible", timeout: 15_000 });
  await demoBtn.click();

  // Jupiter shows an upsell modal ("Continue to <WalletName>") for non-Jupiter wallets.
  const contBtn = page.getByRole("button", { name: new RegExp(`Continue to ${walletName}`, "i") });
  if (await contBtn.waitFor({ state: "visible", timeout: 3_000 }).then(() => true, () => false)) {
    await contBtn.click();
  }
}

async function getExtensionId(context) {
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 15_000 });
  const m = sw.url().match(/^chrome-extension:\/\/([^/]+)\//);
  if (!m) throw new Error(`Unexpected service worker URL: ${sw.url()}`);
  return m[1];
}

function findFfmpegBinary() {
  // Prefer system ffmpeg (has libx264 for universal MP4). Fall back to Playwright's bundled ffmpeg.
  try {
    const p = execFileSync("which", ["ffmpeg"], { encoding: "utf8" }).trim();
    if (p && fs.existsSync(p)) return { bin: p, hasH264: true };
  } catch {
    // not in PATH
  }
  const cacheDir = path.join(os.homedir(), "Library/Caches/ms-playwright");
  if (fs.existsSync(cacheDir)) {
    for (const entry of fs.readdirSync(cacheDir)) {
      if (!entry.startsWith("ffmpeg-")) continue;
      for (const candidate of ["ffmpeg-mac", "ffmpeg-linux", "ffmpeg"]) {
        const full = path.join(cacheDir, entry, candidate);
        if (fs.existsSync(full)) return { bin: full, hasH264: false };
      }
    }
  }
  return null;
}

function transcodeToMp4(webmPath, mp4Path) {
  const ff = findFfmpegBinary();
  if (!ff) {
    console.warn("ffmpeg not found; skipping MP4 conversion.");
    return false;
  }
  const args = ff.hasH264
    ? ["-y", "-i", webmPath, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", "-an", mp4Path]
    : ["-y", "-i", webmPath, "-c:v", "copy", "-an", mp4Path];
  execFileSync(ff.bin, args, { stdio: "pipe" });
  return true;
}

async function captureColdStartScreenshot(swapUrl, popupPath, headed) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mm-capture-cold-"));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: !headed,
    viewport: VIEWPORT,
    args: [`--disable-extensions-except=${DIST_DIR}`, `--load-extension=${DIST_DIR}`],
  });
  try {
    const extId = await getExtensionId(context);
    const page = context.pages()[0] || (await context.newPage());

    // Paste the 0-trade wallet in the extension popup (keeps jup.ag in the exact same unconnected "Connect" state as the original store screenshot).
    await page.goto(`chrome-extension://${extId}/${popupPath}`, { waitUntil: "domcontentloaded" });
    await page.locator("#addr").fill(WALLET_COLD_START);
    await page.locator("#save").click();
    await page.locator("#status.ready").waitFor({ state: "visible", timeout: 25_000 });

    await page.goto(swapUrl, { waitUntil: "domcontentloaded" });
    const cdp = await context.newCDPSession(page);
    await waitForPanelText(cdp, /Not enough of your own trades yet\..*Across the \d+ traders we analyzed/i, 25_000);
    await dismissJupBanners(page);
    await page.waitForTimeout(800);

    fs.mkdirSync(path.dirname(STORE_COLD_START_PATH), { recursive: true });
    await page.screenshot({ path: STORE_COLD_START_PATH });
    console.log(`Saved ${STORE_COLD_START_PATH}`);
  } finally {
    await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(path.join(DIST_DIR, "manifest.json"))) {
    throw new Error(`Missing ${path.join(DIST_DIR, "manifest.json")}. Build the extension first.`);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(DIST_DIR, "manifest.json"), "utf8"));
  const popupPath = manifest.action?.default_popup;
  if (!popupPath) throw new Error("manifest.json has no action.default_popup");

  const token = await resolvePumpedToken(opts.mint);
  const swapUrl = `https://jup.ag/swap?sell=${SOL_MINT}&buy=${token.mint}`;
  const pct = Math.round((token.ctx.change24h ?? 0) * 100);
  console.log(`Using pumped token: ${token.symbol} (${token.mint}, +${pct}% 24h)`);
  console.log(`Swap URL: ${swapUrl}`);

  // Pre-verify all 3 demo wallets have ready profiles on the live API.
  const worsePanel = await ensureProfileReady(WALLET_WORSE, token.mint);
  if (!worsePanel.interstitial) {
    throw new Error(`Expected interstitial=true for ${WALLET_WORSE} on ${token.mint}, got false.`);
  }
  await ensureProfileReady(WALLET_BETTER, token.mint);
  await ensureProfileReady(WALLET_COLD_START, token.mint);

  fs.mkdirSync(MEDIA_DIR, { recursive: true });

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mm-capture-main-"));
  const tmpVideoDir = opts.video ? fs.mkdtempSync(path.join(os.tmpdir(), "mm-capture-vid-")) : null;
  const pace = (ms) => (opts.video ? ms : Math.min(ms, 700));
  const WALLET_NAME = "Demo Wallet";

  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: !opts.headed,
    viewport: VIEWPORT,
    ...(opts.video ? { recordVideo: { dir: tmpVideoDir, size: VIEWPORT } } : {}),
    args: [`--disable-extensions-except=${DIST_DIR}`, `--load-extension=${DIST_DIR}`],
  });

  const recordingStart = Date.now();
  const scenes = [];
  const markScene = (id) => {
    const now = Date.now();
    scenes.push({ id, startMs: Math.max(0, now - recordingStart) });
    return now;
  };
  const paceMs = opts.paceSec ? Math.round(opts.paceSec * 1000) : null;
  const holdScene = async (page, sceneStartedAt, defaultMs, minWaitMs = 0) => {
    if (paceMs != null) {
      const remaining = Math.max(minWaitMs, paceMs - (Date.now() - sceneStartedAt));
      if (remaining > 0) await page.waitForTimeout(remaining);
    } else if (defaultMs > 0) {
      await page.waitForTimeout(pace(defaultMs));
    }
  };

  let recordedVideoPath = null;
  try {
    await context.addInitScript(installFakeWalletScript, {
      initialAddress: WALLET_WORSE,
      walletName: WALLET_NAME,
    });

    const extId = await getExtensionId(context);
    const popupUrl = `chrome-extension://${extId}/${popupPath}`;
    const page = context.pages()[0] || (await context.newPage());

    // 1. Open jup.ag swap URL for the pumped token and connect fake wallet 1y3V…Uy9w.
    const introStart = markScene("intro");
    await page.goto(swapUrl, { waitUntil: "domcontentloaded" });
    const cdp = await context.newCDPSession(page);
    await waitForPanelText(cdp, /This token is up \d+% today/i, 25_000);
    await dismissJupBanners(page);
    await page.waitForTimeout(pace(1200));

    await connectFakeWalletOnJup(page, WALLET_NAME);
    await assertNoSignAttempt(page);

    // Complete Mood Mirror's "Detected 1y3V…Uy9w — analyze?" confirmation.
    await waitForPanelText(cdp, /Detected 1y3V…Uy9w — analyze\?/i, 15_000);
    await holdScene(page, introStart, 1400, 1400);
    await clickPanelButton(page, cdp, "yes");

    // Wait for the amber "Heads-up" personal pump line.
    await waitForPanelText(cdp, /Heads-up.*Your history.*When you bought after a pump like this/i, 20_000);
    await dismissJupBanners(page);
    const panelStart = markScene("panel");
    await page.waitForTimeout(paceMs != null ? Math.max(2500, Math.round(paceMs * 0.5)) : pace(2500));

    // Screenshot 01: orange personal pump panel (wallet 1y3V…Uy9w).
    const shot01 = path.join(MEDIA_DIR, "01-panel-pump.png");
    await page.screenshot({ path: shot01 });
    console.log(`Saved ${shot01}`);

    // 2. Enter a tiny SOL amount so jup.ag enables the Swap button, then click Swap.
    const sellInput = page.locator('input[name="fromValue"], input[inputmode="decimal"]').first();
    await sellInput.waitFor({ state: "visible", timeout: 15_000 });
    await sellInput.click();
    await sellInput.fill("0.001");

    const swapBtn = page.locator('button[type="submit"][data-slot="asset-form-action"]');
    await page.waitForFunction(
      () => {
        const b = document.querySelector('button[type="submit"][data-slot="asset-form-action"]');
        return Boolean(b && !b.disabled && /swap/i.test(b.textContent || ""));
      },
      null,
      { timeout: 20_000 },
    );
    await holdScene(page, panelStart, 1500, 1500);

    // Verify Mood Mirror still has the Heads-up warning before clicking Swap so the guard intercepts it.
    await waitForPanelText(cdp, /Heads-up.*Your history/i, 5_000);
    await assertNoSignAttempt(page);

    await swapBtn.click();
    await waitForPanelText(cdp, /Are you sure\?.*Skip.*Buy anyway/i, 10_000);
    await assertNoSignAttempt(page);
    const interstitialStart = markScene("interstitial");
    await page.waitForTimeout(paceMs != null ? Math.max(2600, paceMs - 3000) : pace(2600));

    // Screenshot 02: "Are you sure?" interstitial modal.
    const shot02 = path.join(MEDIA_DIR, "02-are-you-sure.png");
    await page.screenshot({ path: shot02 });
    console.log(`Saved ${shot02}`);

    // Click "Skip" to cancel the swap click cleanly.
    await clickPanelButton(page, cdp, "skip");
    await holdScene(page, interstitialStart, 1400, 1400);
    await assertNoSignAttempt(page);

    // 3. Open popup.html in the same 1280x800 tab (keeps one continuous video stream with --video).
    await page.goto(popupUrl, { waitUntil: "domcontentloaded" });
    await page.locator("#status.ready").waitFor({ state: "visible", timeout: 15_000 });
    await page.locator("#decisions h2").waitFor({ state: "visible", timeout: 15_000 });
    const popupStart = markScene("popup");
    // Let the /price-change lookup for the skip finish and chart bar animations complete.
    await page.waitForTimeout(2000);

    // Ensure the skip list is in view if the popup is taller than 800px.
    const decisionsBox = await page.locator("#decisions").boundingBox();
    if (decisionsBox && decisionsBox.y + decisionsBox.height > VIEWPORT.height) {
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), Math.max(0, Math.ceil(decisionsBox.y + decisionsBox.height - VIEWPORT.height + 24)));
      await page.waitForTimeout(400);
    }

    // Screenshot 03: popup showing the skip from step 02 (clipped to popup width).
    const shot03 = path.join(MEDIA_DIR, "03-popup.png");
    await page.screenshot({ path: shot03, clip: { x: 0, y: 0, width: 320, height: 800 } });
    console.log(`Saved ${shot03}`);
    await holdScene(page, popupStart, 2500, 500);

    // 4. Return to jup.ag and switch the fake wallet to CcUZ…Xpot ("pump better").
    const personalStart = markScene("personal");
    await page.goto(swapUrl, { waitUntil: "domcontentloaded" });
    const cdp2 = await context.newCDPSession(page);
    await waitForPanelText(cdp2, /This token is up \d+% today/i, 25_000);
    await dismissJupBanners(page);
    await page.waitForTimeout(pace(1200));

    await page.evaluate((addr) => window.__mmDemoWallet.setAddress(addr), WALLET_BETTER);
    await assertNoSignAttempt(page);

    await waitForPanelText(cdp2, /Detected CcUZ…Xpot — analyze\?/i, 15_000);
    await page.waitForTimeout(pace(1400));
    await clickPanelButton(page, cdp2, "yes");

    await waitForPanelText(cdp2, /Your style.*This style has worked better for you/i, 20_000);
    await dismissJupBanners(page);
    await holdScene(page, personalStart, 3000, 3000);

    // Screenshot 04: green "Your style" pump-better panel (wallet CcUZ…Xpot).
    const shot04 = path.join(MEDIA_DIR, "04-panel-better.png");
    await page.screenshot({ path: shot04 });
    console.log(`Saved ${shot04}`);

    // 5. Hold on-screen for trust and outro narration when --pace is active.
    const trustStart = markScene("trust");
    await holdScene(page, trustStart, 0);

    const outroStart = markScene("outro");
    await holdScene(page, outroStart, 0);

    if (opts.video && page.video()) {
      recordedVideoPath = await page.video().path();
    }
  } finally {
    await context.close();
    if (recordedVideoPath && fs.existsSync(recordedVideoPath)) {
      const scenesOut = path.join(MEDIA_DIR, "demo-scenes.json");
      fs.writeFileSync(scenesOut, JSON.stringify(scenes, null, 2) + "\n");
      console.log(`Saved ${scenesOut}`);
      const webmOut = path.join(MEDIA_DIR, "demo-raw.webm");
      fs.copyFileSync(recordedVideoPath, webmOut);
      console.log(`Saved ${webmOut}`);
      const mp4Out = path.join(MEDIA_DIR, "demo-raw.mp4");
      if (transcodeToMp4(webmOut, mp4Out)) {
        console.log(`Saved ${mp4Out}`);
      }
    }
    if (tmpVideoDir) fs.rmSync(tmpVideoDir, { recursive: true, force: true });
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }

  // 5. Refresh apps/extension/store/screenshots/03-cold-start.png with live aggregate data.
  await captureColdStartScreenshot(swapUrl, popupPath, opts.headed);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
