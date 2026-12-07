// HTTP routes. Dependencies are injected so the app can be tested without a network or a CoinGecko key.
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import type { Aggregate } from "@mood-mirror/engine/aggregate";
import type { TokenContext } from "@mood-mirror/engine/context";
import { decidePanel } from "@mood-mirror/engine/panel";
import type { PriceChange } from "@mood-mirror/engine/price-change";
import type { ContributeResult } from "./contribute.ts";
import type { JobState } from "./jobs.ts";
import { isSolanaAddress } from "./validate.ts";

export type { ContributeResult, JobState };

export interface AppDeps {
  jobs: { get(wallet: string): JobState };
  context: (mint: string) => Promise<TokenContext>;
  /** null: no honest price for then or now; throws on an upstream failure. */
  priceChange: (mint: string, sinceSec: number) => Promise<PriceChange | null>;
  contribute: (wallet: string) => ContributeResult;
  aggregates: () => { pump: Aggregate; newPool: Aggregate };
  health: () => unknown;
  allowedOrigins: string[];
  websiteOrigin: string;
  rateLimitPerMin?: number;
  now?: () => number;
}

const RETRY_AFTER_S = 30;
const SINCE_MIN = Date.UTC(2020, 0, 1) / 1000; // /price-change: unix seconds; earlier is a bug (or milliseconds)

/** Exact origins, or a prefix when the entry ends with "*" (e.g. http://localhost:*). */
export const originAllowed = (origin: string, allowed: string[]) =>
  allowed.some((a) => (a.endsWith("*") ? origin.startsWith(a.slice(0, -1)) : origin === a));

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  const now = deps.now ?? Date.now;
  const limit = deps.rateLimitPerMin ?? 60;
  const hits = new Map<string, number[]>();

  app.use(
    "*",
    cors({
      origin: (o) => (o && originAllowed(o, deps.allowedOrigins) ? o : null),
      allowMethods: ["GET", "POST"],
      allowHeaders: ["Content-Type"],
    }),
  );

  app.use("*", async (c, next) => {
    if (c.req.path === "/health") return next();
    const ip = c.req.header("x-forwarded-for")?.split(",")[0].trim() || "local";
    const t = now();
    const recent = (hits.get(ip) ?? []).filter((x) => t - x < 60_000);
    if (recent.length >= limit) {
      hits.set(ip, recent);
      return c.json({ error: "rate_limited", retryAfter: 60 }, 429);
    }
    recent.push(t);
    hits.set(ip, recent);
    if (hits.size > 10_000) hits.clear(); // bounded memory
    return next();
  });

  const upstream = (c: Context) => c.json({ error: "upstream", retryAfter: RETRY_AFTER_S }, 503);

  app.get("/health", (c) => c.json(deps.health() as object));

  app.get("/profile/:wallet", (c) => {
    const wallet = c.req.param("wallet");
    if (!isSolanaAddress(wallet)) return c.json({ error: "invalid_wallet" }, 400);
    const s = deps.jobs.get(wallet);
    if (s.status === "ready") return c.json(s.profile);
    if (s.status === "building") return c.json({ status: "building", step: s.step, startedAt: s.startedAt }, 202);
    return upstream(c);
  });

  app.get("/context/:mint", async (c) => {
    const mint = c.req.param("mint");
    if (!isSolanaAddress(mint)) return c.json({ error: "invalid_mint" }, 400);
    try {
      return c.json(await deps.context(mint));
    } catch {
      return upstream(c);
    }
  });

  app.get("/price-change", async (c) => {
    const mint = c.req.query("mint");
    if (!isSolanaAddress(mint)) return c.json({ error: "invalid_mint" }, 400);
    const raw = c.req.query("since") ?? "";
    const since = Number(raw);
    if (!/^\d{1,10}$/.test(raw) || since < SINCE_MIN || since > now() / 1000) return c.json({ error: "invalid_since" }, 400);
    try {
      const r = await deps.priceChange(mint, since);
      return r ? c.json(r) : c.json({ error: "no_data" }, 404);
    } catch {
      return upstream(c);
    }
  });

  app.get("/panel", async (c) => {
    const mint = c.req.query("mint");
    const wallet = c.req.query("wallet");
    if (!isSolanaAddress(mint)) return c.json({ error: "invalid_mint" }, 400);
    if (wallet != null && wallet !== "" && !isSolanaAddress(wallet)) return c.json({ error: "invalid_wallet" }, 400);
    const job = wallet ? deps.jobs.get(wallet) : null;
    if (job?.status === "error") return upstream(c);
    let ctx: TokenContext;
    try {
      ctx = await deps.context(mint);
    } catch {
      return upstream(c);
    }
    return c.json(
      decidePanel({
        profile: job?.status === "ready" ? job.profile : null,
        profileStatus: !job ? "no_wallet" : job.status === "ready" ? "ready" : "building",
        ctx,
        aggregates: deps.aggregates(),
      }),
    );
  });

  app.post("/contribute/:wallet", (c) => {
    const wallet = c.req.param("wallet");
    if (!isSolanaAddress(wallet)) return c.json({ error: "invalid_wallet" }, 400);
    const origin = c.req.header("origin");
    const ct = (c.req.header("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (origin !== deps.websiteOrigin || ct !== "application/json") {
      return c.json({ error: "forbidden" }, 403);
    }
    const res = deps.contribute(wallet);
    if (res.status === 404) return c.json({ error: "profile_not_found" }, 404);
    if (res.status === 409) return c.json({ error: "already_contributed" }, 409);
    if (res.status === 429) return c.json({ error: "daily_limit" }, 429);
    const agg = deps.aggregates();
    const wallets = { pump: agg.pump.wallets, newPool: agg.newPool.wallets };
    return res.added
      ? c.json({ added: true, wallets }, 200)
      : c.json({ added: false, reason: res.reason, wallets }, 200);
  });

  return app;
}
