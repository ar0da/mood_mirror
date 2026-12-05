// What the user decided in the "Are you sure?" layer, kept only in chrome.storage.local ("skips" key) and shown in
// the popup. Never sent anywhere. amountUsd stays null until the swap amount can be read reliably; the "skipping saved
// you $X" sum (M4) counts only records with an amount.
import { isSolanaAddress } from "./address.ts";

export interface DecisionRecord {
  mint: string;
  ts: string; // ISO time of the decision
  decision: "skip" | "buy_anyway";
  amountUsd: number | null;
}

export const MAX_DECISIONS = 200;

/** Newest first, capped at MAX_DECISIONS. */
export const addDecision = (list: DecisionRecord[], r: DecisionRecord): DecisionRecord[] => [r, ...list].slice(0, MAX_DECISIONS);

/** The stored value, validated. M2 stored skips as { mint, at }; those read as skips with no amount. */
export function readDecisions(stored: unknown): DecisionRecord[] {
  if (!Array.isArray(stored)) return [];
  const out: DecisionRecord[] = [];
  for (const x of stored) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const ts = typeof o.ts === "string" ? o.ts : typeof o.at === "string" ? o.at : null;
    if (!isSolanaAddress(o.mint) || !ts || Number.isNaN(Date.parse(ts))) continue;
    const decision = o.decision === "buy_anyway" ? "buy_anyway" : "skip";
    const amountUsd = typeof o.amountUsd === "number" && Number.isFinite(o.amountUsd) ? o.amountUsd : null;
    out.push({ mint: o.mint, ts, decision, amountUsd });
  }
  return out.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts)); // newest first, whatever order M2 stored them in
}
