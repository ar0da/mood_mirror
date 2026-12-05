/** Solana public keys (wallets and mints): base58, 32–44 characters. Same rule as apps/api/src/validate.ts. */
export const isSolanaAddress = (s: unknown): s is string => typeof s === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);

/** "4Xk…9a"-style short form for UI copy. */
export const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
