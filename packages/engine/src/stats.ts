// Grup karşılaştırması + permütasyon testi (2000 karıştırma, tohumlu RNG → tekrarlanabilir).
import { median } from "./metrics.ts";

export const MIN_GROUP_N = 5;
export const PERMUTATIONS = 2000;

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Comparison {
  nYes: number;
  nNo: number;
  medYes: number | null;
  medNo: number | null;
  diffPts: number | null; // (medyan evet − medyan hayır) × 100
  lossYes: number | null; // getiri < 0 oranı
  lossNo: number | null;
  lossDiffPts: number | null;
  p: number | null; // iki yönlü permütasyon p değeri (medyan farkı)
  sufficient: boolean; // iki grup da n ≥ 5
}

/** Benjamini–Hochberg q değerleri (çoklu test düzeltmesi). null'lar null kalır, test sayısına girmez. */
export function bhAdjust(ps: (number | null)[]): (number | null)[] {
  const idx = ps.map((p, i) => [p, i] as const).filter((x): x is readonly [number, number] => x[0] != null).sort((a, b) => a[0] - b[0]);
  const m = idx.length;
  const q: (number | null)[] = ps.map(() => null);
  let running = 1;
  for (let k = m - 1; k >= 0; k--) {
    running = Math.min(running, (idx[k][0] * m) / (k + 1));
    q[idx[k][1]] = running;
  }
  return q;
}

const lossRate = (xs: number[]) => (xs.length ? xs.filter((x) => x < 0).length / xs.length : null);

// Permütasyon döngüsü için hızlı medyan farkı: önceden ayrılmış Float64Array + native sayısal sıralama
function medDiff(values: number[], labels: boolean[], bufY: Float64Array, bufN: Float64Array): number {
  let ny = 0, nn = 0;
  for (let i = 0; i < values.length; i++) {
    if (labels[i]) bufY[ny++] = values[i];
    else bufN[nn++] = values[i];
  }
  const med = (b: Float64Array, n: number) => {
    const s = b.subarray(0, n).sort();
    const m = n >> 1;
    return n % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  return med(bufY, ny) - med(bufN, nn);
}

function shuffleInPlace<T>(a: T[], rng: () => number, from = 0, to = a.length) {
  for (let i = to - 1; i > from; i--) {
    const j = from + Math.floor(rng() * (i - from + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
}

/**
 * values[i] ve flags[i] (null olanlar dışarıda). strata verilirse etiketler yalnızca aynı katman (cüzdan) içinde karıştırılır.
 */
export function compare(
  rawValues: (number | null)[],
  rawFlags: (boolean | null)[],
  seed: number,
  rawStrata?: string[],
): Comparison {
  const values: number[] = [], flags: boolean[] = [], strata: string[] = [];
  for (let i = 0; i < rawValues.length; i++) {
    const v = rawValues[i], f = rawFlags[i];
    if (v == null || f == null || !Number.isFinite(v)) continue;
    values.push(v);
    flags.push(f);
    strata.push(rawStrata?.[i] ?? "");
  }
  const yes = values.filter((_, i) => flags[i]);
  const no = values.filter((_, i) => !flags[i]);
  const c: Comparison = {
    nYes: yes.length, nNo: no.length,
    medYes: median(yes), medNo: median(no), diffPts: null,
    lossYes: lossRate(yes), lossNo: lossRate(no), lossDiffPts: null,
    p: null, sufficient: yes.length >= MIN_GROUP_N && no.length >= MIN_GROUP_N,
  };
  if (c.medYes != null && c.medNo != null) c.diffPts = (c.medYes - c.medNo) * 100;
  if (c.lossYes != null && c.lossNo != null) c.lossDiffPts = (c.lossYes - c.lossNo) * 100;
  if (!c.sufficient) return c;

  // Katmanlara göre sırala ki karıştırma katman içinde yapılabilsin
  const order = values.map((_, i) => i).sort((a, b) => strata[a].localeCompare(strata[b]));
  const v = order.map((i) => values[i]);
  const lab = order.map((i) => flags[i]);
  const st = order.map((i) => strata[i]);
  const bounds: [number, number][] = [];
  for (let i = 0; i < st.length; ) {
    let j = i;
    while (j < st.length && st[j] === st[i]) j++;
    bounds.push([i, j]);
    i = j;
  }
  const bufY = new Float64Array(v.length), bufN = new Float64Array(v.length);
  const obs = Math.abs(medDiff(v, lab, bufY, bufN));
  const rng = mulberry32(seed);
  const perm = [...lab];
  let extreme = 0;
  for (let k = 0; k < PERMUTATIONS; k++) {
    for (const [a, b] of bounds) shuffleInPlace(perm, rng, a, b);
    if (Math.abs(medDiff(v, perm, bufY, bufN)) >= obs - 1e-12) extreme++;
  }
  c.p = (extreme + 1) / (PERMUTATIONS + 1);
  return c;
}
