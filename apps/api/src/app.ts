// HTTP routes. Dependencies are injected so the app can be tested without a network or a CoinGecko key.
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import type { TokenContext } from "@mood-mirror/engine/context";
import { decidePanel } from "@mood-mirror/engine/panel";
import type { JobState } from "./jobs.ts";
import { isSolanaAddress } from "./validate.ts";

export type { JobState };

export interface AppDeps {
  jobs: { get(wallet: string): JobState };
  context: (mint: string) => Promise<TokenContext>;
  health: () => unknown;
  allowedOrigins: string[];
  rateLimitPerMin?: number;
  now?: () => number;
}

const RETRY_AFTER_S = 30;

/** Exact origins, or a prefix when the entry ends with "*" (e.g. http://localhost:*). */
export const originAllowed = (origin: string, allowed: string[]) =>
  allowed.some((a) => (a.endsWith("*") ? origin.startsWith(a.slice(0, -1)) : origin === a));

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  const now = deps.now ?? Date.now;
  const limit = deps.rateLimitPerMin ?? 60;
  const hits = new Map<string, number[]>();

  app.use("*", cors({ origin: (o) => (o && originAllowed(o, deps.allowedOrigins) ? o : null), allowMethods: ["GET"] }));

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
      }),
    );
  });

  return app;
}
