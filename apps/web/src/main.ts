// Mood Mirror profile website: paste a Solana address, view the profile (same style as the extension popup),
// optionally add anonymous results to the community totals, and share on X.
// Read-only by construction: no wallet-connect code and no signing code.
// Text from the API is only ever written with textContent / createTextNode.
import { miniProfile, moveText } from "@mood-mirror/engine/panel";
import type { SignalStat } from "@mood-mirror/engine/personal";
import type { Profile } from "@mood-mirror/engine/pipeline";
import { normalizeAddress, shortAddress } from "./lib/address.ts";
import { CARD_HEIGHT, CARD_WIDTH, cardModel, drawCard, ensureCardFont } from "./lib/card.ts";
import { contributeProfile, loadProfile, stepText } from "./lib/flow.ts";
import { shareUrl } from "./lib/share.ts";

const PRIVACY_URL = "https://github.com/ar0da/mood_mirror/blob/main/docs/privacy-website.md";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls: string | null,
  ...kids: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids) e.append(typeof k === "string" ? document.createTextNode(k) : k);
  return e;
}

/** Bolds the moves in engine copy ("up 64%", "down 41%"), matching the extension popup. */
function emphasized(text: string, cls: string): HTMLElement {
  const out = node("div", cls);
  let at = 0;
  for (const m of text.matchAll(/\b(?:up|down) \d+%/g)) {
    if (m.index > at) out.append(text.slice(at, m.index));
    out.append(node("b", null, m[0]));
    at = m.index + m[0].length;
  }
  if (at < text.length) out.append(text.slice(at));
  return out;
}

type Mood = "warn" | "ok" | "none";
function moodOf(p: Profile): Mood {
  if (p.isBot) return "none";
  const found = [p.stats.pump, p.stats.newPool].filter((s) => s.verdict === "worse" || s.verdict === "better");
  if (!found.length) return "none";
  const top = found.reduce((a, b) => (Math.abs(b.diffPts ?? 0) > Math.abs(a.diffPts ?? 0) ? b : a));
  return top.verdict === "worse" ? "warn" : "ok";
}

const MOOD_TAG = { warn: "Heads-up", ok: "Your style" } as const;
const SCALES = [0.25, 0.5, 1, 2, 5];
const scaleFor = (xs: number[]) => SCALES.find((s) => xs.every((x) => Math.abs(x) <= s)) ?? SCALES[SCALES.length - 1]!;
const pct = (x: number) => `${Math.round(x * 100)}%`;

function bar(name: string, x: number, scale: number, color: string, hatch: boolean, delay: number): HTMLElement {
  const fill = node("span", `fill ${x < 0 ? "neg" : "pos"}${hatch ? " hatch" : ""}`);
  fill.style.setProperty("--c", `var(--${color})`);
  fill.style.width = `${Math.min(Math.abs(x) / scale, 1) * 50}%`;
  fill.style.animationDelay = `${delay}ms`;
  const v = node("span", "v", moveText(x));
  if (!hatch && color !== "violet") v.style.color = `rgb(var(--${color}))`;
  return node("div", "bar", node("span", "k", name), node("span", "track", fill), v);
}

function chart(p: Profile): HTMLElement | null {
  if (p.isBot) return null;
  const shown = (
    [
      ["After a pump", p.stats.pump],
      ["In pools under a day old", p.stats.newPool],
    ] as const
  ).filter(([, s]) => s.verdict !== "insufficient" && s.medYes != null && s.medNo != null) as [
    string,
    SignalStat & { medYes: number; medNo: number },
  ][];
  if (!shown.length) return null;

  const scale = scaleFor(shown.flatMap(([, s]) => [s.medYes, s.medNo]));
  const groups = shown.map(([title, s], i) => {
    const flat = s.verdict === "no_difference";
    const head = node(
      "div",
      "g",
      node("span", null, title),
      ...(flat ? [node("span", "nd", "no clear difference")] : []),
    );
    return node(
      "div",
      "grp",
      head,
      bar("These", s.medYes, scale, flat ? "slate" : s.verdict === "worse" ? "amber" : "mint", flat, i * 240),
      bar("Others", s.medNo, scale, "violet", false, i * 240 + 120),
    );
  });

  const axis = node(
    "div",
    "axis",
    node("span", null),
    node("span", null, node("span", null, `−${pct(scale)}`), node("span", null, "0"), node("span", null, `+${pct(scale)}`)),
    node("span", null),
  );
  return node(
    "div",
    "chart",
    node("h2", null, node("span", null, "A month after the buy"), node("span", null, "typical result")),
    ...groups,
    axis,
  );
}

