// Cold-start aggregate (owner decision 2026-12-05): wallet-weighted medians so one large wallet cannot dominate.
// Per wallet: median r30 of flagged and of other de-duplicated buys (each group needs ≥ 5); then the median across wallets.
import { median } from "./metrics.ts";

export const AGG_MIN_N = 5;

export interface WalletSeries {
  r30: (number | null)[];
  flags: (boolean | null)[];
}
export interface Aggregate {
  wallets: number;
  medYes: number | null;
  medNo: number | null;
  nYes: number;
  nNo: number;
}

export function walletWeightedMedians(series: WalletSeries[], minN = AGG_MIN_N): Aggregate {
  const yesMeds: number[] = [], noMeds: number[] = [];
  let nYes = 0, nNo = 0;
  for (const s of series) {
    const yes: number[] = [], no: number[] = [];
    s.r30.forEach((r, i) => {
      const f = s.flags[i];
      if (r == null || f == null) return;
      (f ? yes : no).push(r);
    });
    if (yes.length < minN || no.length < minN) continue;
    yesMeds.push(median(yes)!);
    noMeds.push(median(no)!);
    nYes += yes.length;
    nNo += no.length;
  }
  return { wallets: yesMeds.length, medYes: median(yesMeds), medNo: median(noMeds), nYes, nNo };
}
