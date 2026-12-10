import type { EditorUiState, ListKey } from "../../markdown/src/index.ts";
import { createListEditingAt } from "./list-editing.ts";
import type { ListEditing } from "./list-editing.ts";
import type { EngineKey, Structure } from "./protocol.ts";
import { lineRangeEdit } from "./session.ts";
import type { Session } from "./session.ts";
import { byteToUtf16 } from "./text.ts";
import { createEditor } from "./vscode/engine.ts";
import type { ContentChange, Editor } from "./vscode/engine.ts";

type Ui = Partial<EditorUiState>;
type View = NonNullable<Structure["view"]>;
type LineEdit = NonNullable<Structure["edits"]>[number];
type Step = { undoStop: boolean; edits: ReturnType<typeof outerEdit>[] };

const listItemStart = /^\s*([-+*]|[0-9]+[.)]) +(\[[ x]\] +)?/;
const viewPrefix = /^[ \t>]*$/;

const structureKeys: Partial<Record<EngineKey, ListKey>> = {
  "<CR>": "enter",
  "<OpenBelow>": "enter",
  "<Tab>": "tab",
  "<S-Tab>": "shift+tab",
};

let views = 0;

function indentation(line: string): number | undefined {
  return line.trim() === "" ? undefined : line.length - line.trimStart().length;
}

function movedRigidly(before: readonly string[], after: readonly string[]): boolean {
  const shifts = before.flatMap((line, index) => {
    const from = indentation(line);
    const to = indentation(after[index] ?? "");
    return from === undefined || to === undefined ? [] : [to - from];
  });
  const blanksKept = before.every(
    (line, index) =>
      (indentation(line) === undefined) === (indentation(after[index] ?? "") === undefined),
  );
  const [shift] = shifts;
  return blanksKept && shift !== undefined && shift !== 0 && shifts.every((each) => each === shift);
}

async function moveItem(
  editor: Editor,
  listEditing: ListEditing,
  key: ListKey,
  ui: Ui,
  lastLine: number,
): Promise<boolean> {
  const cursor = editor.cursor();
  const line = editor.lineContent(cursor.lineNumber);
  const marker = listItemStart.exec(line);
  if (!marker || lastLine <= cursor.lineNumber || lastLine > editor.lineCount()) return false;
  if (key === "tab" && cursor.column - 1 > marker[0].length) return false;
  if (!listEditing.resolves(key, ui)) return false;
  const lineCount = editor.lineCount();
  const item = () => editor.linesContent().slice(cursor.lineNumber - 1, lastLine);
  const before = item();
  const fromEnd = line.length - (cursor.column - 1);
  editor.setSelection(
    { lineNumber: lastLine, column: editor.lineMaxColumn(lastLine) },
    { lineNumber: cursor.lineNumber, column: 1 },
  );
  if (!(await listEditing.dispatch(key, ui))) return false;
  if (editor.lineCount() !== lineCount || !movedRigidly(before, item())) return false;
  editor.setCursor(
    cursor.lineNumber,
    Math.max(1, editor.lineContent(cursor.lineNumber).length - fromEnd + 1),
  );
  return true;
}

function outerEdit(first: number, prefixes: readonly string[], { range, text }: ContentChange) {
  const prefix = (lineNumber: number) => prefixes[lineNumber - 1] ?? "";
  return {
    range: {
      startLineNumber: first + range.startLineNumber,
      startColumn: prefix(range.startLineNumber).length + range.startColumn,
      endLineNumber: first + range.endLineNumber,
      endColumn: prefix(range.endLineNumber).length + range.endColumn,
    },
    text: text.replaceAll("\n", `\n${prefix(range.startLineNumber)}`),
    forceMoveMarkers: false,
  };
}

function splicePrefixes(prefixes: string[], change: ContentChange) {
  const first = change.range.startLineNumber - 1;
  const removed = change.range.endLineNumber - change.range.startLineNumber;
  const added = change.text.split("\n").length - 1;
  prefixes.splice(first + 1, removed, ...Array<string>(added).fill(prefixes[first] ?? ""));
}

