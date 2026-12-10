import type { EditorUiState, ListKey } from "../../markdown/src/index.ts";
import { translate } from "./keys.ts";
import type { Cursor, RemoteEdit, Segment } from "./keys.ts";
import { createListEditing, hasListEditing } from "./list-editing.ts";
import type { ListEditing } from "./list-editing.ts";
import type { EngineKey, Structure } from "./protocol.ts";
import { runStructure } from "./structure.ts";
import { byteToUtf16, minimalReplacement, utf16ToByte } from "./text.ts";
import { createEditor } from "./vscode/engine.ts";
import type {
  ContentChange,
  ContentRange,
  Editor,
  EditorOptions,
  ModelOptions,
} from "./vscode/engine.ts";

type Recording = {
  pushes: number;
  segments: Array<{ before: string[]; undoStopBefore: boolean }>;
};

export type Session = {
  readonly buf: number;
  readonly languageId: string;
  readonly editor: Editor;
  readonly trimAutoWhitespace: boolean;
  readonly editorOptions: EditorOptions;
  modelOptions: ModelOptions;
  lines: string[];
  tick: number;
  stale: boolean;
  editedSinceCursorSync: boolean;
  recording: Recording | undefined;
  readonly listEditing: ListEditing | undefined;
};

export type KeyReply =
  | {
      keys: string;
      remote: RemoteEdit[];
      tracking: boolean;
      editType: number;
      anchor?: [number, number];
    }
  | { resync: true };

function applyChange(lines: string[], change: ContentChange) {
  const { range, text } = change;
  const startLine = range.startLineNumber - 1;
  const endLine = range.endLineNumber - 1;
  const head = (lines[startLine] ?? "").slice(0, range.startColumn - 1);
  const tail = (lines[endLine] ?? "").slice(range.endColumn - 1);
  const inserted = text.split(/\r\n|\r|\n/);
  inserted[0] = head + (inserted[0] ?? "");
  inserted[inserted.length - 1] = (inserted.at(-1) ?? "") + tail;
  lines.splice(startLine, endLine - startLine + 1, ...inserted);
}

export function createSession(init: {
  buf: number;
  languageId: string;
  tick: number;
  lines: string[];
  modelOptions: ModelOptions;
  editorOptions: EditorOptions;
}): Session {
  const editor = createEditor({
    languageId: init.languageId,
    text: init.lines.join("\n"),
    modelOptions: init.modelOptions,
    editorOptions: init.editorOptions,
  });
  const session: Session = {
    buf: init.buf,
    languageId: init.languageId,
    editor,
    trimAutoWhitespace: init.modelOptions.trimAutoWhitespace,
    editorOptions: init.editorOptions,
    modelOptions: init.modelOptions,
    lines: editor.linesContent(),
    tick: init.tick,
    stale: false,
    editedSinceCursorSync: false,
    recording: undefined,
    listEditing: hasListEditing(init.languageId)
      ? createListEditing(editor, init.buf, init.languageId)
      : undefined,
  };
  editor.onDidChangeContent((changes) => {
    const recording = session.recording;
    if (recording) {
      const pushes = editor.undoElementPushes();
      recording.segments.push({
        before: session.lines.slice(),
        undoStopBefore: pushes !== recording.pushes,
      });
      recording.pushes = pushes;
    }
    for (const change of changes) applyChange(session.lines, change);
  });
  editor.setCursor(1, 1);
  return session;
}

function blockText(lines: readonly string[]) {
  return lines.join("\n");
}

function positionAfter(
  start: { lineNumber: number; column: number },
  text: string,
  offset: number,
) {
  let { lineNumber, column } = start;
  for (let index = 0; index < offset; index++) {
    if (text.charCodeAt(index) === 10) {
      lineNumber++;
      column = 1;
    } else {
      column++;
    }
  }
  return { lineNumber, column };
}

export function lineRangeEdit(
  lines: readonly string[],
  first: number,
  last: number,
  newLines: readonly string[],
): { range: ContentRange; text: string } | undefined {
  const lineCount = lines.length;
  const oldLines = lines.slice(first, last);
  let start: { lineNumber: number; column: number };
  let oldText: string;
  let newText: string;
  if (last < lineCount) {
    start = { lineNumber: first + 1, column: 1 };
    oldText = oldLines.map((line) => `${line}\n`).join("");
    newText = newLines.map((line) => `${line}\n`).join("");
  } else if (first > 0) {
    start = { lineNumber: first, column: (lines[first - 1] ?? "").length + 1 };
    oldText = oldLines.length > 0 ? `\n${blockText(oldLines)}` : "";
    newText = newLines.length > 0 ? `\n${blockText(newLines)}` : "";
  } else {
    start = { lineNumber: 1, column: 1 };
    oldText = blockText(oldLines);
    newText = blockText(newLines);
  }
  const replacement = minimalReplacement(oldText, newText);
  if (replacement.start === replacement.deleteEnd && replacement.start === replacement.insertEnd)
    return undefined;
  const from = positionAfter(start, oldText, replacement.start);
  const to = positionAfter(
    from,
    oldText.slice(replacement.start),
    replacement.deleteEnd - replacement.start,
  );
  return {
    range: {
      startLineNumber: from.lineNumber,
      startColumn: from.column,
      endLineNumber: to.lineNumber,
      endColumn: to.column,
    },
    text: newText.slice(replacement.start, replacement.insertEnd),
  };
}

