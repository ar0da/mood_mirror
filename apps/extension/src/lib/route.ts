// jup.ag routes (SPEC A): swap page `https://jup.ag/?sell=<mint>&buy=<mint>`, token page `https://jup.ag/tokens/<mint>`.
import { isSolanaAddress } from "./address.ts";

export interface JupRoute {
  page: "swap" | "token" | "other";
  buyMint: string | null;
  sellMint: string | null;
}

const OTHER: JupRoute = { page: "other", buyMint: null, sellMint: null };
const mintOrNull = (s: string | null) => (isSolanaAddress(s) ? s : null);

export function parseJupRoute(url: string): JupRoute {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return OTHER;
  }
  if (u.hostname !== "jup.ag") return OTHER;
  const parts = u.pathname.split("/").filter(Boolean);
  if (parts.length === 0 || (parts.length === 1 && parts[0] === "swap")) {
    return { page: "swap", buyMint: mintOrNull(u.searchParams.get("buy")), sellMint: mintOrNull(u.searchParams.get("sell")) };
  }
  if (parts.length === 2 && parts[0] === "tokens" && isSolanaAddress(parts[1])) {
    return { page: "token", buyMint: parts[1], sellMint: null };
  }
  return OTHER;
}
