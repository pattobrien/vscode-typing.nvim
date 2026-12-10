import { z } from "zod";
import { luaJson } from "./nvim.ts";
import type { Nvim } from "./nvim.ts";
import type { MirrorState } from "./nvim.ts";
import { InsertionTokenQuery, LineTokensQuery } from "./transcripts.ts";
import type {
  Edit,
  EditorState,
  LineTokens,
  Operation,
  Position,
  RecordedTest,
  Step,
  Transcript,
  TypingOptions,
} from "./transcripts.ts";

export class Unreplayable extends Error {}

type Namespace = (languageId: string) => string;
type Spans = LineTokens["spans"];

const cursorCommand = /^(_moveTo|_moveToSelect|cursorMove|cursor[A-Z]\w*)$/;

const SelectionAnchor = z.tuple([z.number(), z.number()]).nullable();

type Selection = { anchor: Position; active: Position };

function isEmpty(selection: Selection) {
  return (
    selection.anchor.line === selection.active.line &&
    selection.anchor.column === selection.active.column
  );
}

function singleSelection(state: EditorState, label: string): Selection {
  const [selection, ...rest] = state.selections ?? [];
  if (!selection || rest.length > 0) throw new Unreplayable(`${label}: not a single cursor`);
  return selection;
}

function singleCursor(state: EditorState, label: string): Position {
  const selection = singleSelection(state, label);
  if (!isEmpty(selection)) throw new Unreplayable(`needs-selection: ${label} has a selection`);
  return selection.active;
}

function modelSegments(steps: readonly Step[]) {
  const segments: Step[][] = [];
  for (const step of steps) {
    const current = segments.at(-1);
    if (current && current[0]?.model === step.model) current.push(step);
    else segments.push([step]);
  }
  return segments;
}

function recordedTokens(steps: readonly Step[], languageId: string, namespace: Namespace) {
  const byText = new Map<string, { key: string; spans: Spans }>();
  const linesAt = new Map<number, readonly string[]>();
  const add = (text: string | undefined, tokens: LineTokens) => {
    if (text === undefined || !tokens.accurate) return;
    const key = JSON.stringify(tokens.spans);
    const known = byText.get(text);
    if (known && known.key !== key)
      throw new Error(`recorded tokens for ${JSON.stringify(text)} disagree`);
    byText.set(text, { key, spans: tokens.spans });
  };
  for (const step of steps) {
    for (const state of [step.before, step.after]) {
      linesAt.set(state.versionId, state.lines);
      state.tokens?.forEach((tokens, line) => add(state.lines[line], tokens));
    }
  }
  for (const step of steps) {
    for (const query of step.tokenQueries) {
      if (query.kind !== "lineTokens") continue;
      const { versionId, line, tokens } = LineTokensQuery.parse(query);
      add(linesAt.get(versionId)?.[line], tokens);
    }
  }
  for (const step of steps) {
    for (const query of step.tokenQueries) {
      if (query.kind !== "tokenTypeIfInsertingCharacter") continue;
      const { versionId, position, character, type } = InsertionTokenQuery.parse(query);
      const line = linesAt.get(versionId)?.[position.line];
      if (line === undefined) continue;
      const text = line.slice(0, position.column) + character + line.slice(position.column);
      if (byText.has(text)) continue;
      const end = position.column + character.length;
      const span = (start: number, spanType: Spans[number][1]): Spans[number] => [
        start,
        spanType,
        languageId,
      ];
      const spans: Spans = [
        ...(position.column > 0 ? [span(0, "other")] : []),
        span(position.column, type),
        ...(end < text.length ? [span(end, "other")] : []),
      ];
      add(text, { accurate: true, spans });
    }
  }
  const lines = [...byText].map(([text, { spans }]) => ({ text, spans }));
  const plain = lines.every(({ spans }) =>
    spans.every(([, type, id]) => type === "other" && id === languageId),
  );
  if (plain) return undefined;
  return lines.map(({ text, spans }) => ({
    text,
    spans: spans.map(([start, type, id]) => [start, type, namespace(id)] as const),
  }));
}

function editorOptions(options: TypingOptions, trimAutoWhitespace: boolean) {
  return {
    autoClosingBrackets: options.autoClosingBrackets,
    autoClosingQuotes: options.autoClosingQuotes,
    autoClosingComments: options.autoClosingComments,
    autoClosingDelete: options.autoClosingDelete,
    autoClosingOvertype: options.autoClosingOvertype,
    autoSurround: options.autoSurround,
    autoIndent: options.autoIndent,
    useTabStops: options.useTabStops,
    stickyTabStops: options.stickyTabStops,
    trimWhitespaceOnDelete: options.trimWhitespaceOnDelete,
    trimAutoWhitespace,
    wordSeparators: options.wordSeparators,
  };
}

function typedKeys(text: string) {
  let keys = "";
  for (const character of text) {
    if (character === "\n") keys += "<CR>";
    else if (character === "\t") keys += "<C-V><Tab>";
    else if (character === "<") keys += "<LT>";
    else keys += character;
  }
  return keys;
}