export function replaceLines(
  session: Session,
  first: number,
  last: number,
  newLines: readonly string[],
) {
  const edit = lineRangeEdit(session.lines, first, last, newLines);
  if (!edit) return;
  session.editor.applyEdit(edit.range, edit.text);
  session.editedSinceCursorSync = true;
}

export function replaceAll(session: Session, lines: readonly string[]) {
  replaceLines(session, 0, session.lines.length, lines.length > 0 ? lines : [""]);
}

export function linesMatch(
  session: Session,
  first: number,
  lines: readonly string[],
  lineCount: number,
) {
  if (session.lines.length !== lineCount) return false;
  return lines.every((line, index) => session.lines[first + index] === line);
}

export function syncCursor(session: Session, active: Cursor, anchor: Cursor = active) {
  const selection = session.editor.selection();
  const matches = (position: { lineNumber: number; column: number }, cursor: Cursor) =>
    position.lineNumber === cursor.line + 1 && position.column === cursor.character + 1;
  if (matches(selection.active, active) && matches(selection.anchor, anchor)) {
    session.editedSinceCursorSync = false;
    return;
  }
  if (!session.editedSinceCursorSync) session.editor.pushUndoStop();
  session.editor.setSelection(
    { lineNumber: anchor.line + 1, column: anchor.character + 1 },
    { lineNumber: active.line + 1, column: active.character + 1 },
  );
  session.editedSinceCursorSync = false;
}

const listKeys: Partial<Record<EngineKey, ListKey>> = {
  "<CR>": "enter",
  "<OpenBelow>": "enter",
  "<Tab>": "tab",
  "<S-Tab>": "shift+tab",
  "<BS>": "backspace",
};

function runCoreKey(editor: Editor, key: EngineKey) {
  switch (key) {
    case "<CR>":
      return editor.type("\n");
    case "<BS>":
      return editor.deleteLeft();
    case "<Del>":
      return editor.deleteRight();
    case "<Tab>":
      return editor.tab();
    case "<S-Tab>":
      return editor.outdent();
    case "<OpenBelow>":
      editor.insertLineAfter();
      return editor.markTyping();
    case "<OpenAbove>":
      editor.insertLineBefore();
      return editor.markTyping();
    default:
      return editor.type(key);
  }
}

async function runKey(
  session: Session,
  key: EngineKey,
  ui: Partial<EditorUiState>,
  structure: Structure | undefined,
) {
  if (structure && (await runStructure(session, key, ui, structure))) return;
  const listKey = listKeys[key];
  if (session.listEditing && listKey && (await session.listEditing.dispatch(listKey, ui))) return;
  runCoreKey(session.editor, key);
}

export type BytePosition = { row: number; byteCol: number };

export type KeyRequest = {
  tick: number;
  cursor: BytePosition;
  anchor?: BytePosition | undefined;
  key: EngineKey;
  ui?: Partial<EditorUiState> | undefined;
  structure?: Structure | undefined;
};

export function toCursor(session: Session, position: BytePosition): Cursor | undefined {
  const line = session.lines[position.row];
  if (line === undefined) return undefined;
  return { line: position.row, character: byteToUtf16(line, position.byteCol) };
}

function openedAbove(segments: readonly Segment[], start: Cursor) {
  const [first, ...rest] = segments;
  if (!first) return undefined;
  const before = first.before.toSpliced(start.line, 0, "");
  return {
    segments: [{ ...first, before, undoStopBefore: false }, ...rest],
    start: { line: start.line, character: 0 },
  };
}

export async function handleKey(session: Session, request: KeyRequest): Promise<KeyReply> {
  const start = toCursor(session, request.cursor);
  const anchor = request.anchor ? toCursor(session, request.anchor) : start;
  if (session.stale || request.tick !== session.tick || !start || !anchor) return { resync: true };
  syncCursor(session, start, anchor);
  session.editor.tokenize(Math.max(start.line, anchor.line) + 2);
  const recording: Recording = { pushes: session.editor.undoElementPushes(), segments: [] };
  session.recording = recording;
  try {
    await runKey(session, request.key, request.ui ?? {}, request.structure);
  } finally {
    session.recording = undefined;
  }
  const segments: Segment[] = recording.segments.map((segment, index) => ({
    before: segment.before,
    after: recording.segments[index + 1]?.before ?? session.lines,
    undoStopBefore: segment.undoStopBefore,
  }));
  const opened = request.key === "<OpenAbove>" ? openedAbove(segments, start) : undefined;
  const cursor = session.editor.cursor();
  const translation = translate(
    opened?.segments ?? segments,
    session.lines,
    opened?.start ?? start,
    { line: cursor.lineNumber - 1, character: cursor.column - 1 },
    !session.editor.isUndoElementOpen(),
  );
  session.editedSinceCursorSync = false;
  const { anchor: selectionAnchor, active } = session.editor.selection();
  const selected =
    selectionAnchor.lineNumber !== active.lineNumber || selectionAnchor.column !== active.column;
  const anchorRow = selectionAnchor.lineNumber - 1;
  return {
    keys: translation.keys,
    remote: translation.remoteEdits,
    tracking: session.editor.hasAutoClosedCharacters(),
    editType: session.editor.editType(),
    ...(selected && {
      anchor: [anchorRow, utf16ToByte(session.lines[anchorRow] ?? "", selectionAnchor.column - 1)],
    }),
  };
}

export function disposeSession(session: Session) {
  session.listEditing?.dispose();
  session.editor.dispose();
}

export function utf16Column(session: Session, row: number, byteCol: number) {
  return byteToUtf16(session.lines[row] ?? "", byteCol);
}
