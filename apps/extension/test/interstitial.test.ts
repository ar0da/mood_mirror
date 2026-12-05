import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { PanelPayload } from "@mood-mirror/engine/panel";
import { createSwapGuard, installSwapGuard } from "../src/content/interstitial.ts";

const payload = (interstitial: boolean): PanelPayload =>
  ({ mint: "M", status: "ready", lines: [], interstitial, attribution: "Data by CoinGecko API", disclaimer: "Not financial advice" });

function click(btn: unknown) {
  return {
    target: { closest: (sel: string) => (sel === "#swap" ? btn : null) },
    preventDefault: mock.fn(),
    stopImmediatePropagation: mock.fn(),
  };
}

describe("swap guard (interstitial skeleton, M3d wires the real selector)", () => {
  it("no known selector → installs no listener at all", () => {
    const doc = { addEventListener: mock.fn(), removeEventListener: mock.fn() };
    installSwapGuard(doc, { selector: null, getPayload: () => payload(true), show: () => {} });
    assert.equal(doc.addEventListener.mock.callCount(), 0);
  });

  it("installs a capture-phase listener when a selector is known", () => {
    const doc = { addEventListener: mock.fn(), removeEventListener: mock.fn() };
    const remove = installSwapGuard(doc, { selector: "#swap", getPayload: () => payload(true), show: () => {} });
    assert.equal(doc.addEventListener.mock.calls[0].arguments[0], "click");
    assert.equal(doc.addEventListener.mock.calls[0].arguments[2], true);
    remove();
    assert.equal(doc.removeEventListener.mock.callCount(), 1);
  });

  it("interstitial false → the click passes untouched", () => {
    const show = mock.fn();
    const guard = createSwapGuard({ selector: "#swap", getPayload: () => payload(false), show });
    const ev = click({ click: mock.fn() });
    guard(ev);
    assert.equal(ev.preventDefault.mock.callCount(), 0);
    assert.equal(show.mock.callCount(), 0);
  });

  it("clicks outside the swap button pass untouched", () => {
    const guard = createSwapGuard({ selector: "#swap", getPayload: () => payload(true), show: mock.fn() });
    const ev = { target: { closest: () => null }, preventDefault: mock.fn(), stopImmediatePropagation: mock.fn() };
    guard(ev);
    assert.equal(ev.preventDefault.mock.callCount(), 0);
  });

  it("interstitial true → stops the click and shows the layer; 'Buy anyway' re-sends exactly one click that passes", () => {
    let decide: { buy(): void; skip(): void } | null = null;
    const guard = createSwapGuard({ selector: "#swap", getPayload: () => payload(true), show: (_p, d) => { decide = d; } });
    const btn = { click: mock.fn(() => guard(second)) };
    const first = click(btn);
    const second = click(btn);
    guard(first);
    assert.equal(first.preventDefault.mock.callCount(), 1);
    assert.equal(first.stopImmediatePropagation.mock.callCount(), 1);
    decide!.buy();
    assert.equal(btn.click.mock.callCount(), 1);
    assert.equal(second.preventDefault.mock.callCount(), 0, "the re-sent click is not intercepted");
    const third = click(btn);
    guard(third);
    assert.equal(third.preventDefault.mock.callCount(), 1, "the bypass is used up after one click");
  });

  it("'Skip' cancels: no click is re-sent, the skip is reported", () => {
    let decide: { buy(): void; skip(): void } | null = null;
    const onSkip = mock.fn();
    const guard = createSwapGuard({ selector: "#swap", getPayload: () => payload(true), show: (_p, d) => { decide = d; }, onSkip });
    const btn = { click: mock.fn() };
    guard(click(btn));
    decide!.skip();
    assert.equal(btn.click.mock.callCount(), 0);
    assert.equal(onSkip.mock.callCount(), 1);
  });

  it("'Buy anyway' is reported once, before the click is re-sent", () => {
    let decide: { buy(): void; skip(): void } | null = null;
    const order: string[] = [];
    const guard = createSwapGuard({
      selector: "#swap", getPayload: () => payload(true), show: (_p, d) => { decide = d; },
      onBuyAnyway: () => order.push("report"),
    });
    const btn = { click: mock.fn(() => order.push("click")) };
    guard(click(btn));
    decide!.buy();
    assert.deepEqual(order, ["report", "click"]);
  });
});