async function motion(nvim: Nvim, position: Position, shifted: boolean) {
  const keys = await nvim.lua(
    `return T.motion_keys(${position.line}, ${position.column}, ${shifted})`,
  );
  if (typeof keys !== "string") throw new Error("motion_keys did not return keys");
  if (keys !== "") await nvim.input(keys);
}

async function leaveSelectMode(nvim: Nvim) {
  if ((await nvim.state()).mode === "s") await nvim.input("<Esc>");
}

async function select(nvim: Nvim, selection: Selection) {
  await leaveSelectMode(nvim);
  await motion(nvim, selection.anchor, false);
  if (!isEmpty(selection)) await motion(nvim, selection.active, true);
}

async function setText(nvim: Nvim, edits: readonly Edit[]) {
  const ordered = [...edits].sort(
    (a, b) =>
      b.range.start.line - a.range.start.line || b.range.start.column - a.range.start.column,
  );
  const lua = ordered.map((edit) => ({
    start_row: edit.range.start.line,
    start_col: edit.range.start.column,
    end_row: edit.range.end.line,
    end_col: edit.range.end.column,
    text: edit.text ?? "",
  }));
  await nvim.lua(`T.set_text(${luaJson(lua)})`);
}

async function updateModelOptions(nvim: Nvim, options: Record<string, unknown>) {
  const assignments: string[] = [];
  if (typeof options["tabSize"] === "number")
    assignments.push(`vim.bo.tabstop = ${options["tabSize"]}`);
  if (typeof options["indentSize"] === "number")
    assignments.push(`vim.bo.shiftwidth = ${options["indentSize"]}`);
  if (typeof options["insertSpaces"] === "boolean")
    assignments.push(`vim.bo.expandtab = ${options["insertSpaces"]}`);
  if (assignments.length !== Object.keys(options).length)
    throw new Unreplayable(`model option change ${JSON.stringify(options)}`);
  await nvim.input(`<Cmd>lua ${assignments.join("; ")}<CR>`);
}

async function runCommand(nvim: Nvim, id: string, after: EditorState) {
  const keys: Record<string, string> = {
    deleteLeft: "<BS>",
    deleteRight: "<Del>",
    tab: "<Tab>",
    outdent: "<S-Tab>",
    undo: "<C-O>u",
    redo: "<C-O><C-R>",
  };
  const key = keys[id];
  if (id === "undo" || id === "redo") await leaveSelectMode(nvim);
  if (key) return nvim.input(key);
  if (cursorCommand.test(id)) return select(nvim, singleSelection(after, "cursor move"));
  throw new Unreplayable(`command ${id}`);
}

async function runOperation(nvim: Nvim, op: Operation, step: Step) {
  switch (op.kind) {
    case "type":
      if (op.source === "keyboard") return nvim.input(typedKeys(op.text));
      return nvim.lua(`T.paste(${luaJson(op.text)})`);
    case "paste":
      if (op.multicursorText !== null || op.isBlock) throw new Unreplayable("multi-cursor paste");
      const overSelection = !isEmpty(singleSelection(step.before, "paste"));
      if (!overSelection && op.pasteOnNewLine && op.text.indexOf("\n") === op.text.length - 1) {
        await nvim.lua(`vim.fn.setreg('"', ${luaJson(op.text.slice(0, -1))}, "l")`);
        return nvim.input("<C-O>P");
      }
      return nvim.lua(`T.paste(${luaJson(op.text)})`);
    case "cut":
      singleCursor(step.before, "cut");
      return nvim.input("<C-O>dd");
    case "command":
      return runCommand(nvim, op.id, step.after);
    case "setSelections":
      return select(nvim, singleSelection(step.after, "setSelections"));
    case "pushUndoStop":
    case "model.pushStackElement":
      return nvim.input("<C-G>u");
    case "model.undo":
      return runCommand(nvim, "undo", step.after);
    case "model.redo":
      return runCommand(nvim, "redo", step.after);
    case "model.setValue":
      return nvim.lua(
        `vim.api.nvim_buf_set_lines(0, 0, -1, true, ${luaJson(op.value.split(/\r\n|\n/))})`,
      );
    case "model.applyEdits":
      return setText(nvim, op.edits);
    case "model.pushEditOperations":
      if (op.cursorStateComputer !== null) throw new Unreplayable("cursor state computer");
      return setText(nvim, op.edits);
    case "model.setEOL":
    case "model.pushEOL":
      return nvim.lua(`vim.bo.fileformat = ${luaJson(op.eol === "\r\n" ? "dos" : "unix")}`);
    case "model.updateOptions":
      return updateModelOptions(nvim, op.options);
    default:
      throw new Unreplayable(`operation ${op.kind}`);
  }
}

