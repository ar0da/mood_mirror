/** Solana public keys (wallets and mints): base58, 32–44 characters. */
export const isSolanaAddress = (s: string | undefined | null): s is string => !!s && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