function setMood(m: Mood | "calm") {
  document.body.className = `mood-${m}`;
}

let activeCardObjectUrl: string | null = null;
let cardRenderSeq = 0;

function revokeCardObjectUrl(): void {
  if (activeCardObjectUrl) {
    URL.revokeObjectURL(activeCardObjectUrl);
    activeCardObjectUrl = null;
  }
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

function renderShare(p: Profile): HTMLElement | null {
  const model = cardModel(p);
  if (!model) return null;

  const seq = ++cardRenderSeq;
  const img = node("img", "share-card-img");
  img.width = CARD_WIDTH;
  img.height = CARD_HEIGHT;
  img.alt = `Your Mood Mirror card: ${model.label}`;

  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;

  const status = node("div", "share-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  const actions: HTMLElement[] = [];

  let copyBtn: HTMLButtonElement | null = null;
  if (typeof navigator.clipboard?.write === "function" && typeof window.ClipboardItem === "function") {
    copyBtn = node("button", null, "Copy image");
    copyBtn.type = "button";
    copyBtn.disabled = true;
    let resetTimer = 0;
    copyBtn.addEventListener("click", async () => {
      status.textContent = "";
      try {
        // Pass a promise (not an awaited blob) so Safari keeps the click's clipboard permission.
        const blob = canvasToBlob(canvas).then((b) => b ?? Promise.reject(new Error("Canvas export failed")));
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        copyBtn!.textContent = "Copied";
        window.clearTimeout(resetTimer);
        resetTimer = window.setTimeout(() => {
          copyBtn!.textContent = "Copy image";
        }, 2000);
      } catch {
        status.textContent = "Couldn't copy. Use Download instead.";
      }
    });
    actions.push(copyBtn);
  }

  const downloadLink = node("a", "btn", "Download card");
  downloadLink.download = `mood-mirror-${p.wallet.slice(0, 6)}.png`;
  actions.push(downloadLink);

  const shareLink = node("a", "btn primary", "Share on X");
  shareLink.href = shareUrl(p, window.location.href);
  shareLink.target = "_blank";
  shareLink.rel = "noopener noreferrer";
  actions.push(shareLink);

  const note = node(
    "p",
    "share-note",
    "Copy or download the card, then add it to your post. Your link contains your public wallet address.",
  );

  void (async () => {
    await ensureCardFont();
    if (seq !== cardRenderSeq) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawCard(ctx, model);
    const dataUrl = canvas.toDataURL("image/png");
    img.src = dataUrl;
    if (copyBtn) copyBtn.disabled = false;

    const blob = await canvasToBlob(canvas);
    if (seq !== cardRenderSeq) return;
    if (blob) {
      revokeCardObjectUrl();
      activeCardObjectUrl = URL.createObjectURL(blob);
      downloadLink.href = activeCardObjectUrl;
    } else {
      downloadLink.href = dataUrl;
    }
  })();

  return node("div", "share-box", img, node("div", "share-actions", ...actions), status, note);
}

function renderBuilding(wallet: string, message: string): void {
  const existing = $("view").querySelector<HTMLElement>("[data-building-wallet]");
  if (existing && existing.dataset.buildingWallet === wallet) {
    const title = existing.querySelector<HTMLElement>(".state-title");
    if (title) title.textContent = message;
    return;
  }
  cardRenderSeq++;
  revokeCardObjectUrl();
  setMood("calm");
  const orb = node("span", "mirror big");
  orb.setAttribute("aria-hidden", "true");
  const pill = node("span", "status-pill building", "Building profile");
  const title = node("div", "state-title", message);
  const sub = node(
    "p",
    "state-sub",
    `Wallet ${shortAddress(wallet)} · First-time profiles usually take about a minute. Stay on this page; it updates on its own.`,
  );
  const card = node("section", "card state-card", orb, node("div", "state-body", pill, title, sub));
  card.dataset.buildingWallet = wallet;
  $("view").replaceChildren(card);
}

function renderError(wallet: string, message: string): void {
  cardRenderSeq++;
  revokeCardObjectUrl();
  setMood("calm");
  const orb = node("span", "mirror big");
  orb.setAttribute("aria-hidden", "true");
  const pill = node("span", "status-pill error", "Could not load profile");
  const title = node("div", "state-title", message);
  const retry = node("button", "primary", "Try again");
  retry.type = "button";
  retry.addEventListener("click", () => void analyze(wallet));
  $("view").replaceChildren(
    node(
      "section",
      "card state-card",
      orb,
      node("div", "state-body", pill, title, node("div", "state-actions", retry)),
    ),
  );
}

function renderConsent(wallet: string): HTMLElement {
  const checkbox = node("input", null);
  checkbox.type = "checkbox";
  checkbox.id = "consent-check";
  checkbox.checked = false;

  const privacyLink = node("a", "consent-privacy", "Privacy notice");
  privacyLink.href = PRIVACY_URL;
  privacyLink.target = "_blank";
  privacyLink.rel = "noopener noreferrer";

  const label = node(
    "label",
    null,
    "Add my result, without my address, to the anonymous totals shown to other Mood Mirror users.",
    privacyLink,
  );
  label.htmlFor = "consent-check";

  const btn = node("button", "primary", "Count me");
  btn.type = "button";
  btn.id = "contribute-btn";
  btn.disabled = true;

  const status = node("div", "consent-status");
  status.id = "contribute-status";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  checkbox.addEventListener("change", () => {
    btn.disabled = !checkbox.checked;
  });

  btn.addEventListener("click", async () => {
    if (!checkbox.checked) return;
    btn.disabled = true;
    status.className = "consent-status";
    status.textContent = "Sending…";

    const outcome = await contributeProfile(MM_API_URL, wallet);
    status.textContent = outcome.message;
    status.className = `consent-status ${outcome.ok ? "ok" : "warn"}`;

    if (outcome.done) {
      checkbox.disabled = true;
      btn.disabled = true;
    } else {
      btn.disabled = !checkbox.checked;
    }
  });

  return node(
    "div",
    "consent-box",
    node("div", "consent-check-row", checkbox, label),
    node("div", "consent-actions", btn, status),
  );
}

function renderReady(p: Profile): void {
  revokeCardObjectUrl();
  const m = miniProfile(p);
  const mood = moodOf(p);
  setMood(mood);

  const addrCode = node("code", null, shortAddress(p.wallet));
  addrCode.title = p.wallet;
  const walletBar = node(
    "div",
    "wallet-bar",
    node("span", null, "Wallet ", addrCode),
    node("span", null, `${p.buyCount} buys analyzed`),
  );

  const orb = node("span", "mirror big");
  orb.setAttribute("aria-hidden", "true");
  const heroText = node(
    "div",
    null,
    node("div", "plabel", m.label),
    ...(mood !== "none" ? [node("span", "tag", MOOD_TAG[mood])] : []),
  );
  const hero = node("div", "hero", orb, heroText);

  const c = chart(p);
  const shareBox = renderShare(p);

  const kids: HTMLElement[] = [
    walletBar,
    hero,
    emphasized(m.line, "pline"),
    ...(m.basis ? [node("div", "basis", m.basis)] : []),
    ...(c ? [c] : []),
    ...(shareBox ? [shareBox] : []),
    ...(!p.isBot ? [renderConsent(p.wallet)] : []),
  ];

  $("view").replaceChildren(node("section", "card", ...kids));
}

let activeController: AbortController | null = null;

async function analyze(wallet: string): Promise<void> {
  activeController?.abort();
  const controller = new AbortController();
  activeController = controller;

  $("form-err").textContent = "";
  renderBuilding(wallet, "Waking up Mood Mirror…");

  for await (const state of loadProfile(MM_API_URL, wallet, fetch, undefined, { signal: controller.signal })) {
    if (controller.signal.aborted) return;
    if (state.kind === "building") {
      renderBuilding(wallet, stepText(state.step));
    } else if (state.kind === "ready") {
      renderReady(state.profile);
    } else {
      renderError(wallet, state.message);
    }
  }
}

function updateAddressUrl(wallet: string): void {
  const next = new URL(window.location.href);
  next.searchParams.set("address", wallet);
  window.history.replaceState(null, "", next.toString());
}

const form = $<HTMLFormElement>("analyze-form");
const input = $<HTMLInputElement>("address-input");

form.addEventListener("submit", (ev) => {
  ev.preventDefault();
  const normalized = normalizeAddress(input.value);
  if (!normalized) {
    $("form-err").textContent = "That does not look like a Solana address.";
    return;
  }
  input.value = normalized;
  updateAddressUrl(normalized);
  void analyze(normalized);
});

// On load, read ?address= and start analyzing automatically if present.
const initialRaw = new URLSearchParams(window.location.search).get("address");
if (initialRaw !== null && initialRaw.trim() !== "") {
  const normalized = normalizeAddress(initialRaw);
  input.value = normalized ?? initialRaw.trim();
  if (normalized) {
    void analyze(normalized);
  } else {
    $("form-err").textContent = "That does not look like a Solana address.";
  }
}
