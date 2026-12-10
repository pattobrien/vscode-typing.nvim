import { URI } from "vscode-uri";
import type { Host, HostRange } from "./host.ts";
import { createTextDocument } from "./vscode/document.ts";
import { commands } from "./vscode/index.ts";
import {
  DataTransfer,
  DataTransferItem,
  DocumentDropOrPasteEditKind,
  DocumentPasteTriggerKind,
  pasteEditProviders,
  type CancellationToken,
  type DocumentPasteEdit,
  type PasteDocument,
} from "./vscode/paste.ts";
import { EventEmitter, Range, Uri } from "./vscode/types.ts";

export type SnippetEdit = { readonly range: HostRange; readonly snippet: string };

const plainTextPaste = DocumentDropOrPasteEditKind.Text.append("plain");

async function activatePasteUrl(): Promise<CancellationToken> {
  const {
    activateMath,
    githubSlugifier,
    markdownLanguageIds,
    MarkdownItEngine,
    noopToken,
    registerPasteUrlSupport,
  } = await import("#markdown-language-features");
  const math = activateMath({ subscriptions: [] });
  const contributionsChanged = new EventEmitter<unknown>();
  const engine = new MarkdownItEngine(
    {
      extensionUri: URI.file("/"),
      contributions: {
        previewScripts: [],
        previewStyles: [],
        previewResourceRoots: [],
        markdownItPlugins: new Map([
          ["vscode.markdown-math", Promise.resolve(math.extendMarkdownIt)],
        ]),
        codeBlockEditorProviders: [],
      },
      onContributionsChanged: contributionsChanged.event,
      dispose: () => contributionsChanged.dispose(),
    },
    githubSlugifier,
    { trace() {} },
  );
  commands.registerCommand("markdown.api.reloadPlugins", () => engine.reloadPlugins());
  registerPasteUrlSupport(markdownLanguageIds, engine);
  return noopToken;
}

let activation: Promise<CancellationToken> | undefined;

const uncachedVersion = -1;

function pasteDocument(host: Host): PasteDocument {
  const document = createTextDocument(host, Uri.parse(host.uri));
  return {
    uri: URI.parse(host.uri),
    version: uncachedVersion,
    getText: document.getText,
    positionAt: document.positionAt,
  };
}

function yieldsToPlainText(edit: DocumentPasteEdit): boolean {
  return edit.yieldTo?.some((kind) => kind.contains(plainTextPaste)) ?? false;
}

export async function pasteUrlEdit(
  host: Host,
  selection: HostRange,
  text: string,
): Promise<SnippetEdit | undefined> {
  activation ??= activatePasteUrl();
  const token = await activation;
  const document = pasteDocument(host);
  const dataTransfer = new DataTransfer();
  dataTransfer.set("text/plain", new DataTransferItem(text));
  const range = new Range(
    selection.start.line,
    selection.start.character,
    selection.end.line,
    selection.end.character,
  );
  for (const { languages, provider } of pasteEditProviders) {
    if (!languages.includes(host.languageId)) continue;
    const edits = await provider.provideDocumentPasteEdits(
      document,
      [range],
      dataTransfer,
      { only: undefined, triggerKind: DocumentPasteTriggerKind.Automatic },
      token,
    );
    const [edit] = edits ?? [];
    if (edit === undefined || yieldsToPlainText(edit)) continue;
    const [snippetEdit] = edit.additionalEdit?.get(document.uri) ?? [];
    if (snippetEdit === undefined) continue;
    const { start, end } = snippetEdit.range;
    return {
      range: {
        start: { line: start.line, character: start.character },
        end: { line: end.line, character: end.character },
      },
      snippet: snippetEdit.snippet.value,
    };
  }
  return undefined;
}