async function runInView(
  session: Session,
  key: ListKey,
  ui: Ui,
  view: View,
  itemLast: number | undefined,
): Promise<boolean> {
  const { editor } = session;
  const cursor = editor.cursor();
  const count = view.prefixes.length;
  const row = cursor.lineNumber - 1 - view.first;
  const outer = session.lines.slice(view.first, view.first + count);
  if (outer.length !== count || row < 0 || row >= count) return false;
  const prefixes = outer.map((line, index) => line.slice(0, view.prefixes[index]));
  if (!prefixes.every((prefix) => viewPrefix.test(prefix))) return false;
  const column = cursor.column - (prefixes[row] ?? "").length;
  const innerLines = outer.map((line, index) => line.slice((prefixes[index] ?? "").length));
  if (column < 1 || !listItemStart.test(innerLines[row] ?? "")) return false;
  const inner = createEditor({
    languageId: session.languageId,
    text: innerLines.join("\n"),
    modelOptions: session.modelOptions,
    editorOptions: session.editorOptions,
  });
  const listEditing = createListEditingAt(
    inner,
    `file:///nvim-buffer/${session.buf}/view/${++views}`,
    session.languageId,
  );
  try {
    const steps: Step[] = [];
    let pushes = inner.undoElementPushes();
    inner.onDidChangeContent((changes) => {
      const pushed = inner.undoElementPushes();
      steps.push({
        undoStop: pushed !== pushes,
        edits: changes.map((change) => outerEdit(view.first, prefixes, change)),
      });
      pushes = pushed;
      for (const change of changes) splicePrefixes(prefixes, change);
    });
    inner.setCursor(row + 1, column);
    const handled =
      itemLast === undefined
        ? await listEditing.dispatch(key, ui)
        : await moveItem(inner, listEditing, key, ui, itemLast - view.first + 1);
    if (!handled) return false;
    const innerCursor = inner.cursor();
    editor.pushUndoStop();
    for (const step of steps) {
      if (step.undoStop) editor.pushUndoStop();
      editor.executeEdits(step.edits);
    }
    editor.setCursor(
      view.first + innerCursor.lineNumber,
      (prefixes[innerCursor.lineNumber - 1] ?? "").length + innerCursor.column,
    );
    if (!inner.isUndoElementOpen()) editor.pushUndoStop();
    return true;
  } finally {
    listEditing.dispose();
    inner.dispose();
  }
}

function applyEdits(session: Session, edits: readonly LineEdit[], cursor: [number, number]) {
  const { editor } = session;
  const textEdits = edits.flatMap(({ first, last, lines }) => {
    const edit = lineRangeEdit(session.lines, first, last, lines);
    return edit ? [{ ...edit, forceMoveMarkers: false }] : [];
  });
  if (textEdits.length === 0) return false;
  editor.pushUndoStop();
  editor.executeEdits(textEdits);
  const [row, byteCol] = cursor;
  editor.setCursor(row + 1, byteToUtf16(session.lines[row] ?? "", byteCol) + 1);
  editor.markTyping();
  return true;
}

export async function runStructure(
  session: Session,
  key: EngineKey,
  ui: Ui,
  structure: Structure,
): Promise<boolean> {
  if (!session.listEditing || !session.editor.cursor().empty) return false;
  if (key === "<OpenAbove>") {
    return structure.edits !== undefined && structure.cursor !== undefined
      ? applyEdits(session, structure.edits, structure.cursor)
      : false;
  }
  const listKey = structureKeys[key];
  if (!listKey || !structure.view) return false;
  if (listKey === "enter") return runInView(session, listKey, ui, structure.view, undefined);
  return structure.itemLast === undefined
    ? false
    : runInView(session, listKey, ui, structure.view, structure.itemLast);
}
