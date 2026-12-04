// Korku-Açgözlülük: days=max bir kez çekilir; UTC güne göre değer + bölge.
import type { CgClient } from "./cg.ts";

export type Zone = "asiri_korku" | "korku" | "notr" | "acgozluluk" | "asiri_acgozluluk";
export const ZONES: Zone[] = ["asiri_korku", "korku", "notr", "acgozluluk", "asiri_acgozluluk"];
export const ZONE_TR: Record<Zone, string> = {
  asiri_korku: "Aşırı korku (<25)",
  korku: "Korku (25–45)",
  notr: "Nötr (45–55)",
  acgozluluk: "Açgözlülük (55–75)",
  asiri_acgozluluk: "Aşırı açgözlülük (>75)",
};
const API_LABEL_TO_ZONE: Record<string, Zone> = {
  extreme_fear: "asiri_korku", fear: "korku", neutral: "notr", greed: "acgozluluk", extreme_greed: "asiri_acgozluluk",
};

/** Bizim eşiklerimiz: <25 | 25–<45 | 45–55 | >55–75 | >75 */
export function zoneOf(v: number): Zone {
  if (v < 25) return "asiri_korku";
  if (v < 45) return "korku";
  if (v <= 55) return "notr";
  if (v <= 75) return "acgozluluk";
  return "asiri_acgozluluk";
}

export interface FgDay { value: number; apiLabel: string | null; zone: Zone }

export interface Sentiment {
  byDay: Map<string, FgDay>;
  first: string;
  last: string;
  points: number;
  labelMismatch: number; // API etiketi ≠ bizim bölgemiz olan gün sayısı
  labelMismatchExamples: { day: string; value: number; apiLabel: string; ours: Zone }[];
}

export async function loadSentiment(cg: CgClient): Promise<Sentiment> {
  const r = await cg.get("/global/fear_and_greed_chart", { days: "max" }, "sentiment");
  const list = r.body?.fear_and_greed;
  if (!r.ok || !Array.isArray(list)) {
    throw new Error(`fear_and_greed_chart beklenmedik yanıt (HTTP ${r.status}); anahtarlar: ${Object.keys(r.body ?? {}).join(",")}`);
  }
  const byDay = new Map<string, FgDay>();
  let labelMismatch = 0;
  const ex: Sentiment["labelMismatchExamples"] = [];
  for (const p of list) {
    const [ts, value, label] = p as [number, number, string | undefined];
    const day = new Date(ts).toISOString().slice(0, 10);
    const zone = zoneOf(value);
    if (label && API_LABEL_TO_ZONE[label] && API_LABEL_TO_ZONE[label] !== zone) {
      labelMismatch++;
      if (ex.length < 5) ex.push({ day, value, apiLabel: label, ours: zone });
    }
    byDay.set(day, { value, apiLabel: label ?? null, zone });
  }
  const days = [...byDay.keys()].sort();
  return { byDay, first: days[0], last: days.at(-1)!, points: list.length, labelMismatch, labelMismatchExamples: ex };
}
