// Panel decision rules: Profile + TokenContext → what the extension shows (SPEC "Panel", decisions 6–8; D6, D8).
// Pure function, exact copy. Descriptive language only, never advice.
// Copy is consumer language (owner decision 2026-12-05): no "n=", "median", "30d" or "q" in `text`. The sample size is
// always shown in plain words in `basis`; the numbers behind a line are in `details` ("How is this calculated?").
// The decision rules (which line shows, which tone, the interstitial) did not change.
import type { Aggregate } from "./aggregate.ts";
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
  /** Sample size in plain words, e.g. "Based on 14 of your trades". Present on every personal and aggregate line. */
  basis?: string;
  /** The numbers behind the line, for a "How is this calculated?" section. */
  details?: string[];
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
  aggregates: { pump: Aggregate; newPool: Aggregate };
}

type SignalKind = "pump" | "new_pool";

/** −0.78 → "−78%", 0.23 → "+23%", rounds to whole percent; −0.4% and +0.4% both read "0%". Used in `details`. */
export function pctText(x: number | null): string {
  if (x == null) return "n/a";
  const r = Math.round(x * 100);
  return r > 0 ? `+${r}%` : r < 0 ? `−${Math.abs(r)}%` : "0%";
}

/** −0.56 → "down 56%", 0.45 → "up 45%", rounds to 0 → "about flat". */
export function moveText(x: number | null): string {
  if (x == null) return "unknown";
  const r = Math.round(x * 100);
  return r > 0 ? `up ${r}%` : r < 0 ? `down ${Math.abs(r)}%` : "about flat";
}

function hoursAgo(ctx: TokenContext): string | null {
  if (!ctx.oldestPoolCreatedAt) return null;
  const h = Math.floor((Date.parse(ctx.asOf) - Date.parse(ctx.oldestPoolCreatedAt)) / 3_600_000);
  return h < 1 ? "less than an hour ago" : `${h}h ago`;
}
const poolOpened = (ctx: TokenContext) => {
  const h = hoursAgo(ctx);
  return h ? `This pool opened ${h}.` : "This pool is less than a day old.";
};
const tokenMoved = (ctx: TokenContext) => `This token is ${moveText(ctx.change24h)} today.`;

/** The user's own finding, without the token lead-in (also used by the popup's mini-profile). */
function youSentence(kind: SignalKind, s: SignalStat): string {
  const a = moveText(s.medYes), b = moveText(s.medNo);
  const betterLead = (s.medYes ?? 0) > 0;
  if (kind === "pump") {
    if (s.verdict === "better") {
      return betterLead
        ? `When you bought after a pump like this, you were usually ${a} a month later. Your other buys: ${b}. This style has worked for you.`
        : `When you bought after a pump like this, you were usually ${a} a month later, better than your other buys (${b}). This style has worked better for you.`;
    }
    return `When you bought after a pump like this, you were usually ${a} a month later. Your other buys: ${b}.`;
  }
  if (s.verdict === "better") {
    return betterLead
      ? `Your early buys in new pools usually did well: ${a} a month later. This style has worked for you.`
      : `Your early buys in new pools usually did better than your others: ${a} a month later, against ${b}. This style has worked better for you.`;
  }
  return `Your buys in pools this new were usually ${a} a month later. Your other buys: ${b}.`;
}

const SITUATION: Record<SignalKind, string> = {
  pump: "made after the token rose more than 20% in 24 hours",
  new_pool: "in pools younger than 24 hours",
};
const month = (iso: string | null) => (iso ? iso.slice(0, 7) : "?");

