export interface Position {
	readonly line: number;
	readonly column: number;
}

export interface Range {
	readonly start: Position;
	readonly end: Position;
}

export interface Selection {
	readonly anchor: Position;
	readonly active: Position;
}

export type StandardTokenType = 'other' | 'comment' | 'string' | 'regex';

export type TokenSpan = readonly [startColumn: number, type: StandardTokenType, languageId: string];

export interface LineTokens {
	readonly accurate: boolean;
	readonly spans: readonly TokenSpan[];
}

export interface SerializedRegExp {
	readonly source: string;
	readonly flags: string;
}

export type IndentActionName = 'none' | 'indent' | 'indentOutdent' | 'outdent';

export type JsonValue = null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

export type AutoClosingStrategy = 'always' | 'languageDefined' | 'beforeWhitespace' | 'never';
export type AutoClosingEditStrategy = 'always' | 'auto' | 'never';
export type AutoSurroundStrategy = 'languageDefined' | 'quotes' | 'brackets' | 'never';
export type AutoIndentStrategy = 'none' | 'keep' | 'brackets' | 'advanced' | 'full';

export interface TypingOptions {
	readonly tabSize: number;
	readonly indentSize: number;
	readonly insertSpaces: boolean;
	readonly trimAutoWhitespace: boolean;
	readonly defaultEOL: 'lf' | 'crlf';
	readonly readOnly: boolean;
	readonly stickyTabStops: boolean;
	readonly useTabStops: boolean;
	readonly trimWhitespaceOnDelete: boolean;
	readonly wordSeparators: string;
	readonly wordSegmenterLocales: readonly string[];
	readonly emptySelectionClipboard: boolean;
	readonly multiCursorMergeOverlapping: boolean;
	readonly multiCursorPaste: 'spread' | 'full';
	readonly multiCursorLimit: number;
	readonly autoClosingBrackets: AutoClosingStrategy;
	readonly autoClosingComments: AutoClosingStrategy;
	readonly autoClosingQuotes: AutoClosingStrategy;
	readonly autoClosingDelete: AutoClosingEditStrategy;
	readonly autoClosingOvertype: AutoClosingEditStrategy;
	readonly autoSurround: AutoSurroundStrategy;
	readonly autoIndent: AutoIndentStrategy;
	readonly autoIndentOnPaste: boolean;
	readonly autoIndentOnPasteWithinString: boolean;
	readonly formatOnType: boolean;
	readonly formatOnPaste: boolean;
	readonly columnSelection: boolean;
	readonly overtypeOnPaste: boolean;
	readonly blockCommentStartToken: string | null;
}

export interface AutoClosedState {
	readonly characters: readonly Range[];
	readonly enclosing: readonly Range[];
}

export interface EditorState {
	readonly versionId: number;
	readonly languageId: string;
	readonly languageConfigurations: { readonly [languageId: string]: string };
	readonly eol: '\n' | '\r\n';
	readonly lines: readonly string[];
	readonly selections: readonly Selection[] | null;
	readonly options: string | null;
	readonly modelOptions: Pick<TypingOptions, 'tabSize' | 'indentSize' | 'insertSpaces' | 'trimAutoWhitespace' | 'defaultEOL'>;
	readonly inputMode: 'insert' | 'overtype';
	readonly autoClosed: AutoClosedState | null;
	readonly tokens: readonly LineTokens[] | null;
}

