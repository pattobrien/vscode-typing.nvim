import {
  activationLanguages,
  detachHost,
  handleKey,
  idleUiState,
  prepareHost,
  resolveKey,
} from "../../markdown/src/index.ts";
import type {
  CoreCommand,
  EditorUiState,
  Host,
  HostEdit,
  HostSelection,
  ListKey,
  Platform,
} from "../../markdown/src/index.ts";
import type { Editor } from "./vscode/engine.ts";

export type ListEditing = {
  readonly host: Host;
  dispatch(key: ListKey, ui: Partial<EditorUiState>): Promise<boolean>;
  resolves(key: ListKey, ui: Partial<EditorUiState>): boolean;
  prepare(): void;
  dispose(): void;
};

const platforms: Partial<Record<NodeJS.Platform, Platform>> = {
  darwin: "mac",
  linux: "linux",
  win32: "win",
};
const platform = platforms[process.platform];

export function hasListEditing(languageId: string): boolean {
  return activationLanguages.has(languageId);
}

function toHostSelection(selection: ReturnType<Editor["selection"]>): HostSelection {
  return {
    anchor: { line: selection.anchor.lineNumber - 1, character: selection.anchor.column - 1 },
    active: { line: selection.active.lineNumber - 1, character: selection.active.column - 1 },
  };
}

function toTextEdit({ range, text, forceMoveMarkers }: HostEdit) {
  return {
    range: {
      startLineNumber: range.start.line + 1,
      startColumn: range.start.character + 1,
      endLineNumber: range.end.line + 1,
      endColumn: range.end.character + 1,
    },
    text,
    forceMoveMarkers,
  };
}

function runCoreCommand(editor: Editor, command: CoreCommand) {
  editor.tokenize(editor.cursor().lineNumber + 1);
  switch (command.id) {
    case "type":
      return editor.type(command.text);
    case "tab":
      return editor.tab();
    case "outdent":
    case "editor.action.outdentLines":
      return editor.outdent();
    case "deleteLeft":
      return editor.deleteLeft();
    case "editor.action.indentLines":
      return editor.indentLines();
    case "editor.action.insertLineAfter":
      return editor.insertLineAfter();
    case "editor.action.moveLinesUpAction":
      return editor.moveLines(false);
    case "editor.action.moveLinesDownAction":
      return editor.moveLines(true);
    case "editor.action.copyLinesUpAction":
      return editor.copyLines(false);
    case "editor.action.copyLinesDownAction":
      return editor.copyLines(true);
  }
}

export function createEditorHost(
  editor: Editor,
  uri: string,
  languageId: string,
  uiState: () => EditorUiState,
): Host {
  return {
    uri,
    languageId,
    version: () => editor.versionId(),
    lineCount: () => editor.lineCount(),
    lineText: (line) => editor.lineContent(line + 1),
    eol: () => "\n",
    selections: () => [toHostSelection(editor.selection())],
    setSelections(selections) {
      const [primary] = selections;
      if (!primary) throw new Error("setSelections needs at least one selection");
      editor.setSelection(
        { lineNumber: primary.anchor.line + 1, column: primary.anchor.character + 1 },
        { lineNumber: primary.active.line + 1, column: primary.active.character + 1 },
      );
    },
    applyEdits(versionId, edits, undoStops) {
      if (editor.versionId() !== versionId) return false;
      if (undoStops.before) editor.pushUndoStop();
      editor.executeEdits(edits.map(toTextEdit));
      if (undoStops.after) editor.pushUndoStop();
      return true;
    },
    runCoreCommand: (command) => runCoreCommand(editor, command),
    uiState,
  };
}

export function createListEditing(editor: Editor, buf: number, languageId: string): ListEditing {
  return createListEditingAt(editor, `file:///nvim-buffer/${buf}`, languageId);
}

export function createListEditingAt(editor: Editor, uri: string, languageId: string): ListEditing {
  let ui: EditorUiState = idleUiState;
  const host = createEditorHost(editor, uri, languageId, () => ui);
  const options = platform ? { platform } : {};
  return {
    host,
    async dispatch(key, state) {
      ui = { ...idleUiState, ...state };
      return handleKey(host, key, options);
    },
    resolves(key, state) {
      ui = { ...idleUiState, ...state };
      prepareHost(host);
      return resolveKey(host, key, options) !== undefined;
    },
    prepare: () => prepareHost(host),
    dispose: () => detachHost(host),
  };
}