async function openSegment(nvim: Nvim, transcript: Transcript, steps: Step[]) {
  const first = steps[0];
  if (!first) throw new Error("empty model segment");
  const state = first.before;
  const namespace: Namespace = (languageId) => `conformance-${languageId}`;
  for (const step of steps) {
    if (
      JSON.stringify(step.before.languageConfigurations) !==
      JSON.stringify(state.languageConfigurations)
    )
      throw new Unreplayable("language configuration changes within a model");
    if (step.before.options !== state.options)
      throw new Unreplayable("editor options change within a model");
  }
  for (const [languageId, key] of Object.entries(state.languageConfigurations)) {
    await nvim.registerTestLanguage({
      languageId: namespace(languageId),
      configuration: transcript.languageConfigurations[key],
      tokens:
        languageId === state.languageId ? recordedTokens(steps, languageId, namespace) : undefined,
    });
  }
  const options = state.options === null ? undefined : transcript.options[state.options];
  if (!options) throw new Unreplayable("no editor options");
  await nvim.input("<C-\\><C-N>");
  await nvim.open({
    filetype: "conformance",
    language: namespace(state.languageId),
    lines: state.lines,
    tabSize: state.modelOptions.tabSize,
    indentSize: state.modelOptions.indentSize,
    insertSpaces: state.modelOptions.insertSpaces,
    editor: editorOptions(options, state.modelOptions.trimAutoWhitespace),
  });
  if (state.inputMode === "overtype") throw new Unreplayable("overtype input mode");
  await nvim.insertMode();
  const selection = singleSelection(state, "first state");
  await nvim.place(selection.anchor.line, selection.anchor.column);
  await select(nvim, selection);
}

async function differences(nvim: Nvim, expected: EditorState, label: string) {
  const actual = await nvim.state();
  const problems: string[] = [];
  if (JSON.stringify(actual.lines) !== JSON.stringify(expected.lines))
    problems.push(
      `${label}: lines ${JSON.stringify(actual.lines)}, expected ${JSON.stringify(expected.lines)}`,
    );
  const { anchor, active } = singleSelection(expected, label);
  if (actual.cursor[0] !== active.line || actual.cursor[1] !== active.column)
    problems.push(
      `${label}: cursor ${JSON.stringify(actual.cursor)}, expected ${JSON.stringify([active.line, active.column])}`,
    );
  const selected = !isEmpty({ anchor, active });
  if (selected ? actual.mode !== "s" : !actual.mode.startsWith("i"))
    problems.push(`${label}: mode ${actual.mode}, expected ${selected ? "s" : "i"}`);
  const actualAnchor = SelectionAnchor.parse(await nvim.lua("return T.selection_anchor()"));
  const expectedAnchor = selected ? [anchor.line, anchor.column] : null;
  if (JSON.stringify(actualAnchor) !== JSON.stringify(expectedAnchor))
    problems.push(
      `${label}: selection anchor ${JSON.stringify(actualAnchor)}, expected ${JSON.stringify(expectedAnchor)}`,
    );
  return problems;
}

function sameState(a: EditorState, b: EditorState) {
  return (
    JSON.stringify(a.lines) === JSON.stringify(b.lines) &&
    JSON.stringify(a.selections) === JSON.stringify(b.selections)
  );
}

async function resync(nvim: Nvim, state: EditorState) {
  const actual = await nvim.state();
  if (JSON.stringify(actual.lines) !== JSON.stringify(state.lines))
    await nvim.lua(`vim.api.nvim_buf_set_lines(0, 0, -1, true, ${luaJson(state.lines)})`);
  await select(nvim, singleSelection(state, "step start"));
}

function mirrorProblems(mirror: MirrorState, baseline: MirrorState["stats"], label: string) {
  const problems: string[] = [];
  if (!mirror.mirror) return [`${label}: no mirror`];
  if (mirror.mirror.stale) problems.push(`${label}: mirror stale`);
  if (mirror.stats.mismatches > baseline.mismatches) problems.push(`${label}: commit mismatch`);
  if (mirror.stats.errors > baseline.errors) problems.push(`${label}: engine error`);
  if (JSON.stringify(mirror.mirror.lines) !== JSON.stringify(mirror.buffer))
    problems.push(`${label}: model differs from buffer`);
  if (JSON.stringify(mirror.mirror.mirror) !== JSON.stringify(mirror.buffer))
    problems.push(`${label}: mirror differs from buffer`);
  return problems;
}

export async function replayTest(
  nvim: Nvim,
  transcript: Transcript,
  test: RecordedTest,
): Promise<string[]> {
  const problems: string[] = [];
  const baseline = (await nvim.mirror()).stats;
  await nvim.lua("vim.o.showmode = false; T.use_select_mode()");
  let index = 0;
  for (const steps of modelSegments(test.steps)) {
    await openSegment(nvim, transcript, steps);
    let expected = steps[0]?.before;
    let inSync = true;
    for (const step of steps) {
      const label = `step ${index++} ${step.op.kind === "command" ? step.op.id : step.op.kind}`;
      if (!inSync || !expected || !sameState(expected, step.before))
        await resync(nvim, step.before);
      await runOperation(nvim, step.op, step);
      const stepProblems = [
        ...(await differences(nvim, step.after, label)),
        ...mirrorProblems(await nvim.mirror(), baseline, label),
      ];
      problems.push(...stepProblems);
      inSync = stepProblems.length === 0;
      expected = step.after;
    }
  }
  return problems;
}
