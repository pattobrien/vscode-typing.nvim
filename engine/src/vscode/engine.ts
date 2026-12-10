import { errorHandler } from "#vscode/base/common/errors.ts";
import { Event } from "#vscode/base/common/event.ts";
import type { IDisposable } from "#vscode/base/common/lifecycle.ts";
import {
  ComputeOptionsMemory,
  editorOptionsRegistry,
} from "#vscode/editor/common/config/editorOptions.ts";
import type { ComputedOptions } from "#vscode/editor/common/config/editorOptions.ts";
import { FontInfo } from "#vscode/editor/common/config/fontInfo.ts";
import { Range } from "#vscode/editor/common/core/range.ts";
import { Selection } from "#vscode/editor/common/core/selection.ts";
import { DeleteOperations } from "#vscode/editor/common/cursor/cursorDeleteOperations.ts";
import { EnterOperation } from "#vscode/editor/common/cursor/cursorTypeEditOperations.ts";
import { TypeOperations } from "#vscode/editor/common/cursor/cursorTypeOperations.ts";
import {
  EncodedTokenizationResult,
  TokenizationRegistry,
} from "#vscode/editor/common/languages.ts";
import type { TokenizerState } from "#vscode/editor/common/languages.ts";
import { ILanguageService } from "#vscode/editor/common/languages/language.ts";
import { IndentAction } from "#vscode/editor/common/languages/languageConfiguration.ts";
import type {
  IndentActionValue,
  LanguageConfiguration,
} from "#vscode/editor/common/languages/languageConfiguration.ts";
import {
  ILanguageConfigurationService,
  LanguageConfigurationService,
} from "#vscode/editor/common/languages/languageConfigurationRegistry.ts";
import { ModesRegistry } from "#vscode/editor/common/languages/modesRegistry.ts";
import { TextModel } from "#vscode/editor/common/model/textModel.ts";
import type { ContentChange, ContentRange } from "#vscode/editor/common/model/textModel.ts";
import { LanguageService } from "#vscode/editor/common/services/languageService.ts";
import { ITreeSitterLibraryService } from "#vscode/editor/common/services/treeSitter/treeSitterLibraryService.ts";
import { EditSources } from "#vscode/editor/common/textModelEditSource.ts";
import { MonospaceLineBreaksComputerFactory } from "#vscode/editor/common/viewModel/monospaceLineBreaksComputer.ts";
import { ViewModel } from "#vscode/editor/common/viewModel/viewModelImpl.ts";
import type {
  EditCommand,
  EditorConfiguration,
} from "#vscode/editor/common/viewModel/viewModelImpl.ts";
import { CopyLinesCommand } from "#vscode/editor/contrib/linesOperations/browser/copyLinesCommand.ts";
import { MoveLinesCommand } from "#vscode/editor/contrib/linesOperations/browser/moveLinesCommand.ts";
import { SnippetParser } from "#vscode/editor/contrib/snippet/browser/snippetParser.ts";
import { IInstantiationService } from "#vscode/platform/instantiation/common/instantiation.ts";
import { InstantiationService } from "#vscode/platform/instantiation/common/instantiationService.ts";
import { ServiceCollection } from "#vscode/platform/instantiation/common/serviceCollection.ts";
import { IUndoRedoService } from "#vscode/platform/undoRedo/common/undoRedo.ts";
import type {
  UndoRedoElement,
  UndoRedoResource,
  UndoRedoService,
} from "#vscode/platform/undoRedo/common/undoRedo.ts";

export type {
  ContentChange,
  ContentRange,
  IDisposable,
  IndentActionValue,
  LanguageConfiguration,
  TokenizerState,
};
export { IndentAction };

export const EditOperationType = {
  other: 0,
  deletingLeft: 2,
  deletingRight: 3,
  typingOther: 4,
  typingFirstSpace: 5,
  typingConsecutiveSpace: 6,
} as const;
export type EditOperationTypeValue = (typeof EditOperationType)[keyof typeof EditOperationType];

export const StandardTokenType = { other: 0, comment: 1, string: 2, regex: 3 } as const;
export type StandardTokenTypeValue = (typeof StandardTokenType)[keyof typeof StandardTokenType];

export type AutoClosingStrategy = "always" | "languageDefined" | "beforeWhitespace" | "never";
export type AutoClosingEditStrategy = "always" | "auto" | "never";

