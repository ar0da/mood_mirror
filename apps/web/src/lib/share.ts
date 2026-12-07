// Share-on-X copy and intent URL builder (consumer language: no "n=", "median", "30d" or "q").
import { miniProfile, moveText } from "@mood-mirror/engine/panel";
import type { SignalStat } from "@mood-mirror/engine/personal";
import type { Profile } from "@mood-mirror/engine/pipeline";

export const FALLBACK_SHARE_TEXT = "I checked my own Solana trading habits with Mood Mirror.";
export const MAX_SHARE_CHARS = 230;

function firstPersonLine(kind: "pump" | "new_pool", s: SignalStat): string {
  const a = moveText(s.medYes);
  const b = moveText(s.medNo);
  const betterLead = (s.medYes ?? 0) > 0;

  if (kind === "pump") {
    if (s.verdict === "better") {
      return betterLead
        ? `When I bought after a pump I was usually ${a} a month later. Other buys: ${b}. This style worked for me.`
        : `When I bought after a pump I was usually ${a} a month later, better than my other buys (${b}).`;
    }
    return `When I bought after a pump I was usually ${a} a month later. Other buys: ${b}.`;
  }

  if (s.verdict === "better") {
    return betterLead
      ? `My early buys in pools under a day old were usually ${a} a month later. Other buys: ${b}. This style worked for me.`
      : `My early buys in pools under a day old were usually ${a} a month later, better than my other buys (${b}).`;
  }
  return `My buys in pools under a day old were usually ${a} a month later. Other buys: ${b}.`;
}

function clamp(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/**
 * First-person headline from miniProfile's strongest personal comparison, in consumer language.
 * Falls back to a neutral line when there is no personal verdict (or for bot profiles). Always ≤ 230 chars.
 */
export function shareText(profile: Profile): string {
  if (profile.isBot) return FALLBACK_SHARE_TEXT;
  const { pump, newPool } = profile.stats;
  const findings = [
    { s: pump, kind: "pump" as const },
    { s: newPool, kind: "new_pool" as const },
  ].filter((f) => f.s.verdict === "worse" || f.s.verdict === "better");

  if (!findings.length) return FALLBACK_SHARE_TEXT;

  const top = findings.reduce((a, b) => (Math.abs(b.s.diffPts ?? 0) > Math.abs(a.s.diffPts ?? 0) ? b : a));
  const { label } = miniProfile(profile);
  const sentence = firstPersonLine(top.kind, top.s);
  const withLabel = `${label}: ${sentence}`;
  return clamp(withLabel.length <= MAX_SHARE_CHARS ? withLabel : sentence, MAX_SHARE_CHARS);
}

/** Build the X post intent URL with encoded text and `<siteUrl>?address=<wallet>`. */
export function shareUrl(profile: Profile, siteUrl: string): string {
  const target = new URL(siteUrl);
  target.search = "";
  target.hash = "";
  target.searchParams.set("address", profile.wallet);

  const intent = new URL("https://x.com/intent/post");
  intent.searchParams.set("text", shareText(profile));
  intent.searchParams.set("url", target.toString());
  return intent.toString();
}
