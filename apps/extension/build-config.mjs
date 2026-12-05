// Build settings (D9), kept apart from build.mjs so they can be tested.
//   NODE_ENV=production  store build: MM_API_URL is required (https, not localhost); dev tools off.
//   MM_API_URL           the API the background talks to (dev default: http://localhost:8787).
//   MM_DEV=1|0           the dev-only "Preview" button (default: on unless production).
//   MM_INTERSTITIAL=1|0  the "Are you sure?" layer and skip tracking (default: on in dev, off in production;
//                        v0.1 ships it off, v0.2 turns it on and changes nothing else).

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
  const flag = (v, fallback) => (v === undefined || v === "" ? fallback : v === "1");
  return {
    production,
    apiUrl,
    dev: flag(env.MM_DEV, !production),
    interstitial: flag(env.MM_INTERSTITIAL, !production),
  };
}
