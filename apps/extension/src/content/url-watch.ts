// jup.ag is a SPA: watch client-side URL changes. Navigation API events when available (fast), plus polling as the
// fallback (the isolated world may not see every pushState). The callback fires for the current URL, then only on change.

interface NavigationLike {
  addEventListener(type: string, l: () => void): void;
  removeEventListener(type: string, l: () => void): void;
}
export interface WatchOptions {
  getHref?: () => string;
  intervalMs?: number;
  navigation?: NavigationLike | null;
}

export function watchUrl(cb: (url: string) => void, opts: WatchOptions = {}): () => void {
  const getHref = opts.getHref ?? (() => location.href);
  const nav = opts.navigation !== undefined ? opts.navigation : ((globalThis as { navigation?: NavigationLike }).navigation ?? null);
  let last: string | null = null;
  const check = () => {
    const href = getHref();
    if (href !== last) {
      last = href;
      cb(href);
    }
  };
  // currententrychange fires before the URL is visible to some readers; check on the next microtask too.
  const onNav = () => {
    check();
    queueMicrotask(check);
  };
  nav?.addEventListener("currententrychange", onNav);
  const timer = setInterval(check, opts.intervalMs ?? 500);
  check();
  return () => {
    clearInterval(timer);
    nav?.removeEventListener("currententrychange", onNav);
  };
}
