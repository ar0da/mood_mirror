// Minimal popup (M2): shows the active wallet and where it came from (pasted here or detected on jup.ag), lets the
// user paste another one, switch between the saved pasted and detected wallets, or clear them all.
// The trader type, strongest stat and skip history come in M3c/M3d.
import { isSolanaAddress, shortAddress } from "./lib/address.ts";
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

async function show() {
  const s = (await chrome.storage.local.get([...WALLET_KEYS])) as WalletState;
  const wallet = isSolanaAddress(s.wallet) ? s.wallet : null;
  $("current").textContent = wallet ? shortAddress(wallet) : "none";
  $("source").textContent = wallet && s.walletSource ? `(${s.walletSource})` : "";
  $("status").textContent = "";
  const rows = [switchRow(s, "pasted", "Pasted"), switchRow(s, "detected", "Detected")].filter((r) => r != null);
  $("switch").replaceChildren(...rows);
  if (!wallet) return;
  const r = await chrome.runtime.sendMessage({ type: "profile", wallet }).catch(() => null);
  $("status").textContent = r === "ready" ? "· profile ready" : r === "building" ? "· building your profile (~30s)" : "· API unreachable";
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