function personalDetails(kind: SignalKind, s: SignalStat, p: Profile): string[] {
  const diff = s.diffPts == null ? "n/a" : `${s.diffPts > 0 ? "+" : s.diffPts < 0 ? "−" : ""}${Math.abs(Math.round(s.diffPts))}`;
  return [
    `Median return one month (30 days) after the buy: ${pctText(s.medYes)} for your ${s.nYes} buys ${SITUATION[kind]}, ${pctText(s.medNo)} for your ${s.nNo} other buys.`,
    `Difference: ${diff} percentage points. Shown because the false discovery rate q = ${s.q == null ? "n/a" : s.q.toFixed(3)} is below 0.10, each group has at least 5 buys and the difference is at least 10 points.`,
    `One buy per token per day is counted. Your trades from ${month(p.firstTradeAt)} to ${month(p.lastTradeAt)}.`,
  ];
}

function personalLine(kind: SignalKind, s: SignalStat, p: Profile, ctx: TokenContext): PanelLine {
  const lead = kind === "pump" ? tokenMoved(ctx) : poolOpened(ctx);
  return {
    kind, tone: s.verdict === "worse" ? "warn" : "ok", source: "you", n: s.nYes,
    text: `${lead} ${youSentence(kind, s)}`,
    basis: `Based on ${s.nYes} of your trades`,
    details: personalDetails(kind, s, p),
  };
}

const AGG_SITUATION: Record<SignalKind, string> = { pump: "after a pump", new_pool: "in pools under a day old" };

function coldStartLine(kind: SignalKind, agg: Aggregate): PanelLine {
  const details = [
    `Median return one month (30 days) after the buy: ${pctText(agg.medYes)} for ${agg.nYes} buys ${SITUATION[kind]}, ${pctText(agg.medNo)} for ${agg.nNo} other buys.`,
    `Wallet-weighted: the median of each trader first, then the median across the ${agg.wallets} traders, so no single trader dominates.`,
    ...(agg.fromWebsite && agg.fromWebsite > 0
      ? [`${agg.wallets - agg.fromWebsite} from our research runs, ${agg.fromWebsite} from website users.`]
      : []),
    "Shown because your own history does not have at least 5 buys in each group yet.",
  ];
  return {
    kind: "cold_start", tone: "warn", source: "aggregate", n: agg.nYes,
    text: `Not enough of your own trades yet. Across the ${agg.wallets} traders we analyzed, buys ${AGG_SITUATION[kind]} were usually ${moveText(agg.medYes)} a month later.`,
    basis: `Based on ${agg.nYes} trades from ${agg.wallets} traders`,
    details,
  };
}

/**
 * SOL, USDC and USDT: CoinGecko's token OHLCV often comes from a thin pool (SOL/MONERO, USDC/ACR) with no candle 24h
 * back. They are among the most-bought tokens on Jupiter, so "Today's price change isn't available." would greet many
 * first visits. Their unavailable line is left out; a real 24h change is still shown.
 * Owner decision 2026-12-07 (M5 finding 2, option c); picking the most liquid pool ourselves (option a) is deferred.
 */
