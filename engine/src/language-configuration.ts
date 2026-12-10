import { IndentAction } from "./vscode/engine.ts";
import type { IndentActionValue, LanguageConfiguration } from "./vscode/engine.ts";

type JsonObject = { readonly [key: string]: unknown };
type CharacterPair = [string, string];
type OnEnterRule = NonNullable<LanguageConfiguration["onEnterRules"]>[number];
type AutoClosingPair = NonNullable<LanguageConfiguration["autoClosingPairs"]>[number];

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function asCharacterPair(value: unknown): CharacterPair | undefined {
  if (!isStringArray(value) || value.length !== 2) return undefined;
  const [open, close] = value;
  return open === undefined || close === undefined ? undefined : [open, close];
}

export function parseRegExp(value: unknown): RegExp | undefined {
  if (typeof value === "string") return new RegExp(value, "");
  if (!isObject(value)) return undefined;
  const flags = typeof value["flags"] === "string" ? value["flags"] : undefined;
  if (typeof value["pattern"] === "string") return new RegExp(value["pattern"], flags);
  if (typeof value["source"] === "string") return new RegExp(value["source"], flags);
  return undefined;
}

const indentActions: Record<string, IndentActionValue> = {
  none: IndentAction.None,
  indent: IndentAction.Indent,
  indentOutdent: IndentAction.IndentOutdent,
  outdent: IndentAction.Outdent,
};

function parseComments(value: unknown): LanguageConfiguration["comments"] {
  if (!isObject(value)) return undefined;
  const comments: NonNullable<LanguageConfiguration["comments"]> = {};
  const lineComment = value["lineComment"];
  if (typeof lineComment === "string") comments.lineComment = lineComment;
  else if (isObject(lineComment) && typeof lineComment["comment"] === "string") {
    comments.lineComment = {
      comment: lineComment["comment"],
      noIndent: lineComment["noIndent"] === true,
    };
  }
  const blockComment = asCharacterPair(value["blockComment"]);
  if (blockComment) comments.blockComment = blockComment;
  return Object.keys(comments).length > 0 ? comments : undefined;
}

function parseAutoClosingPair(value: unknown): AutoClosingPair | undefined {
  const pair = asCharacterPair(value);
  if (pair) return { open: pair[0], close: pair[1] };
  if (!isObject(value)) return undefined;
  const open = value["open"];
  const close = value["close"];
  const notIn = value["notIn"];
  if (typeof open !== "string" || typeof close !== "string") return undefined;
  if (notIn !== undefined && !isStringArray(notIn)) return undefined;
  const result: AutoClosingPair = { open, close };
  if (notIn !== undefined) result.notIn = notIn;
  if (value["beforeText"] !== undefined) {
    const beforeText = parseRegExp(value["beforeText"]);
    if (!beforeText) return undefined;
    result.beforeText = beforeText;
  }
  return result;
}

function parseSurroundingPair(value: unknown): { open: string; close: string } | undefined {
  const pair = asCharacterPair(value);
  if (pair) return { open: pair[0], close: pair[1] };
  if (!isObject(value)) return undefined;
  const open = value["open"];
  const close = value["close"];
  return typeof open === "string" && typeof close === "string" ? { open, close } : undefined;
}

function parseIndentationRules(value: unknown): LanguageConfiguration["indentationRules"] {
  if (!isObject(value)) return undefined;
  const increaseIndentPattern = parseRegExp(value["increaseIndentPattern"]);
  const decreaseIndentPattern = parseRegExp(value["decreaseIndentPattern"]);
  if (!increaseIndentPattern || !decreaseIndentPattern) return undefined;
  const rules: NonNullable<LanguageConfiguration["indentationRules"]> = {
    increaseIndentPattern,
    decreaseIndentPattern,
  };
  const indentNextLinePattern = value["indentNextLinePattern"]
    ? parseRegExp(value["indentNextLinePattern"])
    : undefined;
  if (indentNextLinePattern) rules.indentNextLinePattern = indentNextLinePattern;
  const unIndentedLinePattern = value["unIndentedLinePattern"]
    ? parseRegExp(value["unIndentedLinePattern"])
    : undefined;
  if (unIndentedLinePattern) rules.unIndentedLinePattern = unIndentedLinePattern;
  return rules;
}

