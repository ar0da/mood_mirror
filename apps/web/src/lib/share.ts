// Share-on-X copy and intent URL builder (consumer language: no "n=", "median", "30d" or "q").
import { miniProfile, moveText } from "@mood-mirror/engine/panel";
import type { SignalStat } from "@mood-mirror/engine/personal";
import type { Profile } from "@mood-mirror/engine/pipeline";

export const FALLBACK_SHARE_TEXT = "I checked my own Solana trading habits with Mood Mirror.";
export const MAX_SHARE_CHARS = 230;

function article(word: string): "a" | "an" {
  return /^[aeiou]/i.test(word) ? "an" : "a";
}

function clamp(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

function fitLines(lines: string[]): string {
  const full = lines.join("\n");
  if (full.length <= MAX_SHARE_CHARS) return full;
  const withoutHook = lines.length >= 4 ? lines.slice(0, 3).join("\n") : full;
  return clamp(withoutHook, MAX_SHARE_CHARS);
}

function findingLines(label: string, kind: "pump" | "new_pool", s: SignalStat): string[] {
  const dot = s.verdict === "worse" ? "🟠" : "🟢";
  const situation = kind === "pump" ? "Buying after a pump" : "Buying pools under a day old";
  const hook =
    s.verdict === "worse"
      ? "Mirror doesn't lie. What's yours? 👇"
      : "Turns out my FOMO works?? What's yours? 👇";

  return [
    `🪞 My trading mirror says I'm ${article(label)} ${label} ${dot}`,
    `${situation}: ${moveText(s.medYes)} a month later.`,
    `My other buys: ${moveText(s.medNo)}.`,
    hook,
  ];
}

/**
 * Playful first-person post text from miniProfile's strongest personal comparison, in consumer language.
 * Falls back to a neutral line for bot profiles. Always ≤ 230 chars.
 */
export function shareText(profile: Profile): string {
  if (profile.isBot) return FALLBACK_SHARE_TEXT;
  const { pump, newPool } = profile.stats;
  const findings = [
    { s: pump, kind: "pump" as const },
    { s: newPool, kind: "new_pool" as const },
  ].filter((f) => f.s.verdict === "worse" || f.s.verdict === "better");

  if (findings.length) {
    const top = findings.reduce((a, b) => (Math.abs(b.s.diffPts ?? 0) > Math.abs(a.s.diffPts ?? 0) ? b : a));
    const { label } = miniProfile(profile);
    return fitLines(findingLines(label, top.kind, top.s));
  }

  if (pump.verdict === "insufficient" && newPool.verdict === "insufficient") {
    return fitLines([
      "🪞 I asked my trading mirror about my Solana habits.",
      "Not enough trades yet to see a pattern. Check yours 👇",
    ]);
  }

  return fitLines([
    "🪞 I asked my trading mirror about my Solana habits.",
    "It says: no clear pattern. Boring or balanced? 🤔",
    "Check yours 👇",
  ]);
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