const MAJOR_MINTS = new Set([
  "So11111111111111111111111111111111111111112", // wrapped SOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);

/** The token's own facts. A fact a personal line already states ("This token is up 42% today.") is not repeated. */
function tokenLines(ctx: TokenContext, covered: { pump: boolean; pool: boolean }): PanelLine[] {
  const out: PanelLine[] = [];
  if (ctx.isNewPool === true && ctx.oldestPoolCreatedAt && !covered.pool) {
    out.push({ kind: "token", tone: "warn", text: poolOpened(ctx) });
  }
  if (ctx.change24h != null) {
    if (!covered.pump) out.push({ kind: "token", tone: ctx.pumped ? "warn" : "neutral", text: tokenMoved(ctx) });
  } else if (out.length === 0 && !covered.pool && !MAJOR_MINTS.has(ctx.mint)) {
    out.push({ kind: "token", tone: "neutral", text: "Today's price change isn't available." });
  }
  return out;
}

/**
 * Pump and new pool weigh the same (owner decision, D8). A signal is considered only when it applies to the token.
 * Then: user's own finding passes the display rule (worse / better) → personal line; user lacks data → aggregate line;
 * no_difference → nothing. Any personal warn line triggers the interstitial.
 */
function signalLine(applies: boolean, kind: SignalKind, s: SignalStat, p: Profile, ctx: TokenContext, agg: Aggregate): PanelLine | null {
  if (!applies) return null;
  if (s.verdict === "worse" || s.verdict === "better") return personalLine(kind, s, p, ctx);
  if (s.verdict === "insufficient" && agg.wallets > 0) return coldStartLine(kind, agg);
  return null;
}

export function decidePanel({ profile, profileStatus, ctx, aggregates }: PanelInput): PanelPayload {
  const signals: PanelLine[] = [];
  const statusLines: PanelLine[] = [];
  let status: PanelPayload["status"] = profileStatus;

  if (profileStatus === "building") {
    statusLines.push({ kind: "status", tone: "neutral", text: "Building your profile (~30s)" });
  } else if (profileStatus === "no_wallet" || !profile) {
    status = "no_wallet";
    statusLines.push({ kind: "status", tone: "neutral", text: "Connect a wallet or paste your address in the Mood Mirror popup." });
  } else if (profile.isBot) {
    status = "bot";
    statusLines.push({ kind: "status", tone: "neutral", text: "This wallet trades like a bot; personal stats are not shown." });
  } else {
    const { pump, newPool } = profile.stats;
    const p = signalLine(ctx.pumped === true, "pump", pump, profile, ctx, aggregates.pump);
    const n = signalLine(ctx.isNewPool === true, "new_pool", newPool, profile, ctx, aggregates.newPool);
    for (const l of [p, n]) if (l) signals.push(l);
  }

  const covered = { pump: signals.some((l) => l.kind === "pump"), pool: signals.some((l) => l.kind === "new_pool") };
  const lines: PanelLine[] = [...tokenLines(ctx, covered), ...statusLines, ...signals];

  // F&G stays a context line only (D8): never a finding, never a trigger.
  if (ctx.fearGreed) {
    lines.push({
      kind: "context", tone: "neutral", text: `Market mood: ${ctx.fearGreed.label}`,
      details: [`Crypto Fear & Greed index: ${ctx.fearGreed.value}/100 (${ctx.fearGreed.label}) on ${ctx.fearGreed.day}. Context only: it is not part of your stats.`],
    });
  }
  const interstitial = lines.some((l) => l.source === "you" && l.tone === "warn");
  return { mint: ctx.mint, status, lines, interstitial, attribution: "Data by CoinGecko API", disclaimer: "Not financial advice" };
}

export interface MiniProfile { label: string; line: string; basis?: string }

/**
 * Popup summary (M3c): a label and the strongest finding, in the panel's own words. Pump and new pool weigh the same
 * (D8), so the label comes from whichever finding has the larger difference — not from `traderType`, which ignores a
 * "worse" new-pool finding.
 */
export function miniProfile(p: Profile): MiniProfile {
  if (p.isBot) return { label: "Bot-like activity", line: "This wallet trades like a bot; personal stats are not shown." };
  const { pump, newPool } = p.stats;
  const findings = [
    { s: pump, kind: "pump" as const, worse: "Pump chaser", better: "Momentum rider" },
    { s: newPool, kind: "new_pool" as const, worse: "Early pool chaser", better: "Early pool hunter" },
  ].filter((f) => f.s.verdict === "worse" || f.s.verdict === "better");
  if (findings.length) {
    const top = findings.reduce((a, b) => (Math.abs(b.s.diffPts ?? 0) > Math.abs(a.s.diffPts ?? 0) ? b : a));
    return {
      label: top.s.verdict === "worse" ? top.worse : top.better,
      line: youSentence(top.kind, top.s),
      basis: `Based on ${top.s.nYes} of your trades`,
    };
  }
  if (pump.verdict === "insufficient" && newPool.verdict === "insufficient") {
    return { label: "Not enough history yet", line: "We need at least 5 of your buys in a situation before showing a pattern." };
  }
  return { label: "No clear pattern", line: "No pattern stands out yet in your buys after pumps or in new pools." };
}
