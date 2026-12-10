import { parseRegExpLiteral, visitRegExpAST } from "@eslint-community/regexpp";
import type { AST } from "@eslint-community/regexpp";
import type { LanguageConfiguration } from "./vscode/engine.ts";

function lastCharacter(text: string): string | undefined {
  return [...text].at(-1);
}

function isExcluded(node: AST.Node): boolean {
  for (let current: AST.Node | null = node.parent; current; current = current.parent) {
    if (current.type === "CharacterClass" && current.negate) return true;
    if (current.type === "CharacterClassRange") return true;
    if (current.type === "Assertion" && current.negate) return true;
  }
  return false;
}

export function literalCharacters(pattern: RegExp): Set<string> {
  const characters = new Set<string>();
  const ignoreCase = pattern.flags.includes("i");
  visitRegExpAST(parseRegExpLiteral(pattern), {
    onCharacterEnter(node) {
      if (node.value < 0x20 || node.value === 0x7f || isExcluded(node)) return;
      const character = String.fromCodePoint(node.value);
      characters.add(character);
      if (ignoreCase) {
        characters.add(character.toLowerCase());
        characters.add(character.toUpperCase());
      }
    },
    onCharacterSetEnter(node) {
      const optional = node.parent.type === "Quantifier" && node.parent.min === 0;
      if (node.kind === "space" && !node.negate && !optional && !isExcluded(node))
        characters.add(" ");
    },
  });
  return characters;
}

function autoClosingTriggers(configuration: LanguageConfiguration): string[] {
  const triggers: string[] = [];
  const pairs =
    configuration.autoClosingPairs ??
    configuration.brackets?.map(([open, close]) => ({ open, close })) ??
    [];
  for (const pair of pairs) {
    const open = lastCharacter(pair.open);
    if (open !== undefined) triggers.push(open);
    if ([...pair.close].length === 1) triggers.push(pair.close);
  }
  return triggers;
}

function electricTriggers(configuration: LanguageConfiguration): string[] {
  const triggers: string[] = [];
  const add = (character: string | undefined) => {
    if (character !== undefined) triggers.push(character);
  };
  for (const [, close] of configuration.brackets ?? []) add(lastCharacter(close));
  const docComment = configuration.__electricCharacterSupport?.docComment;
  if (docComment) add(lastCharacter(docComment.open));
  const rules = configuration.indentationRules;
  if (rules) {
    triggers.push(...literalCharacters(rules.decreaseIndentPattern));
    if (rules.indentNextLinePattern)
      triggers.push(...literalCharacters(rules.increaseIndentPattern));
  }
  return triggers;
}

export function triggerCharacters(configuration: LanguageConfiguration): string[] {
  return [
    ...new Set([...autoClosingTriggers(configuration), ...electricTriggers(configuration)]),
  ].sort();
}

export function selectTriggerCharacters(configuration: LanguageConfiguration): string[] {
  const pairs =
    configuration.surroundingPairs ??
    configuration.autoClosingPairs ??
    configuration.brackets?.map(([open, close]) => ({ open, close })) ??
    [];
  const surround = pairs.map(({ open }) => open).filter((open) => [...open].length === 1);
  return [...new Set([...triggerCharacters(configuration), ...surround])].sort();
}

const proseCharacter = /^[\p{L}\p{N}_\s]$/u;

export function withEmbedded(
  triggers: (configuration: LanguageConfiguration) => string[],
  own: LanguageConfiguration,
  embedded: readonly LanguageConfiguration[],
): string[] {
  const characters = new Set(triggers(own));
  for (const configuration of embedded) {
    for (const character of electricTriggers(configuration)) {
      if (!proseCharacter.test(character)) characters.add(character);
    }
  }
  return [...characters].sort();
}
