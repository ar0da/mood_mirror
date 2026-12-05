// Which wallet the panel analyzes, kept in chrome.storage.local. Two saved addresses: the one pasted in the popup and
// the one detected on jup.ag (after the user confirmed it). `wallet` is the active one; the background warms its
// profile whenever it changes. A pasted address is a deliberate choice, so detection never overwrites it: the connected
// wallet is only remembered, and the user switches in the popup. Clear forgets everything, dismissed wallets included.
import { isSolanaAddress } from "./address.ts";

export type WalletSource = "pasted" | "detected";
export interface WalletState {
  wallet?: string;
  walletSource?: WalletSource;
  pastedWallet?: string;
  detectedWallet?: string;
  dismissedWallets?: string[];
}
export type WalletPatch = Partial<Omit<WalletState, "dismissedWallets">>;
export type DetectAction = { kind: "none" } | { kind: "ask" } | { kind: "remember"; patch: WalletPatch };

export const WALLET_KEYS = ["wallet", "walletSource", "pastedWallet", "detectedWallet", "dismissedWallets"] as const;

/** What to do when the page reports a connected wallet. */
export function onWalletDetected(s: WalletState, address: string): DetectAction {
  if (s.dismissedWallets?.includes(address)) return { kind: "none" };
  if (s.walletSource === "pasted") {
    return s.detectedWallet === address ? { kind: "none" } : { kind: "remember", patch: { detectedWallet: address } };
  }
  return s.wallet === address ? { kind: "none" } : { kind: "ask" };
}

export const confirmDetected = (address: string): WalletPatch =>
  ({ wallet: address, walletSource: "detected", detectedWallet: address });

export const pasteWallet = (address: string): WalletPatch =>
  ({ wallet: address, walletSource: "pasted", pastedWallet: address });

/** Makes the saved pasted or detected wallet active; null when that one is not saved. */
export function switchTo(s: WalletState, source: WalletSource): WalletPatch | null {
  const w = source === "pasted" ? s.pastedWallet : s.detectedWallet;
  return isSolanaAddress(w) ? { wallet: w, walletSource: source } : null;
}

/** Storage keys to remove: after this, detection asks again. */
export const clearWallets = (): string[] => [...WALLET_KEYS];
