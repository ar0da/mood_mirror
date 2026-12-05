// Everything Mood Mirror draws on jup.ag lives in one host <div id="mood-mirror-root"> on document.body (outside jup.ag's
// React tree) with a closed Shadow DOM (D5). Text from the API is only ever set with textContent, never innerHTML.
// The panel never reads jup.ag's layout: it sits in a fixed corner (bottom-left by default, D9 "no DOM dependency"),
// and the user can move it to the other corner or minimize it to a one-line badge. Both choices live in
// chrome.storage.local (panelCorner, panelCollapsed).
//
// Look: a frosted-glass card tinted by the panel's "mood" (amber when one of the user's own findings is a warning,
// mint when one has worked for them, violet otherwise). On jup.ag nothing moves on its own: motion plays only on hover
// and once when the panel appears or its mood changes (owner decision). All of it is off under prefers-reduced-motion.
import type { PanelLine, PanelPayload } from "@mood-mirror/engine/panel";
import type { Decision } from "./interstitial.ts";

const CSS = `
:host { all: initial; }
.mm { --glass: rgba(16, 18, 34, .82); --line: rgba(255, 255, 255, .10); --fg: #F5F7FF; --fg-2: #B4BCD4;
  --amber: 255, 181, 71; --mint: 61, 220, 151; --violet: 167, 139, 250; --slate: 148, 163, 184; --mood: var(--violet);
  font: 14px/1.5 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-variant-numeric: tabular-nums; color: var(--fg); text-align: left; }
.mood-warn { --mood: var(--amber); }
.mood-ok { --mood: var(--mint); }
.mood-calm { --mood: var(--violet); }
.dock { position: fixed; bottom: 16px; z-index: 2147483646; max-width: calc(100vw - 32px); }
.dock.left { left: 16px; }
.dock.right { right: 16px; }
/* Frosted glass, tinted by the mood from the top-left, with a mood-coloured glow underneath. 82% opaque: text keeps
   WCAG AA even over a white backdrop. */
.glass { position: relative; isolation: isolate; box-sizing: border-box;
  background: radial-gradient(120% 80% at 0% 0%, rgba(var(--mood), .26), transparent 60%),
    radial-gradient(90% 60% at 100% 100%, rgba(var(--mood), .10), transparent 70%), var(--glass);
  -webkit-backdrop-filter: blur(18px) saturate(160%); backdrop-filter: blur(18px) saturate(160%);
  border: 1px solid rgba(255, 255, 255, .12);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .14), 0 0 0 1px rgba(var(--mood), .18), 0 24px 60px -14px rgba(var(--mood), .45), 0 18px 40px rgba(0, 0, 0, .45);
  transition: box-shadow .25s ease, transform .2s ease; }
.glass:hover { box-shadow: inset 0 1px 0 rgba(255, 255, 255, .18), 0 0 0 1px rgba(var(--mood), .35), 0 28px 70px -12px rgba(var(--mood), .6), 0 18px 40px rgba(0, 0, 0, .45); }
.card { width: 320px; max-width: 100%; max-height: calc(100vh - 32px); overflow-y: auto; border-radius: 18px; }
/* Played once when the card appears or its mood changes (building → ready, a new token). */
.card.settle { animation: settle .38s cubic-bezier(.2, .8, .2, 1) 1; }
@keyframes settle { from { opacity: .55; transform: translateY(6px); box-shadow: 0 0 0 1px rgba(var(--mood), 0), 0 18px 40px rgba(0, 0, 0, .45); } }
/* The mirror mark: a glass disc in the mood colour. A glint crosses it on hover, and once on a mood change. */
.mirror { position: relative; flex: none; width: 18px; height: 18px; border-radius: 50%; overflow: hidden;
  background: radial-gradient(circle at 32% 28%, rgba(255, 255, 255, .95), rgb(var(--mood)) 38%, rgba(var(--mood), .55) 70%, #141628 100%);
  box-shadow: 0 0 0 1.25px rgba(255, 255, 255, .85), 0 0 10px rgba(var(--mood), .6); }
.mirror::after { content: ""; position: absolute; top: -30%; bottom: -30%; width: 38%; left: -60%;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, .85), transparent); transform: skewX(-20deg); }
.head:hover .mirror::after, .badge:hover .mirror::after, .settle .mirror::after { animation: glint .9s cubic-bezier(.3, .7, .4, 1) 1; }
@keyframes glint { from { left: -60%; } to { left: 130%; } }
.head { display: flex; align-items: center; gap: 9px; padding: 11px 6px 9px 14px; }
.title { font-weight: 650; white-space: nowrap; }
.tag { display: inline-flex; align-items: center; padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 650; white-space: nowrap;
  color: rgb(var(--mood)); background: rgba(var(--mood), .14); border: 1px solid rgba(var(--mood), .40); }
.spacer { flex: 1; }
.ib { all: unset; box-sizing: border-box; width: 28px; height: 28px; display: grid; place-items: center; border-radius: 8px;
  color: var(--fg-2); cursor: pointer; transition: background-color .15s, color .15s; }
.ib:hover { background: rgba(255, 255, 255, .08); color: var(--fg); }
.ib svg { width: 16px; height: 16px; }
.lines { padding: 2px 8px 6px; }
.ln { display: grid; grid-template-columns: 18px minmax(0, 1fr); gap: 10px; padding: 10px 8px; border-radius: 12px; transition: background-color .18s ease; }
.ln + .ln { margin-top: 2px; }
.ln:hover { background: rgba(255, 255, 255, .05); }
.ln > svg { width: 18px; height: 18px; margin-top: 1px; transition: filter .18s ease; }
.ln:hover > svg { filter: drop-shadow(0 0 6px currentColor); }
.ln.warn { --tone: var(--amber); }
.ln.ok { --tone: var(--mint); }
.ln.warn > svg, .ln.ok > svg { color: rgb(var(--tone)); }
.ln.neutral > svg { color: var(--fg-2); }
.ln.neutral .txt { color: #D5DAEA; }
.ln.you { background: linear-gradient(90deg, rgba(var(--tone), .16), rgba(var(--tone), .04)); box-shadow: inset 2px 0 0 rgb(var(--tone)); }
.ln.you:hover { background: linear-gradient(90deg, rgba(var(--tone), .24), rgba(var(--tone), .07)); }
.ln.agg { border: 1px dashed rgba(255, 255, 255, .22); }
.who { font-size: 12px; font-weight: 650; margin-bottom: 2px; color: rgb(var(--tone, var(--slate))); }
.ln.agg .who { color: var(--fg-2); }
.txt b { font-weight: 700; }
.basis { margin-top: 4px; font-size: 12px; color: var(--fg-2); }
details { margin-top: 3px; font-size: 12px; color: var(--fg-2); }
summary { cursor: pointer; width: fit-content; border-radius: 4px; color: rgb(var(--violet)); }
summary:hover { text-decoration: underline; }
details p { margin: 5px 0 0; line-height: 1.45; }
.row { display: flex; flex-wrap: wrap; gap: 8px; padding: 2px 14px 12px; }
.btn { all: unset; box-sizing: border-box; cursor: pointer; padding: 7px 14px; border-radius: 10px; font-size: 13px; font-weight: 600;
  background: rgba(255, 255, 255, .08); color: var(--fg); border: 1px solid rgba(255, 255, 255, .16); transition: background-color .15s, border-color .15s; }
.btn:hover { background: rgba(255, 255, 255, .14); }
.btn.primary { background: rgb(var(--violet)); color: #14122B; border-color: rgb(var(--violet)); }
.btn.primary:hover { background: #C4B4FF; }
.foot { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; padding: 10px 14px 12px; border-top: 1px solid var(--line); font-size: 12px; color: var(--fg-2); }
.foot .aff { grid-column: 1 / -1; }
.badge { appearance: none; margin: 0; font: inherit; color: var(--fg); text-align: left; box-sizing: border-box; display: grid; grid-template-columns: auto auto auto; justify-content: start;
  align-items: center; gap: 3px 10px; padding: 9px 14px 9px 11px; border-radius: 16px; cursor: pointer; }
.badge:hover { transform: translateY(-1px); }
.badge .t1 { font-weight: 650; white-space: nowrap; }
.badge .small { grid-column: 2 / -1; font-size: 12px; color: var(--fg-2); }
/* Narrow windows: the only free space is jup.ag's left sidebar column (~192px), so the badge stacks to fit it. */
@media (max-width: 1039px) {
  .badge { grid-template-columns: auto 1fr; max-width: 176px; padding: 9px 12px 10px 10px; }
  .badge .t1 { white-space: normal; }
  .badge .tag, .badge .small { grid-column: 1 / -1; justify-self: start; }
}
.ib:active, .btn:active, .badge:active { filter: brightness(.85); }
.ib:focus-visible, .btn:focus-visible, .badge:focus-visible, summary:focus-visible { outline: 2px solid rgb(var(--violet)); outline-offset: 2px; }
.overlay { position: fixed; inset: 0; z-index: 2147483647; display: flex; align-items: center; justify-content: center;
  padding: 16px; box-sizing: border-box; background: rgba(6, 7, 16, .62); outline: none; }
.overlay .card { width: 380px; }
.overlay .title { font-size: 16px; }
@media (prefers-reduced-motion: reduce) {
  .mm *, .mm *::before, .mm *::after { animation: none !important; transition: none !important; }
  .badge:hover { transform: none; }
}
`;

