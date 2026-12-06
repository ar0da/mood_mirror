// Content script (isolated world) on jup.ag: follows the buy token in the URL, asks the user to confirm a detected wallet,
// and shows the passive panel. All API calls go through the background (D4). It never touches the swap itself; the
// interstitial layer stays off until M3d knows the swap button (interstitial.ts), and in any build with
// MM_INTERSTITIAL off (the v0.1 store build, D9).
import type { PanelPayload } from "@mood-mirror/engine/panel";
import { isSolanaAddress, shortAddress } from "./lib/address.ts";
import { pollWhileBuilding } from "./lib/api-client.ts";
import { parseJupRoute } from "./lib/route.ts";
import { installSwapGuard, SWAP_BUTTON_SELECTOR } from "./content/interstitial.ts";
import { MirrorUi } from "./content/ui.ts";
import { watchUrl } from "./content/url-watch.ts";
import { listenWallet } from "./content/wallet-bridge.ts";
import { addDecision, readDecisions, type DecisionRecord } from "./lib/skips.ts";
import { confirmDetected, onWalletDetected, WALLET_KEYS, type WalletState } from "./lib/wallet-store.ts";

interface Stored { wallet?: string }

const ui = new MirrorUi({ devPreview: MM_DEV && MM_INTERSTITIAL });
let wallet: string | null = null;
let mint: string | null = null;
let reqId = 0;
let lastPayload: PanelPayload | null = null;
let warned = false;

async function askPanel(w: string | null, m: string): Promise<PanelPayload | null> {
  try {
    return (await chrome.runtime.sendMessage({ type: "panel", wallet: w, mint: m })) ?? null;
  } catch (e) {
    if (!warned) { console.warn("[Mood Mirror] background unavailable", e); warned = true; }
    return null;
  }
}

async function refresh() {
  const my = ++reqId;
  lastPayload = null;
  if (!mint) { ui.setPayload(null); return; }
  const m = mint, w = wallet;
  const p = await askPanel(w, m);
  if (my !== reqId) return; // the token or the wallet changed meanwhile
  lastPayload = p;
  ui.setPayload(p); // null (API down) hides the panel quietly
  if (p?.status === "building") {
    await pollWhileBuilding(() => askPanel(w, m), (np) => {
      if (my !== reqId) return;
      lastPayload = np;
      ui.setPayload(np);
    }, { isCancelled: () => my !== reqId });
  }
}

async function onDetected(address: string) {
  // Read fresh: the popup may have pasted, switched or cleared since this page loaded.
  const s = (await chrome.storage.local.get([...WALLET_KEYS])) as WalletState;
  const action = onWalletDetected(s, address);
  if (action.kind === "remember") { void chrome.storage.local.set(action.patch); return; }
  if (action.kind === "none") return;
  ui.setConfirm({
    address,
    label: shortAddress(address),
    onYes: () => {
      ui.setConfirm(null);
      // The background warms the profile when the stored wallet changes (profile ready before a token is picked).
      void chrome.storage.local.set(confirmDetected(address));
    },
    onOther: () => {
      ui.setConfirm(null);
      void chrome.storage.local.set({ dismissedWallets: [...(s.dismissedWallets ?? []), address] });
      ui.setNote("Open the Mood Mirror popup (toolbar icon) to paste the address you want to analyze.");
      setTimeout(() => ui.setNote(null), 8000);
    },
  });
}

async function recordDecision(p: PanelPayload, decision: DecisionRecord["decision"]) {
  const { skips } = (await chrome.storage.local.get("skips")) as { skips?: unknown };
  // `wallet` is the one the payload was asked for: a wallet change clears lastPayload before the guard can use it.
  const r: DecisionRecord = { mint: p.mint, wallet, ts: new Date().toISOString(), decision, amountUsd: null };
  await chrome.storage.local.set({ skips: addDecision(readDecisions(skips), r) });
}

async function main() {
  const s = (await chrome.storage.local.get("wallet")) as Stored;
  wallet = isSolanaAddress(s.wallet) ? s.wallet : null;

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.wallet) return;
    const nw = changes.wallet.newValue;
    wallet = isSolanaAddress(nw) ? nw : null;
    void refresh();
  });
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "panel-state" && msg.state === "waking" && msg.mint === mint && !lastPayload) ui.setLoading("waking");
  });

  listenWallet((a) => void onDetected(a));
  watchUrl((href) => {
    const next = parseJupRoute(href).buyMint;
    if (next === mint) return;
    mint = next;
    ui.setPayload(null, { reopen: true });
    void refresh();
  });
  installSwapGuard(document, {
    // MM_INTERSTITIAL off (v0.1 store build, D9) → no selector → no click listener at all.
    selector: MM_INTERSTITIAL ? SWAP_BUTTON_SELECTOR : null,
    getPayload: () => lastPayload,
    show: (p, d) => ui.showModal(p, d),
    onSkip: (p) => void recordDecision(p, "skip"),
    onBuyAnyway: (p) => void recordDecision(p, "buy_anyway"),
  });
}

void main();
