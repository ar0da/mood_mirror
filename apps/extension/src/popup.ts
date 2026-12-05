// Minimal popup (M2): shows the active wallet and where it came from (pasted here or detected on jup.ag), lets the
// user paste another one, switch between the saved pasted and detected wallets, or clear them all.
// The trader type, strongest stat and skip history come in M3c/M3d.
import { isSolanaAddress, shortAddress } from "./lib/address.ts";
import { miniProfile } from "@mood-mirror/engine/panel";
import type { Profile } from "@mood-mirror/engine/pipeline";
import { readDecisions } from "./lib/skips.ts";
import { clearWallets, pasteWallet, switchTo, WALLET_KEYS, type WalletSource, type WalletState } from "./lib/wallet-store.ts";

const $ = (id: string) => document.getElementById(id)!;

function switchRow(s: WalletState, source: WalletSource, label: string): HTMLElement | null {
  const w = source === "pasted" ? s.pastedWallet : s.detectedWallet;
  if (!isSolanaAddress(w) || w === s.wallet) return null;
  const row = document.createElement("div");
  row.className = "row";
  const text = document.createElement("span");
  text.textContent = `${label}: `;
  const code = document.createElement("code");
  code.textContent = shortAddress(w);
  const use = document.createElement("button");
  use.textContent = "Use";
  use.addEventListener("click", async () => {
    const patch = switchTo(s, source);
    if (patch) await chrome.storage.local.set(patch);
    await show();
  });
  row.append(text, code, " ", use);
  return row;
}

/** "Are you sure?" decisions, newest first (hidden while MM_INTERSTITIAL is off, as in the v0.1 store build). */
async function showDecisions() {
  const box = $("decisions");
  if (!MM_INTERSTITIAL) { box.replaceChildren(); return; }
  const { skips } = (await chrome.storage.local.get("skips")) as { skips?: unknown };
  const list = readDecisions(skips);
  const h = document.createElement("h2");
  const nSkip = list.filter((r) => r.decision === "skip").length;
  h.textContent = `Your "Are you sure?" decisions: ${nSkip} skipped, ${list.length - nSkip} bought anyway`;
  const ul = document.createElement("ul");
  for (const r of list.slice(0, 10)) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = `${new Date(r.ts).toLocaleString()} · ${shortAddress(r.mint)} · ${r.decision === "skip" ? "skipped" : "bought anyway"}`;
    ul.append(li);
  }
  box.replaceChildren(h, ...(list.length ? [ul] : []));
}

async function show() {
  void showDecisions();
  const s = (await chrome.storage.local.get([...WALLET_KEYS])) as WalletState;
  const wallet = isSolanaAddress(s.wallet) ? s.wallet : null;
  $("current").textContent = wallet ? shortAddress(wallet) : "none";
  $("source").textContent = wallet && s.walletSource ? `(${s.walletSource})` : "";
  $("status").textContent = "";
  const rows = [switchRow(s, "pasted", "Pasted"), switchRow(s, "detected", "Detected")].filter((r) => r != null);
  $("switch").replaceChildren(...rows);
  $("mini").replaceChildren();
  if (!wallet) return;
  const r = (await chrome.runtime.sendMessage({ type: "profile", wallet }).catch(() => null)) as
    | { status: "ready"; profile: Profile } | { status: "building" } | null;
  $("status").textContent = r?.status === "ready" ? "· profile ready" : r?.status === "building" ? "· building your profile (~30s)" : "· API unreachable";
  if (r?.status === "building") setTimeout(() => void show(), 5_000);
  if (r?.status !== "ready" || r.profile.wallet !== wallet) return;
  const m = miniProfile(r.profile);
  const label = document.createElement("div");
  label.className = "label";
  label.textContent = m.label;
  const line = document.createElement("div");
  line.textContent = m.line;
  const meta = document.createElement("div");
  meta.className = "muted";
  meta.textContent = `${r.profile.buyCount} buys analyzed · Data by CoinGecko API`;
  $("mini").replaceChildren(label, line, meta);
}

$("save").addEventListener("click", async () => {
  const v = ($("addr") as HTMLInputElement).value.trim();
  if (!isSolanaAddress(v)) {
    $("err").textContent = "That does not look like a Solana address.";
    return;
  }
  $("err").textContent = "";
  await chrome.storage.local.set(pasteWallet(v));
  await show();
});
$("clear").addEventListener("click", async () => {
  await chrome.storage.local.remove(clearWallets());
  await show();
});
void show();
