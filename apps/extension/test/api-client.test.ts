import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import type { PanelPayload } from "@mood-mirror/engine/panel";
import { ApiClient, pollWhileBuilding } from "../src/lib/api-client.ts";

const W = "4Xk7nuyWJSxHF7c1WX2CQ7AHFa2nPFYYg84xL5nPhY9a";
const M = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const payload = (status: PanelPayload["status"] = "ready"): PanelPayload =>
  ({ mint: M, status, lines: [], interstitial: false, attribution: "Data by CoinGecko API", disclaimer: "Not financial advice" });

type Step = { delayMs?: number; status?: number; body?: unknown; error?: boolean; hang?: boolean };
function fakeFetch(script: Step[]) {
  const calls: string[] = [];
  const f = ((url: string, init?: RequestInit) => {
    const s = script[Math.min(calls.length, script.length - 1)];
    calls.push(String(url));
    return new Promise<Response>((resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      if (s.hang) return;
      const done = () => (s.error ? reject(new TypeError("fetch failed")) : resolve(new Response(JSON.stringify(s.body ?? payload()), { status: s.status ?? 200 })));
      if (s.delayMs) setTimeout(done, s.delayMs);
      else done();
    });
  }) as typeof fetch;
  return { f, calls };
}
const flush = () => new Promise((r) => setImmediate(r));
async function tick(ms: number) {
  mock.timers.tick(ms);
  await flush();
}

describe("ApiClient.panel", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 }));
  afterEach(() => mock.timers.reset());

  it("200 → payload; URL carries wallet and mint", async () => {
    const { f, calls } = fakeFetch([{}]);
    const p = await new ApiClient("http://api", { fetchImpl: f }).panel(W, M);
    assert.equal(p?.mint, M);
    assert.equal(calls[0], `http://api/panel?mint=${M}&wallet=${W}`);
  });

  it("no wallet → URL without wallet", async () => {
    const { f, calls } = fakeFetch([{}]);
    await new ApiClient("http://api", { fetchImpl: f }).panel(null, M);
    assert.equal(calls[0], `http://api/panel?mint=${M}`);
  });

  it("500 → null, no retry", async () => {
    const { f, calls } = fakeFetch([{ status: 500, body: { error: "x" } }]);
    assert.equal(await new ApiClient("http://api", { fetchImpl: f }).panel(W, M), null);
    assert.equal(calls.length, 1);
  });

  it("network error → null", async () => {
    const { f } = fakeFetch([{ error: true }]);
    assert.equal(await new ApiClient("http://api", { fetchImpl: f }).panel(W, M), null);
  });

  it("503 then 200 → one retry, payload", async () => {
    const { f, calls } = fakeFetch([{ status: 503, body: { error: "upstream" } }, {}]);
    const p = await new ApiClient("http://api", { fetchImpl: f }).panel(W, M);
    assert.equal(p?.mint, M);
    assert.equal(calls.length, 2);
  });

  it("timeout → one retry, then null (first request uses the 30 s cold timeout)", async () => {
    const { f, calls } = fakeFetch([{ hang: true }]);
    const pr = new ApiClient("http://api", { fetchImpl: f }).panel(W, M);
    await tick(29_999);
    assert.equal(calls.length, 1);
    await tick(1);
    assert.equal(calls.length, 2);
    await tick(30_000);
    assert.equal(await pr, null);
  });

  it("slow first response → waking state once, then the payload", async () => {
    const { f } = fakeFetch([{ delayMs: 4000 }]);
    const onWaking = mock.fn();
    const pr = new ApiClient("http://api", { fetchImpl: f }).panel(W, M, onWaking);
    await tick(1499);
    assert.equal(onWaking.mock.callCount(), 0);
    await tick(1);
    assert.equal(onWaking.mock.callCount(), 1);
    await tick(2500);
    assert.equal((await pr)?.mint, M);
    assert.equal(onWaking.mock.callCount(), 1);
  });

  it("fast response → no waking state", async () => {
    const { f } = fakeFetch([{ delayMs: 200 }]);
    const onWaking = mock.fn();
    const pr = new ApiClient("http://api", { fetchImpl: f }).panel(W, M, onWaking);
    await tick(200);
    await pr;
    await tick(5000);
    assert.equal(onWaking.mock.callCount(), 0);
  });

  it("8 s timeout while warm; 30 s again after 10 minutes without a successful answer", async () => {
    const script: Step[] = [{}, { hang: true }];
    const { f, calls } = fakeFetch(script);
    const c = new ApiClient("http://api", { fetchImpl: f, cacheMs: 0 });
    await c.panel(W, M);
    const warm = c.panel(W, M);
    await tick(8000);
    assert.equal(calls.length, 3, "warm request timed out at 8 s and retried");
    await tick(8000);
    assert.equal(await warm, null);

    await tick(10 * 60_000 + 1);
    const cold = c.panel(W, M);
    await tick(8000);
    assert.equal(calls.length, 4, "after idle the 8 s timeout no longer applies");
    await tick(22_000);
    assert.equal(calls.length, 5);
    await tick(30_000);
    assert.equal(await cold, null);
  });

  it("caches ready payloads per wallet|mint for 60 s, never building ones", async () => {
    const { f, calls } = fakeFetch([{}]);
    const c = new ApiClient("http://api", { fetchImpl: f });
    await c.panel(W, M);
    await c.panel(W, M);
    assert.equal(calls.length, 1);
    await tick(60_001);
    await c.panel(W, M);
    assert.equal(calls.length, 2);

    const b = fakeFetch([{ body: payload("building") }]);
    const cb = new ApiClient("http://api", { fetchImpl: b.f });
    await cb.panel(W, M);
    await cb.panel(W, M);
    assert.equal(b.calls.length, 2);
  });
});

