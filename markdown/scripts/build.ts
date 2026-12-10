import { mkdirSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { build } from "esbuild";
import {
  extensionEntries,
  languageFeatureAliases,
  languageFeatureExports,
  languageFeatureTestEntries,
  testEntries,
  vendoredGraph,
} from "./resolution.ts";
import { packageRoot, sourceRoot } from "./upstream.ts";

export const distRoot = join(packageRoot, "dist");
export const upstreamTestsRoot = join(distRoot, "tests");
const extensionRoot = sourceRoot("markdown-all-in-one");
const shim = join(packageRoot, "src", "vscode", "index.ts");
export const languageFeatureTestsRoot = join(distRoot, "language-feature-tests");
const languageFeaturesRoot = sourceRoot("markdown-language-features");
const languageFeaturesShim = join(packageRoot, "src", "vscode", "language-features.ts");

function importFrom(outDir: string, target = shim): string {
  return relative(outDir, target);
}

export async function buildExtension(): Promise<void> {
  rmSync(distRoot, { recursive: true, force: true });
  mkdirSync(distRoot, { recursive: true });
  await build({
    stdin: {
      contents: extensionEntries.map((entry) => `export * from "./${entry}";`).join("\n"),
      resolveDir: extensionRoot,
      sourcefile: "extension-entry.ts",
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node26",
    outfile: join(distRoot, "extension.js"),
    banner: {
      js: 'import { createRequire } from "node:module";\nconst require = createRequire(import.meta.url);',
    },
    logLevel: "warning",
    plugins: [vendoredGraph({ vscodeImport: importFrom(distRoot), packages: "bundle" })],
  });
}

export async function buildUpstreamTests(): Promise<void> {
  await build({
    absWorkingDir: extensionRoot,
    entryPoints: testEntries,
    bundle: true,
    format: "cjs",
    platform: "node",
    target: "node26",
    outdir: upstreamTestsRoot,
    outExtension: { ".js": ".cjs" },
    entryNames: "[name]",
    logLevel: "warning",
    plugins: [vendoredGraph({ vscodeImport: importFrom(upstreamTestsRoot), packages: "bundle" })],
  });
}

export async function buildLanguageFeatures(): Promise<void> {
  await build({
    stdin: {
      contents: Object.entries(languageFeatureExports)
        .map(([module, names]) => `export { ${names} } from "./${module}";`)
        .join("\n"),
      resolveDir: languageFeaturesRoot,
      sourcefile: "language-features-entry.ts",
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node26",
    outfile: join(distRoot, "language-features.js"),
    banner: {
      js: 'import { createRequire } from "node:module";\nconst require = createRequire(import.meta.url);',
    },
    alias: languageFeatureAliases,
    logLevel: "warning",
    plugins: [
      vendoredGraph({
        vscodeImport: importFrom(distRoot, languageFeaturesShim),
        packages: "bundle",
      }),
    ],
  });
}

export async function buildLanguageFeatureTests(): Promise<void> {
  await build({
    absWorkingDir: languageFeaturesRoot,
    entryPoints: languageFeatureTestEntries,
    bundle: true,
    format: "cjs",
    platform: "node",
    target: "node26",
    outdir: languageFeatureTestsRoot,
    outExtension: { ".js": ".cjs" },
    entryNames: "[name]",
    alias: languageFeatureAliases,
    external: ["mocha"],
    logLevel: "warning",
    plugins: [
      vendoredGraph({
        vscodeImport: importFrom(languageFeatureTestsRoot, languageFeaturesShim),
        packages: "bundle",
      }),
    ],
  });
}
