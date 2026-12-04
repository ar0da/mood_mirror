// Pool oluşturulma zamanları: /onchain/networks/solana/pools/multi/{adresler} ile toplu (çağrı başına ≤30 adres).
import type { CgClient } from "./cg.ts";

export const POOLS_PER_CALL = 30;

/** pool adresi → oluşturulma zamanı (ms) | null (yanıtta yok / alan boş) */
export const poolCreated = new Map<string, number | null>();

export interface PoolFetchLog {
  requested: number;
  calls: number;
  found: number;
  missing: number;
  attributeKeys: string[] | null;
  errors: string[];
}

export async function ensurePools(cg: CgClient, addresses: Iterable<string>): Promise<PoolFetchLog> {
  const need = [...new Set(addresses)].filter((a) => a && !poolCreated.has(a)).sort(); // sıralı → önbellek anahtarları kararlı
  const log: PoolFetchLog = { requested: need.length, calls: 0, found: 0, missing: 0, attributeKeys: null, errors: [] };
  for (let i = 0; i < need.length; i += POOLS_PER_CALL) {
    const batch = need.slice(i, i + POOLS_PER_CALL);
    const r = await cg.get(`/onchain/networks/solana/pools/multi/${batch.join(",")}`, {}, "pools");
    log.calls++;
    const data: any[] = Array.isArray(r.body?.data) ? r.body.data : [];
    if (!r.ok || !Array.isArray(r.body?.data)) {
      log.errors.push(`HTTP ${r.status}; anahtarlar: ${Object.keys(r.body ?? {}).join(",")}; ${JSON.stringify(r.body).slice(0, 160)}`);
    }
    if (data[0] && !log.attributeKeys) log.attributeKeys = Object.keys(data[0].attributes ?? {});
    const got = new Map<string, number | null>();
    for (const d of data) {
      const addr = d.attributes?.address ?? String(d.id ?? "").replace(/^solana_/, "");
      const t = Date.parse(d.attributes?.pool_created_at ?? "");
      got.set(addr, Number.isFinite(t) ? t : null);
    }
    for (const a of batch) {
      const v = got.has(a) ? got.get(a)! : null;
      poolCreated.set(a, v);
      if (v != null) log.found++;
      else log.missing++;
    }
  }
  return log;
}
