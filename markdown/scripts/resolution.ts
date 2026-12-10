import { join } from "node:path";
import type { Plugin } from "esbuild";
import { packageRoot } from "./upstream.ts";

export const extensionEntries = ["src/listEditing.ts", "src/editor-context-service/manager.ts"];

export const testEntries = [
  "src/test/suite/integration/blockquoteEditing.test.ts",
  "src/test/suite/integration/listEditing.fallback.test.ts",
  "src/test/suite/integration/listEditing.test.ts",
  "src/test/suite/integration/listRenumbering.test.ts",
];

export const extensionFiles = ["LICENSE", "package.json", "tsconfig.json", "tsconfig.base.json"];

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
