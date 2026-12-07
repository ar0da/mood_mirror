export interface BuildConfig { production: boolean; apiUrl: string }
export function resolveBuildConfig(env: Record<string, string | undefined>): BuildConfig;
