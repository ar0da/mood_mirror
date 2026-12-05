// Bundles the extension into dist/. Settings come from the environment (build-config.mjs, D9):
// MM_API_URL is baked in at build time (required for NODE_ENV=production), MM_DEV adds the "Preview" button,
// MM_INTERSTITIAL switches the "Are you sure?" layer. `--zip` also writes release/mood-mirror-<version>.zip.
// No minification and no obfuscation: reviewers and users can read the shipped code (D9).
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { resolveBuildConfig } from "./build-config.mjs";

const cfg = resolveBuildConfig(process.env);
const out = new URL("./dist/", import.meta.url).pathname;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const common = {
  bundle: true,
  target: "chrome120",
  logLevel: "warning",
  define: { MM_API_URL: JSON.stringify(cfg.apiUrl), MM_DEV: String(cfg.dev), MM_INTERSTITIAL: String(cfg.interstitial) },
};
// Content scripts cannot be ES modules: IIFE. The service worker is declared "type": "module".
await build({ ...common, entryPoints: ["src/content.ts", "src/wallet-main.ts", "src/popup.ts"], outdir: out, format: "iife" });
await build({ ...common, entryPoints: ["src/background.ts"], outdir: out, format: "esm" });
for (const f of ["manifest.json", "src/popup.html"]) copyFileSync(new URL(f, import.meta.url), out + f.split("/").pop());
mkdirSync(out + "icons", { recursive: true });
for (const s of [16, 48, 128]) copyFileSync(new URL(`icons/icon-${s}.png`, import.meta.url), `${out}icons/icon-${s}.png`);
console.log(`built dist/ (MM_API_URL=${cfg.apiUrl}, production=${cfg.production}, dev=${cfg.dev}, interstitial=${cfg.interstitial})`);

if (process.argv.includes("--zip")) {
  const { version } = JSON.parse(readFileSync(new URL("manifest.json", import.meta.url), "utf8"));
  const rel = new URL("./release/", import.meta.url).pathname;
  mkdirSync(rel, { recursive: true });
  const zip = `${rel}mood-mirror-${version}.zip`;
  rmSync(zip, { force: true });
  execFileSync("zip", ["-r", "-X", "-q", zip, "."], { cwd: out }); // manifest.json at the zip root, as the store expects
  console.log(`zipped ${zip}`);
}
