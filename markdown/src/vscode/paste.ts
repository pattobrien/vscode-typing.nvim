import type { URI } from "vscode-uri";
import type { Disposable, Event, Position, Range } from "./types.ts";

export class SnippetString {
  value: string;

  constructor(value = "") {
    this.value = value;
  }

  private static escape(value: string): string {
    return value.replace(/\$|}|\\/g, "\\$&");
  }

  appendText(text: string): this {
    this.value += SnippetString.escape(text);
    return this;
  }

  appendPlaceholder(value: string, number: number): this {
    this.value += `\${${number}:${SnippetString.escape(value)}}`;
    return this;
  }
}

export class SnippetTextEdit {
  range: Range;
  snippet: SnippetString;

  constructor(range: Range, snippet: SnippetString) {
    this.range = range;
    this.snippet = snippet;
  }
}

export class DocumentDropOrPasteEditKind {
  static readonly Empty = new DocumentDropOrPasteEditKind("");
  static readonly Text = new DocumentDropOrPasteEditKind("text");

  readonly value: string;

  constructor(value: string) {
    this.value = value;
  }

  append(...parts: string[]): DocumentDropOrPasteEditKind {
    return new DocumentDropOrPasteEditKind((this.value ? [this.value, ...parts] : parts).join("."));
  }

  contains(other: DocumentDropOrPasteEditKind): boolean {
    return this.value === other.value || other.value.startsWith(`${this.value}.`);
  }
}

export class WorkspaceEdit {
  private readonly edits = new Map<string, readonly SnippetTextEdit[]>();

  set(uri: URI, edits: readonly SnippetTextEdit[]): void {
    this.edits.set(uri.toString(), edits);
  }

  get(uri: URI): readonly SnippetTextEdit[] {
    return this.edits.get(uri.toString()) ?? [];
  }
}

export class DocumentPasteEdit {
  title: string;
  insertText: string | SnippetString;
  kind: DocumentDropOrPasteEditKind;
  additionalEdit?: WorkspaceEdit;
  yieldTo?: readonly DocumentDropOrPasteEditKind[];

  constructor(
    insertText: string | SnippetString,
    title: string,
    kind: DocumentDropOrPasteEditKind,
  ) {
    this.insertText = insertText;
    this.title = title;
    this.kind = kind;
  }
}

export class DataTransferItem {
  readonly value: string;

  constructor(value: string) {
    this.value = value;
  }

  async asString(): Promise<string> {
    return this.value;
  }
}

export class DataTransfer {
  private readonly items = new Map<string, DataTransferItem>();

  get(mimeType: string): DataTransferItem | undefined {
    return this.items.get(mimeType.toLowerCase());
  }

  set(mimeType: string, value: DataTransferItem): void {
    this.items.set(mimeType.toLowerCase(), value);
  }
}

export type CancellationToken = {
  readonly isCancellationRequested: boolean;
  readonly onCancellationRequested: Event<void>;
};

export type PasteDocument = {
  readonly uri: URI;
  readonly version: number;
  getText(range?: Range): string;
  positionAt(offset: number): Position;
};

export const DocumentPasteTriggerKind = { Automatic: 0, PasteAs: 1 } as const;

export type DocumentPasteEditContext = {
  readonly only: DocumentDropOrPasteEditKind | undefined;
  readonly triggerKind: (typeof DocumentPasteTriggerKind)[keyof typeof DocumentPasteTriggerKind];
};

export type DocumentPasteEditProvider = {
  provideDocumentPasteEdits(
    document: PasteDocument,
    ranges: readonly Range[],
    dataTransfer: DataTransfer,
    context: DocumentPasteEditContext,
    token: CancellationToken,
  ): Promise<DocumentPasteEdit[] | undefined>;
};

export type PasteEditRegistration = {
  readonly languages: readonly string[];
  readonly provider: DocumentPasteEditProvider;
};

export const pasteEditProviders: PasteEditRegistration[] = [];

export function registerDocumentPasteEditProvider(
  languages: readonly string[],
  provider: DocumentPasteEditProvider,
): Disposable {
  const registration = { languages, provider };
  pasteEditProviders.push(registration);
  return {
    dispose: () => void pasteEditProviders.splice(pasteEditProviders.indexOf(registration), 1),
  };
}