export type EditorOptions = {
  autoClosingBrackets?: AutoClosingStrategy;
  autoClosingQuotes?: AutoClosingStrategy;
  autoClosingComments?: AutoClosingStrategy;
  autoClosingDelete?: AutoClosingEditStrategy;
  autoClosingOvertype?: AutoClosingEditStrategy;
  autoSurround?: "languageDefined" | "quotes" | "brackets" | "never";
  autoIndent?: "none" | "keep" | "brackets" | "advanced" | "full";
  useTabStops?: boolean;
  stickyTabStops?: boolean;
  trimWhitespaceOnDelete?: boolean;
  wordSeparators?: string;
};

export type ModelOptions = {
  tabSize: number;
  indentSize: number;
  insertSpaces: boolean;
  trimAutoWhitespace: boolean;
};

export type TextEdit = {
  range: ContentRange;
  text: string;
  forceMoveMarkers: boolean;
};

export type EncodedLineTokens<State extends TokenizerState> = {
  tokens: Uint32Array;
  endState: State;
};

export type LineTokenizer<State extends TokenizerState> = {
  initialState: State;
  tokenizeLine(line: string, state: State): EncodedLineTokens<State>;
};

const defaultEditorOptions = {
  autoIndent: "full",
  autoClosingBrackets: "languageDefined",
  autoClosingQuotes: "languageDefined",
  autoClosingComments: "languageDefined",
  autoClosingDelete: "auto",
  autoClosingOvertype: "auto",
  autoSurround: "languageDefined",
  wordWrap: "off",
} as const;

const unexpectedErrors: unknown[] = [];
errorHandler.unexpectedErrorHandler = (error) => void unexpectedErrors.push(error);

function throwUnexpectedErrors() {
  const [first] = unexpectedErrors.splice(0);
  if (first !== undefined) throw first;
}

type UndoElementRecord = { element: UndoRedoElement; pushes: number };

function createLatestElementUndoService() {
  const records = new Map<string, UndoElementRecord>();
  let activeKey: string | undefined;
  const service = {
    _serviceBrand: undefined,
    pushElement(element: UndoRedoElement) {
      if (activeKey === undefined)
        throw new Error("undo element pushed outside an editor operation");
      const previous = records.get(activeKey);
      records.set(activeKey, { element, pushes: (previous?.pushes ?? 0) + 1 });
    },
    getLastElement: (resource: UndoRedoResource) =>
      records.get(resource.toString())?.element ?? null,
    removeElements: (resource: UndoRedoResource) => void records.delete(resource.toString()),
    createSnapshot: (resource: UndoRedoResource) => ({ resource, elements: [] }),
    canUndo: () => false,
    undo: () => undefined,
    canRedo: () => false,
    redo: () => undefined,
  } satisfies UndoRedoService;
  return {
    service,
    pushesFor: (resource: UndoRedoResource) => records.get(resource.toString())?.pushes ?? 0,
    lastElementFor: (resource: UndoRedoResource) => records.get(resource.toString())?.element,
    runFor(resource: UndoRedoResource, callback: () => void) {
      activeKey = resource.toString();
      try {
        callback();
      } finally {
        activeKey = undefined;
      }
    },
  };
}

const undo = createLatestElementUndoService();
const services = new ServiceCollection();
const instantiationService = new InstantiationService(services, true);
const languageService = new LanguageService(false);
const languageConfigurationService = new LanguageConfigurationService(
  { _serviceBrand: undefined, onDidChangeConfiguration: Event.None, getValue: () => undefined },
  languageService,
);
services.set(IInstantiationService, instantiationService);
services.set(ILanguageService, languageService);
services.set(ILanguageConfigurationService, languageConfigurationService);
services.set(IUndoRedoService, undo.service);
services.set(ITreeSitterLibraryService, {
  _serviceBrand: undefined,
  supportsLanguage: () => false,
  getParserClass: () => Promise.resolve(undefined),
  getLanguage: () => undefined,
  getInjectionQueries: () => undefined,
  getHighlightingQueries: () => undefined,
});

export function registerLanguage(languageId: string): void {
  if (!languageService.isRegisteredLanguageId(languageId))
    ModesRegistry.registerLanguage({ id: languageId });
}

export function isRegisteredLanguage(languageId: string): boolean {
  return languageService.isRegisteredLanguageId(languageId);
}

