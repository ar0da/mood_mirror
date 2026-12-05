// Everything Mood Mirror draws on jup.ag lives in one host <div id="mood-mirror-root"> on document.body (outside jup.ag's
// React tree) with a closed Shadow DOM (D5). Text from the API is only ever set with textContent, never innerHTML.
import type { PanelLine, PanelPayload } from "@mood-mirror/engine/panel";
import type { Decision } from "./interstitial.ts";

const CSS = `
:host { all: initial; }
.card { position: fixed; right: 16px; bottom: 16px; z-index: 2147483646; width: 340px; box-sizing: border-box;
  background: #12151c; color: #e6e8ee; border: 1px solid #2a2f3a; border-radius: 12px; padding: 12px 14px;
  font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; box-shadow: 0 8px 28px rgba(0,0,0,.45); }
.head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.title { font-weight: 600; font-size: 13px; letter-spacing: .2px; }
.x { all: unset; cursor: pointer; color: #8b93a3; font-size: 16px; padding: 0 4px; }
.x:hover { color: #e6e8ee; }
.line { margin: 6px 0; padding-left: 9px; border-left: 3px solid #4a5160; }
.warn { border-left-color: #f0a33a; }
.ok { border-left-color: #3cc48a; }
.neutral { border-left-color: #4a5160; color: #c3c8d2; }
.agg { font-size: 12px; }
.foot { margin-top: 10px; font-size: 11px; color: #8b93a3; }
.row { display: flex; gap: 8px; margin-top: 10px; }
button.b { all: unset; cursor: pointer; padding: 6px 10px; border-radius: 8px; background: #2a2f3a; color: #e6e8ee; font-size: 12px; }
button.b.primary { background: #3b6ef5; }
button.b:hover { filter: brightness(1.15); }
.spin { display: inline-block; width: 10px; height: 10px; margin-right: 8px; border: 2px solid #4a5160; border-top-color: #e6e8ee;
  border-radius: 50%; animation: s 0.9s linear infinite; vertical-align: -1px; }
@keyframes s { to { transform: rotate(360deg); } }
.overlay { position: fixed; inset: 0; z-index: 2147483647; background: rgba(5,7,10,.62); display: flex; align-items: center; justify-content: center; }
.modal { position: static; width: 380px; }
.modal .title { font-size: 15px; }
`;

type LoadingState = "waking" | "loading";
interface ConfirmView { address: string; label: string; onYes(): void; onOther(): void }

export class MirrorUi {
  private host: HTMLDivElement;
  private root: ShadowRoot;
  private confirm: ConfirmView | null = null;
  private note: string | null = null;
  private loading: LoadingState | null = null;
  private payload: PanelPayload | null = null;
  private closed = false;
  private modal: { p: PanelPayload; d: Decision } | null = null;

  constructor(private readonly opts: { devPreview?: boolean } = {}) {
    document.getElementById("mood-mirror-root")?.remove(); // exactly one panel, even after an extension reload
    this.host = document.createElement("div");
    this.host.id = "mood-mirror-root";
    this.root = this.host.attachShadow({ mode: "closed" });
    document.body.appendChild(this.host);
  }

  setConfirm(v: ConfirmView | null) { this.confirm = v; this.render(); }
  setNote(text: string | null) { this.note = text; this.render(); }
  setLoading(s: LoadingState | null) { this.loading = s; this.render(); }
  /** null removes the panel. A new token re-opens a panel the user closed. */
  setPayload(p: PanelPayload | null, opts: { reopen?: boolean } = {}) {
    this.payload = p;
    this.loading = null;
    if (opts.reopen) this.closed = false;
    this.render();
  }
  showModal(p: PanelPayload, d: Decision) { this.modal = { p, d }; this.render(); }

  private render() {
    this.root.replaceChildren(el("style", {}, CSS));
    if (this.modal) this.root.append(this.renderModal(this.modal.p, this.modal.d));
    const body: Node[] = [];
    if (this.confirm) body.push(...this.renderConfirm(this.confirm));
    if (this.note) body.push(el("div", { class: "line neutral" }, this.note));
    if (!this.closed) {
      if (this.loading) {
        body.push(el("div", { class: "line neutral" }, el("span", { class: "spin" }), this.loading === "waking" ? "Waking up Mood Mirror…" : "Loading…"));
      } else if (this.payload) {
        body.push(...this.payload.lines.map(lineEl));
        if (this.opts.devPreview && this.payload.interstitial) {
          const p = this.payload;
          body.push(el("div", { class: "row" }, button("Preview “Are you sure?” (dev)", () => this.showModal(p, { buy: () => {}, skip: () => {} }))));
        }
        body.push(el("div", { class: "foot" }, `${this.payload.attribution} · ${this.payload.disclaimer}`));
      }
    }
    if (body.length === 0) return;
    const close = el("button", { class: "x", title: "Close until the next token" }, "×");
    close.addEventListener("click", () => { this.closed = true; this.confirm = null; this.note = null; this.render(); });
    this.root.append(el("div", { class: "card" }, el("div", { class: "head" }, el("span", { class: "title" }, "Mood Mirror"), close), ...body));
  }

  private renderConfirm(c: ConfirmView): Node[] {
    return [
      el("div", { class: "line neutral" }, `Detected ${c.label} — analyze?`),
      el("div", { class: "row" }, button("Yes", c.onYes, true), button("Use another address", c.onOther)),
    ];
  }

  private renderModal(p: PanelPayload, d: Decision): HTMLElement {
    const done = (f: () => void) => () => { this.modal = null; this.render(); f(); };
    return el("div", { class: "overlay" },
      el("div", { class: "card modal" },
        el("div", { class: "head" }, el("span", { class: "title" }, "Are you sure?")),
        ...p.lines.map(lineEl),
        el("div", { class: "row" }, button("Skip", done(d.skip), true), button("Buy anyway", done(d.buy))),
        el("div", { class: "foot" }, `${p.attribution} · ${p.disclaimer}`),
      ));
  }
}

function lineEl(l: PanelLine): HTMLElement {
  return el("div", { class: `line ${l.tone}${l.source === "aggregate" ? " agg" : ""}` }, l.text);
}
function button(label: string, onClick: () => void, primary = false): HTMLElement {
  const b = el("button", { class: primary ? "b primary" : "b" }, label);
  b.addEventListener("click", onClick);
  return b;
}
function el(tag: string, attrs: Record<string, string>, ...kids: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids) e.append(typeof k === "string" ? document.createTextNode(k) : k);
  return e;
}
