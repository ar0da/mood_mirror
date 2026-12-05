import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clearWallets, confirmDetected, onWalletDetected, pasteWallet, switchTo, WALLET_KEYS } from "../src/lib/wallet-store.ts";

const PASTED = "1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w";
const PHANTOM = "HVTKdCHqfVdCYsLZhUMGQMVJG6FgGp4CCsszu7daStzE";
const OTHER = "4Xk7nuyWJSxHF7c1WX2CQ7AHFa2nPFYYg84xL5nPhY9a";

describe("onWalletDetected: a pasted address is never overwritten by the connected wallet", () => {
  it("asks when nothing is stored yet", () => {
    assert.deepEqual(onWalletDetected({}, PHANTOM), { kind: "ask" });
  });
  it("asks when the active wallet came from detection and a different wallet connects", () => {
    assert.deepEqual(onWalletDetected({ wallet: OTHER, walletSource: "detected", detectedWallet: OTHER }, PHANTOM), { kind: "ask" });
  });
  it("does nothing when the connected wallet is already the active one", () => {
    assert.deepEqual(onWalletDetected({ wallet: PHANTOM, walletSource: "detected", detectedWallet: PHANTOM }, PHANTOM), { kind: "none" });
  });
  it("does nothing for a dismissed wallet", () => {
    assert.deepEqual(onWalletDetected({ dismissedWallets: [PHANTOM] }, PHANTOM), { kind: "none" });
  });
  it("with a pasted wallet active: no question, the connected wallet is only remembered for switching", () => {
    const s = { wallet: PASTED, walletSource: "pasted" as const, pastedWallet: PASTED };
    assert.deepEqual(onWalletDetected(s, PHANTOM), { kind: "remember", patch: { detectedWallet: PHANTOM } });
    assert.deepEqual(onWalletDetected({ ...s, detectedWallet: PHANTOM }, PHANTOM), { kind: "none" });
  });
  it("with a pasted wallet active: a dismissed connected wallet is not remembered", () => {
    const s = { wallet: PASTED, walletSource: "pasted" as const, pastedWallet: PASTED, dismissedWallets: [PHANTOM] };
    assert.deepEqual(onWalletDetected(s, PHANTOM), { kind: "none" });
  });
});

describe("store changes", () => {
  it("confirming a detected wallet makes it active and keeps the pasted one", () => {
    assert.deepEqual(confirmDetected(PHANTOM), { wallet: PHANTOM, walletSource: "detected", detectedWallet: PHANTOM });
  });
  it("pasting makes the address active and keeps the detected one", () => {
    assert.deepEqual(pasteWallet(PASTED), { wallet: PASTED, walletSource: "pasted", pastedWallet: PASTED });
  });
  it("switches between the saved pasted and detected wallets", () => {
    const s = { wallet: PASTED, walletSource: "pasted" as const, pastedWallet: PASTED, detectedWallet: PHANTOM };
    assert.deepEqual(switchTo(s, "detected"), { wallet: PHANTOM, walletSource: "detected" });
    assert.deepEqual(switchTo(s, "pasted"), { wallet: PASTED, walletSource: "pasted" });
    assert.equal(switchTo({ wallet: PASTED, walletSource: "pasted", pastedWallet: PASTED }, "detected"), null);
  });
  it("clear forgets every address, dismissed ones included, so detection asks again", () => {
    assert.deepEqual(clearWallets(), ["wallet", "walletSource", "pastedWallet", "detectedWallet", "dismissedWallets"]);
    assert.deepEqual(WALLET_KEYS, clearWallets());
    const after = onWalletDetected({}, PHANTOM);
    assert.deepEqual(after, { kind: "ask" });
  });
});
