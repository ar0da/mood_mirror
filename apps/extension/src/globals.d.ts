// Build-time constants injected by build.mjs (esbuild --define).
declare const MM_API_URL: string;
declare const MM_DEV: boolean;
/** The "Are you sure?" layer and skip tracking (D9): off in the v0.1 store build, on in v0.2 and in dev. */
declare const MM_INTERSTITIAL: boolean;
