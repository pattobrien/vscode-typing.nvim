import { readVendored } from "../scripts/upstream.ts";

export type IntellijKey = "enter" | "tab" | "unindent" | "backspace";

export type IntellijStep =
  | { readonly kind: "configure"; readonly text: string }
  | { readonly kind: "key"; readonly key: IntellijKey }
  | { readonly kind: "type"; readonly text: string }
  | { readonly kind: "check"; readonly text: string };

export type IntellijCase = {
  readonly id: string;
  readonly steps: readonly IntellijStep[];
  readonly settings: readonly string[];
  readonly unsupported: readonly string[];
};

const testRoot = "plugins/markdown/test";
const sourceRoot = `${testRoot}/src/org/intellij/plugins/markdown`;

export const intellijTestFiles = [
  "editor/lists/ListItemTabHandlerAdditionalTest.kt",
  "editor/lists/MarkdownListBackspaceHandlerDelegatesTest.kt",
  "editor/lists/MarkdownListEnterHandlerDelegateTest.kt",
  "editor/lists/MarkdownListItemTabHandlerTest.kt",
  "editor/lists/MarkdownListItemUnindentHandlerTest.kt",
  "editor/lists/MarkdownListPreviousItemBasedNumberingEnterHandlerTest.kt",
  "editor/lists/MarkdownListShiftEnterHandlerTest.kt",
  "editor/lists/MarkdownTypedHandlerDelegateTest.kt",
  "enter/MarkdownEnterHandlerTest.java",
] as const;

const actions: Record<string, IntellijKey> = {
  "IdeActions.ACTION_EDITOR_ENTER": "enter",
  "IdeActions.ACTION_EDITOR_TAB": "tab",
  "IdeActions.ACTION_EDITOR_UNINDENT_SELECTION": "unindent",
  "IdeActions.ACTION_EDITOR_BACKSPACE": "backspace",
  EditorUnindentSelection: "unindent",
};

const token =
  /"""[\s\S]*?"""(?:\.trimIndent\(\))?|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const placeholder = /^§(\d+)§$/;

function trimIndent(text: string): string {
  const lines = text.split("\n");
  if (lines[0]?.trim() === "") lines.shift();
  if (lines.at(-1)?.trim() === "") lines.pop();
  const indents = lines
    .filter((line) => line.trim() !== "")
    .map((line) => line.length - line.trimStart().length);
  const indent = indents.length > 0 ? Math.min(...indents) : 0;
  return lines.map((line) => line.slice(indent)).join("\n");
}

const escapes: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b" };

function unescape(text: string): string {
  return text.replace(/\\(.)/g, (_, character: string) => escapes[character] ?? character);
}

function stringValue(literal: string): string {
  if (literal.startsWith('"""')) {
    const raw = literal.slice(3, literal.lastIndexOf('"""'));
    return literal.endsWith(".trimIndent()") ? trimIndent(raw) : raw;
  }
  return unescape(literal.slice(1, -1));
}

function blockEnd(source: string, open: number): number {
  let depth = 0;
  for (let index = open; index < source.length; index++) {
    if (source[index] === "{") depth++;
    if (source[index] === "}" && --depth === 0) return index;
  }
  throw new Error("unbalanced braces");
}

function splitArguments(text: string): string[] {
  return text
    .split(",")
    .map((argument) => argument.trim())
    .filter((argument) => argument !== "");
}

type Helper = { readonly parameters: readonly string[]; readonly body: string };
type Value = string | number;

type Source = {
  readonly className: string;
  readonly dataPath: string;
  readonly strings: readonly string[];
  readonly helpers: readonly Helper[];
};

type Run = {
  readonly source: Source;
  readonly testName: string;
  readonly steps: IntellijStep[];
  readonly settings: string[];
  readonly unsupported: string[];
};

