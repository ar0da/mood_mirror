// Personal share card: pure data model (unit-tested) + 1200×675 Canvas 2D renderer with mirrored reflection.
import { miniProfile } from "@mood-mirror/engine/panel";
import type { Profile } from "@mood-mirror/engine/pipeline";
import { shortAddress } from "./address.ts";

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 675;

export type CardMood = "warn" | "ok" | "none";

export interface CardStat {
  title: string;
  these: number;
  others: number;
}

export interface CardModel {
  label: string;
  mood: CardMood;
  intro: string;
  stats: CardStat[];
  buys: number;
  shortWallet: string;
}

const INTRO = "My trading mirror says";
const FONT_NAME = "Bricolage Grotesque";
const FONT_URL = "url(fonts/bricolage-grotesque.woff2)";
const FONT_STACK = `"${FONT_NAME}", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;

const BG = "#0D0F1C";
const FG = "#F5F7FF";
const FG_2 = "#B4BCD4";
const FG_3 = "#8E97B3";
const SITE_LABEL = "ar0da.github.io/mood_mirror";

type Rgb = readonly [number, number, number];
const MOOD_RGB: Record<CardMood, Rgb> = {
  warn: [255, 181, 71],
  ok: [61, 220, 151],
  none: [148, 163, 184],
};
const VIOLET_RGB: Rgb = [167, 139, 250];

const rgba = ([r, g, b]: Rgb, a: number) => `rgba(${r}, ${g}, ${b}, ${a})`;
const rgb = ([r, g, b]: Rgb) => `rgb(${r}, ${g}, ${b})`;

/** −0.56 → "−56%" (real minus U+2212), 0.45 → "+45%", 0 → "0%". */
export function fmtMove(x: number): string {
  const r = Math.round(x * 100);
  if (r > 0) return `+${r}%`;
  if (r < 0) return `\u2212${Math.abs(r)}%`;
  return "0%";
}

/** Build the pure data model for a profile's share card, or null for bot profiles. */
export function cardModel(profile: Profile): CardModel | null {
  if (profile.isBot) return null;

  const { pump, newPool } = profile.stats;
  const { label } = miniProfile(profile);
  const findings = [
    { s: pump, kind: "pump" as const },
    { s: newPool, kind: "new_pool" as const },
  ].filter((f) => f.s.verdict === "worse" || f.s.verdict === "better");

  let mood: CardMood = "none";
  const stats: CardStat[] = [];

  if (findings.length) {
    const top = findings.reduce((a, b) => (Math.abs(b.s.diffPts ?? 0) > Math.abs(a.s.diffPts ?? 0) ? b : a));
    mood = top.s.verdict === "worse" ? "warn" : "ok";
    if (top.s.medYes != null && top.s.medNo != null) {
      stats.push({
        title: top.kind === "pump" ? "When I bought after a pump" : "When I bought pools under a day old",
        these: top.s.medYes,
        others: top.s.medNo,
      });
    }
  } else if (pump.verdict === "no_difference" && pump.medYes != null && pump.medNo != null) {
    stats.push({
      title: "When I bought after a pump",
      these: pump.medYes,
      others: pump.medNo,
    });
  }

  return {
    label,
    mood,
    intro: INTRO,
    stats,
    buys: profile.buyCount,
    shortWallet: shortAddress(profile.wallet),
  };
}

let fontPromise: Promise<boolean> | null = null;

/** Load the self-hosted Bricolage Grotesque variable font once; falls back silently to system-ui on failure. */
export function ensureCardFont(): Promise<boolean> {
  if (fontPromise) return fontPromise;
  if (typeof FontFace === "undefined" || typeof document === "undefined" || !document.fonts) {
    fontPromise = Promise.resolve(false);
    return fontPromise;
  }
  fontPromise = (async () => {
    try {
      const face = new FontFace(FONT_NAME, FONT_URL, { weight: "400 800" });
      await face.load();
      document.fonts.add(face);
      return true;
    } catch {
      return false;
    }
  })();
  return fontPromise;
}

function setLetterSpacing(ctx: CanvasRenderingContext2D, px: number): void {
  const ext = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ("letterSpacing" in ext) ext.letterSpacing = px === 0 ? "0px" : `${px}px`;
}

function labelFont(size: number): string {
  return `800 ${size}px ${FONT_STACK}`;
}

function labelTracking(size: number): number {
  return -Math.round(size * 0.025 * 10) / 10;
}

interface FittedLabel {
  lines: string[];
  size: number;
  tracking: number;
}

function maxLineWidth(ctx: CanvasRenderingContext2D, lines: string[], size: number): number {
  ctx.font = labelFont(size);
  setLetterSpacing(ctx, labelTracking(size));
  let max = 0;
  for (const line of lines) {
    const w = ctx.measureText(line).width;
    if (w > max) max = w;
  }
  return max;
}

function bestTwoLineSplit(ctx: CanvasRenderingContext2D, text: string): [string, string] | null {
  const words = text.trim().split(/\s+/);
  if (words.length < 2) return null;
  ctx.font = labelFont(80);
  setLetterSpacing(ctx, labelTracking(80));
  let best: [string, string] | null = null;
  let bestMax = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ");
    const b = words.slice(i).join(" ");
    const m = Math.max(ctx.measureText(a).width, ctx.measureText(b).width);
    if (m < bestMax) {
      bestMax = m;
      best = [a, b];
    }
  }
  return best;
}

function fitSize(ctx: CanvasRenderingContext2D, lines: string[], maxWidth: number, maxSize: number, minSize: number): number {
  for (let size = maxSize; size >= minSize; size -= 2) {
    if (maxLineWidth(ctx, lines, size) <= maxWidth) return size;
  }
  return 0;
}

function fitLabel(ctx: CanvasRenderingContext2D, label: string, maxWidth: number): FittedLabel {
  const oneSize = fitSize(ctx, [label], maxWidth, 128, 64);
  if (oneSize >= 84) {
    return { lines: [label], size: oneSize, tracking: labelTracking(oneSize) };
  }

  const split = bestTwoLineSplit(ctx, label);
  if (split) {
    const twoSize = fitSize(ctx, split, maxWidth, 108, 64);
    if (twoSize > 0 && (oneSize === 0 || twoSize > oneSize)) {
      return { lines: split, size: twoSize, tracking: labelTracking(twoSize) };
    }
  }

  if (oneSize > 0) {
    return { lines: [label], size: oneSize, tracking: labelTracking(oneSize) };
  }

  const fallbackLines = split ?? [label];
  const fallbackSize = fitSize(ctx, fallbackLines, maxWidth, 64, 40) || 40;
  return { lines: fallbackLines, size: fallbackSize, tracking: labelTracking(fallbackSize) };
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && ctx.measureText(next).width > maxWidth) {
      lines.push(cur);
      cur = w;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function drawGlow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: Rgb,
  peakAlpha: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(rx, ry);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, rgba(color, peakAlpha));
  g.addColorStop(0.45, rgba(color, peakAlpha * 0.42));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawReflection(
  ctx: CanvasRenderingContext2D,
  fitted: FittedLabel,
  baselines: number[],
  leftX: number,
  maxWidth: number,
  waterlineY: number,
  refHeight: number,
): void {
  const doc = ctx.canvas?.ownerDocument ?? (typeof document !== "undefined" ? document : null);
  if (!doc || refHeight <= 0) return;

  const padX = 12;
  const offW = Math.ceil(maxWidth + padX * 2);
  const offH = Math.ceil(refHeight);
  const off = doc.createElement("canvas");
  off.width = offW;
  off.height = offH;
  const rctx = off.getContext("2d");
  if (!rctx) return;

  rctx.save();
  rctx.scale(1, -1);
  rctx.font = labelFont(fitted.size);
  setLetterSpacing(rctx, fitted.tracking);
  rctx.fillStyle = FG;
  rctx.textBaseline = "alphabetic";
  rctx.textAlign = "left";
  // Only the line nearest the water is reflected; upper lines would land on the footer.
  const last = fitted.lines.length - 1;
  rctx.fillText(fitted.lines[last]!, padX, -(waterlineY - baselines[last]!));
  rctx.restore();

  // Subtle horizontal water-ripple gaps across the reflection.
  rctx.save();
  rctx.globalCompositeOperation = "destination-out";
  const ripples: [number, number, number][] = [
    [22, 2, 0.55],
    [52, 2.5, 0.62],
    [88, 3, 0.68],
  ];
  for (const [ry, rh, alpha] of ripples) {
    if (ry < offH) {
      rctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
      rctx.fillRect(0, ry, offW, rh);
    }
  }
  rctx.restore();

  // Vertical alpha fade (0.35 → 0) into the dark background.
  rctx.save();
  rctx.globalCompositeOperation = "destination-in";
  const fadeEnd = Math.min(offH, Math.round(fitted.size * 1.35));
  const fade = rctx.createLinearGradient(0, 0, 0, fadeEnd);
  fade.addColorStop(0, "rgba(0, 0, 0, 0.35)");
  fade.addColorStop(0.42, "rgba(0, 0, 0, 0.14)");
  fade.addColorStop(0.82, "rgba(0, 0, 0, 0.03)");
  fade.addColorStop(1, "rgba(0, 0, 0, 0)");
  rctx.fillStyle = fade;
  rctx.fillRect(0, 0, offW, offH);
  rctx.restore();

  ctx.drawImage(off, leftX - padX, waterlineY + 1);
}

function fitStatNumberSize(ctx: CanvasRenderingContext2D, texts: string[], maxWidth: number): number {
  let size = 96;
  while (size > 56) {
    ctx.font = `800 ${size}px ${FONT_STACK}`;
    setLetterSpacing(ctx, -Math.round(size * 0.025 * 10) / 10);
    if (texts.every((t) => ctx.measureText(t).width <= maxWidth)) break;
    size -= 4;
  }
  setLetterSpacing(ctx, 0);
  return size;
}

function drawStatNumber(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  baselineY: number,
  size: number,
  color: string,
): void {
  ctx.font = `800 ${size}px ${FONT_STACK}`;
  setLetterSpacing(ctx, -Math.round(size * 0.025 * 10) / 10);
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, x, baselineY);
  setLetterSpacing(ctx, 0);
}

function drawOrb(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, color: Rgb): void {
  ctx.save();
  ctx.shadowColor = rgba(color, 0.6);
  ctx.shadowBlur = 16;
  const g = ctx.createRadialGradient(cx - radius * 0.36, cy - radius * 0.44, radius * 0.08, cx, cy, radius);
  g.addColorStop(0, "rgba(255, 255, 255, 0.96)");
  g.addColorStop(0.38, rgb(color));
  g.addColorStop(0.72, rgba(color, 0.55));
  g.addColorStop(1, "#141628");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
  ctx.stroke();
  ctx.restore();
}

/** Draw a 1200×675 Mood Mirror share card onto `ctx`. Call `await ensureCardFont()` first for Bricolage Grotesque. */
export function drawCard(ctx: CanvasRenderingContext2D, m: CardModel): void {
  const moodColor = MOOD_RGB[m.mood];
  const margin = 72;
  const leftX = margin;
  const leftMaxW = 632;
  const dividerX = 744;
  const rightX = 780;
  const rightMaxW = CARD_WIDTH - margin - rightX; // 348px
  const footerY = 618;

  ctx.save();
  setLetterSpacing(ctx, 0);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  // 1. Dark canvas background + soft mood radial glows
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  drawGlow(ctx, 180, 90, 680, 500, moodColor, 0.28);
  drawGlow(ctx, 1080, 610, 520, 390, moodColor, 0.13);

  // 2. Left column: intro, hero label, waterline, mirrored reflection
  const fitted = fitLabel(ctx, m.label, leftMaxW);
  const waterlineY = fitted.lines.length > 1 ? 378 : 346;

  ctx.font = labelFont(fitted.size);
  setLetterSpacing(ctx, fitted.tracking);
  const lastMetrics = ctx.measureText(fitted.lines[fitted.lines.length - 1]!);
  const firstMetrics = ctx.measureText(fitted.lines[0]!);
  const descent = Math.ceil(lastMetrics.actualBoundingBoxDescent || fitted.size * 0.22);
  const ascent = Math.ceil(firstMetrics.actualBoundingBoxAscent || fitted.size * 0.74);
  const lineStep = Math.round(fitted.size * 1.06);

  const lastBaselineY = waterlineY - Math.max(12, descent + 8);
  const baselines = fitted.lines.map((_, i) => lastBaselineY - (fitted.lines.length - 1 - i) * lineStep);
  const labelTopY = baselines[0]! - ascent;

  // Intro line
  setLetterSpacing(ctx, 0);
  ctx.font = `500 30px ${FONT_STACK}`;
  ctx.fillStyle = FG_2;
  ctx.fillText(m.intro, leftX, labelTopY - 26);

  // Hero label
  ctx.font = labelFont(fitted.size);
  setLetterSpacing(ctx, fitted.tracking);
  ctx.fillStyle = FG;
  for (let i = 0; i < fitted.lines.length; i++) {
    ctx.fillText(fitted.lines[i]!, leftX, baselines[i]!);
  }
  setLetterSpacing(ctx, 0);

  // Waterline (1px mood-colored line fading out to the right, with faint shimmer)
  const lineEndX = leftX + leftMaxW;
  const glowGrad = ctx.createLinearGradient(leftX, waterlineY, lineEndX, waterlineY);
  glowGrad.addColorStop(0, rgba(moodColor, 0.24));
  glowGrad.addColorStop(0.55, rgba(moodColor, 0.1));
  glowGrad.addColorStop(1, rgba(moodColor, 0));
  ctx.fillStyle = glowGrad;
  ctx.fillRect(leftX, waterlineY - 1, leftMaxW, 3);

  const lineGrad = ctx.createLinearGradient(leftX, waterlineY, lineEndX, waterlineY);
  lineGrad.addColorStop(0, rgba(moodColor, 0.92));
  lineGrad.addColorStop(0.5, rgba(moodColor, 0.45));
  lineGrad.addColorStop(1, rgba(moodColor, 0));
  ctx.fillStyle = lineGrad;
  ctx.fillRect(leftX, waterlineY, leftMaxW, 1.5);

  // Mirrored fading reflection directly under the waterline
  const refHeight = Math.max(0, footerY - 34 - waterlineY);
  drawReflection(ctx, fitted, baselines, leftX, leftMaxW, waterlineY, refHeight);

  // Subtle vertical separator between left hero and right stats
  const divGrad = ctx.createLinearGradient(dividerX, 96, dividerX, 540);
  divGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
  divGrad.addColorStop(0.18, "rgba(255, 255, 255, 0.10)");
  divGrad.addColorStop(0.82, "rgba(255, 255, 255, 0.10)");
  divGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = divGrad;
  ctx.fillRect(dividerX, 96, 1, 444);

  // 3. Right column: stat comparison or empty-data message
  const stat = m.stats[0];
  if (stat) {
    ctx.font = `500 24px ${FONT_STACK}`;
    const titleLines = wrapText(ctx, stat.title, rightMaxW);
    const titleLineH = 31;
    const titleStartY = titleLines.length === 1 ? 162 : 148;

    ctx.fillStyle = FG_2;
    for (let i = 0; i < titleLines.length; i++) {
      ctx.fillText(titleLines[i]!, rightX, titleStartY + i * titleLineH);
    }

    const theseText = fmtMove(stat.these);
    const othersText = fmtMove(stat.others);
    const numSize = fitStatNumberSize(ctx, [theseText, othersText], rightMaxW);

    const num1BaselineY = titleStartY + (titleLines.length - 1) * titleLineH + 108;
    drawStatNumber(ctx, theseText, rightX, num1BaselineY, numSize, rgb(moodColor));

    ctx.font = `500 22px ${FONT_STACK}`;
    ctx.fillStyle = FG_3;
    ctx.fillText("a month later", rightX, num1BaselineY + 34);

    const num2BaselineY = num1BaselineY + 158;
    drawStatNumber(ctx, othersText, rightX, num2BaselineY, numSize, rgb(VIOLET_RGB));

    ctx.font = `500 22px ${FONT_STACK}`;
    ctx.fillStyle = FG_3;
    ctx.fillText("my other buys", rightX, num2BaselineY + 34);
  } else {
    ctx.font = `500 26px ${FONT_STACK}`;
    ctx.fillStyle = FG_2;
    const msgLines = wrapText(ctx, "Not enough trades yet to see a pattern.", rightMaxW);
    const lh = 36;
    const centerY = 324;
    const firstY = centerY - ((msgLines.length - 1) * lh) / 2;
    ctx.textBaseline = "middle";
    for (let i = 0; i < msgLines.length; i++) {
      ctx.fillText(msgLines[i]!, rightX, firstY + i * lh);
    }
    ctx.textBaseline = "alphabetic";
  }

  // 4. Footer row: orb + brand, wallet + buy count, site URL
  const orbR = 13;
  drawOrb(ctx, leftX + orbR, footerY, orbR, moodColor);

  ctx.textBaseline = "middle";
  ctx.font = `600 22px ${FONT_STACK}`;
  ctx.fillStyle = "#DCE1F2";
  ctx.textAlign = "left";
  const brandX = leftX + orbR * 2 + 12;
  ctx.fillText("Mood Mirror", brandX, footerY);
  const brandRight = brandX + ctx.measureText("Mood Mirror").width;

  ctx.font = `500 22px ${FONT_STACK}`;
  ctx.fillStyle = FG_3;
  ctx.textAlign = "right";
  const siteRight = CARD_WIDTH - margin;
  ctx.fillText(SITE_LABEL, siteRight, footerY);
  const siteLeft = siteRight - ctx.measureText(SITE_LABEL).width;

  const buysWord = m.buys === 1 ? "buy" : "buys";
  const metaText = `${m.shortWallet} · ${m.buys} ${buysWord} analyzed`;
  ctx.textAlign = "center";
  ctx.fillText(metaText, (brandRight + siteLeft) / 2, footerY);

  ctx.restore();
}