describe("ApiClient.warmProfile", () => {
  it("202 → building, 200 → ready, error → null", async () => {
    assert.equal(await new ApiClient("http://api", { fetchImpl: fakeFetch([{ status: 202, body: { status: "building" } }]).f }).warmProfile(W), "building");
    assert.equal(await new ApiClient("http://api", { fetchImpl: fakeFetch([{ status: 200, body: {} }]).f }).warmProfile(W), "ready");
    assert.equal(await new ApiClient("http://api", { fetchImpl: fakeFetch([{ status: 400, body: {} }]).f }).warmProfile(W), null);
    const { f, calls } = fakeFetch([{}]);
    await new ApiClient("http://api", { fetchImpl: f }).warmProfile(W);
    assert.equal(calls[0], `http://api/profile/${W}`);
  });
});

describe("ApiClient.profile (popup mini-profile)", () => {
  const prof = { version: 1, wallet: W, isBot: false, stats: { pump: {}, newPool: {} } };
  it("200 with a profile → ready + profile; 202 → building; anything else → null", async () => {
    assert.deepEqual(await new ApiClient("http://api", { fetchImpl: fakeFetch([{ status: 200, body: prof }]).f }).profile(W), { status: "ready", profile: prof });
    assert.deepEqual(await new ApiClient("http://api", { fetchImpl: fakeFetch([{ status: 202, body: { status: "building" } }]).f }).profile(W), { status: "building" });
    assert.equal(await new ApiClient("http://api", { fetchImpl: fakeFetch([{ status: 200, body: { nope: 1 } }]).f }).profile(W), null);
    assert.equal(await new ApiClient("http://api", { fetchImpl: fakeFetch([{ status: 400, body: {} }]).f }).profile(W), null);
  });
});

describe("ApiClient.priceChange (popup: how a skipped token moved since)", () => {
  const pc = { priceThen: 1, priceNow: 0.6, change: -0.4 };
  it("200 → { priceThen, priceNow, change }; URL carries mint and since in seconds", async () => {
    const { f, calls } = fakeFetch([{ status: 200, body: pc }]);
    assert.deepEqual(await new ApiClient("http://api", { fetchImpl: f }).priceChange(M, 1_765_000_000), pc);
    assert.equal(calls[0], `http://api/price-change?mint=${M}&since=1765000000`);
  });
  it("404 no_data, a malformed body or an error → null", async () => {
    assert.equal(await new ApiClient("http://api", { fetchImpl: fakeFetch([{ status: 404, body: { error: "no_data" } }]).f }).priceChange(M, 1), null);
    assert.equal(await new ApiClient("http://api", { fetchImpl: fakeFetch([{ status: 200, body: { change: "x" } }]).f }).priceChange(M, 1), null);
    assert.equal(await new ApiClient("http://api", { fetchImpl: fakeFetch([{ error: true }]).f }).priceChange(M, 1), null);
  });
});

describe("pollWhileBuilding", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 }));
  afterEach(() => mock.timers.reset());

  it("building → caller polls every 5 s until ready", async () => {
    const answers = [payload("building"), payload("building"), payload("ready")];
    const get = mock.fn(async () => answers.shift() ?? null);
    const updates: string[] = [];
    const done = pollWhileBuilding(get, (p) => updates.push(p.status), { intervalMs: 5000, maxMs: 180_000 });
    await tick(5000);
    await tick(5000);
    await tick(5000);
    await done;
    assert.equal(get.mock.callCount(), 3);
    assert.deepEqual(updates, ["building", "building", "ready"]);
  });

  it("stops after maxMs, on null, or when cancelled", async () => {
    const get = mock.fn(async () => payload("building"));
    const done = pollWhileBuilding(get, () => {}, { intervalMs: 5000, maxMs: 12_000 });
    for (let i = 0; i < 5; i++) await tick(5000);
    await done;
    assert.equal(get.mock.callCount(), 2);

    let cancelled = false;
    const get2 = mock.fn(async () => payload("building"));
    const d2 = pollWhileBuilding(get2, () => {}, { intervalMs: 5000, maxMs: 180_000, isCancelled: () => cancelled });
    await tick(5000);
    cancelled = true;
    await tick(5000);
    await d2;
    assert.equal(get2.mock.callCount(), 1);
  });
});
