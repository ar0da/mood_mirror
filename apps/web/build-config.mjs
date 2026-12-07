// Build settings, kept apart from build.mjs so they can be tested (same pattern as apps/extension/build-config.mjs).
//   NODE_ENV=production  production build: MM_API_URL is required (https, not localhost).
//   MM_API_URL           the API the website talks to (dev default: http://localhost:8787).

/** @param {Record<string, string | undefined>} env */
export function resolveBuildConfig(env) {
  const production = env.NODE_ENV === "production";
  let apiUrl = env.MM_API_URL || (production ? "" : "http://localhost:8787");
  if (production) {
    if (!apiUrl) throw new Error("Production build needs MM_API_URL (the deployed API, https://…).");
    const u = new URL(apiUrl);
    if (u.protocol !== "https:") throw new Error(`Production MM_API_URL must use https: ${apiUrl}`);
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") throw new Error(`Production MM_API_URL must not be localhost: ${apiUrl}`);
  }
  apiUrl = apiUrl.replace(/\/+$/, "");
  return { production, apiUrl };
}
