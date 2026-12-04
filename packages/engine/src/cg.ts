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

export class CgClient {
  private key = loadKey();
  private last = 0;
  /** Ağa giden (önbellekten gelmeyen) istek sayısı — bütçe buna göre. */
  calls = 0;
  cacheHits = 0;
  /** scope (cüzdan / "shared" / "discovery") → kategori → çağrı */
  usage: Record<string, Partial<Record<Category, number>>> = {};
  /** scope → kategori → mantıksal istek (önbellek + ağ; retry'lar hariç) */
  requests: Record<string, Partial<Record<Category, number>>> = {};
  scope = "shared";
  errors: { status: number; label: string; body: unknown }[] = [];

  constructor(public budget = 600, private cacheDir = defaultCacheDir(), private minGapMs = 150) {
    mkdirSync(cacheDir, { recursive: true });
  }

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
    const file = join(this.cacheDir, createHash("sha1").update(label).digest("hex") + ".json");

    // requests: önbellekten de gelse sayılır → "önbellek boşken" maliyetin tekrar çalıştırmada da ölçülebilmesi için
    const rq = (this.requests[this.scope] ??= {});
    rq[category] = (rq[category] ?? 0) + 1;

    if (existsSync(file)) {
      this.cacheHits++;
      const c = JSON.parse(readFileSync(file, "utf8"));
      return { ok: c.status >= 200 && c.status < 300, status: c.status, body: c.body, fromCache: true, label };
    }

    const max408 = opts.max408 ?? 4;
    let n408 = 0;
    for (let attempt = 1; attempt <= 5; attempt++) {
      if (this.calls >= this.budget) throw new BudgetExceeded(`Çağrı bütçesi (${this.budget}) doldu: ${label}`);
      const wait = this.last + this.minGapMs - Date.now();
      if (wait > 0) await sleep(wait);
      this.last = Date.now();
      this.calls++;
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

      if (CACHEABLE.has(res.status)) writeFileSync(file, JSON.stringify({ status: res.status, label, body }));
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
