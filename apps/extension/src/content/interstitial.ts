// "Are you sure?" layer — skeleton (M2). M3d sets SWAP_BUTTON_SELECTOR after finding stable attributes of jup.ag's swap
// button with a funded wallet (SPEC open risk). Until then no click listener is installed at all, and the passive panel
// is the whole product. The layer never signs or changes anything: "Buy anyway" re-sends the user's own click once;
// "Skip" just cancels it (SPEC decision 9).
import type { PanelPayload } from "@mood-mirror/engine/panel";

/**
 * jup.ag's main form button, found with a funded wallet on 2026-12-05 (M3d): `<button type="submit"
 * data-slot="asset-form-action">Swap</button>`. `data-slot` is the component's own label; dynamic ids
 * (`base-ui-_r_xx_`) and Tailwind classes are never used. Disabled states ("Enter an amount") get no click.
 */
export const SWAP_BUTTON_SELECTOR: string | null = 'button[type="submit"][data-slot="asset-form-action"]';

export interface Decision { buy(): void; skip(): void }
export interface GuardDeps {
  selector: string | null;
  getPayload: () => PanelPayload | null;
  show: (p: PanelPayload, decide: Decision) => void;
  onSkip?: (p: PanelPayload) => void;
  onBuyAnyway?: (p: PanelPayload) => void;
}
interface ClickLike {
  target: { closest?: (sel: string) => unknown } | null;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}
interface DocLike {
  addEventListener(type: "click", l: (ev: MouseEvent) => void, capture: boolean): void;
  removeEventListener(type: "click", l: (ev: MouseEvent) => void, capture: boolean): void;
}

export function createSwapGuard(deps: GuardDeps): (ev: ClickLike) => void {
  let bypass = false;
  return (ev) => {
    if (!deps.selector) return;
    const btn = ev.target?.closest?.(deps.selector) as { click(): void } | null | undefined;
    if (!btn) return;
    if (bypass) {
      bypass = false;
      return;
    }
    const p = deps.getPayload();
    if (!p?.interstitial) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    deps.show(p, {
      buy: () => {
        deps.onBuyAnyway?.(p);
        bypass = true;
        btn.click();
      },
      skip: () => deps.onSkip?.(p),
    });
  };
}

export function installSwapGuard(doc: DocLike, deps: GuardDeps): () => void {
  if (!deps.selector) return () => {};
  const g = createSwapGuard(deps);
  const guard = (ev: MouseEvent) => g(ev as unknown as ClickLike);
  doc.addEventListener("click", guard, true);
  return () => doc.removeEventListener("click", guard, true);
}