export function encodeLanguageId(languageId: string): number {
  return languageService.languageIdCodec.encodeLanguageId(languageId);
}

export function registerLanguageConfiguration(
  languageId: string,
  configuration: LanguageConfiguration,
  priority: number,
): IDisposable {
  registerLanguage(languageId);
  return languageConfigurationService.register(languageId, configuration, priority);
}

export function effectiveLanguageConfiguration(languageId: string): LanguageConfiguration {
  return languageConfigurationService.getLanguageConfiguration(languageId).underlyingConfig;
}

export function registerTokenizer<State extends TokenizerState>(
  languageId: string,
  tokenizer: LineTokenizer<State>,
): IDisposable {
  registerLanguage(languageId);
  const ownStates = new WeakMap<TokenizerState, State>();
  const own = (state: State) => {
    ownStates.set(state, state);
    return state;
  };
  return TokenizationRegistry.register(languageId, {
    getInitialState: () => own(tokenizer.initialState),
    tokenize: () => {
      throw new Error("tokenize is not supported, use tokenizeEncoded");
    },
    tokenizeEncoded: (line, _hasEOL, state) => {
      const ownState = ownStates.get(state);
      if (!ownState)
        throw new Error(`tokenizer state for ${languageId} was not produced by its tokenizer`);
      const result = tokenizer.tokenizeLine(line, ownState);
      return new EncodedTokenizationResult(result.tokens, [], own(result.endState));
    },
  });
}

export function encodeTokenMetadata(languageId: number, type: StandardTokenTypeValue): number {
  return languageId | (type << 8);
}

export function snippetText(template: string): string {
  return new SnippetParser().parse(template).toString();
}

class ComputedEditorOptions implements ComputedOptions {
  private readonly values: unknown[] = [];
  get(id: number): unknown {
    return this.values[id];
  }
  _read(id: number): unknown {
    return this.values[id];
  }
  _write(id: number, value: unknown): void {
    this.values[id] = value;
  }
}

const fontInfo = new FontInfo(
  {
    pixelRatio: 1,
    fontFamily: "monospace",
    fontWeight: "normal",
    fontSize: 14,
    fontFeatureSettings: '"liga" off, "calt" off',
    fontVariationSettings: "normal",
    lineHeight: 19,
    letterSpacing: 0,
    isMonospace: true,
    typicalHalfwidthCharacterWidth: 7,
    typicalFullwidthCharacterWidth: 14,
    canUseHalfwidthRightwardsArrow: true,
    spaceWidth: 7,
    middotWidth: 7,
    wsmiddotWidth: 7,
    maxDigitWidth: 7,
  },
  true,
);

function computeEditorOptions(raw: Record<string, unknown>): ComputedEditorOptions {
  const environment = {
    memory: new ComputeOptionsMemory(),
    outerWidth: 1000,
    outerHeight: 1000,
    fontInfo,
    extraEditorClassName: "",
    isDominatedByLongLines: false,
    viewLineCount: 1,
    lineNumbersDigitCount: 1,
    emptySelectionClipboard: true,
    pixelRatio: 1,
    tabFocusMode: false,
    inputMode: "insert",
    accessibilitySupport: 1,
    glyphMarginDecorationLaneCount: 1,
    editContextSupported: false,
  };
  const result = new ComputedEditorOptions();
  for (const option of editorOptionsRegistry) {
    result._write(
      option.id,
      option.compute(environment, result, option.validate(raw[option.name])),
    );
  }
  return result;
}

function editorConfiguration(
  raw: Record<string, unknown>,
  options: ComputedEditorOptions,
): EditorConfiguration {
  return {
    options,
    onDidChange: Event.None,
    onDidChangeFast: Event.None,
    isSimpleWidget: false,
    contextMenuId: undefined,
    setViewLineCount() {},
    setModelLineCount() {},
    setGlyphMarginDecorationLaneCount() {},
    setReservedHeight() {},
    setIsDominatedByLongLines() {},
    observeContainer() {},
    updatePixelRatio() {},
    getRawOptions: () => raw,
  };
}

let editorSequence = 0;

