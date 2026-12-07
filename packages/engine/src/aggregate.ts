// Cold-start aggregate (owner decision 2026-12-05): wallet-weighted medians so one large wallet cannot dominate.
// Per wallet: median r30 of flagged and of other de-duplicated buys (each group needs ≥ 5); then the median across wallets.
import { SEED_ROWS } from "./aggregate-seed.ts";
import { median } from "./metrics.ts";

export const AGG_MIN_N = 5;

export interface WalletSeries {
  r30: (number | null)[];
  flags: (boolean | null)[];
}
export interface SignalRow {
  medYes: number;
  medNo: number;
  nYes: number;
  nNo: number;
}
export interface WalletRow {
  pump: SignalRow | null;
  newPool: SignalRow | null;
  source: "research" | "website";
}
export interface Aggregate {
  wallets: number;
  medYes: number | null;
  medNo: number | null;
  nYes: number;
  nNo: number;
  fromWebsite?: number;
}

function signalRow(r30: (number | null)[], flags: (boolean | null)[], minN = AGG_MIN_N): SignalRow | null {
  const yes: number[] = [], no: number[] = [];
  r30.forEach((r, i) => {
    const f = flags[i];
    if (r == null || f == null) return;
    (f ? yes : no).push(r);
  });
  if (yes.length < minN || no.length < minN) return null;
  return { medYes: median(yes)!, medNo: median(no)!, nYes: yes.length, nNo: no.length };
}

export function walletRowFromSeries(
  series: { r30: (number | null)[]; flagsPump: (boolean | null)[]; flagsNewPool: (boolean | null)[] },
  source: "research" | "website",
  minN = AGG_MIN_N,
): WalletRow {
  return {
    pump: signalRow(series.r30, series.flagsPump, minN),
    newPool: signalRow(series.r30, series.flagsNewPool, minN),
    source,
  };
}

export function aggregateFrom(rows: WalletRow[], signal: "pump" | "newPool"): Aggregate {
  const yesMeds: number[] = [], noMeds: number[] = [];
  let nYes = 0, nNo = 0, fromWebsite = 0;
  for (const row of rows) {
    const s = row[signal];
    if (!s) continue;
    yesMeds.push(s.medYes);
    noMeds.push(s.medNo);
    nYes += s.nYes;
    nNo += s.nNo;
    if (row.source === "website") fromWebsite++;
  }
  const agg: Aggregate = {
    wallets: yesMeds.length,
    medYes: median(yesMeds),
    medNo: median(noMeds),
    nYes,
    nNo,
  };
  if (fromWebsite > 0) agg.fromWebsite = fromWebsite;
  return agg;
}

export function walletWeightedMedians(series: WalletSeries[], minN = AGG_MIN_N): Aggregate {
  const yesMeds: number[] = [], noMeds: number[] = [];
  let nYes = 0, nNo = 0;
  for (const s of series) {
    const row = signalRow(s.r30, s.flags, minN);
    if (!row) continue;
    yesMeds.push(row.medYes);
    noMeds.push(row.medNo);
    nYes += row.nYes;
    nNo += row.nNo;
  }
  return { wallets: yesMeds.length, medYes: median(yesMeds), medNo: median(noMeds), nYes, nNo };
}

export const SEED_AGGREGATES = {
  pump: aggregateFrom(SEED_ROWS, "pump"),
  newPool: aggregateFrom(SEED_ROWS, "newPool"),
};