/** 16×16 / 18×18 line icons, drawn with createElementNS (no markup strings). */
type Shape = ["path" | "circle", Record<string, string>];
const STROKE = { fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round" };
const ICONS: Record<string, { box: string; shapes: Shape[] }> = {
  warn: { box: "0 0 18 18", shapes: [["path", { d: "M9 2 16.5 15.5h-15z", ...STROKE }], ["path", { d: "M9 7v4", ...STROKE, "stroke-width": "1.7" }], ["circle", { cx: "9", cy: "13.3", r: "1", fill: "currentColor" }]] },
  // "Your style" / ok: a small bar chart with no up or down trend. Deliberately not a check mark, arrow or rising
  // chart: it must not read as "go" or as a buy signal (owner decision).
  ok: { box: "0 0 18 18", shapes: [["path", { d: "M2.5 15.5h13M5 13V9M9 13V4.5M13 13V7.5", ...STROKE }]] },
  dot: { box: "0 0 18 18", shapes: [["circle", { cx: "9", cy: "9", r: "2.4", fill: "currentColor" }]] },
  group: { box: "0 0 18 18", shapes: [
    ["circle", { cx: "6.2", cy: "6.8", r: "2.4", ...STROKE, "stroke-width": "1.4" }],
    ["circle", { cx: "12", cy: "6.8", r: "2.4", ...STROKE, "stroke-width": "1.4" }],
    ["path", { d: "M2 14.5c.4-2.4 2-3.6 4.2-3.6s3.6 1.2 4 3.6M8.3 14.5c.4-2.4 1.7-3.6 3.7-3.6s3.5 1.2 4 3.6", ...STROKE, "stroke-width": "1.4" }],
  ] },
  corner: { box: "0 0 16 16", shapes: [["path", { d: "M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13", ...STROKE, "stroke-width": "1.5" }]] },
  min: { box: "0 0 16 16", shapes: [["path", { d: "M4 8h8", ...STROKE }]] },
  x: { box: "0 0 16 16", shapes: [["path", { d: "M4.5 4.5l7 7m0-7-7 7", ...STROKE }]] },
};

const ATTRIBUTION = "Data by CoinGecko API";
const DISCLAIMER = "Not financial advice";
const AFFILIATION = "Mood Mirror · not affiliated with Jupiter";
const PREFS = { corner: "panelCorner", collapsed: "panelCollapsed" } as const;
/**
 * Below these window widths the full card would cover jup.ag's swap form (Buy field, Swap button), measured on
 * 2026-12-05: the form starts at x≈352 at 1024px (left corner is clear down to ~1040px) and ends at x≈990 at 1280px
 * (right corner needs ~1360px). Only the window width is read, never jup.ag's DOM. In that case the panel opens as the
 * badge, which sits below the Swap button; clicking it still opens the card. The stored preference is not changed.
 */
const CARD_FITS = { left: "(min-width: 1040px)", right: "(min-width: 1360px)" } as const;
/** Below 1040px the swap form reaches the right edge; only the left sidebar column is free, whatever the stored corner. */
const NARROW = "(max-width: 1039px)";
/** Mood words, shown next to the colour so the tone is never colour alone. Calm has no word. */
const MOOD_TAG = { warn: "Heads-up", ok: "Your style" } as const;

type LoadingState = "waking" | "loading";
type Corner = "left" | "right";
type Mood = "warn" | "ok" | "calm";
interface ConfirmView { address: string; label: string; onYes(): void; onOther(): void }

/** The panel's mood follows the user's own findings: any personal warning → warn, else any personal ok → ok. */
export function moodOf(lines: readonly PanelLine[]): Mood {
  if (lines.some((l) => l.source === "you" && l.tone === "warn")) return "warn";
  if (lines.some((l) => l.source === "you" && l.tone === "ok")) return "ok";
  return "calm";
}

export class MirrorUi {
  private host: HTMLDivElement;
  private root: ShadowRoot;
  private panelBox: HTMLDivElement;
  private modalBox: HTMLDivElement;
  private confirm: ConfirmView | null = null;
  private note: string | null = null;
  private loading: LoadingState | null = null;
  private payload: PanelPayload | null = null;
  private closed = false;
  private modal: { p: PanelPayload; d: Decision } | null = null;
  private corner: Corner = "left";
  private collapsed = false;
  /** The user opened the badge on a window too narrow for the card (CARD_FITS); cleared by Minimize. */
  private openedNarrow = false;
  /** Mood of the card on screen (null: no card shown), so the "settle" motion plays only on a real change. */
  private shownMood: Mood | null = null;
  /** "How is this calculated?" sections the user opened, kept across re-renders (polling, notes). */
  private openDetails = new Set<string>();

  constructor(private readonly opts: { devPreview?: boolean } = {}) {
    document.getElementById("mood-mirror-root")?.remove(); // exactly one panel, even after an extension reload
    this.host = document.createElement("div");
    this.host.id = "mood-mirror-root";
    this.root = this.host.attachShadow({ mode: "closed" });
    this.panelBox = el("div", { class: "mm" }) as HTMLDivElement;
    this.modalBox = el("div", { class: "mm" }) as HTMLDivElement;
    this.root.append(el("style", {}, CSS), this.panelBox, this.modalBox);
    document.body.appendChild(this.host);
    for (const q of Object.values(CARD_FITS)) matchMedia(q).addEventListener("change", () => this.render());
    void this.loadPrefs();
  }

  private cardFits(): boolean { return matchMedia(CARD_FITS[this.corner]).matches; }
  private dockCorner(): Corner { return matchMedia(NARROW).matches ? "left" : this.corner; }

  setConfirm(v: ConfirmView | null) { this.confirm = v; this.render(); }
  setNote(text: string | null) { this.note = text; this.render(); }
  setLoading(s: LoadingState | null) { this.loading = s; this.render(); }
  /** null removes the panel. A new token re-opens a panel the user closed. */
  setPayload(p: PanelPayload | null, opts: { reopen?: boolean } = {}) {
    if (p?.mint !== this.payload?.mint) this.openDetails.clear();
    this.payload = p;
    this.loading = null;
    if (opts.reopen) this.closed = false;
    this.render();
  }
  showModal(p: PanelPayload, d: Decision) {
    const before = document.activeElement as HTMLElement | null;
    const done = (f: () => void) => () => {
      this.modal = null;
      this.renderModal();
      before?.focus?.();
      f();
    };
    this.modal = { p, d: { skip: done(d.skip), buy: done(d.buy) } };
    this.renderModal();
  }

  private async loadPrefs() {
    try {
      const s = await chrome.storage.local.get([PREFS.corner, PREFS.collapsed]);
      this.applyPrefs(s);
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local" || !(PREFS.corner in changes || PREFS.collapsed in changes)) return;
        this.applyPrefs(Object.fromEntries(Object.entries(changes).map(([k, c]) => [k, c.newValue])));
      });
    } catch {
      // storage unavailable (extension reloaded under the page): keep the defaults
    }
  }
  private applyPrefs(s: Record<string, unknown>) {
    const corner = s[PREFS.corner], collapsed = s[PREFS.collapsed];
    if (corner === "left" || corner === "right") this.corner = corner;
    if (typeof collapsed === "boolean") this.collapsed = collapsed;
    this.render();
  }
  private savePref(key: string, value: unknown) {
    chrome.storage.local.set({ [key]: value }).catch(() => {});
  }

  private currentMood(): Mood {
    return !this.loading && this.payload ? moodOf(this.payload.lines) : "calm";
  }

  private render() {
    const focusKey = (this.root.activeElement as HTMLElement | null)?.dataset?.k;
    this.panelBox.replaceChildren();
    const showPanel = !this.closed && (this.loading != null || this.payload != null);
    let cardMood: Mood | null = null;
    if (this.confirm || this.note || showPanel) {
      // A pending question or note always opens the card: the badge never hides something the user must answer.
      const asBadge = (this.collapsed || (!this.cardFits() && !this.openedNarrow)) && !this.confirm && !this.note;
      const mood = this.currentMood();
      const node = asBadge ? this.renderBadge(mood) : this.renderCard(showPanel, mood);
      if (!asBadge) cardMood = mood;
      this.panelBox.append(el("div", { class: `dock ${this.dockCorner()}` }, node));
    }
    this.shownMood = cardMood;
    if (focusKey) (this.root.querySelector(`[data-k="${focusKey}"]`) as HTMLElement | null)?.focus();
  }

  private renderCard(showPanel: boolean, mood: Mood): HTMLElement {
    const head = el("div", { class: "head" }, mirrorMark(), el("span", { class: "title" }, "Mood Mirror"),
      ...(mood !== "calm" ? [el("span", { class: "tag" }, MOOD_TAG[mood])] : []),
      el("span", { class: "spacer" }),
      iconButton("corner", "Move to other corner", "corner", () => {
        this.corner = this.corner === "left" ? "right" : "left";
        this.savePref(PREFS.corner, this.corner);
        this.render();
      }),
      iconButton("min", "Minimize", "min", () => {
        this.collapsed = true;
        this.openedNarrow = false;
        this.savePref(PREFS.collapsed, true);
        this.render();
      }),
      iconButton("x", "Close until the next token", "close", () => {
        this.closed = true;
        this.confirm = null;
        this.note = null;
        this.render();
      }),
    );
    const settle = this.shownMood !== mood ? " settle" : "";
    const card = el("section", { class: `glass card mood-${mood}${settle}`, "aria-label": "Mood Mirror" }, head);
    const lines = el("div", { class: "lines" });
    const rows: HTMLElement[] = [];
    if (this.confirm) {
      const c = this.confirm;
      lines.append(plainLine(`Detected ${c.label} — analyze?`));
      rows.push(el("div", { class: "row" }, button("Yes", c.onYes, true, "yes"), button("Use another address", c.onOther, false, "other")));
    }
    if (this.note) lines.append(plainLine(this.note, "status"));
    if (showPanel) {
      if (this.loading) {
        card.setAttribute("aria-busy", "true");
        lines.append(plainLine(this.loading === "waking" ? "Waking up Mood Mirror…" : "Loading…", "status"));
      } else if (this.payload) {
        const p = this.payload;
        if (p.status === "building") card.setAttribute("aria-busy", "true");
        p.lines.forEach((l, i) => lines.append(this.lineEl(l, `${p.mint}:${i}:${l.kind}`)));
        if (this.opts.devPreview && p.interstitial) {
          rows.push(el("div", { class: "row" }, button("Preview “Are you sure?” (dev)", () => this.showModal(p, { buy: () => {}, skip: () => {} }), false, "dev")));
        }
      }
    }
    card.append(lines, ...rows, footer(this.payload));
    return card;
  }

  private renderBadge(mood: Mood): HTMLElement {
    const lines = !this.closed && !this.loading ? this.payload?.lines ?? [] : [];
    const what = this.loading ? (this.loading === "waking" ? "Waking up…" : "Loading…") : `${lines.length} ${lines.length === 1 ? "note" : "notes"}`;
    const label = `Mood Mirror · ${what}`;
    const tag = mood !== "calm" ? MOOD_TAG[mood] : null;
    const badge = el("button", { class: `glass badge mood-${mood}`, type: "button", "data-k": "badge", "aria-label": `${label}${tag ? `, ${tag}` : ""}. Expand panel.` },
      mirrorMark(), el("span", { class: "t1" }, label),
      ...(tag ? [el("span", { class: "tag" }, tag)] : [el("span", {})]),
      el("span", { class: "small" }, "Data: CoinGecko · Not financial advice"),
    );
    badge.addEventListener("click", () => {
      if (!this.cardFits()) this.openedNarrow = true;
      this.collapsed = false;
      this.savePref(PREFS.collapsed, false);
      this.render();
      (this.root.querySelector('[data-k="min"]') as HTMLElement | null)?.focus();
    });
    return badge;
  }

  private lineEl(l: PanelLine, key: string): HTMLElement {
    const agg = l.source === "aggregate", you = l.source === "you";
    const cls = `ln ${l.tone}${you ? " you" : ""}${agg ? " agg" : ""}`;
    const toneWord = l.tone === "warn" ? "Heads-up" : l.tone === "ok" ? "Your style" : null;
    const label = agg ? `Other traders${toneWord ? `, ${toneWord}` : ""}` : you ? `Your history${toneWord ? `, ${toneWord}` : ""}` : toneWord ?? undefined;
    const glyph = icon(agg ? "group" : l.tone === "neutral" ? "dot" : l.tone, label);
    const body = el("div", { class: "t" });
    if (you || agg) body.append(el("div", { class: "who" }, you ? "Your history" : "Other traders"));
    body.append(emphasized(l.text));
    if (l.basis) body.append(el("div", { class: "basis" }, l.basis));
    if (l.details?.length) {
      const d = el("details", { "data-k": `${key}:d` }, el("summary", { "data-k": `${key}:s` }, "How is this calculated?"),
        ...l.details.map((t) => el("p", {}, t))) as HTMLDetailsElement;
      d.open = this.openDetails.has(key);
      d.addEventListener("toggle", () => { if (d.open) this.openDetails.add(key); else this.openDetails.delete(key); });
      body.append(d);
    }
    return el("div", { class: cls, ...(l.kind === "status" ? { role: "status" } : {}) }, glyph, body);
  }

  private renderModal() {
    this.modalBox.replaceChildren();
    if (!this.modal) return;
    const { p, d } = this.modal;
    const mood = moodOf(p.lines);
    const title = el("span", { class: "title", id: "mm-modal-title" }, "Are you sure?");
    const lines = el("div", { class: "lines" });
    p.lines.forEach((l, i) => lines.append(this.lineEl(l, `modal:${p.mint}:${i}:${l.kind}`)));
    const skip = button("Skip", d.skip, true, "skip");
    const card = el("section", { class: `glass card mood-${mood} settle` },
      el("div", { class: "head" }, mirrorMark(), title),
      lines,
      el("div", { class: "row" }, skip, button("Buy anyway", d.buy, false, "buy")),
      footer(p),
    );
    // tabindex -1: a click on the backdrop keeps focus in the dialog, so Esc and Tab still reach this listener.
    const overlay = el("div", { class: "overlay", role: "dialog", "aria-modal": "true", "aria-labelledby": "mm-modal-title", tabindex: "-1" }, card);
    overlay.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        d.skip(); // Esc works like "Skip"
        return;
      }
      if (ev.key !== "Tab") return;
      // Keep focus inside the dialog.
      const items = [...card.querySelectorAll<HTMLElement>("button, summary")];
      const i = items.indexOf(this.root.activeElement as HTMLElement);
      const next = ev.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i === -1 || i === items.length - 1 ? 0 : i + 1);
      ev.preventDefault();
      ev.stopPropagation();
      items[next]?.focus();
    });
    this.modalBox.append(overlay);
    skip.focus();
  }
}

