// Consenting website contributions to the anonymous aggregate (D11).
// Stores per-signal medians only — never a wallet address or IP — and marks profiles.contributed_at once per profile lifetime.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { AGG_MIN_N, type SignalRow } from "@mood-mirror/engine/aggregate";
import { RESEARCH_WALLET_HASHES } from "@mood-mirror/engine/aggregate-seed";
import type { SignalStat } from "@mood-mirror/engine/personal";
import type { Profile } from "@mood-mirror/engine/pipeline";

export { readWebsiteRows } from "./db.ts";

export const DAILY_CONTRIBUTION_CAP = 300;
const DEFAULT_RESEARCH_HASHES: ReadonlySet<string> = new Set(RESEARCH_WALLET_HASHES);

export type ContributeResult =
  | { status: 200; added: true }
  | { status: 200; added: false; reason: "research_wallet" | "not_enough_data" }
  | { status: 404 }
  | { status: 409 }
  | { status: 429 };

function extractSignal(s: SignalStat | undefined): SignalRow | null {
  if (!s) return null;
  if (s.nYes < AGG_MIN_N || s.nNo < AGG_MIN_N) return null;
  if (s.medYes == null || s.medNo == null) return null;
  return { medYes: s.medYes, medNo: s.medNo, nYes: s.nYes, nNo: s.nNo };
}

export function contribute(
  db: DatabaseSync,
  wallet: string,
  nowMs: number,
  researchHashes: ReadonlySet<string> = DEFAULT_RESEARCH_HASHES,
): ContributeResult {
  const row = db
    .prepare("SELECT json, contributed_at FROM profiles WHERE wallet = ?")
    .get(wallet) as { json: string; contributed_at: number | null } | undefined;
  if (!row) return { status: 404 };
  if (row.contributed_at != null) return { status: 409 };

  const day = new Date(nowMs).toISOString().slice(0, 10);
  const countRow = db
    .prepare("SELECT count(*) AS n FROM aggregate_contributions WHERE day = ?")
    .get(day) as { n: number };
  if (Number(countRow.n) >= DAILY_CONTRIBUTION_CAP) return { status: 429 };

  const hash = createHash("sha256").update(wallet).digest("hex");
  if (researchHashes.has(hash)) return { status: 200, added: false, reason: "research_wallet" };

  const profile = JSON.parse(row.json) as Profile;
  if (profile.isBot) return { status: 200, added: false, reason: "not_enough_data" };

  const pump = extractSignal(profile.stats?.pump);
  const newPool = extractSignal(profile.stats?.newPool);
  if (!pump && !newPool) return { status: 200, added: false, reason: "not_enough_data" };

  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      `INSERT INTO aggregate_contributions (
         day, source,
         pump_med_yes, pump_med_no, pump_n_yes, pump_n_no,
         new_pool_med_yes, new_pool_med_no, new_pool_n_yes, new_pool_n_no
       ) VALUES (?, 'website', ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      day,
      pump?.medYes ?? null,
      pump?.medNo ?? null,
      pump?.nYes ?? null,
      pump?.nNo ?? null,
      newPool?.medYes ?? null,
      newPool?.medNo ?? null,
      newPool?.nYes ?? null,
      newPool?.nNo ?? null,
    );
    db.prepare("UPDATE profiles SET contributed_at = ? WHERE wallet = ?").run(nowMs, wallet);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return { status: 200, added: true };
}
