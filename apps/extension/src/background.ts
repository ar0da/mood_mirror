// MV3 service worker: the only place that talks to the Mood Mirror API (D4: CORS, no extra host permission).
// It never sees or holds the CoinGecko key; the API does (SPEC decision 10).
import { isSolanaAddress } from "./lib/address.ts";
import { ApiClient } from "./lib/api-client.ts";

const api = new ApiClient(MM_API_URL);

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "panel" && isSolanaAddress(msg.mint)) {
    const tabId = sender.tab?.id;
    const w = isSolanaAddress(msg.wallet) ? msg.wallet : null;
    const onWaking = () => {
      if (tabId != null) chrome.tabs.sendMessage(tabId, { type: "panel-state", state: "waking", mint: msg.mint }).catch(() => {});
    };
    api.panel(w, msg.mint, onWaking).then(sendResponse, () => sendResponse(null));
    return true; // async response
  }
  if (msg?.type === "profile" && isSolanaAddress(msg.wallet)) {
    api.profile(msg.wallet).then(sendResponse, () => sendResponse(null)); // popup: status + profile for the mini-profile
    return true;
  }
  if (msg?.type === "priceChange" && isSolanaAddress(msg.mint) && Number.isInteger(msg.since)) {
    api.priceChange(msg.mint, msg.since).then(sendResponse, () => sendResponse(null)); // popup: a skip's move since
    return true;
  }
  return false;
});

// Warm the profile as soon as a wallet is confirmed (content script) or pasted (popup), before any token is selected,
// so it is ready by the time the user picks one. The build runs on the API; one request starts it.
chrome.storage.onChanged.addListener((changes, area) => {
  const w = changes.wallet?.newValue;
  if (area === "local" && isSolanaAddress(w)) void api.warmProfile(w);
});
