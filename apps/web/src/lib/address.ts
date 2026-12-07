/** Solana public keys (wallets and mints): base58, 32–44 characters. Same rule as apps/api/src/validate.ts. */
const SOLANA_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const isSolanaAddress = (s: unknown): s is string => typeof s === "string" && SOLANA_RE.test(s);

/** Trim whitespace/newlines and return the address if it is a valid base58 Solana address (32–44 chars), else null. */
export function normalizeAddress(input: string): string | null {
  const trimmed = input.trim();
  return SOLANA_RE.test(trimmed) ? trimmed : null;
}

/** "1y3V…Uy9w"-style short form for UI copy. */
export const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
