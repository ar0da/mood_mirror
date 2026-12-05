// Panel decision rules: Profile + TokenContext → what the extension shows (SPEC "Panel", decisions 6–8; D6, D8).
// Pure function, exact copy. Descriptive language only, never advice.
import type { Aggregate } from "./aggregate.ts";
import { AGGREGATE_NEW_POOL, AGGREGATE_PUMP } from "./aggregate-data.ts";
import type { TokenContext } from "./context.ts";
import type { SignalStat } from "./personal.ts";
import type { Profile } from "./pipeline.ts";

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

function tokenLines(ctx: TokenContext): PanelLine[] {
  const out: PanelLine[] = [];
  if (ctx.isNewPool === true && ctx.oldestPoolCreatedAt) {
    const h = Math.floor((Date.parse(ctx.asOf) - Date.parse(ctx.oldestPoolCreatedAt)) / 3_600_000);
    out.push({ kind: "token", tone: "warn", text: `Pool opened ${h < 1 ? "<1" : h}h ago` });
  }
  if (ctx.change24h != null) {
    const x = Math.round(Math.abs(ctx.change24h) * 100);
    out.push({ kind: "token", tone: ctx.pumped ? "warn" : "neutral", text: `${ctx.change24h >= 0 ? "Up" : "Down"} ${x}% in the last 24h` });
  } else if (out.length === 0) {
    out.push({ kind: "token", tone: "neutral", text: "24h change unavailable" });
  }
  return out;
}

function coldStartLine(agg: Aggregate, subject: string): PanelLine {
  return {
    kind: "cold_start", tone: "warn", source: "aggregate", n: agg.nYes,
    text: `General Mood Mirror data (${agg.wallets} wallets): ${subject}, buys returned ${pctText(agg.medYes)} (median 30d). Other buys: ${pctText(agg.medNo)}.`,
  };
}

/**
 * Pump and new pool weigh the same (owner decision, D8). A signal is considered only when it applies to the token.
 * Then: user's own finding passes the display rule (worse / better) → personal line; user lacks data → aggregate line;
 * no_difference → nothing. Any personal warn line triggers the interstitial.
 */
function signalLine(applies: boolean, s: SignalStat, kind: "pump" | "new_pool", subject: string, agg: Aggregate, aggSubject: string): PanelLine | null {
  if (!applies) return null;
  if (s.verdict === "worse" || s.verdict === "better") {
    return { kind, tone: s.verdict === "worse" ? "warn" : "ok", source: "you", n: s.nYes, text: findingText(subject, s) };
  }
  if (s.verdict === "insufficient" && agg.wallets > 0) return coldStartLine(agg, aggSubject);
  return null;
}

export function decidePanel({ profile, profileStatus, ctx }: PanelInput): PanelPayload {
  const lines: PanelLine[] = tokenLines(ctx);
  let status: PanelPayload["status"] = profileStatus;

  if (profileStatus === "building") {
    lines.push({ kind: "status", tone: "neutral", text: "Building your profile (~30s)" });
  } else if (profileStatus === "no_wallet" || !profile) {
    status = "no_wallet";
    lines.push({ kind: "status", tone: "neutral", text: "Connect a wallet or paste your address in the Mood Mirror popup." });
  } else if (profile.isBot) {
    status = "bot";
    lines.push({ kind: "status", tone: "neutral", text: "This wallet trades like a bot; personal stats are not shown." });
  } else {
    const { pump, newPool } = profile.stats;
    const p = signalLine(ctx.pumped === true, pump, "pump", PUMP_SUBJECT, AGGREGATE_PUMP, "after a >20% pump");
    const n = signalLine(ctx.isNewPool === true, newPool, "new_pool", POOL_SUBJECT, AGGREGATE_NEW_POOL, "in pools younger than 24h");
    for (const l of [p, n]) if (l) lines.push(l);
  }

  // F&G stays a context line only (D8): never a finding, never a trigger.
  if (ctx.fearGreed) {
    lines.push({ kind: "context", tone: "neutral", text: `Fear & Greed: ${ctx.fearGreed.value} (${ctx.fearGreed.label})` });
  }
  const interstitial = lines.some((l) => l.source === "you" && l.tone === "warn");
  return { mint: ctx.mint, status, lines, interstitial, attribution: "Data by CoinGecko API", disclaimer: "Not financial advice" };
}

export interface MiniProfile { label: string; line: string }

/**
 * Popup summary (M3c): a label and the strongest finding, in the panel's own words. Pump and new pool weigh the same
 * (D8), so the label comes from whichever finding has the larger difference — not from `traderType`, which ignores a
 * "worse" new-pool finding.
 */
export function miniProfile(p: Profile): MiniProfile {
  if (p.isBot) return { label: "Bot-like activity", line: "This wallet trades like a bot; personal stats are not shown." };
  const { pump, newPool } = p.stats;
  const findings = [
    { s: pump, subject: PUMP_SUBJECT, worse: "Pump chaser", better: "Momentum rider" },
    { s: newPool, subject: POOL_SUBJECT, worse: "Early pool chaser", better: "Early pool hunter" },
  ].filter((f) => f.s.verdict === "worse" || f.s.verdict === "better");
  if (findings.length) {
    const top = findings.reduce((a, b) => (Math.abs(b.s.diffPts ?? 0) > Math.abs(a.s.diffPts ?? 0) ? b : a));
    return { label: top.s.verdict === "worse" ? top.worse : top.better, line: findingText(top.subject, top.s) };
  }
  if (pump.verdict === "insufficient" && newPool.verdict === "insufficient") {
    return { label: "Not enough history yet", line: "A stat needs at least 5 buys in each group; this wallet has fewer." };
  }
  return { label: "No clear pattern", line: "No signal passed the significance check: these buys did about as well as your others." };
}