/** Bolds the moves in engine copy ("up 64%", "down 41%"). Every piece is written with textContent. */
const EMPHASIS = /\b(?:up|down) \d+%/g;
function emphasized(text: string): HTMLElement {
  const out = el("div", { class: "txt" });
  let at = 0;
  for (const m of text.matchAll(EMPHASIS)) {
    if (m.index > at) out.append(document.createTextNode(text.slice(at, m.index)));
    out.append(el("b", {}, m[0]));
    at = m.index + m[0].length;
  }
  if (at < text.length) out.append(document.createTextNode(text.slice(at)));
  return out;
}

function mirrorMark(): HTMLElement { return el("span", { class: "mirror", "aria-hidden": "true" }); }
function plainLine(text: string, kind?: "status"): HTMLElement {
  return el("div", { class: "ln neutral", ...(kind ? { role: "status" } : {}) }, icon("dot"), el("div", { class: "t" }, el("div", { class: "txt" }, text)));
}
function footer(p: PanelPayload | null): HTMLElement {
  return el("div", { class: "foot" },
    el("span", {}, p?.attribution ?? ATTRIBUTION),
    el("span", {}, p?.disclaimer ?? DISCLAIMER),
    el("span", { class: "aff" }, AFFILIATION));
}
function iconButton(name: string, label: string, key: string, onClick: () => void): HTMLElement {
  const b = el("button", { class: "ib", type: "button", "aria-label": label, title: label, "data-k": key }, icon(name));
  b.addEventListener("click", onClick);
  return b;
}
function button(label: string, onClick: () => void, primary: boolean, key: string): HTMLElement {
  const b = el("button", { class: primary ? "btn primary" : "btn", type: "button", "data-k": key }, label);
  b.addEventListener("click", onClick);
  return b;
}
/** An icon; with a label it is announced (role=img), without one it is decoration. */
function icon(name: string, label?: string): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const def = ICONS[name] ?? ICONS.dot!;
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", def.box);
  if (label) { s.setAttribute("role", "img"); s.setAttribute("aria-label", label); } else s.setAttribute("aria-hidden", "true");
  for (const [tag, attrs] of def.shapes) {
    const c = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) c.setAttribute(k, v);
    s.append(c);
  }
  return s;
}
function el(tag: string, attrs: Record<string, string>, ...kids: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids) e.append(typeof k === "string" ? document.createTextNode(k) : k);
  return e;
}
