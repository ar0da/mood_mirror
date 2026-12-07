import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Profile } from "@mood-mirror/engine/pipeline";
import { contributeProfile, loadProfile, POLL_INTERVAL_MS, MAX_WAIT_MS, type ViewState } from "../src/lib/flow.ts";

const API = "https://api.example";
const WALLET = "1y3V1fZHhFLQ8xGXHNt9BNBuBSoto2NXS8YBdx3Uy9w";

const READY_PROFILE: Profile = {
  version: 1,
  wallet: WALLET,
  builtAt: "2026-12-07T00:00:00.000Z",
  asOf: "2026-12-07T00:00:00.000Z",
  tradeCount: 100,
  buyCount: 50,
  firstTradeAt: "2025-01-01T00:00:00.000Z",
  lastTradeAt: "2026-01-01T00:00:00.000Z",
  capped: false,
  isBot: false,
  traderType: "no_clear_pattern",
  cgCalls: 10,
  stats: {
    pump: { key: "pump_s_20", verdict: "insufficient", diffPts: null, nYes: 0, nNo: 0, q: null, p: null, medYes: null, medNo: null, lossYes: null, lossNo: null, lossDiffPts: null, sufficient: false },
    newPool: { key: "yeni_pool_24", verdict: "insufficient", diffPts: null, nYes: 0, nNo: 0, q: null, p: null, medYes: null, medNo: null, lossYes: null, lossNo: null, lossDiffPts: null, sufficient: false },
    nBuys: 50,
    nBuysDedup: 40,
    nBuysWithR30: 30,
  },
};

const jsonRes = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("loadProfile", () => {
  it("profile 202 → building state then 200 → ready", async () => {
    const responses = [
      jsonRes(202, { status: "building", step: "trades", startedAt: "2026-12-07T00:00:00.000Z" }),
      jsonRes(202, { status: "building", step: "prices", startedAt: "2026-12-07T00:00:00.000Z" }),
      jsonRes(200, READY_PROFILE),
    ];
    const slept: number[] = [];
    const seenUrls: string[] = [];
    const fakeFetch = (async (input: string | URL | Request) => {
      seenUrls.push(String(input));
      return responses.shift()!;
    }) as typeof fetch;
    const fakeSleep = async (ms: number) => {
      slept.push(ms);
    };

    const states: ViewState[] = [];
    for await (const s of loadProfile(API, WALLET, fakeFetch, fakeSleep)) states.push(s);

    assert.deepEqual(states, [
      { kind: "building", step: "trades" },
      { kind: "building", step: "prices" },
      { kind: "ready", profile: READY_PROFILE },
    ]);
    assert.deepEqual(slept, [POLL_INTERVAL_MS, POLL_INTERVAL_MS]);
    assert.equal(seenUrls[0], `${API}/profile/${WALLET}`);
  });

  it("always 202 yields error after the 3-min mark (fake clock)", async () => {
    let clock = 1_000_000;
    const fakeFetch = (async () => jsonRes(202, { status: "building", step: "prices" })) as typeof fetch;
    const fakeSleep = async (ms: number) => {
      clock += ms;
    };

    const states: ViewState[] = [];
    for await (const s of loadProfile(API, WALLET, fakeFetch, fakeSleep)) states.push(s);

    assert.equal(clock - 1_000_000, MAX_WAIT_MS);
    assert.equal(states.at(-1)?.kind, "error");
    assert.ok(states.slice(0, -1).every((s) => s.kind === "building"));
    assert.equal(states.length, MAX_WAIT_MS / POLL_INTERVAL_MS + 1);
  });

  it("handles 400, 503, and network errors cleanly", async () => {
    for (const [status, body] of [
      [400, { error: "invalid_wallet" }],
      [503, { error: "upstream", retryAfter: 30 }],
    ] as const) {
      const states: ViewState[] = [];
      const fakeFetch = (async () => jsonRes(status, body)) as typeof fetch;
      for await (const s of loadProfile(API, WALLET, fakeFetch, async () => {})) states.push(s);
      assert.equal(states.length, 1);
      assert.equal(states[0]?.kind, "error");
    }

    const netStates: ViewState[] = [];
    const failingFetch = (async () => {
      throw new TypeError("network down");
    }) as unknown as typeof fetch;
    for await (const s of loadProfile(API, WALLET, failingFetch, async () => {})) netStates.push(s);
    assert.equal(netStates.length, 1);
    assert.equal(netStates[0]?.kind, "error");
  });
});

describe("contributeProfile", () => {
  it("sends POST with JSON content-type and '{}' body and maps all response statuses", async () => {
    let capturedUrl = "";
    let capturedInit: RequestInit | undefined;
    const makeFetch = (res: Response) =>
      (async (input: string | URL | Request, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedInit = init;
        return res;
      }) as typeof fetch;

    const added = await contributeProfile(API, WALLET, makeFetch(jsonRes(200, { added: true, wallets: { pump: 56, newPool: 52 } })));
    assert.equal(capturedUrl, `${API}/contribute/${WALLET}`);
    assert.equal(capturedInit?.method, "POST");
    assert.deepEqual(capturedInit?.headers, { "Content-Type": "application/json" });
    assert.equal(capturedInit?.body, "{}");
    assert.equal(added.message, "Added. Thanks for making the numbers more reliable for everyone.");
    assert.equal(added.done, true);

    const research = await contributeProfile(API, WALLET, makeFetch(jsonRes(200, { added: false, reason: "research_wallet", wallets: { pump: 55, newPool: 52 } })));
    assert.equal(research.message, "Already counted in our research data.");
    assert.equal(research.done, true);

    const lowData = await contributeProfile(API, WALLET, makeFetch(jsonRes(200, { added: false, reason: "not_enough_data", wallets: { pump: 55, newPool: 52 } })));
    assert.equal(lowData.message, "Not enough trades in both groups to add yet. Thanks anyway!");
    assert.equal(lowData.done, true);

    const dup = await contributeProfile(API, WALLET, makeFetch(jsonRes(409, { error: "already_contributed" })));
    assert.equal(dup.message, "Already counted.");
    assert.equal(dup.done, true);

    const cap = await contributeProfile(API, WALLET, makeFetch(jsonRes(429, { error: "daily_limit" })));
    assert.equal(cap.message, "Too many people joined today, please try again tomorrow.");
    assert.equal(cap.done, false);

    const busy = await contributeProfile(API, WALLET, makeFetch(jsonRes(429, { error: "rate_limited" })));
    assert.equal(busy.message, "Too many requests. Please wait a minute and try again.");
    assert.equal(busy.done, false);

    const forbidden = await contributeProfile(API, WALLET, makeFetch(jsonRes(403, { error: "forbidden" })));
    assert.equal(forbidden.message, "Couldn't add you from here.");
    assert.equal(forbidden.done, false);

    const missing = await contributeProfile(API, WALLET, makeFetch(jsonRes(404, { error: "profile_not_found" })));
    assert.equal(missing.message, "Analyze your profile first.");
    assert.equal(missing.done, false);
  });
});
