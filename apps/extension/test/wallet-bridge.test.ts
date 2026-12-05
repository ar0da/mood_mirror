import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseWalletMessage } from "../src/content/wallet-bridge.ts";

const ADDR = "4Xk7nuyWJSxHF7c1WX2CQ7AHFa2nPFYYg84xL5nPhY9a";
const win = {} as Window;
const ok = { source: win, origin: "https://jup.ag", data: { source: "mood-mirror", type: "wallet", address: ADDR } };

describe("parseWalletMessage: only our own MAIN-world script on this page is trusted", () => {
  it("accepts a well-formed message from the same window and origin", () => {
    assert.equal(parseWalletMessage(ok, win, "https://jup.ag"), ADDR);
  });
  it("rejects other windows (iframes), other origins, other senders and other types", () => {
    assert.equal(parseWalletMessage({ ...ok, source: {} as Window }, win, "https://jup.ag"), null);
    assert.equal(parseWalletMessage({ ...ok, origin: "https://evil.example" }, win, "https://jup.ag"), null);
    assert.equal(parseWalletMessage({ ...ok, data: { ...ok.data, source: "x" } }, win, "https://jup.ag"), null);
    assert.equal(parseWalletMessage({ ...ok, data: { ...ok.data, type: "sign" } }, win, "https://jup.ag"), null);
  });
  it("rejects anything that is not a base58 address", () => {
    for (const address of ["", "0xabc", "<img src=x>", 42, null]) {
      assert.equal(parseWalletMessage({ ...ok, data: { ...ok.data, address } }, win, "https://jup.ag"), null);
    }
    assert.equal(parseWalletMessage({ ...ok, data: "wallet" }, win, "https://jup.ag"), null);
  });
});
