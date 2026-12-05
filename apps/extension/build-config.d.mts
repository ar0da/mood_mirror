export interface BuildConfig { production: boolean; apiUrl: string; dev: boolean; interstitial: boolean }
export function resolveBuildConfig(env: Record<string, string | undefined>): BuildConfig;