function createViewModel(model: TextModel, editorOptions: EditorOptions) {
  const raw: Record<string, unknown> = { ...defaultEditorOptions, ...editorOptions };
  const options = computeEditorOptions(raw);
  const viewModel = new ViewModel(
    ++editorSequence,
    editorConfiguration(raw, options),
    model,
    MonospaceLineBreaksComputerFactory.create(options),
    MonospaceLineBreaksComputerFactory.create(options),
    () => ({ dispose() {} }),
    languageConfigurationService,
    { _serviceBrand: undefined, getColorTheme: () => ({}), onDidColorThemeChange: Event.None },
    { setVisibleLines() {} },
    { batchChanges: (callback) => callback() },
  );
  viewModel.setHasFocus(true);
  return viewModel;
}

export type EditorInit = {
  languageId: string;
  text: string;
  modelOptions: ModelOptions;
  editorOptions: EditorOptions;
};

export type Editor = ReturnType<typeof createEditor>;

export function createEditor(init: EditorInit) {
  const model = new TextModel(
    init.text,
    init.languageId,
    {
      ...TextModel.DEFAULT_CREATION_OPTIONS,
      ...init.modelOptions,
      detectIndentation: false,
    },
    null,
    undo.service,
    languageService,
    languageConfigurationService,
    instantiationService,
  );
  let viewModel = createViewModel(model, init.editorOptions);
  const claimElements = (callback: () => void) => {
    undo.runFor(model.uri, callback);
    throwUnexpectedErrors();
  };
  const selections = () => viewModel.getCursorStates().map((state) => state.modelState.selection);
  const executeBetweenUndoStops = (source: string, commands: EditCommand[]) => {
    model.pushStackElement();
    viewModel.executeCommands(commands, source);
    model.pushStackElement();
  };
  const copyLines = (down: boolean) => {
    const sorted = selections()
      .map((selection, index) => ({ selection, index, ignore: false }))
      .sort(
        (a, b) =>
          a.selection.startLineNumber - b.selection.startLineNumber ||
          a.selection.startColumn - b.selection.startColumn ||
          a.selection.endLineNumber - b.selection.endLineNumber ||
          a.selection.endColumn - b.selection.endColumn,
      );
    let previous = sorted[0];
    for (const current of sorted.slice(1)) {
      if (!previous || previous.selection.endLineNumber !== current.selection.startLineNumber) {
        previous = current;
      } else if (previous.index < current.index) {
        current.ignore = true;
      } else {
        previous.ignore = true;
        previous = current;
      }
    }
    return sorted.map(({ selection, ignore }) => new CopyLinesCommand(selection, down, ignore));
  };
  const moveLines = (down: boolean) =>
    selections().map(
      (selection) =>
        new MoveLinesCommand(
          selection,
          down,
          viewModel.cursorConfig.autoIndent,
          languageConfigurationService,
        ),
    );

  return {
    onDidChangeContent: (listener: (changes: readonly ContentChange[]) => void) =>
      model.onDidChangeContent((event) => listener(event.changes)),
    type: (text: string) => claimElements(() => viewModel.type(text, "keyboard")),
    tab: () =>
      claimElements(() => {
        model.pushStackElement();
        viewModel.executeCommands(
          TypeOperations.tab(viewModel.cursorConfig, model, selections()),
          "keyboard",
        );
        model.pushStackElement();
      }),
    outdent: () =>
      claimElements(() => {
        model.pushStackElement();
        viewModel.executeCommands(
          TypeOperations.outdent(viewModel.cursorConfig, model, selections()),
          "keyboard",
        );
        model.pushStackElement();
      }),
    deleteLeft: () =>
      claimElements(() => {
        const [pushBefore, commands] = DeleteOperations.deleteLeft(
          viewModel.getPrevEditOperationType(),
          viewModel.cursorConfig,
          model,
          selections(),
          viewModel.getCursorAutoClosedCharacters(),
        );
        if (pushBefore) model.pushStackElement();
        viewModel.executeCommands(commands, "keyboard");
        viewModel.setPrevEditOperationType(EditOperationType.deletingLeft);
      }),
    deleteRight: () =>
      claimElements(() => {
        const [pushBefore, commands] = DeleteOperations.deleteRight(
          viewModel.getPrevEditOperationType(),
          viewModel.cursorConfig,
          model,
          selections(),
        );
        if (pushBefore) model.pushStackElement();
        viewModel.executeCommands(commands, "keyboard");
        viewModel.setPrevEditOperationType(EditOperationType.deletingRight);
      }),
    indentLines: () =>
      claimElements(() =>
        executeBetweenUndoStops(
          "editor.action.indentLines",
          TypeOperations.indent(viewModel.cursorConfig, model, selections()),
        ),
      ),
    insertLineAfter: () =>
      claimElements(() => {
        model.pushStackElement();
        viewModel.executeCommands(
          EnterOperation.lineInsertAfter(viewModel.cursorConfig, model, selections()),
          "editor.action.insertLineAfter",
        );
      }),
    insertLineBefore: () =>
      claimElements(() => {
        model.pushStackElement();
        viewModel.executeCommands(
          EnterOperation.lineInsertBefore(viewModel.cursorConfig, model, selections()),
          "editor.action.insertLineBefore",
        );
      }),
    moveLines: (down: boolean) =>
      claimElements(() =>
        executeBetweenUndoStops(
          down ? "editor.action.moveLinesDownAction" : "editor.action.moveLinesUpAction",
          moveLines(down),
        ),
      ),
    copyLines: (down: boolean) =>
      claimElements(() =>
        executeBetweenUndoStops(
          down ? "editor.action.copyLinesDownAction" : "editor.action.copyLinesUpAction",
          copyLines(down),
        ),
      ),
    executeEdits: (edits: readonly TextEdit[]) =>
      claimElements(() =>
        viewModel.executeEdits(
          "MainThreadTextEditor",
          edits.map(({ range, text, forceMoveMarkers }) => ({
            range: new Range(
              range.startLineNumber,
              range.startColumn,
              range.endLineNumber,
              range.endColumn,
            ),
            text,
            forceMoveMarkers,
          })),
          () => null,
          EditSources.unknown({ name: "MainThreadTextEditor" }),
        ),
      ),
    versionId: () => model.getVersionId(),
    pushUndoStop: () => model.pushStackElement(),
    undoElementPushes: () => undo.pushesFor(model.uri),
    isUndoElementOpen: () => undo.lastElementFor(model.uri)?.canAppend(model) ?? false,
    setCursor(lineNumber: number, column: number) {
      viewModel.setSelections("keyboard", [new Selection(lineNumber, column, lineNumber, column)]);
    },
    setSelection(
      start: { lineNumber: number; column: number },
      end: { lineNumber: number; column: number },
    ) {
      viewModel.setSelections("keyboard", [
        new Selection(start.lineNumber, start.column, end.lineNumber, end.column),
      ]);
    },
    selection() {
      const selection = viewModel.getSelection();
      return {
        anchor: {
          lineNumber: selection.selectionStartLineNumber,
          column: selection.selectionStartColumn,
        },
        active: { lineNumber: selection.positionLineNumber, column: selection.positionColumn },
      };
    },
    cursor() {
      const selection = viewModel.getSelection();
      return {
        lineNumber: selection.positionLineNumber,
        column: selection.positionColumn,
        empty: selection.isEmpty(),
      };
    },
    hasAutoClosedCharacters: () => viewModel.getCursorAutoClosedCharacters().length > 0,
    markTyping: () => viewModel.setPrevEditOperationType(EditOperationType.typingOther),
    editType: () => viewModel.getPrevEditOperationType(),
    setEditType: (type: EditOperationTypeValue) => viewModel.setPrevEditOperationType(type),
    applyEdit(range: ContentRange, text: string) {
      model.applyEdits([{ range, text }]);
      throwUnexpectedErrors();
    },
    tokenize(lineNumber: number) {
      model.tokenization.forceTokenization(Math.min(lineNumber, model.getLineCount()));
    },
    hasTokens: (lineNumber: number) =>
      model.tokenization.hasAccurateTokensForLine(Math.min(lineNumber, model.getLineCount())),
    lineCount: () => model.getLineCount(),
    lineContent: (lineNumber: number) => model.getLineContent(lineNumber),
    linesContent: () => model.getLinesContent(),
    lineMaxColumn: (lineNumber: number) => model.getLineMaxColumn(lineNumber),
    updateModelOptions(options: ModelOptions) {
      model.updateOptions(options);
    },
    updateEditorOptions(editorOptions: EditorOptions) {
      viewModel.dispose();
      viewModel = createViewModel(model, editorOptions);
    },
    dispose() {
      viewModel.dispose();
      model.dispose();
    },
  };
}