const neutral = [
  /^withContext\(Dispatchers\.EDT\) \{$/,
  /^(try|finally) \{$/,
  /^CodeInsightTestFixture myFixture = codeInsightFixture\.get\(\)$/,
];
const configuration = /ettings|CodeStyle|enableFixedSublistIndent|indentOptions/;

function dataFile(run: Run, name: string): string {
  return readVendored("intellij-community", `${run.source.dataPath}/${name}`);
}

function interpret(run: Run, body: string, variables: Map<string, Value>) {
  const { source } = run;
  const blocks: Array<{ repeat: number; start: number }> = [];
  const text = (expression: string): string | undefined => {
    const trimmed = expression.trim();
    const concatenated = /^testName \+ (§\d+§)$/.exec(trimmed);
    if (concatenated) return run.testName + (text(concatenated[1] ?? "") ?? "");
    const index = placeholder.exec(trimmed)?.[1];
    if (index !== undefined)
      return (source.strings[Number(index)] ?? "").replaceAll("$testName", run.testName);
    const value = variables.get(trimmed);
    return typeof value === "string" ? value : undefined;
  };
  for (const rawLine of body.split("\n")) {
    const line = rawLine.trim().replace(/;$/, "");
    if (line === "") continue;
    const closes = line.startsWith("}");
    if (closes) {
      const block = blocks.pop();
      if (block && block.repeat > 1) {
        const repeated = run.steps.slice(block.start);
        for (let count = 1; count < block.repeat; count++) run.steps.push(...repeated);
      }
    }
    const statement = closes ? line.slice(1).trim() : line;
    if (statement === "") continue;
    if (statement.endsWith("{")) blocks.push({ repeat: 1, start: run.steps.length });
    const open = blocks.at(-1);
    let match: RegExpExecArray | null;
    if (neutral.some((pattern) => pattern.test(statement))) continue;
    if ((match = /^repeat\((\w+)\) \{$/.exec(statement)) && open) {
      const count = Number(variables.get(match[1] ?? "") ?? match[1]);
      open.repeat = count;
    } else if ((match = /^(?:val|var|String) (\w+) = (§\d+§)$/.exec(statement))) {
      variables.set(match[1] ?? "", text(match[2] ?? "") ?? "");
    } else if ((match = /^myFixture\.configureByText\(§\d+§, (.+)\)$/.exec(statement))) {
      const value = text(match[1] ?? "");
      if (value === undefined) run.unsupported.push(statement);
      else run.steps.push({ kind: "configure", text: value });
    } else if ((match = /^myFixture\.configureByFile\((.+)\)$/.exec(statement))) {
      run.steps.push({ kind: "configure", text: dataFile(run, text(match[1] ?? "") ?? "") });
    } else if ((match = /^myFixture\.checkResultByFile\((.+)\)$/.exec(statement))) {
      run.steps.push({ kind: "check", text: dataFile(run, text(match[1] ?? "") ?? "") });
    } else if ((match = /^myFixture\.checkResult\((.+)\)$/.exec(statement))) {
      const value = text(match[1] ?? "");
      if (value === undefined) run.unsupported.push(statement);
      else run.steps.push({ kind: "check", text: value });
    } else if ((match = /^myFixture\.executeAction\((.+)\)$/.exec(statement))) {
      const action = text(match[1] ?? "") ?? match[1] ?? "";
      const key = actions[action];
      if (key) run.steps.push({ kind: "key", key });
      else run.unsupported.push(`action ${action}`);
    } else if ((match = /^myFixture\.type(?:InEditor)?\((§\d+§)\)$/.exec(statement))) {
      const value = text(match[1] ?? "") ?? "";
      run.steps.push(
        value === "\n" ? { kind: "key", key: "enter" } : { kind: "type", text: value },
      );
    } else if (statement === "myFixture.backspace()") {
      run.steps.push({ kind: "key", key: "backspace" });
    } else if ((match = /^doTest\((.*)\)$/.exec(statement))) {
      call(run, splitArguments(match[1] ?? ""), text);
    } else if (configuration.test(statement)) {
      run.settings.push(statement);
    } else {
      run.unsupported.push(statement);
    }
  }
}

function call(run: Run, args: readonly string[], text: (expression: string) => string | undefined) {
  const numeric = args.every((argument) => /^\d+$/.test(argument));
  const helper = run.source.helpers.find(({ parameters }) =>
    numeric
      ? parameters.length <= 1 && !parameters.some((parameter) => parameter.includes("String"))
      : parameters.length === args.length && args.length > 0,
  );
  if (!helper) {
    run.unsupported.push(`doTest(${args.join(", ")})`);
    return;
  }
  const variables = new Map<string, Value>();
  helper.parameters.forEach((parameter, index) => {
    const [, name, , fallback] = /^(\w+): (\w+)(?: = (\d+))?$/.exec(parameter) ?? [];
    if (name === undefined) return;
    const argument = args[index];
    if (argument === undefined || /^\d+$/.test(argument))
      variables.set(name, Number(argument ?? fallback));
    else variables.set(name, text(argument) ?? "");
  });
  const repeats = variables.get("repeats");
  if (typeof repeats !== "number") return interpret(run, helper.body, variables);
  run.steps.push({ kind: "configure", text: dataFile(run, `${run.testName}.md`) });
  for (let index = 1; index <= repeats; index++) {
    const suffix = repeats === 1 ? "" : `-${index}`;
    run.steps.push(
      { kind: "key", key: "backspace" },
      { kind: "check", text: dataFile(run, `${run.testName}-after${suffix}.md`) },
    );
  }
}

function testNameOf(method: string): string {
  const name = method.replace(/^test/, "");
  return name.charAt(0).toLowerCase() + name.slice(1);
}

function parse(path: string): IntellijCase[] {
  const strings: string[] = [];
  const code = readVendored("intellij-community", path).replace(token, (literal) => {
    if (literal.startsWith("/")) return "";
    strings.push(literal.startsWith("'") ? unescape(literal.slice(1, -1)) : stringValue(literal));
    return `§${strings.length - 1}§`;
  });
  const className = /class (\w+)/.exec(code)?.[1];
  if (className === undefined) throw new Error(`${path} declares no class`);
  const dataPathLiteral = /@TestDataPath\(\$*(§\d+§)\)/.exec(code)?.[1] ?? "";
  const dataPath = (strings[Number(placeholder.exec(dataPathLiteral)?.[1])] ?? "").replace(
    /^.*\/community\//,
    "",
  );
  const helpers: Helper[] = [
    ...code.matchAll(/private (?:fun|void) doTest\(([^)]*)\)[^{\n]*\{/g),
  ].map((match) => {
    const open = match.index + match[0].length - 1;
    return {
      parameters: splitArguments(match[1] ?? ""),
      body: code.slice(open + 1, blockEnd(code, open)),
    };
  });
  const source: Source = { className, dataPath, strings, helpers };
  const tests = /@Test\s+(?:public )?(?:fun|void) (`[^`]+`|\w+)\(\)([^\n]*)/g;
  return [...code.matchAll(tests)].map((match) => {
    const method = (match[1] ?? "").replaceAll("`", "");
    const rest = match[2] ?? "";
    const expression = /=\s*(doTest\(.*\))\s*$/.exec(rest)?.[1];
    const open = match.index + match[0].lastIndexOf("{");
    const body = expression ?? code.slice(open + 1, blockEnd(code, open));
    const run: Run = {
      source,
      testName: testNameOf(method),
      steps: [],
      settings: [],
      unsupported: [],
    };
    interpret(run, body, new Map());
    if (run.steps.some((step) => step.kind !== "key" && step.text.includes("<selection>")))
      run.unsupported.push("selection");
    return {
      id: `${className}.${method}`,
      steps: run.steps,
      settings: run.settings,
      unsupported: run.unsupported,
    };
  });
}

export const intellijSources = intellijTestFiles.map((file) => `${sourceRoot}/${file}`);

export function intellijCases(): IntellijCase[] {
  return intellijSources.flatMap(parse);
}
