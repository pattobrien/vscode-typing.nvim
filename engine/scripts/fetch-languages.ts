import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { parse } from "jsonc-parser";
import { z } from "zod";

const root = path.resolve(import.meta.dirname, "..", "..");
const Upstream = z.object({ repository: z.string(), tag: z.string(), commit: z.string() });
const upstream = Upstream.parse(
  JSON.parse(readFileSync(path.join(root, "conformance", "upstream.json"), "utf8")),
);
const repository = `https://github.com/${upstream.repository}.git`;
const commit = upstream.commit;
const checkout = path.join(root, "node_modules", ".cache", `vscode-${commit}`);
const outDir = path.join(root, "engine", "languages");

const ContributedLanguage = z.object({
  id: z.string(),
  configuration: z.string().optional(),
  aliases: z.array(z.string()).optional(),
  extensions: z.array(z.string()).optional(),
  filenames: z.array(z.string()).optional(),
});

const ContributedGrammar = z.object({
  language: z.string().optional(),
  scopeName: z.string(),
  path: z.string(),
  embeddedLanguages: z.record(z.string(), z.string()).optional(),
  tokenTypes: z.record(z.string(), z.string()).optional(),
  injectTo: z.array(z.string()).optional(),
  balancedBracketScopes: z.array(z.string()).optional(),
  unbalancedBracketScopes: z.array(z.string()).optional(),
});

const ExtensionManifest = z.object({
  contributes: z
    .object({
      languages: z.array(ContributedLanguage).optional(),
      grammars: z.array(ContributedGrammar).optional(),
    })
    .optional(),
});

function git(...args: string[]) {
  execFileSync(
    "git",
    [
      "-C",
      checkout,
      "-c",
      "filter.lfs.process=",
      "-c",
      "filter.lfs.smudge=",
      "-c",
      "filter.lfs.required=false",
      ...args,
    ],
    { stdio: "inherit" },
  );
}

function checkedOutCommit() {
  if (!existsSync(path.join(checkout, "extensions"))) return undefined;
  return execFileSync("git", ["-C", checkout, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
}

function ensureCheckout() {
  if (checkedOutCommit() === commit) return;
  rmSync(checkout, { recursive: true, force: true });
  mkdirSync(checkout, { recursive: true });
  execFileSync("git", ["init", "--quiet", checkout], { stdio: "inherit" });
  git("remote", "add", "origin", repository);
  git("sparse-checkout", "set", "--cone", "extensions");
  git("fetch", "--quiet", "--depth", "1", "--filter=blob:none", "origin", commit);
  git("checkout", "--quiet", "FETCH_HEAD");
}

function sha256(file: string) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function normalize(relative: string) {
  return path.posix.normalize(relative.replaceAll("\\", "/")).replace(/^\.\//, "");
}

ensureCheckout();
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const extensionsDir = path.join(checkout, "extensions");
const languages: Array<z.infer<typeof ContributedLanguage> & { extension: string }> = [];
const grammars: Array<z.infer<typeof ContributedGrammar> & { extension: string }> = [];
const files: Record<string, string> = {};

function vendor(extension: string, relative: string) {
  const source = path.join(extensionsDir, extension, relative);
  if (!existsSync(source)) return undefined;
  const target = `${extension}/${normalize(relative)}`;
  mkdirSync(path.dirname(path.join(outDir, target)), { recursive: true });
  cpSync(source, path.join(outDir, target));
  files[target] = sha256(source);
  return target;
}

for (const extension of readdirSync(extensionsDir).sort()) {
  const manifestFile = path.join(extensionsDir, extension, "package.json");
  if (!existsSync(manifestFile)) continue;
  const manifest = ExtensionManifest.parse(parse(readFileSync(manifestFile, "utf8")));
  for (const language of manifest.contributes?.languages ?? []) {
    const configuration = language.configuration
      ? vendor(extension, language.configuration)
      : undefined;
    languages.push({ ...language, configuration, extension });
  }
  for (const grammar of manifest.contributes?.grammars ?? []) {
    const grammarPath = vendor(extension, grammar.path);
    if (grammarPath) grammars.push({ ...grammar, path: grammarPath, extension });
  }
}

writeFileSync(
  path.join(outDir, "manifest.json"),
  `${JSON.stringify({ source: { repository, commit }, languages, grammars, files }, null, 2)}\n`,
);

console.log(
  `${languages.length} language contributions, ${grammars.length} grammars, ${Object.keys(files).length} files`,
);
