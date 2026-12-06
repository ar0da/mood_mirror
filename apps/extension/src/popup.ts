// Popup (M2, M3c): shows the active wallet and where it came from (pasted here or detected on jup.ag), its profile status
// and mini-profile with a chart of the user's own results, lets the user paste another wallet, switch between the saved
// pasted and detected wallets, or clear them all. Text from the API is only ever written with textContent.
import { isSolanaAddress, shortAddress } from "./lib/address.ts";
import { miniProfile, moveText } from "@mood-mirror/engine/panel";
import type { SignalStat } from "@mood-mirror/engine/personal";
import type { Profile } from "@mood-mirror/engine/pipeline";
import type { PriceChange } from "@mood-mirror/engine/price-change";
import { decisionsFor, readDecisions, savingsText, sinceText, type DecisionRecord } from "./lib/skips.ts";
import { clearWallets, pasteWallet, switchTo, WALLET_KEYS, type WalletSource, type WalletState } from "./lib/wallet-store.ts";

const $ = (id: string) => document.getElementById(id)!;

function node(tag: string, cls: string | null, ...kids: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids) e.append(typeof k === "string" ? document.createTextNode(k) : k);
  return e;
}

/** Bolds the moves in engine copy ("up 64%", "down 41%"), as the panel does. Every piece is written with textContent. */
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
/** Same choice as the engine's miniProfile: the finding with the larger difference sets the mood. */
function moodOf(p: Profile): Mood {
  if (p.isBot) return "none";
  const found = [p.stats.pump, p.stats.newPool].filter((s) => s.verdict === "worse" || s.verdict === "better");
  if (!found.length) return "none";
  const top = found.reduce((a, b) => (Math.abs(b.diffPts ?? 0) > Math.abs(a.diffPts ?? 0) ? b : a));
  return top.verdict === "worse" ? "warn" : "ok";
}
const MOOD_TAG = { warn: "Heads-up", ok: "Your style" } as const;

/** Half-width of the axis: the smallest of these that fits every value, so typical results do not look like slivers. */
const SCALES = [0.25, 0.5, 1, 2, 5];
const scaleFor = (xs: number[]) => SCALES.find((s) => xs.every((x) => Math.abs(x) <= s)) ?? SCALES[SCALES.length - 1]!;
const pct = (x: number) => `${Math.round(x * 100)}%`;

/** One diverging bar: −scale … 0 … +scale (clamped; the label keeps the real value). */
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
  const shown = ([["After a pump", p.stats.pump], ["In pools under a day old", p.stats.newPool]] as const)
    .filter(([, s]) => s.verdict !== "insufficient" && s.medYes != null && s.medNo != null) as [string, SignalStat & { medYes: number; medNo: number }][];
  if (!shown.length) return null;
  const scale = scaleFor(shown.flatMap(([, s]) => [s.medYes, s.medNo]));
  const groups = shown.map(([title, s], i) => {
    const flat = s.verdict === "no_difference";
    const head = node("div", "g", node("span", null, title), ...(flat ? [node("span", "nd", "no clear difference")] : []));
    return node("div", "grp", head,
      bar("These", s.medYes, scale, flat ? "slate" : s.verdict === "worse" ? "amber" : "mint", flat, i * 240),
      bar("Others", s.medNo, scale, "violet", false, i * 240 + 120));
  });
  const axis = node("div", "axis", node("span", null),
    node("span", null, node("span", null, `−${pct(scale)}`), node("span", null, "0"), node("span", null, `+${pct(scale)}`)), node("span", null));
  return node("div", "chart", node("h2", null, node("span", null, "A month after the buy"), node("span", null, "typical result")), ...groups, axis);
}

function switchRow(s: WalletState, source: WalletSource, label: string): HTMLElement | null {
  const w = source === "pasted" ? s.pastedWallet : s.detectedWallet;
  if (!isSolanaAddress(w) || w === s.wallet) return null;
  const use = node("button", null, "Use");
  use.setAttribute("aria-label", `Use the ${label.toLowerCase()} wallet ${shortAddress(w)}`);
  use.addEventListener("click", async () => {
    const patch = switchTo(s, source);
    if (patch) await chrome.storage.local.set(patch);
    await show();
  });
  return node("div", "row", node("span", "what", `${label}: `, node("code", null, shortAddress(w))), use);
}

/** The active wallet's "Are you sure?" decisions, newest first (hidden while MM_INTERSTITIAL is off, as in the v0.1
 *  store build, and when there is no wallet). */
