// Profile loading (with 202 polling) and consenting contribution client.
import type { Profile } from "@mood-mirror/engine/pipeline";

export const POLL_INTERVAL_MS = 3_000;
export const MAX_WAIT_MS = 180_000;

export type ViewState =
  | { kind: "building"; step: string | null }
  | { kind: "ready"; profile: Profile }
  | { kind: "error"; message: string };

export interface LoadOptions {
  now?: () => number;
  signal?: AbortSignal;
}

export interface ContributeOutcome {
  ok: boolean;
  done: boolean;
  message: string;
  wallets?: { pump: number; newPool: number };
}

const defaultSleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

/** Friendly consumer-language copy for a build step from GET /profile/:wallet (202). */
export function stepText(step: string | null): string {
  switch (step) {
    case "trades":
      return "Reading your swap history…";
    case "prices":
    case "hourly":
      return "Checking prices after your buys…";
    case "pools":
      return "Checking pool ages…";
    case "stats":
      return "Analyzing your history…";
    default:
      return "Analyzing your history…";
  }
}

/**
 * Fetches GET /profile/:wallet. While the API answers 202, yields `building` and polls every 3 s,
 * giving up with a friendly `error` after 3 minutes.
 */
export async function* loadProfile(
  api: string,
  wallet: string,
  fetchFn: typeof fetch = fetch,
  sleepFn?: (ms: number) => Promise<void>,
  opts: LoadOptions = {},
): AsyncGenerator<ViewState> {
  const base = api.replace(/\/+$/, "");
  const url = `${base}/profile/${encodeURIComponent(wallet)}`;
  const now = opts.now ?? Date.now;
  const signal = opts.signal;
  const sleep = sleepFn ?? ((ms: number) => defaultSleep(ms, signal));
  const started = now();
  let elapsedMs = 0;

  for (;;) {
    if (signal?.aborted) return;

    let res: Response;
    try {
      res = await fetchFn(url, signal ? { signal } : undefined);
    } catch {
      if (signal?.aborted) return;
      yield { kind: "error", message: "Could not reach Mood Mirror right now. Please try again in a moment." };
      return;
    }

    if (signal?.aborted) return;

    if (res.status === 200) {
      const profile = (await res.json().catch(() => null)) as Profile | null;
      if (!profile || typeof profile.wallet !== "string") {
        yield { kind: "error", message: "Unexpected response from Mood Mirror. Please try again." };
        return;
      }
      yield { kind: "ready", profile };
      return;
    }

    if (res.status === 202) {
      const body = (await res.json().catch(() => null)) as { step?: unknown } | null;
      const step = typeof body?.step === "string" ? body.step : null;
      yield { kind: "building", step };

      if (elapsedMs >= MAX_WAIT_MS || now() - started >= MAX_WAIT_MS) {
        yield {
          kind: "error",
          message: "This profile is taking longer than usual to build. Please try again in a minute.",
        };
        return;
      }

      await sleep(POLL_INTERVAL_MS);
      if (signal?.aborted) return;
      elapsedMs += POLL_INTERVAL_MS;

      if (elapsedMs >= MAX_WAIT_MS || now() - started >= MAX_WAIT_MS) {
        yield {
          kind: "error",
          message: "This profile is taking longer than usual to build. Please try again in a minute.",
        };
        return;
      }
      continue;
    }

    if (res.status === 400) {
      yield { kind: "error", message: "That does not look like a Solana address." };
      return;
    }

    if (res.status === 429) {
      yield { kind: "error", message: "Too many requests right now. Please wait a minute and try again." };
      return;
    }

    yield {
      kind: "error",
      message: "Mood Mirror is having trouble reaching market data right now. Please try again in a moment.",
    };
    return;
  }
}

/**
 * Sends POST /contribute/:wallet after the visitor ticks the consent box and clicks "Count me".
 */
export async function contributeProfile(
  api: string,
  wallet: string,
  fetchFn: typeof fetch = fetch,
): Promise<ContributeOutcome> {
  const base = api.replace(/\/+$/, "");
  const url = `${base}/contribute/${encodeURIComponent(wallet)}`;

  let res: Response;
  try {
    res = await fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
  } catch {
    return { ok: false, done: false, message: "Could not send right now. Please try again in a moment." };
  }

  if (res.status === 200) {
    const body = (await res.json().catch(() => null)) as {
      added?: boolean;
      reason?: string;
      wallets?: { pump: number; newPool: number };
    } | null;

    if (body?.added && body.wallets) {
      return {
        ok: true,
        done: true,
        wallets: body.wallets,
        // The API doesn't say which signal(s) this wallet qualified on, so no single "N" is reliable here.
        message: "Added. Thanks for making the numbers more reliable for everyone.",
      };
    }
    if (body?.reason === "research_wallet") {
      return { ok: true, done: true, wallets: body.wallets, message: "Already counted in our research data." };
    }
    if (body?.reason === "not_enough_data") {
      return {
        ok: true,
        done: true,
        wallets: body.wallets,
        message: "Not enough trades in both groups to add yet. Thanks anyway!",
      };
    }
    return { ok: true, done: true, message: "Already counted." };
  }

  if (res.status === 409) {
    return { ok: true, done: true, message: "Already counted." };
  }
  if (res.status === 429) {
    const err = ((await res.json().catch(() => null)) as { error?: string } | null)?.error;
    return err === "daily_limit"
      ? { ok: false, done: false, message: "Too many people joined today, please try again tomorrow." }
      : { ok: false, done: false, message: "Too many requests. Please wait a minute and try again." };
  }
  if (res.status === 403) {
    return { ok: false, done: false, message: "Couldn't add you from here." };
  }
  if (res.status === 404) {
    return { ok: false, done: false, message: "Analyze your profile first." };
  }
  return { ok: false, done: false, message: "Could not send right now. Please try again in a moment." };
}
