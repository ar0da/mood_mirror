// MAIN world, document_start. Finds the connected wallet's PUBLIC address and posts it to the content script.
// Read-only: it reads `accounts` and subscribes to the wallet's own "change" event; it never calls connect, sign or any
// other wallet method, and never touches a transaction (SPEC decision 9).
// Wallet Standard: the app dispatches "wallet-standard:app-ready" with { register }, wallets dispatch
// "wallet-standard:register-wallet" with a callback. Both orders are handled. Fallback: window.phantom.solana.publicKey.

interface StdAccount { address?: string }
interface StdWallet {
  accounts?: readonly StdAccount[];
  features?: Record<string, { on?: (ev: string, l: (p: { accounts?: readonly StdAccount[] }) => void) => () => void } | undefined>;
}

(() => {
  let last: string | null = null;
  const post = (address: string | undefined | null) => {
    if (!address || address === last) return;
    last = address;
    window.postMessage({ source: "mood-mirror", type: "wallet", address }, location.origin);
  };
  const consider = (w: StdWallet) => {
    post(w.accounts?.[0]?.address);
    w.features?.["standard:events"]?.on?.("change", (p) => post(p.accounts?.[0]?.address));
  };
  const api = {
    register: (...wallets: StdWallet[]) => {
      wallets.forEach(consider);
      return () => {};
    },
  };
  window.addEventListener("wallet-standard:register-wallet", ((e: CustomEvent<(a: typeof api) => void>) => {
    try { e.detail?.(api); } catch { /* a wallet's own error must not break the page */ }
  }) as EventListener);
  try {
    window.dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: api }));
  } catch { /* ignore */ }

  // Fallback for wallets that only expose the legacy provider. publicKey is set once the user has connected.
  const poll = () => {
    try {
      const pk = (window as { phantom?: { solana?: { publicKey?: { toBase58?: () => string } } } }).phantom?.solana?.publicKey;
      post(pk?.toBase58?.());
    } catch { /* ignore */ }
  };
  setInterval(poll, 2000);
})();
