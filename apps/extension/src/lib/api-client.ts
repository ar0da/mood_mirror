// Background-side client for the Mood Mirror API (D3, D4). Any failure resolves to null: the extension then hides the
// panel quietly and never gets in the way of the swap (Review Focus 5).
// The API sleeps when idle (Railway free plan): the first request after 10 minutes without a successful answer gets a
// 30 s timeout (8 s otherwise), one retry after a timeout or a 502/503, and `onWaking` fires once if nothing has
// answered after 1.5 s, so the panel can say "Waking up Mood Mirror…".
import type { PanelPayload } from "@mood-mirror/engine/panel";
import type { Profile } from "@mood-mirror/engine/pipeline";
import type { PriceChange } from "@mood-mirror/engine/price-change";

export interface ApiClientOptions {
  fetchImpl?: typeof fetch;
  coldTimeoutMs?: number;
  warmTimeoutMs?: number;
  idleMs?: number;
  wakingAfterMs?: number;
  cacheMs?: number;
}

interface Answer { status: number; body: unknown }

export class ApiClient {
  private lastOkAt: number | null = null;
  private cache = new Map<string, { at: number; payload: PanelPayload }>();
  private readonly o: Required<ApiClientOptions>;

  constructor(private readonly apiUrl: string, opts: ApiClientOptions = {}) {
    this.o = {
      fetchImpl: opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a)),
      coldTimeoutMs: opts.coldTimeoutMs ?? 30_000,
      warmTimeoutMs: opts.warmTimeoutMs ?? 8_000,
      idleMs: opts.idleMs ?? 10 * 60_000,
      wakingAfterMs: opts.wakingAfterMs ?? 1_500,
      cacheMs: opts.cacheMs ?? 60_000,
    };
  }

  async panel(wallet: string | null, mint: string, onWaking?: () => void): Promise<PanelPayload | null> {
    const key = `${wallet ?? ""}|${mint}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < this.o.cacheMs) return hit.payload;
    const q = new URLSearchParams({ mint });
    if (wallet) q.set("wallet", wallet);
    const a = await this.request(`/panel?${q}`, onWaking);
    if (!a || a.status !== 200 || !isPanelPayload(a.body)) return null;
    if (a.body.status !== "building" && this.o.cacheMs > 0) this.cache.set(key, { at: Date.now(), payload: a.body });
    return a.body;
  }

  /** Starts (or finds) the profile build as soon as a wallet is confirmed, before any token is selected. */
  async warmProfile(wallet: string): Promise<"ready" | "building" | null> {
    const a = await this.request(`/profile/${wallet}`);
    if (!a) return null;
    return a.status === 200 ? "ready" : a.status === 202 ? "building" : null;
  }

  /** The finished profile for the popup's mini-profile, or "building", or null (API down / not a profile). */
  async profile(wallet: string): Promise<{ status: "ready"; profile: Profile } | { status: "building" } | null> {
    const a = await this.request(`/profile/${wallet}`);
    if (!a) return null;
    if (a.status === 202) return { status: "building" };
    return a.status === 200 && isProfile(a.body) ? { status: "ready", profile: a.body } : null;
  }

  /** How a skipped token moved since `sinceSec` (popup), or null (no data, API down, malformed answer). */
  async priceChange(mint: string, sinceSec: number): Promise<PriceChange | null> {
    const a = await this.request(`/price-change?${new URLSearchParams({ mint, since: String(sinceSec) })}`);
    return a?.status === 200 && isPriceChange(a.body) ? a.body : null;
  }

  private async request(path: string, onWaking?: () => void): Promise<Answer | null> {
    const cold = this.lastOkAt == null || Date.now() - this.lastOkAt > this.o.idleMs;
    const timeoutMs = cold ? this.o.coldTimeoutMs : this.o.warmTimeoutMs;
    const waking = onWaking ? setTimeout(onWaking, this.o.wakingAfterMs) : null;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await this.attempt(path, timeoutMs);
        if (r === "timeout" || (typeof r === "object" && r !== null && (r.status === 502 || r.status === 503))) continue;
        if (r === null) return null;
        if (r.status < 500) this.lastOkAt = Date.now();
        return r as Answer;
      }
      return null;
    } finally {
      if (waking) clearTimeout(waking);
    }
  }

  private async attempt(path: string, timeoutMs: number): Promise<Answer | "timeout" | null> {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await this.o.fetchImpl(this.apiUrl + path, { signal: ctl.signal });
      const body = await res.json().catch(() => null);
      return { status: res.status, body };
    } catch (e) {
      return (e as { name?: string })?.name === "AbortError" ? "timeout" : null;
    } finally {
      clearTimeout(t);
    }
  }
}

function isProfile(x: unknown): x is Profile {
  const p = x as Profile | null;
  return !!p && typeof p === "object" && p.version === 1 && typeof p.wallet === "string" && typeof p.isBot === "boolean"
    && !!p.stats && typeof p.stats === "object" && !!p.stats.pump && !!p.stats.newPool;
}

function isPriceChange(x: unknown): x is PriceChange {
  const p = x as PriceChange | null;
  return !!p && typeof p === "object" && [p.priceThen, p.priceNow, p.change].every((v) => typeof v === "number" && Number.isFinite(v));
}

function isPanelPayload(x: unknown): x is PanelPayload {
  const p = x as PanelPayload | null;
  return !!p && typeof p === "object" && typeof p.mint === "string" && Array.isArray(p.lines) && typeof p.status === "string";
}

/**
 * While the profile builds, ask again every `intervalMs` (first ask after one interval) until the status is no longer
 * "building", the answer is null, `maxMs` has passed or the caller cancels (route change).
 */
export async function pollWhileBuilding(
  get: () => Promise<PanelPayload | null>,
  onUpdate: (p: PanelPayload) => void,
  opts: { intervalMs?: number; maxMs?: number; isCancelled?: () => boolean } = {},
): Promise<void> {
  const interval = opts.intervalMs ?? 5_000, maxMs = opts.maxMs ?? 180_000;
  const start = Date.now();
  for (;;) {
    await new Promise((r) => setTimeout(r, interval));
    if (opts.isCancelled?.() || Date.now() - start > maxMs) return;
    const p = await get();
    if (!p || opts.isCancelled?.()) return;
    onUpdate(p);
    if (p.status !== "building") return;
  }
}