export type Operation =
	| { readonly kind: 'type'; readonly text: string; readonly source: string | null }
	| { readonly kind: 'compositionStart' }
	| { readonly kind: 'compositionEnd' }
	| { readonly kind: 'compositionType'; readonly text: string; readonly replacePrevCharCnt: number; readonly replaceNextCharCnt: number; readonly positionDelta: number }
	| { readonly kind: 'replacePreviousChar'; readonly text: string; readonly replaceCharCnt: number }
	| { readonly kind: 'paste'; readonly text: string; readonly pasteOnNewLine: boolean; readonly multicursorText: readonly string[] | null; readonly isBlock: boolean }
	| { readonly kind: 'cut' }
	| { readonly kind: 'command'; readonly id: string; readonly args: JsonValue }
	| { readonly kind: 'executeCommands'; readonly commands: readonly JsonValue[] }
	| { readonly kind: 'executeEdits'; readonly edits: JsonValue; readonly endCursorState: JsonValue }
	| { readonly kind: 'setSelections'; readonly selections: readonly Selection[] }
	| { readonly kind: 'setCursorStates'; readonly states: JsonValue }
	| { readonly kind: 'restoreCursorState'; readonly states: JsonValue }
	| { readonly kind: 'pushUndoStop' }
	| { readonly kind: 'setHiddenAreas'; readonly ranges: JsonValue }
	| { readonly kind: 'updateEditorOptions'; readonly options: JsonValue }
	| { readonly kind: 'model.applyEdits'; readonly edits: JsonValue; readonly computeUndoEdits: boolean }
	| { readonly kind: 'model.pushEditOperations'; readonly beforeCursorState: JsonValue; readonly edits: JsonValue; readonly cursorStateComputer: JsonValue }
	| { readonly kind: 'model.setValue'; readonly value: string }
	| { readonly kind: 'model.setEOL'; readonly eol: '\n' | '\r\n' }
	| { readonly kind: 'model.pushEOL'; readonly eol: '\n' | '\r\n' }
	| { readonly kind: 'model.undo' }
	| { readonly kind: 'model.redo' }
	| { readonly kind: 'model.pushStackElement' }
	| { readonly kind: 'model.updateOptions'; readonly options: JsonValue }
	| { readonly kind: 'model.detectIndentation'; readonly defaultInsertSpaces: boolean; readonly defaultTabSize: number }
	| { readonly kind: 'model.setLanguage'; readonly languageId: string };

export type TokenQuery =
	| { readonly kind: 'lineTokens'; readonly versionId: number; readonly line: number; readonly tokens: LineTokens }
	| { readonly kind: 'tokenTypeIfInsertingCharacter'; readonly versionId: number; readonly position: Position; readonly character: string; readonly type: StandardTokenType }
	| { readonly kind: 'tokenizeLinesAt'; readonly versionId: number; readonly line: number; readonly lines: readonly string[]; readonly tokens: readonly LineTokens[] | null }
	| { readonly kind: 'languageIdAtPosition'; readonly versionId: number; readonly position: Position; readonly languageId: string };

export interface Step {
	readonly model: number;
	readonly editor: number | null;
	readonly op: Operation;
	readonly before: EditorState;
	readonly after: EditorState;
	readonly tokenQueries: readonly TokenQuery[];
	readonly threw?: string;
}

export type NotReplayableReason =
	| 'api-only'
	| 'multi-cursor'
	| 'multi-editor'
	| 'column-select'
	| 'ime-composition'
	| 'hidden-areas'
	| 'raw-command'
	| 'non-insert-command';

export interface RecordedTest {
	readonly title: string;
	readonly titlePath: readonly string[];
	readonly replayable: boolean;
	readonly reasons: readonly NotReplayableReason[];
	readonly commands: readonly string[];
	readonly steps: readonly Step[];
}

export interface Transcript {
	readonly upstream: { readonly repository: string; readonly tag: string; readonly commit: string };
	readonly file: string;
	readonly languageConfigurations: { readonly [key: string]: JsonValue };
	readonly options: { readonly [key: string]: TypingOptions };
	readonly tests: { readonly [fullTitle: string]: RecordedTest };
}

export interface ApplicabilityIndex {
	readonly upstream: Transcript['upstream'];
	readonly totals: {
		readonly tests: number;
		readonly steps: number;
		readonly replayable: number;
		readonly notReplayable: number;
		readonly byReason: { readonly [reason in NotReplayableReason]?: number };
	};
	readonly files: { readonly [file: string]: { readonly [fullTitle: string]: { readonly replayable: boolean; readonly reasons: readonly NotReplayableReason[]; readonly steps: number } } };
}
