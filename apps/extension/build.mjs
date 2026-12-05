// Bundles the extension into dist/. MM_API_URL (default http://localhost:8787) is baked in at build time.
// MM_DEV=1 (default unless NODE_ENV=production) adds a "Preview" button for the interstitial skeleton (M5).
import { build } from "esbuild";
import { copyFileSync, mkdirSync, rmSync } from "node:fs";

const apiUrl = process.env.MM_API_URL ?? "http://localhost:8787";
const dev = process.env.MM_DEV ? process.env.MM_DEV === "1" : process.env.NODE_ENV !== "production";
const out = new URL("./dist/", import.meta.url).pathname;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const common = {
  bundle: true,
  target: "chrome120",
  logLevel: "warning",
  define: { MM_API_URL: JSON.stringify(apiUrl), MM_DEV: String(dev) },
};
// Content scripts cannot be ES modules: IIFE. The service worker is declared "type": "module".
await build({ ...common, entryPoints: ["src/content.ts", "src/wallet-main.ts", "src/popup.ts"], outdir: out, format: "iife" });
await build({ ...common, entryPoints: ["src/background.ts"], outdir: out, format: "esm" });
for (const f of ["manifest.json", "src/popup.html"]) copyFileSync(new URL(f, import.meta.url), out + f.split("/").pop());
console.log(`built dist/ (MM_API_URL=${apiUrl}, dev=${dev})`);
