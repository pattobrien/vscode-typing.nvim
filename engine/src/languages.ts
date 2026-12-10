import { readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "jsonc-parser";
import { z } from "zod";
import { parseLanguageConfiguration } from "./language-configuration.ts";
import { createTextMate } from "./textmate.ts";
import { registerLanguage, registerLanguageConfiguration } from "./vscode/engine.ts";

const Manifest = z.object({
  source: z.object({ repository: z.string(), commit: z.string() }),
  languages: z.array(
    z.object({
      id: z.string(),
      extension: z.string(),
      configuration: z.string().optional(),
    }),
  ),
  grammars: z.array(
    z.object({
      language: z.string().optional(),
      scopeName: z.string(),
      path: z.string(),
      embeddedLanguages: z.record(z.string(), z.string()).optional(),
      tokenTypes: z.record(z.string(), z.string()).optional(),
      injectTo: z.array(z.string()).optional(),
      balancedBracketScopes: z.array(z.string()).optional(),
      unbalancedBracketScopes: z.array(z.string()).optional(),
    }),
  ),
  files: z.record(z.string(), z.string()),
});

export type LanguageManifest = z.infer<typeof Manifest>;

const builtinPriority = 0;

export function readManifest(languagesDir: string): LanguageManifest {
  return Manifest.parse(JSON.parse(readFileSync(path.join(languagesDir, "manifest.json"), "utf8")));
}

export type Languages = Awaited<ReturnType<typeof loadLanguages>>;

export async function loadLanguages(languagesDir: string, wasmFile: string) {
  const manifest = readManifest(languagesDir);
  const configured = new Set<string>();
  for (const language of manifest.languages) {
    registerLanguage(language.id);
    if (!language.configuration || configured.has(language.id)) continue;
    const raw: unknown = parse(
      readFileSync(path.join(languagesDir, language.configuration), "utf8"),
    );
    const configuration = parseLanguageConfiguration(raw);
    configured.add(language.id);
    registerLanguageConfiguration(language.id, configuration, builtinPriority);
  }
  const textMate = await createTextMate(wasmFile, languagesDir, manifest.grammars);
  return {
    ensureTokenizer: textMate.ensureTokenizer,
    embeddedLanguages: textMate.embeddedLanguages,
  };
}
