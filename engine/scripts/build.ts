import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { emptyCssPlugin, vscodeSpecifierPlugin } from "../../conformance/harness/engineSource.ts";
import { vendorRoot } from "../../conformance/harness/paths.ts";
import { transformOptions } from "../../conformance/harness/transform.ts";
import {
  buildExtension,
  buildLanguageFeatures,
  buildLanguageFeatureTests,
  buildUpstreamTests,
} from "../../markdown/scripts/build.ts";
import { neverLoaded } from "../../markdown/scripts/resolution.ts";

const root = path.resolve(import.meta.dirname, "..", "..");
const outDir = path.join(root, "engine", "dist");

await buildExtension();
await buildUpstreamTests();
await buildLanguageFeatures();
await buildLanguageFeatureTests();
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const result = await build({
  entryPoints: [path.join(root, "engine", "src", "main.ts")],
  outfile: path.join(outDir, "main.mjs"),
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node26",
  mainFields: ["module", "main"],
  tsconfigRaw: transformOptions.tsconfigRaw,
  plugins: [vscodeSpecifierPlugin(vendorRoot), emptyCssPlugin],
  external: [...neverLoaded],
  metafile: true,
  logLevel: "warning",
});

copyFileSync(
  path.join(root, "node_modules", "vscode-oniguruma", "release", "onig.wasm"),
  path.join(outDir, "onig.wasm"),
);

const bytes = Object.values(result.metafile.outputs).reduce((sum, output) => sum + output.bytes, 0);
console.log(`engine/dist/main.mjs ${(bytes / 1024).toFixed(0)} KiB`);
