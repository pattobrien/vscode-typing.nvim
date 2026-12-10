import type { CoreCommand, Host } from "../host.ts";
import { createTextDocument, type TextDocument } from "./document.ts";
import { createTextEditor, type TextEditor } from "./editor.ts";
import { EventEmitter, Uri, type Selection } from "./types.ts";

type Binding = {
  readonly host: Host;
  readonly document: TextDocument;
  readonly editor: TextEditor;
  deliveredState: string;
};

export type SelectionChangeEvent = {
  readonly textEditor: TextEditor;
  readonly selections: readonly Selection[];
  readonly kind: undefined;
};

export type CommandHandler = (...args: unknown[]) => unknown;

const bindings = new Map<string, Binding>();
let active: Binding | undefined;
let documentProvider: ((uri: Uri) => Host) | undefined;

export const activeEditorChanged = new EventEmitter<TextEditor | undefined>();
export const selectionChanged = new EventEmitter<SelectionChangeEvent>();
export const documentClosed = new EventEmitter<TextDocument>();
export const contextKeys = new Map<string, unknown>();
export const extensionCommands = new Map<string, CommandHandler>();
export const messageShown = new EventEmitter<{
  readonly severity: "error";
  readonly message: string;
}>();

function stateKey(host: Host): string {
  return JSON.stringify([host.version(), host.selections()]);
}

export function refreshContexts(host: Host): void {
  const binding = attachHost(host);
  const key = stateKey(host);
  if (key === binding.deliveredState) return;
  binding.deliveredState = key;
  const { editor } = binding;
  selectionChanged.fire({ textEditor: editor, selections: editor.selections, kind: undefined });
}

export function attachHost(host: Host): Binding {
  const existing = bindings.get(host.uri);
  if (existing !== undefined) {
    if (existing.host !== host) throw new Error(`another host is attached for ${host.uri}`);
    return existing;
  }
  const document = createTextDocument(host, Uri.parse(host.uri));
  const binding: Binding = {
    host,
    document,
    editor: createTextEditor(host, document),
    deliveredState: stateKey(host),
  };
  bindings.set(host.uri, binding);
  return binding;
}

export function showHost(host: Host): TextEditor {
  const binding = attachHost(host);
  if (active !== binding) {
    active = binding;
    binding.deliveredState = stateKey(host);
    activeEditorChanged.fire(binding.editor);
  }
  return binding.editor;
}

export function detachHost(host: Host): void {
  const binding = bindings.get(host.uri);
  if (binding?.host !== host) return;
  bindings.delete(host.uri);
  if (active === binding) {
    active = undefined;
    activeEditorChanged.fire(undefined);
  }
  documentClosed.fire(binding.document);
}

export function activeEditor(): TextEditor | undefined {
  return active?.editor;
}

export function activeHost(): Host {
  if (active === undefined) throw new Error("no active text editor");
  return active.host;
}

export function bindingForDocument(document: TextDocument): Binding | undefined {
  return [...bindings.values()].find((binding) => binding.document === document);
}

export function hostForUri(uri: Uri): Host | undefined {
  return bindings.get(uri.toString())?.host;
}

export function setDocumentProvider(provider: ((uri: Uri) => Host) | undefined): void {
  documentProvider = provider;
}

export function openDocument(uri: Uri): TextDocument {
  const host = hostForUri(uri) ?? documentProvider?.(uri);
  if (host === undefined) throw new Error(`cannot open ${uri.toString()}`);
  return attachHost(host).document;
}

export function runCoreCommand(command: CoreCommand): void {
  activeHost().runCoreCommand(command);
}
