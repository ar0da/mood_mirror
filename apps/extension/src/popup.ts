// Minimal popup (M2): shows the stored wallet, lets the user paste another one (the fallback when no wallet is
// detected) or forget it. The trader type, strongest stat and skip history come in M3.
import { isSolanaAddress, shortAddress } from "./lib/address.ts";

const $ = (id: string) => document.getElementById(id)!;

async function show() {
  const { wallet } = (await chrome.storage.local.get("wallet")) as { wallet?: string };
  $("current").textContent = wallet ? shortAddress(wallet) : "none";
  $("status").textContent = "";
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
  await chrome.storage.local.set({ wallet: v });
  await show();
});
$("clear").addEventListener("click", async () => {
  await chrome.storage.local.remove("wallet");
  await show();
});
void show();
