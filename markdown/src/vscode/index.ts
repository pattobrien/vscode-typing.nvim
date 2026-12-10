import { z } from "zod";
import type { CoreCommand } from "../host.ts";
import type { TextDocument } from "./document.ts";
import { toHostEdit } from "./editor.ts";
import {
  activeEditor,
  activeEditorChanged,
  bindingForDocument,
  contextKeys,
  documentClosed,
  extensionCommands,
  hostForUri,
  messageShown,
  openDocument,
  runCoreCommand,
  selectionChanged,
  showHost,
  type CommandHandler,
} from "./runtime.ts";
import { getConfiguration } from "./settings.ts";
import { EventEmitter, Range, Uri, type Disposable, type WorkspaceEdit } from "./types.ts";

export { EventEmitter, Position, Range, Selection, Uri, WorkspaceEdit } from "./types.ts";

const TypeArgs = z.object({ text: z.string() });

const plainCoreCommands = [
  "tab",
  "outdent",
  "deleteLeft",
  "editor.action.indentLines",
  "editor.action.outdentLines",
  "editor.action.insertLineAfter",
  "editor.action.moveLinesUpAction",
  "editor.action.moveLinesDownAction",
  "editor.action.copyLinesUpAction",
  "editor.action.copyLinesDownAction",
] as const satisfies Exclude<CoreCommand, { id: "type" }>["id"][];

export const commands = {
  registerCommand(id: string, handler: CommandHandler): Disposable {
    if (extensionCommands.has(id)) throw new Error(`command '${id}' already exists`);
    extensionCommands.set(id, handler);
    return { dispose: () => void extensionCommands.delete(id) };
  },
  async executeCommand(id: string, ...args: unknown[]): Promise<unknown> {
    const handler = extensionCommands.get(id);
    if (handler !== undefined) return await handler(...args);
    if (id === "setContext") {
      contextKeys.set(z.string().parse(args[0]), args[1]);
      return undefined;
    }
    if (id === "type") {
      runCoreCommand({ id, text: TypeArgs.parse(args[0]).text });
      return undefined;
    }
    const coreCommand = plainCoreCommands.find((candidate) => candidate === id);
    if (coreCommand !== undefined) {
      runCoreCommand({ id: coreCommand });
      return undefined;
    }
    throw new Error(`command '${id}' not found`);
  },
};

export const window = {
  get activeTextEditor() {
    return activeEditor();
  },
  async showTextDocument(document: TextDocument) {
    const binding = bindingForDocument(document);
    if (binding === undefined) throw new Error(`${document.uri.toString()} is not open`);
    return showHost(binding.host);
  },
  onDidChangeActiveTextEditor: activeEditorChanged.event,
  onDidChangeTextEditorSelection: selectionChanged.event,
  async showErrorMessage(message: string): Promise<undefined> {
    messageShown.fire({ severity: "error", message });
    return undefined;
  },
};

function compareStarts(a: Range, b: Range): number {
  return a.start.compareTo(b.start) || a.end.compareTo(b.end);
}

function applyWorkspaceEdit(edit: WorkspaceEdit): boolean {
  const byUri = Map.groupBy(edit.textEdits(), (textEdit) => textEdit.uri.toString());
  for (const textEdits of byUri.values()) {
    const [first] = textEdits;
    if (first === undefined) continue;
    const host = hostForUri(first.uri);
    if (host === undefined) throw new Error(`${first.uri.toString()} is not open`);
    const edits = textEdits
      .filter((textEdit) => !(textEdit.range.isEmpty && textEdit.newText === ""))
      .sort((a, b) => compareStarts(a.range, b.range))
      .map((textEdit) =>
        toHostEdit({ range: textEdit.range, text: textEdit.newText, forceMoveMarkers: true }),
      );
    if (edits.length === 0) continue;
    if (!host.applyEdits(host.version(), edits, { before: true, after: true })) return false;
  }
  return true;
}

export const workspace = {
  getConfiguration,
  async applyEdit(edit: WorkspaceEdit): Promise<boolean> {
    return applyWorkspaceEdit(edit);
  },
  async openTextDocument(uri: Uri): Promise<TextDocument> {
    return openDocument(uri);
  },
  onDidCloseTextDocument: documentClosed.event,
};

const extensionsChanged = new EventEmitter<void>();

export const extensions = {
  all: [],
  onDidChange: extensionsChanged.event,
};
