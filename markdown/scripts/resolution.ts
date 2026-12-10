import { join } from "node:path";
import type { Plugin } from "esbuild";
import { packageRoot, type UpstreamName } from "./upstream.ts";

export const extensionEntries = ["src/listEditing.ts", "src/editor-context-service/manager.ts"];

export const testEntries = [
  "src/test/suite/integration/blockquoteEditing.test.ts",
  "src/test/suite/integration/listEditing.fallback.test.ts",
  "src/test/suite/integration/listEditing.test.ts",
  "src/test/suite/integration/listRenumbering.test.ts",
];

export const extensionFiles = ["LICENSE", "package.json", "tsconfig.json", "tsconfig.base.json"];

const languageFeatures = "extensions/markdown-language-features";
const math = "extensions/markdown-math";

export const languageFeatureExports = {
  [`${languageFeatures}/src/languageFeatures/copyFiles/pasteUrlProvider.ts`]:
    "registerPasteUrlSupport",
  [`${languageFeatures}/src/markdownEngine.ts`]: "MarkdownItEngine",
  [`${languageFeatures}/src/slugify.ts`]: "githubSlugifier",
  [`${languageFeatures}/src/util/cancellation.ts`]: "noopToken",
  [`${languageFeatures}/src/util/file.ts`]: "markdownLanguageIds",
  [`${math}/src/extension.ts`]: "activate as activateMath",
};

export const languageFeatureTestEntries = [`${languageFeatures}/src/test/pasteUrl.test.ts`];

const languageFeatureFiles = [
  "LICENSE.txt",
  "extensions/tsconfig.base.json",
  `${languageFeatures}/package.json`,
  `${languageFeatures}/tsconfig.json`,
  `${math}/package.json`,
  `${math}/tsconfig.json`,
];

export const languageFeatureAliases = { "markdown-it": "markdown-it-14" };

export const vendored = {
  "markdown-all-in-one": {
    entries: [...extensionEntries, ...testEntries],
    files: extensionFiles,
  },
  "markdown-language-features": {
    entries: [...Object.keys(languageFeatureExports), ...languageFeatureTestEntries],
    files: languageFeatureFiles,
  },
} satisfies Record<UpstreamName, { entries: readonly string[]; files: readonly string[] }>;

const standIns = new Map([
  [
    "./markdown-it-plugin-provider",
    join(packageRoot, "src", "stand-ins", "markdown-it-plugin-provider.ts"),
  ],
  ["highlight.js", join(packageRoot, "src", "stand-ins", "highlight.ts")],
]);

export const neverLoaded = new Set(["zola-slug"]);

export type GraphOptions = {
  vscodeImport: string;
  packages: "external" | "bundle";
};

export function vendoredGraph(options: GraphOptions): Plugin {
  return {
    name: "vendored-graph",
    setup(build) {
      build.onResolve({ filter: /^vscode$/ }, () => ({
        path: options.vscodeImport,
        external: true,
      }));
      build.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === "entry-point") return undefined;
        const standIn = standIns.get(args.path);
        if (standIn !== undefined) return { path: standIn };
        if (neverLoaded.has(args.path)) return { path: args.path, external: true };
        if (options.packages === "external" && !args.path.startsWith(".")) {
          return { path: args.path, external: true };
        }
        return undefined;
      });
    },
  };
}
