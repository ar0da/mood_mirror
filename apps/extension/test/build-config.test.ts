import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveBuildConfig } from "../build-config.mjs";

const PROD_URL = "https://mood-mirror-api.up.railway.app";

describe("resolveBuildConfig: the store build talks to the production API only (D9)", () => {
  it("dev build: localhost API, dev tools and the interstitial on", () => {
    assert.deepEqual(resolveBuildConfig({}), { production: false, apiUrl: "http://localhost:8787", dev: true, interstitial: true });
  });
  it("production build: fails without MM_API_URL", () => {
    assert.throws(() => resolveBuildConfig({ NODE_ENV: "production" }), /MM_API_URL/);
  });
  it("production build: refuses http and localhost URLs", () => {
    assert.throws(() => resolveBuildConfig({ NODE_ENV: "production", MM_API_URL: "http://mood-mirror.example" }), /https/);
    assert.throws(() => resolveBuildConfig({ NODE_ENV: "production", MM_API_URL: "https://localhost:8787" }), /localhost/);
  });
  it("production build: dev tools and the interstitial off by default (v0.1), trailing slash dropped", () => {
    assert.deepEqual(resolveBuildConfig({ NODE_ENV: "production", MM_API_URL: `${PROD_URL}/` }),
      { production: true, apiUrl: PROD_URL, dev: false, interstitial: false });
  });
  it("MM_INTERSTITIAL=1 turns the interstitial on in production (v0.2); MM_INTERSTITIAL=0 turns it off in dev", () => {
    assert.equal(resolveBuildConfig({ NODE_ENV: "production", MM_API_URL: PROD_URL, MM_INTERSTITIAL: "1" }).interstitial, true);
    assert.equal(resolveBuildConfig({ MM_INTERSTITIAL: "0" }).interstitial, false);
  });
  it("a dev build may point at another API", () => {
    assert.equal(resolveBuildConfig({ MM_API_URL: PROD_URL }).apiUrl, PROD_URL);
  });
});
