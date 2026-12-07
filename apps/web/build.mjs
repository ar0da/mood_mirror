// Bundles the static profile website into dist/. MM_API_URL is baked in at build time (build-config.mjs).
// No minification and no obfuscation: visitors and reviewers can inspect the shipped code.
import { build } from "esbuild";
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { resolveBuildConfig } from "./build-config.mjs";

const cfg = resolveBuildConfig(process.env);
const out = new URL("./dist/", import.meta.url).pathname;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  bundle: true,
  entryPoints: ["src/main.ts"],
  outdir: out,
  format: "iife",
  target: "es2022",
  logLevel: "warning",
  define: { MM_API_URL: JSON.stringify(cfg.apiUrl) },
});

for (const f of ["src/index.html", "src/styles.css"]) {
  copyFileSync(new URL(f, import.meta.url), out + f.split("/").pop());
}
const ogSrc = new URL("src/og.png", import.meta.url);
if (existsSync(ogSrc)) copyFileSync(ogSrc, out + "og.png");
const fontsSrc = new URL("src/fonts", import.meta.url);
if (existsSync(fontsSrc)) cpSync(fontsSrc, out + "fonts", { recursive: true });

console.log(`built dist/ (MM_API_URL=${cfg.apiUrl}, production=${cfg.production})`);
