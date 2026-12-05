// Isolated-world side of wallet detection. The MAIN-world script (wallet-main.ts) posts the public address with
// window.postMessage; any page script could post the same shape, so only well-formed base58 addresses from this window
// and this origin are accepted, and the user still confirms the address before anything is analyzed (SPEC A).
import { isSolanaAddress } from "../lib/address.ts";

export const WALLET_MESSAGE_SOURCE = "mood-mirror";

interface MessageLike {
  source: unknown;
  origin: string;
  data: unknown;
}

export function parseWalletMessage(ev: MessageLike, self: Window, origin: string): string | null {
  if (ev.source !== self || ev.origin !== origin) return null;
  const d = ev.data as { source?: unknown; type?: unknown; address?: unknown } | null;
  if (!d || typeof d !== "object" || d.source !== WALLET_MESSAGE_SOURCE || d.type !== "wallet") return null;
  return isSolanaAddress(d.address) ? d.address : null;
}

/** Calls cb with each detected address (deduplicated by the caller). Returns an unsubscribe function. */
export function listenWallet(cb: (address: string) => void): () => void {
  const onMessage = (ev: MessageEvent) => {
    const a = parseWalletMessage(ev, window, location.origin);
    if (a) cb(a);
  };
  window.addEventListener("message", onMessage);
  return () => window.removeEventListener("message", onMessage);
}
