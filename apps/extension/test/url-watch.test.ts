import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { watchUrl } from "../src/content/url-watch.ts";

describe("watchUrl", () => {
  it("fires once for the current URL, then only on change (polling)", () => {
    mock.timers.enable({ apis: ["setInterval"] });
    let href = "https://jup.ag/?buy=A";
    const seen: string[] = [];
    const stop = watchUrl((u) => seen.push(u), { getHref: () => href, intervalMs: 500, navigation: null });
    mock.timers.tick(500);
    mock.timers.tick(500);
    href = "https://jup.ag/?buy=B";
    mock.timers.tick(500);
    mock.timers.tick(500);
    stop();
    href = "https://jup.ag/?buy=C";
    mock.timers.tick(1500);
    assert.deepEqual(seen, ["https://jup.ag/?buy=A", "https://jup.ag/?buy=B"]);
    mock.timers.reset();
  });

  it("reacts to Navigation API events without waiting for the poll, and does not double-fire", () => {
    mock.timers.enable({ apis: ["setInterval"] });
    let href = "https://jup.ag/?buy=A";
    const listeners: (() => void)[] = [];
    const navigation = { addEventListener: (_: string, l: () => void) => listeners.push(l), removeEventListener: () => {} };
    const seen: string[] = [];
    watchUrl((u) => seen.push(u), { getHref: () => href, intervalMs: 500, navigation });
    href = "https://jup.ag/?buy=B";
    listeners.forEach((l) => l());
    mock.timers.tick(500);
    assert.deepEqual(seen, ["https://jup.ag/?buy=A", "https://jup.ag/?buy=B"]);
    mock.timers.reset();
  });
});