function parseIndentAction(value: unknown): IndentActionValue | undefined {
  if (typeof value === "number" && (value === 0 || value === 1 || value === 2 || value === 3))
    return value;
  return typeof value === "string" ? indentActions[value] : undefined;
}

function parseOnEnterRule(value: unknown): OnEnterRule | undefined {
  if (!isObject(value)) return undefined;
  const action = value["action"];
  if (!isObject(action)) return undefined;
  const indentAction = parseIndentAction(action["indent"] ?? action["indentAction"]);
  if (indentAction === undefined) return undefined;
  const beforeText = parseRegExp(value["beforeText"]);
  if (!beforeText) return undefined;
  const rule: OnEnterRule = { beforeText, action: { indentAction } };
  if (typeof action["appendText"] === "string" && action["appendText"])
    rule.action.appendText = action["appendText"];
  if (typeof action["removeText"] === "number" && action["removeText"])
    rule.action.removeText = action["removeText"];
  const afterText = value["afterText"] ? parseRegExp(value["afterText"]) : undefined;
  if (afterText) rule.afterText = afterText;
  const previousLineText = value["previousLineText"]
    ? parseRegExp(value["previousLineText"])
    : undefined;
  if (previousLineText) rule.previousLineText = previousLineText;
  return rule;
}

function parseFolding(value: unknown): LanguageConfiguration["folding"] {
  if (!isObject(value)) return undefined;
  const markers = value["markers"];
  const start = isObject(markers) ? parseRegExp(markers["start"]) : undefined;
  const end = isObject(markers) ? parseRegExp(markers["end"]) : undefined;
  return {
    offSide: value["offSide"] === true,
    ...(start && end ? { markers: { start, end } } : {}),
  };
}

function definedList<T>(
  value: unknown,
  parseItem: (item: unknown) => T | undefined,
): T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map(parseItem).filter((item) => item !== undefined);
}

function parseElectricCharacterSupport(
  value: unknown,
): LanguageConfiguration["__electricCharacterSupport"] {
  if (!isObject(value) || !isObject(value["docComment"])) return undefined;
  const { open, close } = value["docComment"];
  return typeof open === "string" && typeof close === "string"
    ? { docComment: { open, close } }
    : undefined;
}

export function parseLanguageConfiguration(value: unknown): LanguageConfiguration {
  if (!isObject(value)) return {};
  const brackets = definedList(value["brackets"], asCharacterPair);
  const configuration: LanguageConfiguration = {
    comments: parseComments(value["comments"]),
    brackets: brackets && brackets.length > 0 ? brackets : undefined,
    wordPattern: value["wordPattern"] ? parseRegExp(value["wordPattern"]) : undefined,
    indentationRules: parseIndentationRules(value["indentationRules"]),
    onEnterRules: definedList(value["onEnterRules"], parseOnEnterRule),
    autoClosingPairs: definedList(value["autoClosingPairs"], parseAutoClosingPair),
    surroundingPairs: definedList(value["surroundingPairs"], parseSurroundingPair),
    colorizedBracketPairs: definedList(value["colorizedBracketPairs"], asCharacterPair),
    autoCloseBefore:
      typeof value["autoCloseBefore"] === "string" ? value["autoCloseBefore"] : undefined,
    folding: parseFolding(value["folding"]),
    __electricCharacterSupport: parseElectricCharacterSupport(value["__electricCharacterSupport"]),
  };
  if (configuration.onEnterRules?.length === 0) configuration.onEnterRules = undefined;
  return configuration;
}
