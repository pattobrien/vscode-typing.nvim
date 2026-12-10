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

const ThirdPartyExtension = z.object({
  name: z.string(),
  repository: z.string(),
  commit: z.string(),
  license: z.string(),
  root: z.string(),
  licenseFile: z.string(),
  languages: z.array(z.string()),
  scopes: z.array(z.string()).default([]),
  grammarsFrom: z.string().optional(),
});
type ThirdPartyExtension = z.infer<typeof ThirdPartyExtension>;
const thirdParty = z
  .array(ThirdPartyExtension)
  .parse(JSON.parse(readFileSync(path.join(root, "engine", "extensions.json"), "utf8")));
const thirdPartyByName = new Map(thirdParty.map((extension) => [extension.name, extension]));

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

function fetchThirdParty(extension: ThirdPartyExtension, file: string, target: string) {
  if (files[target]) return target;
  const bytes = execFileSync(
    "gh",
    [
      "api",
      `repos/${extension.repository}/contents/${file}?ref=${extension.commit}`,
      "-H",
      "Accept: application/vnd.github.raw",
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  mkdirSync(path.dirname(path.join(outDir, target)), { recursive: true });
  writeFileSync(path.join(outDir, target), bytes);
  files[target] = createHash("sha256").update(bytes).digest("hex");
  return target;
}

function vendorThirdParty(extension: ThirdPartyExtension, relative: string) {
  return fetchThirdParty(
    extension,
    path.posix.join(extension.root, normalize(relative)),
    `${extension.name}/${normalize(relative)}`,
  );
}

function vendorThirdPartyLicense(extension: ThirdPartyExtension) {
  return fetchThirdParty(
    extension,
    extension.licenseFile,
    `${extension.name}/${path.posix.basename(extension.licenseFile)}`,
  );
}

function grammarProvider(extension: ThirdPartyExtension) {
  if (!extension.grammarsFrom) return extension;
  const provider = thirdPartyByName.get(extension.grammarsFrom);
  if (!provider)
    throw new Error(`${extension.name}: unknown grammarsFrom ${extension.grammarsFrom}`);
  return provider;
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

for (const extension of thirdParty) {
  const manifest = ExtensionManifest.parse(
    parse(readFileSync(path.join(outDir, vendorThirdParty(extension, "package.json")), "utf8")),
  );
  vendorThirdPartyLicense(extension);
  const taken = new Set<string>();
  for (const language of manifest.contributes?.languages ?? []) {
    if (!extension.languages.includes(language.id)) continue;
    const configuration = language.configuration
      ? vendorThirdParty(extension, language.configuration)
      : undefined;
    languages.push({ ...language, configuration, extension: extension.name });
    taken.add(language.id);
  }
  const provider = grammarProvider(extension);
  for (const grammar of manifest.contributes?.grammars ?? []) {
    const wanted = grammar.language
      ? extension.languages.includes(grammar.language)
      : extension.scopes.includes(grammar.scopeName);
    if (!wanted) continue;
    grammars.push({
      ...grammar,
      path: vendorThirdParty(provider, grammar.path),
      extension: provider.name,
    });
    taken.add(grammar.language ?? grammar.scopeName);
  }
  for (const wanted of [...extension.languages, ...extension.scopes]) {
    if (!taken.has(wanted)) throw new Error(`${extension.name}: ${wanted} is not contributed`);
  }
}

const extensions = thirdParty.map(({ name, repository, commit, license }) => ({
  name,
  repository,
  commit,
  license,
}));

writeFileSync(
  path.join(outDir, "manifest.json"),
  `${JSON.stringify({ source: { repository, commit }, extensions, languages, grammars, files }, null, 2)}\n`,
);

console.log(
  `${languages.length} language contributions, ${grammars.length} grammars, ${Object.keys(files).length} files`,
);
