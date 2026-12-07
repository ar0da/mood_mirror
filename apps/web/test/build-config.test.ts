import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveBuildConfig } from "../build-config.mjs";

const PROD_URL = "https://mood-mirrorapi-production.up.railway.app";

describe("resolveBuildConfig (web)", () => {
  it("dev build defaults to http://localhost:8787", () => {
    assert.deepEqual(resolveBuildConfig({}), { production: false, apiUrl: "http://localhost:8787" });
  });

  it("production build requires MM_API_URL with https and non-localhost", () => {
    assert.throws(() => resolveBuildConfig({ NODE_ENV: "production" }), /MM_API_URL/);
    assert.throws(() => resolveBuildConfig({ NODE_ENV: "production", MM_API_URL: "http://example.com" }), /https/);
    assert.throws(() => resolveBuildConfig({ NODE_ENV: "production", MM_API_URL: "https://localhost:8787" }), /localhost/);
    assert.throws(() => resolveBuildConfig({ NODE_ENV: "production", MM_API_URL: "https://127.0.0.1:8787" }), /localhost/);
  });

  it("strips trailing slash in dev and production", () => {
    assert.deepEqual(resolveBuildConfig({ NODE_ENV: "production", MM_API_URL: `${PROD_URL}/` }), {
      production: true,
      apiUrl: PROD_URL,
    });
    assert.deepEqual(resolveBuildConfig({ MM_API_URL: `${PROD_URL}/` }), {
      production: false,
      apiUrl: PROD_URL,
    });
  });
});
