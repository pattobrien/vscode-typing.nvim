import { readFile } from "node:fs/promises";
import path from "node:path";
import oniguruma from "vscode-oniguruma";
import textmate from "vscode-textmate";
import type { StateStack } from "vscode-textmate";
import { encodeLanguageId, isRegisteredLanguage, registerTokenizer } from "./vscode/engine.ts";
import type { LineTokenizer } from "./vscode/engine.ts";

export type GrammarDefinition = {
  scopeName: string;
  path: string;
  language?: string | undefined;
  embeddedLanguages?: Record<string, string> | undefined;
  tokenTypes?: Record<string, string> | undefined;
  injectTo?: string[] | undefined;
  balancedBracketScopes?: string[] | undefined;
  unbalancedBracketScopes?: string[] | undefined;
};

const standardTokenTypes: Record<string, number> = { other: 0, comment: 1, string: 2, regex: 3 };

const timeLimitMs = 500;

export async function createTextMate(
  wasmFile: string,
  languagesDir: string,
  grammars: readonly GrammarDefinition[],
) {
  const wasm = await readFile(wasmFile);
  await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
  const byScope = new Map<string, GrammarDefinition>();
  const injections = new Map<string, string[]>();
  for (const grammar of grammars) {
    if (!byScope.has(grammar.scopeName) || grammar.language)
      byScope.set(grammar.scopeName, grammar);
    for (const target of grammar.injectTo ?? []) {
      injections.set(target, [...(injections.get(target) ?? []), grammar.scopeName]);
    }
  }
  const registry = new textmate.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (sources) => new oniguruma.OnigScanner(sources),
      createOnigString: (text) => new oniguruma.OnigString(text),
    }),
    loadGrammar: async (scopeName) => {
      const definition = byScope.get(scopeName);
      if (!definition) return null;
      const file = path.join(languagesDir, definition.path);
      return textmate.parseRawGrammar(await readFile(file, "utf8"), file);
    },
    getInjections: (scopeName) => {
      const parts = scopeName.split(".");
      const result: string[] = [];
      for (let length = 1; length <= parts.length; length++) {
        result.push(...(injections.get(parts.slice(0, length).join(".")) ?? []));
      }
      return result;
    },
  });
  const grammarForLanguage = new Map<string, GrammarDefinition>();
  for (const grammar of grammars) {
    if (grammar.language && !grammarForLanguage.has(grammar.language))
      grammarForLanguage.set(grammar.language, grammar);
  }
  const loaded = new Map<string, Promise<boolean>>();

  async function load(languageId: string) {
    const definition = grammarForLanguage.get(languageId);
    if (!definition) return false;
    const embeddedLanguages: Record<string, number> = {};
    for (const [scope, language] of Object.entries(definition.embeddedLanguages ?? {})) {
      if (isRegisteredLanguage(language)) embeddedLanguages[scope] = encodeLanguageId(language);
    }
    const tokenTypes: Record<string, number> = {};
    for (const [scope, type] of Object.entries(definition.tokenTypes ?? {})) {
      const standard = standardTokenTypes[type];
      if (standard !== undefined) tokenTypes[scope] = standard;
    }
    const grammar = await registry.loadGrammarWithConfiguration(
      definition.scopeName,
      encodeLanguageId(languageId),
      {
        embeddedLanguages,
        tokenTypes,
        balancedBracketSelectors: definition.balancedBracketScopes ?? ["*"],
        unbalancedBracketSelectors: definition.unbalancedBracketScopes ?? [],
      },
    );
    if (!grammar) return false;
    const tokenizer: LineTokenizer<StateStack> = {
      initialState: textmate.INITIAL,
      tokenizeLine(line, state) {
        const result = grammar.tokenizeLine2(line, state, timeLimitMs);
        if (result.stoppedEarly) return { tokens: result.tokens, endState: state };
        return {
          tokens: result.tokens,
          endState: state.equals(result.ruleStack) ? state : result.ruleStack,
        };
      },
    };
    registerTokenizer(languageId, tokenizer);
    return true;
  }

  return {
    hasGrammar: (languageId: string) => grammarForLanguage.has(languageId),
    embeddedLanguages(languageId: string): string[] {
      const definition = grammarForLanguage.get(languageId);
      const languages = new Set(Object.values(definition?.embeddedLanguages ?? {}));
      for (const scope of injections.get(definition?.scopeName ?? "") ?? []) {
        for (const language of Object.values(byScope.get(scope)?.embeddedLanguages ?? {}))
          languages.add(language);
      }
      languages.delete(languageId);
      return [...languages].filter(isRegisteredLanguage);
    },
    ensureTokenizer(languageId: string) {
      let pending = loaded.get(languageId);
      if (!pending) {
        pending = load(languageId);
        loaded.set(languageId, pending);
      }
      return pending;
    },
  };
}