async function showDecisions(wallet: string | null) {
  const box = $("decisions");
  if (!MM_INTERSTITIAL) { box.replaceChildren(); return; }
  const { skips } = (await chrome.storage.local.get("skips")) as { skips?: unknown };
  const list = decisionsFor(readDecisions(skips), wallet);
  if (!list.length) { box.replaceChildren(); return; }
  const nSkip = list.filter((r) => r.decision === "skip").length;
  const h = node("h2", null, `Your "Are you sure?" decisions: ${nSkip} skipped, ${list.length - nSkip} bought anyway`);
  const shown = list.slice(0, 10);
  const rowText = (r: DecisionRecord) => `${new Date(r.ts).toLocaleString()} · ${shortAddress(r.mint)} · ${r.decision === "skip" ? "skipped" : "bought anyway"}`;
  const rows = shown.map((r) => node("li", "muted", rowText(r)));
  const ul = node("ul", null, ...rows);
  const saved = node("div", "saved");
  box.replaceChildren(h, saved, ul);
  // M4: how each shown skip moved since (GET /price-change through the background); rows stay as they are on failure.
  const changes = await Promise.all(shown.map(async (r, i) => {
    if (r.decision !== "skip") return null;
    const since = Math.floor(Date.parse(r.ts) / 1000);
    const pc = (await chrome.runtime.sendMessage({ type: "priceChange", mint: r.mint, since }).catch(() => null)) as PriceChange | null;
    if (pc) rows[i]!.textContent = `${rowText(r)} · ${sinceText(pc.change)}`;
    return pc?.change ?? null;
  }));
  saved.textContent = savingsText(changes.filter((c) => c != null)) ?? "";
}

function setStatus(kind: "ready" | "building" | "unreachable" | null, text = "") {
  const s = $("status");
  s.className = kind ?? "";
  s.textContent = text;
}
function setMood(m: Mood | "calm") { document.body.className = `mood-${m}`; }

async function show() {
  const s = (await chrome.storage.local.get([...WALLET_KEYS])) as WalletState;
  const wallet = isSolanaAddress(s.wallet) ? s.wallet : null;
  void showDecisions(wallet);
  $("current").textContent = wallet ? shortAddress(wallet) : "";
  $("source").textContent = wallet
    ? (s.walletSource === "pasted" ? "· pasted here" : s.walletSource === "detected" ? "· detected on jup.ag" : "")
    : "No wallet yet. Connect one on jup.ag or paste an address below.";
  const rows = [switchRow(s, "pasted", "Pasted"), switchRow(s, "detected", "Detected")].filter((r) => r != null);
  $("switch").replaceChildren(...rows);
  setStatus(null);
  if (!wallet) { $("profile").replaceChildren(); setMood("calm"); return; }
  const r = (await chrome.runtime.sendMessage({ type: "profile", wallet }).catch(() => null)) as
    | { status: "ready"; profile: Profile } | { status: "building" } | null;
  if (r?.status === "ready") setStatus("ready", "Profile ready");
  else if (r?.status === "building") setStatus("building", "Building your profile (~30s)");
  else setStatus("unreachable", "Mood Mirror API unreachable. Reopen to try again.");
  if (r?.status === "building") setTimeout(() => void show(), 5_000);
  if (r?.status !== "ready" || r.profile.wallet !== wallet) { $("profile").replaceChildren(); setMood("calm"); return; }
  const m = miniProfile(r.profile);
  const mood = moodOf(r.profile);
  setMood(mood);
  const c = chart(r.profile);
  $("profile").replaceChildren(
    node("div", "hero", node("span", "mirror big"),
      node("div", null, node("div", "plabel", m.label), ...(mood !== "none" ? [node("span", "tag", MOOD_TAG[mood])] : []))),
    emphasized(m.line, "pline"),
    ...(m.basis ? [node("div", "basis", m.basis)] : []),
    ...(c ? [c] : []),
    node("div", "meta", `${r.profile.buyCount} buys analyzed`),
  );
  $("profile").querySelector(".mirror")?.setAttribute("aria-hidden", "true");
}

$("save").addEventListener("click", async () => {
  const v = ($("addr") as HTMLInputElement).value.trim();
  if (!isSolanaAddress(v)) {
    $("err").textContent = "That does not look like a Solana address.";
    return;
  }
  $("err").textContent = "";
  ($("addr") as HTMLInputElement).value = "";
  await chrome.storage.local.set(pasteWallet(v));
  await show();
});
$("addr").addEventListener("keydown", (ev) => { if (ev.key === "Enter") $("save").click(); });
$("clear").addEventListener("click", async () => {
  await chrome.storage.local.remove(clearWallets());
  await show();
});
void show();
