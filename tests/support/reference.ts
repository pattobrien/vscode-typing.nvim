import type { CodeMirrorCase } from "../../reference/src/codemirror.ts";
import type { IntellijCase, IntellijKey } from "../../reference/src/intellij.ts";
import type { Nvim } from "./nvim.ts";
import type { OutcomeOf } from "./outcomes.ts";
import { mirrorFailures } from "./scenarios.ts";

export type ReferenceCategory =
  | "empty-item-policy"
  | "loose-list-policy"
  | "backspace-policy"
  | "blockquote-policy"
  | "renumber-policy"
  | "enter-at-text-start"
  | "marker-spacing-policy"
  | "hard-break-policy"
  | "tab-caret-policy"
  | "indent-size-policy"
  | "caret-placement"
  | "code-fence-policy";

export type ReferenceSkip =
  | "multi-cursor"
  | "command-declined"
  | "selection"
  | "unmapped-action"
  | "editor-api";

export type ReferenceOutcome = OutcomeOf<ReferenceCategory, ReferenceSkip>;

type Marked = { lines: string[]; cursors: Array<[number, number]> };

function marked(text: string, marker: string): Marked {
  const cursors: Array<[number, number]> = [];
  let rest = text;
  for (let at = rest.indexOf(marker); at >= 0; at = rest.indexOf(marker)) {
    const before = rest.slice(0, at);
    cursors.push([before.split("\n").length - 1, at - before.lastIndexOf("\n") - 1]);
    rest = before + rest.slice(at + marker.length);
  }
  return { lines: rest.split("\n"), cursors };
}

async function open(nvim: Nvim, text: Marked, indentSize: number, insertSpaces: boolean) {
  await nvim.open({
    filetype: "markdown",
    language: "markdown",
    lines: text.lines,
    tabSize: 4,
    indentSize,
    insertSpaces,
  });
  await nvim.insertMode();
  const [row, column] = text.cursors[0] ?? [0, 0];
  await nvim.place(row, column);
}

async function differences(nvim: Nvim, expected: Marked, label: string): Promise<string[]> {
  const state = await nvim.state();
  const problems = mirrorFailures(await nvim.mirror(), label);
  if (JSON.stringify(state.lines) !== JSON.stringify(expected.lines))
    problems.push(
      `${label}: lines ${JSON.stringify(state.lines)}, expected ${JSON.stringify(expected.lines)}`,
    );
  const [cursor] = expected.cursors;
  if (cursor && JSON.stringify(state.cursor) !== JSON.stringify(cursor))
    problems.push(
      `${label}: cursor ${JSON.stringify(state.cursor)}, expected ${JSON.stringify(cursor)}`,
    );
  return problems;
}

const codeMirrorKeys: Record<string, string> = {
  insertNewlineContinueMarkup: "<CR>",
  deleteMarkupBackward: "<BS>",
};

export function codeMirrorSkips(testCase: CodeMirrorCase): ReferenceSkip[] {
  if (marked(testCase.from, "|").cursors.length !== 1) return ["multi-cursor"];
  return testCase.from === testCase.to ? ["command-declined"] : [];
}

export async function replayCodeMirror(nvim: Nvim, testCase: CodeMirrorCase): Promise<string[]> {
  const key = codeMirrorKeys[testCase.command];
  if (key === undefined) throw new Error(`no key for ${testCase.command}`);
  await open(nvim, marked(testCase.from, "|"), testCase.tabs ? 4 : 2, !testCase.tabs);
  await nvim.input(key);
  return differences(nvim, marked(testCase.to, "|"), testCase.command);
}

const intellijKeys: Record<IntellijKey, string> = {
  enter: "<CR>",
  tab: "<Tab>",
  unindent: "<S-Tab>",
  backspace: "<BS>",
};

export function intellijSkips(testCase: IntellijCase): ReferenceSkip[] {
  const reasons = testCase.unsupported.map((statement): ReferenceSkip => {
    if (statement === "selection" || statement === "indentSelection()") return "selection";
    return statement.startsWith("action ") ? "unmapped-action" : "editor-api";
  });
  return [...new Set(reasons)].toSorted();
}

function typed(text: string): string {
  return [...text].map((character) => (character === "<" ? "<LT>" : character)).join("");
}

export async function replayIntellij(nvim: Nvim, testCase: IntellijCase): Promise<string[]> {
  const problems: string[] = [];
  for (const [index, step] of testCase.steps.entries()) {
    if (step.kind === "configure") await open(nvim, marked(step.text, "<caret>"), 4, true);
    else if (step.kind === "key") await nvim.input(intellijKeys[step.key]);
    else if (step.kind === "type") await nvim.input(typed(step.text));
    else problems.push(...(await differences(nvim, marked(step.text, "<caret>"), `step ${index}`)));
  }
  return problems;
}
