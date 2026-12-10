export type HostPosition = { readonly line: number; readonly character: number };

export type HostRange = { readonly start: HostPosition; readonly end: HostPosition };

export type HostSelection = { readonly anchor: HostPosition; readonly active: HostPosition };

export type HostEdit = {
  readonly range: HostRange;
  readonly text: string;
  readonly forceMoveMarkers: boolean;
};

export type UndoStops = { readonly before: boolean; readonly after: boolean };

export type CoreCommand =
  | { readonly id: "type"; readonly text: string }
  | {
      readonly id:
        | "tab"
        | "outdent"
        | "deleteLeft"
        | "editor.action.indentLines"
        | "editor.action.outdentLines"
        | "editor.action.insertLineAfter"
        | "editor.action.moveLinesUpAction"
        | "editor.action.moveLinesDownAction"
        | "editor.action.copyLinesUpAction"
        | "editor.action.copyLinesDownAction";
    };

export type EditorUiState = {
  readonly editorTextFocus: boolean;
  readonly editorReadonly: boolean;
  readonly suggestWidgetVisible: boolean;
  readonly inlineSuggestionVisible: boolean;
  readonly inSnippetMode: boolean;
  readonly hasSnippetCompletions: boolean;
  readonly hasOtherSuggestions: boolean;
  readonly editorTabMovesFocus: boolean;
  readonly tabShouldJumpToInlineEdit: boolean;
  readonly tabShouldAcceptInlineEdit: boolean;
  readonly vimMode: string | undefined;
};

export type Host = {
  readonly uri: string;
  readonly languageId: string;
  version(): number;
  lineCount(): number;
  lineText(line: number): string;
  eol(): "\n" | "\r\n";
  selections(): readonly HostSelection[];
  setSelections(selections: readonly HostSelection[]): void;
  applyEdits(versionId: number, edits: readonly HostEdit[], undoStops: UndoStops): boolean;
  runCoreCommand(command: CoreCommand): void;
  uiState(): EditorUiState;
};

export const idleUiState = {
  editorTextFocus: true,
  editorReadonly: false,
  suggestWidgetVisible: false,
  inlineSuggestionVisible: false,
  inSnippetMode: false,
  hasSnippetCompletions: false,
  hasOtherSuggestions: false,
  editorTabMovesFocus: false,
  tabShouldJumpToInlineEdit: false,
  tabShouldAcceptInlineEdit: false,
  vimMode: undefined,
} satisfies EditorUiState;
