// What the user decided in the "Are you sure?" layer, kept only in chrome.storage.local ("skips" key) and shown in
// the popup. The list itself is never sent anywhere; for the "skipping saved you $X" line (M4) the popup asks the API
// for each skip's mint and time (GET /price-change), never the wallet or the decision. amountUsd stays null until the
// swap amount can be read reliably, so the sum is per $100 in each skipped token.
import { isSolanaAddress } from "./address.ts";

export interface DecisionRecord {
  mint: string;
  wallet: string | null; // the wallet whose profile triggered the layer; null for records made before it was kept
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
    out.push({ mint: o.mint, wallet: isSolanaAddress(o.wallet) ? o.wallet : null, ts, decision, amountUsd });
  }
  return out.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts)); // newest first, whatever order M2 stored them in
}

/** The popup shows only the active wallet's decisions: none without a wallet, none from before wallets were kept. */
export const decisionsFor = (list: DecisionRecord[], wallet: string | null): DecisionRecord[] =>
  wallet ? list.filter((r) => r.wallet === wallet) : [];

/** One skip's move since the decision (GET /price-change). A rise is a missed gain, said plainly. */
export function sinceText(change: number): string {
  const r = Math.round(change * 100);
  return r > 0 ? `up ${r}% since (missed)` : r < 0 ? `down ${Math.abs(r)}% since` : "about flat since";
}

/**
 * The "skipping saved you $X" line. Amounts are not read from jup.ag yet (amountUsd is null), so the sum is per $100
 * in each skipped token: Σ 100 × −change over the skips that have a price change. null when none has one.
 */
export function savingsText(changes: number[]): string | null {
  if (!changes.length) return null;
  const now = Math.round(changes.reduce((s, c) => s + 100 * (1 + c), 0));
  const saved = 100 * changes.length - now;
  const basis = changes.length === 1
    ? `$100 in the token you skipped would be $${now} now.`
    : `$100 in each of the ${changes.length} tokens you skipped would be $${now} now.`;
  if (saved >= 1) return `Skipping saved you $${saved}: ${basis}`;
  if (saved <= -1) return `Skipping cost you $${-saved} in missed gains: ${basis}`;
  return `About even so far: ${basis}`;
}
