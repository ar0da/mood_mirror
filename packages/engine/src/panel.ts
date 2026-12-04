// Panel decision rules: Profile + TokenContext → what the extension shows (SPEC "Panel", decisions 6–8; D6).
// Pure function, exact copy. Descriptive language only, never advice.
import type { TokenContext } from "./context.ts";
import type { SignalStat } from "./personal.ts";
import type { Profile } from "./pipeline.ts";

/** Pooled, de-duplicated pump_s_20 from docs/research/SINYAL-TESTI.md (5 wallets). Refreshed by the M7 aggregate report. */
export const AGGREGATE_PUMP = { diffPts: -32, nYes: 50, nNo: 102, wallets: 5, q: 0.025, source: "docs/research/SINYAL-TESTI.md" } as const;

export type Tone = "warn" | "ok" | "neutral";
export interface PanelLine {
  kind: "token" | "pump" | "new_pool" | "cold_start" | "context" | "status";
  tone: Tone;
  text: string;
  n?: number;
  source?: "you" | "aggregate";
}
export interface PanelPayload {
  mint: string;
  status: "ready" | "building" | "no_wallet" | "bot";
  lines: PanelLine[];
  interstitial: boolean;
  attribution: "Data by CoinGecko API";
  disclaimer: "Not financial advice";
}
export interface PanelInput {
  profile: Profile | null;
  profileStatus: "ready" | "building" | "no_wallet";
  ctx: TokenContext;
}

const PUMP_SUBJECT = "After a >20% pump";
const POOL_SUBJECT = "In pools younger than 24h";

/** −0.78 → "−78%", 0.23 → "+23%", rounds to whole percent; −0.4% and +0.4% both read "0%". */
export function pctText(x: number | null): string {
  if (x == null) return "n/a";
  const r = Math.round(x * 100);
  return r > 0 ? `+${r}%` : r < 0 ? `−${Math.abs(r)}%` : "0%";
}

// Both groups' medians shown separately (owner decision): no "X points worse" wording. Verdict rules unchanged.
function findingText(subject: string, s: SignalStat): string {
  const base = `${subject}, your buys returned ${pctText(s.medYes)} (median 30d, n=${s.nYes}). Your other buys: ${pctText(s.medNo)} (n=${s.nNo}).`;
  return s.verdict === "better" ? `${base} This style has worked for you.` : base;
}

function tokenLine(ctx: TokenContext): PanelLine {
  if (ctx.change24h == null) return { kind: "token", tone: "neutral", text: "24h change unavailable" };
  const x = Math.round(Math.abs(ctx.change24h) * 100);
  return { kind: "token", tone: ctx.pumped ? "warn" : "neutral", text: `${ctx.change24h >= 0 ? "Up" : "Down"} ${x}% in the last 24h` };
}

export function decidePanel({ profile, profileStatus, ctx }: PanelInput): PanelPayload {
  const lines: PanelLine[] = [tokenLine(ctx)];
  const pumped = ctx.pumped === true;
  let status: PanelPayload["status"] = profileStatus;
  let interstitial = false;

  if (profileStatus === "building") {
    lines.push({ kind: "status", tone: "neutral", text: "Analyzing your history… (first time takes up to a minute)" });
  } else if (profileStatus === "no_wallet" || !profile) {
    status = "no_wallet";
    lines.push({ kind: "status", tone: "neutral", text: "Connect a wallet or paste your address in the Mood Mirror popup." });
  } else if (profile.isBot) {
    status = "bot";
    lines.push({ kind: "status", tone: "neutral", text: "This wallet trades like a bot; personal stats are not shown." });
  } else {
    const { pump, newPool } = profile.stats;
    if (pump.verdict === "insufficient") {
      lines.push({
        kind: "cold_start", tone: pumped ? "warn" : "neutral", source: "aggregate", n: AGGREGATE_PUMP.nYes,
        text: `General Mood Mirror data (${AGGREGATE_PUMP.wallets} traders): after a >20% pump, buys had a lower median 30d return than the same traders' other buys (n=${AGGREGATE_PUMP.nYes}).`,
      });
    } else {
      const tone: Tone = pump.verdict === "better" ? "ok" : pump.verdict === "worse" && pumped ? "warn" : "neutral";
      lines.push({ kind: "pump", tone, source: "you", n: pump.nYes, text: findingText(PUMP_SUBJECT, pump) });
    }
    const poolFinding = ctx.isNewPool === true && (newPool.verdict === "worse" || newPool.verdict === "better");
    if (poolFinding) {
      lines.push({
        kind: "new_pool", tone: newPool.verdict === "worse" ? "warn" : "ok", source: "you", n: newPool.nYes,
        text: findingText(POOL_SUBJECT, newPool),
      });
    }
    interstitial = pumped && (pump.verdict === "worse" || (poolFinding && newPool.verdict === "worse"));
  }

  if (ctx.fearGreed) {
    lines.push({ kind: "context", tone: "neutral", text: `Fear & Greed: ${ctx.fearGreed.value} (${ctx.fearGreed.label})` });
  }
  return { mint: ctx.mint, status, lines, interstitial, attribution: "Data by CoinGecko API", disclaimer: "Not financial advice" };
}
