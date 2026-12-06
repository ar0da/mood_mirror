// CoinGecko istemcisi: rate limit, retry (408/429/5xx), disk önbelleği, bütçe ve çağrı sayacı.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const BASE = "https://pro-api.coingecko.com/api/v3";

/** Önbellek klasörü: CG_CACHE_DIR ortam değişkeni, yoksa çalışma dizinindeki .cache */
export const defaultCacheDir = () => process.env.CG_CACHE_DIR || ".cache";

export type Category = "discovery" | "trades" | "ohlcv" | "ohlcv_hour" | "pools" | "pnl" | "sentiment";

export interface CgResponse<T = any> {
  ok: boolean;
  status: number;
  body: T;
  fromCache: boolean;
  label: string;
}

export class BudgetExceeded extends Error {}

/** Anahtar: önce COINGECKO_API_KEY ortam değişkeni (sunucu), yoksa çalışma dizininden yukarı doğru ilk .env (yerel monorepo). */
function loadKey(): string {
  const k = process.env.COINGECKO_API_KEY;
  if (k) return k.trim();
  for (let dir = process.cwd(); ; dir = dirname(dir)) {
    const f = join(dir, ".env");
    if (existsSync(f)) {
      const m = readFileSync(f, "utf8").match(/^\s*(?:export\s+)?COINGECKO_API_KEY\s*=\s*(.*)$/m);
      if (m && m[1].trim()) return m[1].trim().replace(/^["']|["']$/g, "");
    }
    if (dirname(dir) === dir) break;
  }
  throw new Error("COINGECKO_API_KEY bulunamadı (ortam değişkeni veya .env).");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const CACHEABLE = new Set([200, 400, 404, 422]);

export interface CacheEntry {
  status: number;
  body: unknown;
  fetchedAt: number; // ms
}
export interface CacheStore {
  get(key: string): CacheEntry | null;
  set(key: string, e: CacheEntry): void;
}

/** Disk önbelleği: istek etiketi → sha1.json. fetchedAt'i olmayan eski dosyalar fetchedAt: 0 sayılır. */
export class FileCache implements CacheStore {
  constructor(private dir: string) {
    mkdirSync(dir, { recursive: true });
  }
  private file(key: string) {
    return join(this.dir, createHash("sha1").update(key).digest("hex") + ".json");
  }
  get(key: string): CacheEntry | null {
    const f = this.file(key);
    if (!existsSync(f)) return null;
    const c = JSON.parse(readFileSync(f, "utf8"));
    return { status: c.status, body: c.body, fetchedAt: c.fetchedAt ?? 0 };
  }
  set(key: string, e: CacheEntry) {
    writeFileSync(this.file(key), JSON.stringify({ status: e.status, label: key, body: e.body, fetchedAt: e.fetchedAt }));
  }
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const ERROR_TTL = HOUR;

/** Önbellek ömrü (ms). Geçmişe ait, değişmeyecek veriler sonsuza kadar; "şimdi"ye dayanan veriler kısa süre. */
export function ttlMs(label: string, category: Category, now: number): number {
  const q = new URLSearchParams(label.split("?")[1] ?? "");
  const before = Number(q.get("before_timestamp")) * 1000; // yoksa 0
  switch (category) {
    case "trades": {
      const to = Date.parse((q.get("to") ?? "") + "Z");
      return Number.isFinite(to) && to < now - HOUR ? Infinity : 10 * MIN;
    }
    case "ohlcv_hour":
      return before > 0 && before < now - 2 * HOUR ? Infinity : 5 * MIN;
    case "ohlcv":
      return before > 0 && before < now - 48 * HOUR ? Infinity : 6 * HOUR;
    case "pools":
      return Infinity;
    case "sentiment":
      return 6 * HOUR;
    case "pnl":
    case "discovery":
      return 24 * HOUR;
  }
}

export class CgClient {
  private key = loadKey();
  /** Bir sonraki ağ çağrısının en erken zamanı (ms). */
  private next = 0;
  /** Her ağ çağrısında (önbellek isabeti değil) çağrılır — API'de günlük sayaç için. */
  onNetworkCall: (() => void) | null = null;
  /** Ağa giden (önbellekten gelmeyen) istek sayısı — bütçe buna göre. */
  calls = 0;
  cacheHits = 0;
  /** scope (cüzdan / "shared" / "discovery") → kategori → çağrı */
  usage: Record<string, Partial<Record<Category, number>>> = {};
  /** scope → kategori → mantıksal istek (önbellek + ağ; retry'lar hariç) */
  requests: Record<string, Partial<Record<Category, number>>> = {};
  scope = "shared";
  errors: { status: number; label: string; body: unknown }[] = [];

  constructor(public budget = 600, private cache: CacheStore = new FileCache(defaultCacheDir()), private minGapMs = 150) {}

  get remaining() {
    return this.budget - this.calls;
  }

  scrub(s: string) {
    return s.split(this.key).join("***");
  }

  async get<T = any>(
    path: string,
    params: Record<string, string | number | boolean | undefined>,
    category: Category,
    opts: { max408?: number } = {},
  ): Promise<CgResponse<T>> {
    const clean = Object.entries(params)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, String(v)] as [string, string])
      .sort(([a], [b]) => a.localeCompare(b));
    const qs = new URLSearchParams(clean).toString();
    const label = qs ? `${path}?${qs}` : path;

    // requests: önbellekten de gelse sayılır → "önbellek boşken" maliyetin tekrar çalıştırmada da ölçülebilmesi için
    const rq = (this.requests[this.scope] ??= {});
    rq[category] = (rq[category] ?? 0) + 1;

    const c = this.cache.get(label);
    if (c) {
      const now = Date.now();
      const ok = c.status >= 200 && c.status < 300;
      const ttl = ok ? ttlMs(label, category, now) : Math.min(ERROR_TTL, ttlMs(label, category, now));
      if (now - c.fetchedAt < ttl) {
        this.cacheHits++;
        return { ok, status: c.status, body: c.body as T, fromCache: true, label };
      }
    }

    const max408 = opts.max408 ?? 4;
    let n408 = 0;
    for (let attempt = 1; attempt <= 5; attempt++) {
      if (this.calls >= this.budget) throw new BudgetExceeded(`Çağrı bütçesi (${this.budget}) doldu: ${label}`);
      // Slot ayrılır, sonra beklenir: eşzamanlı çağıranlar aynı eski `next`i görüp birlikte ateşlemesin (sıra da korunur).
      const at = Math.max(Date.now(), this.next);
      this.next = at + this.minGapMs;
      if (at > Date.now()) await sleep(at - Date.now());
      this.calls++;
      this.onNetworkCall?.();
      const u = (this.usage[this.scope] ??= {});
      u[category] = (u[category] ?? 0) + 1;

      let res: Response;
      try {
        res = await fetch(`${BASE}${label}`, {
          headers: { "x-cg-pro-api-key": this.key, accept: "application/json" },
          signal: AbortSignal.timeout(60_000),
        });
      } catch (e) {
        console.warn(`  ! ağ hatası ${label}: ${this.scrub(String((e as Error).message))}`);
        await sleep(1500 * attempt);
        continue;
      }
      const text = this.scrub(await res.text());
      let body: any;
      try {
        body = JSON.parse(text);
      } catch {
        body = text.slice(0, 1000);
      }

      const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
      if (retryable) {
        if (res.status === 408 && ++n408 >= max408) {
          this.errors.push({ status: 408, label, body });
          return { ok: false, status: 408, body, fromCache: false, label };
        }
        const ra = Number(res.headers.get("retry-after"));
        const backoff = ra > 0 ? ra * 1000 : 1500 * 2 ** (attempt - 1);
        console.warn(`  ! HTTP ${res.status} ${label} — ${(backoff / 1000).toFixed(1)}s sonra tekrar (${attempt}/5)`);
        if (attempt === 5) {
          this.errors.push({ status: res.status, label, body });
          return { ok: false, status: res.status, body, fromCache: false, label };
        }
        await sleep(backoff);
        continue;
      }

      if (CACHEABLE.has(res.status)) this.cache.set(label, { status: res.status, body, fetchedAt: Date.now() });
      if (!res.ok) {
        this.errors.push({ status: res.status, label, body });
        console.warn(`  ! HTTP ${res.status} ${label}: ${JSON.stringify(body).slice(0, 200)}`);
      }
      return { ok: res.ok, status: res.status, body, fromCache: false, label };
    }
    const body = "ağ hatası: deneme sınırı";
    this.errors.push({ status: 0, label, body });
    return { ok: false, status: 0, body: body as T, fromCache: false, label };
  }
}
