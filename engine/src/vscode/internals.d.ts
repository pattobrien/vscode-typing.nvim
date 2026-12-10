declare module "#vscode/base/common/lifecycle.ts" {
  export type IDisposable = { dispose(): void };
}

declare module "#vscode/base/common/event.ts" {
  import type { IDisposable } from "#vscode/base/common/lifecycle.ts";
  export type Event<T> = (listener: (e: T) => unknown) => IDisposable;
  export const Event: { readonly None: Event<never> };
}

declare module "#vscode/base/common/errors.ts" {
  export const errorHandler: {
    unexpectedErrorHandler: (error: unknown) => void;
  };
}

declare module "#vscode/platform/instantiation/common/instantiation.ts" {
  const serviceBrand: unique symbol;
  export type ServiceIdentifier<T> = { readonly [serviceBrand]: T };
  export const IInstantiationService: ServiceIdentifier<
    import("#vscode/platform/instantiation/common/instantiationService.ts").InstantiationService
  >;
}

declare module "#vscode/platform/instantiation/common/serviceCollection.ts" {
  import type { ServiceIdentifier } from "#vscode/platform/instantiation/common/instantiation.ts";
  export class ServiceCollection {
    set<T>(id: ServiceIdentifier<T>, instance: T): void;
  }
}

declare module "#vscode/platform/instantiation/common/instantiationService.ts" {
  import type { ServiceCollection } from "#vscode/platform/instantiation/common/serviceCollection.ts";
  export class InstantiationService {
    constructor(services: ServiceCollection, strict: boolean);
  }
}

declare module "#vscode/platform/undoRedo/common/undoRedo.ts" {
  import type { ServiceIdentifier } from "#vscode/platform/instantiation/common/instantiation.ts";
  export type UndoRedoResource = { toString(): string };
  export type UndoRedoElement = { canAppend(model: object): boolean };
  export type UndoRedoService = {
    readonly _serviceBrand: undefined;
    pushElement(element: UndoRedoElement, group?: unknown): void;
    getLastElement(resource: UndoRedoResource): UndoRedoElement | null;
    removeElements(resource: UndoRedoResource): void;
    createSnapshot(resource: UndoRedoResource): {
      readonly resource: UndoRedoResource;
      readonly elements: number[];
    };
    canUndo(resource: UndoRedoResource): boolean;
    undo(resource: UndoRedoResource): Promise<void> | void;
    canRedo(resource: UndoRedoResource): boolean;
    redo(resource: UndoRedoResource): Promise<void> | void;
  };
  export const IUndoRedoService: ServiceIdentifier<UndoRedoService>;
}

declare module "#vscode/editor/common/services/languageService.ts" {
  export class LanguageService {
    constructor(warnOnOverwrite: boolean);
    readonly languageIdCodec: { encodeLanguageId(languageId: string): number };
    isRegisteredLanguageId(languageId: string): boolean;
  }
}

declare module "#vscode/editor/common/languages/language.ts" {
  import type { ServiceIdentifier } from "#vscode/platform/instantiation/common/instantiation.ts";
  import type { LanguageService } from "#vscode/editor/common/services/languageService.ts";
  export const ILanguageService: ServiceIdentifier<LanguageService>;
}

declare module "#vscode/editor/common/languages/languageConfiguration.ts" {
  export const IndentAction: {
    readonly None: 0;
    readonly Indent: 1;
    readonly IndentOutdent: 2;
    readonly Outdent: 3;
  };
  export type IndentActionValue = 0 | 1 | 2 | 3;
  export type CharacterPair = [string, string];
  export type OnEnterRule = {
    beforeText: RegExp;
    afterText?: RegExp;
    previousLineText?: RegExp;
    action: { indentAction: IndentActionValue; appendText?: string; removeText?: number };
  };
  export type AutoClosingPair = {
    open: string;
    close: string;
    notIn?: string[];
    beforeText?: RegExp;
  };
  export type LanguageConfiguration = {
    comments?: {
      lineComment?: string | { comment: string; noIndent?: boolean };
      blockComment?: CharacterPair;
    };
    brackets?: CharacterPair[];
    wordPattern?: RegExp;
    indentationRules?: {
      increaseIndentPattern: RegExp;
      decreaseIndentPattern: RegExp;
      indentNextLinePattern?: RegExp;
      unIndentedLinePattern?: RegExp;
    };
    onEnterRules?: OnEnterRule[];
    autoClosingPairs?: AutoClosingPair[];
    surroundingPairs?: Array<{ open: string; close: string }>;
    colorizedBracketPairs?: CharacterPair[];
    autoCloseBefore?: string;
    folding?: { offSide?: boolean; markers?: { start: RegExp; end: RegExp } };
    __electricCharacterSupport?: { docComment?: { open: string; close: string } };
  };
}

declare module "#vscode/editor/common/languages/languageConfigurationRegistry.ts" {
  import type { Event } from "#vscode/base/common/event.ts";
  import type { IDisposable } from "#vscode/base/common/lifecycle.ts";
  import type { ServiceIdentifier } from "#vscode/platform/instantiation/common/instantiation.ts";
  import type { LanguageService } from "#vscode/editor/common/services/languageService.ts";
  import type { LanguageConfiguration } from "#vscode/editor/common/languages/languageConfiguration.ts";
  export type ConfigurationService = {
    readonly _serviceBrand: undefined;
    readonly onDidChangeConfiguration: Event<never>;
    getValue(): undefined;
  };
  export class LanguageConfigurationService {
    constructor(configurationService: ConfigurationService, languageService: LanguageService);
    register(
      languageId: string,
      configuration: LanguageConfiguration,
      priority?: number,
    ): IDisposable;
    getLanguageConfiguration(languageId: string): {
      readonly underlyingConfig: LanguageConfiguration;
    };
  }
  export const ILanguageConfigurationService: ServiceIdentifier<LanguageConfigurationService>;
}

declare module "#vscode/editor/common/services/treeSitter/treeSitterLibraryService.ts" {
  import type { ServiceIdentifier } from "#vscode/platform/instantiation/common/instantiation.ts";
  export type TreeSitterLibraryService = {
    readonly _serviceBrand: undefined;
    supportsLanguage(): boolean;
    getParserClass(): Promise<undefined>;
    getLanguage(): undefined;
    getInjectionQueries(): undefined;
    getHighlightingQueries(): undefined;
  };
  export const ITreeSitterLibraryService: ServiceIdentifier<TreeSitterLibraryService>;
}

declare module "#vscode/editor/common/languages/modesRegistry.ts" {
  import type { IDisposable } from "#vscode/base/common/lifecycle.ts";
  export const ModesRegistry: {
    registerLanguage(definition: { id: string; aliases?: string[] }): IDisposable;
  };
}

declare module "#vscode/editor/common/languages.ts" {
  import type { IDisposable } from "#vscode/base/common/lifecycle.ts";
  export type TokenizerState = { clone(): TokenizerState; equals(other: TokenizerState): boolean };
  export class EncodedTokenizationResult {
    constructor(tokens: Uint32Array, fonts: readonly unknown[], endState: TokenizerState);
  }
  export type TokenizationSupport = {
    getInitialState(): TokenizerState;
    tokenize(line: string, hasEOL: boolean, state: TokenizerState): never;
    tokenizeEncoded(
      line: string,
      hasEOL: boolean,
      state: TokenizerState,
    ): EncodedTokenizationResult;
  };
  export const TokenizationRegistry: {
    register(languageId: string, support: TokenizationSupport): IDisposable;
  };
}

declare module "#vscode/editor/common/core/range.ts" {
  export class Range {
    constructor(
      startLineNumber: number,
      startColumn: number,
      endLineNumber: number,
      endColumn: number,
    );
    readonly startLineNumber: number;
    readonly startColumn: number;
    readonly endLineNumber: number;
    readonly endColumn: number;
  }
}

declare module "#vscode/editor/common/core/selection.ts" {
  import type { Range } from "#vscode/editor/common/core/range.ts";
  export class Selection extends Range {
    constructor(
      selectionStartLineNumber: number,
      selectionStartColumn: number,
      positionLineNumber: number,
      positionColumn: number,
    );
    readonly selectionStartLineNumber: number;
    readonly selectionStartColumn: number;
    readonly positionLineNumber: number;
    readonly positionColumn: number;
    isEmpty(): boolean;
  }
}

declare module "#vscode/editor/common/config/fontInfo.ts" {
  export type FontInfoOptions = {
    pixelRatio: number;
    fontFamily: string;
    fontWeight: string;
    fontSize: number;
    fontFeatureSettings: string;
    fontVariationSettings: string;
    lineHeight: number;
    letterSpacing: number;
    isMonospace: boolean;
    typicalHalfwidthCharacterWidth: number;
    typicalFullwidthCharacterWidth: number;
    canUseHalfwidthRightwardsArrow: boolean;
    spaceWidth: number;
    middotWidth: number;
    wsmiddotWidth: number;
    maxDigitWidth: number;
  };
  export class FontInfo {
    constructor(options: FontInfoOptions, isTrusted: boolean);
  }
}

declare module "#vscode/editor/common/config/editorOptions.ts" {
  export type ComputedOptions = { get(id: number): unknown };
  export type EditorOptionDefinition = {
    readonly id: number;
    readonly name: string;
    validate(input: unknown): unknown;
    compute(environment: object, options: ComputedOptions, value: unknown): unknown;
  };
  export const editorOptionsRegistry: readonly EditorOptionDefinition[];
  export class ComputeOptionsMemory {}
}

declare module "#vscode/editor/common/model/textModel.ts" {
  import type { Event } from "#vscode/base/common/event.ts";
  import type { InstantiationService } from "#vscode/platform/instantiation/common/instantiationService.ts";
  import type {
    UndoRedoResource,
    UndoRedoService,
  } from "#vscode/platform/undoRedo/common/undoRedo.ts";
  import type { LanguageService } from "#vscode/editor/common/services/languageService.ts";
  import type { LanguageConfigurationService } from "#vscode/editor/common/languages/languageConfigurationRegistry.ts";
  export type TextModelCreationOptions = {
    tabSize: number;
    indentSize: number | "tabSize";
    insertSpaces: boolean;
    detectIndentation: boolean;
    trimAutoWhitespace: boolean;
    defaultEOL: number;
    isForSimpleWidget: boolean;
    largeFileOptimizations: boolean;
    bracketPairColorizationOptions: unknown;
  };
  export type ContentRange = {
    readonly startLineNumber: number;
    readonly startColumn: number;
    readonly endLineNumber: number;
    readonly endColumn: number;
  };
  export type ContentChange = { readonly range: ContentRange; readonly text: string };
  export type ContentChangedEvent = { readonly changes: readonly ContentChange[] };
  export class TextModel {
    static readonly DEFAULT_CREATION_OPTIONS: TextModelCreationOptions;
    constructor(
      source: string,
      languageId: string,
      creationOptions: TextModelCreationOptions,
      associatedResource: null,
      undoRedoService: UndoRedoService,
      languageService: LanguageService,
      languageConfigurationService: LanguageConfigurationService,
      instantiationService: InstantiationService,
    );
    readonly uri: UndoRedoResource;
    readonly onDidChangeContent: Event<ContentChangedEvent>;
    readonly tokenization: {
      forceTokenization(lineNumber: number): void;
      hasAccurateTokensForLine(lineNumber: number): boolean;
    };
    applyEdits(operations: ReadonlyArray<{ range: ContentRange; text: string }>): void;
    pushStackElement(): void;
    getVersionId(): number;
    getLineCount(): number;
    getLineContent(lineNumber: number): string;
    getLinesContent(): string[];
    getLineMaxColumn(lineNumber: number): number;
    updateOptions(options: { tabSize?: number; indentSize?: number; insertSpaces?: boolean }): void;
    dispose(): void;
  }
}

declare module "#vscode/editor/common/viewModel/monospaceLineBreaksComputer.ts" {
  import type { ComputedOptions } from "#vscode/editor/common/config/editorOptions.ts";
  export type LineBreaksComputerFactory = object;
  export const MonospaceLineBreaksComputerFactory: {
    create(options: ComputedOptions): LineBreaksComputerFactory;
  };
}

declare module "#vscode/editor/common/cursor/cursorTypeOperations.ts" {
  import type { TextModel } from "#vscode/editor/common/model/textModel.ts";
  import type { Selection } from "#vscode/editor/common/core/selection.ts";
  import type {
    CursorConfiguration,
    EditCommand,
  } from "#vscode/editor/common/viewModel/viewModelImpl.ts";
  export const TypeOperations: {
    tab(config: CursorConfiguration, model: TextModel, selections: Selection[]): EditCommand[];
    indent(config: CursorConfiguration, model: TextModel, selections: Selection[]): EditCommand[];
    outdent(config: CursorConfiguration, model: TextModel, selections: Selection[]): EditCommand[];
  };
}

declare module "#vscode/editor/common/cursor/cursorTypeEditOperations.ts" {
  import type { TextModel } from "#vscode/editor/common/model/textModel.ts";
  import type { Selection } from "#vscode/editor/common/core/selection.ts";
  import type {
    CursorConfiguration,
    EditCommand,
  } from "#vscode/editor/common/viewModel/viewModelImpl.ts";
  export const EnterOperation: {
    lineInsertBefore(
      config: CursorConfiguration,
      model: TextModel,
      selections: Selection[],
    ): EditCommand[];
    lineInsertAfter(
      config: CursorConfiguration,
      model: TextModel,
      selections: Selection[],
    ): EditCommand[];
  };
}

declare module "#vscode/editor/contrib/linesOperations/browser/moveLinesCommand.ts" {
  import type { Selection } from "#vscode/editor/common/core/selection.ts";
  import type { LanguageConfigurationService } from "#vscode/editor/common/languages/languageConfigurationRegistry.ts";
  import type { EditCommand } from "#vscode/editor/common/viewModel/viewModelImpl.ts";
  export const MoveLinesCommand: new (
    selection: Selection,
    isMovingDown: boolean,
    autoIndent: number,
    languageConfigurationService: LanguageConfigurationService,
  ) => EditCommand;
}

declare module "#vscode/editor/contrib/linesOperations/browser/copyLinesCommand.ts" {
  import type { Selection } from "#vscode/editor/common/core/selection.ts";
  import type { EditCommand } from "#vscode/editor/common/viewModel/viewModelImpl.ts";
  export const CopyLinesCommand: new (
    selection: Selection,
    isCopyingDown: boolean,
    noop: boolean,
  ) => EditCommand;
}

declare module "#vscode/editor/contrib/snippet/browser/snippetParser.ts" {
  export class SnippetParser {
    parse(value: string): { toString(): string };
  }
}

declare module "#vscode/editor/common/textModelEditSource.ts" {
  const editSourceBrand: unique symbol;
  export type TextModelEditSource = { readonly [editSourceBrand]: true };
  export const EditSources: {
    unknown(data: { name?: string | null }): TextModelEditSource;
  };
}

declare module "#vscode/editor/common/cursor/cursorDeleteOperations.ts" {
  import type { TextModel } from "#vscode/editor/common/model/textModel.ts";
  import type { Selection } from "#vscode/editor/common/core/selection.ts";
  import type { Range } from "#vscode/editor/common/core/range.ts";
  import type {
    CursorConfiguration,
    EditCommand,
  } from "#vscode/editor/common/viewModel/viewModelImpl.ts";
  export const DeleteOperations: {
    deleteLeft(
      previousEditOperationType: number,
      config: CursorConfiguration,
      model: TextModel,
      selections: Selection[],
      autoClosedCharacters: Range[],
    ): [boolean, EditCommand[]];
    deleteRight(
      previousEditOperationType: number,
      config: CursorConfiguration,
      model: TextModel,
      selections: Selection[],
    ): [boolean, EditCommand[]];
  };
}

declare module "#vscode/editor/common/viewModel/viewModelImpl.ts" {
  import type { Event } from "#vscode/base/common/event.ts";
  import type { IDisposable } from "#vscode/base/common/lifecycle.ts";
  import type { ComputedOptions } from "#vscode/editor/common/config/editorOptions.ts";
  import type { TextModel } from "#vscode/editor/common/model/textModel.ts";
  import type { LineBreaksComputerFactory } from "#vscode/editor/common/viewModel/monospaceLineBreaksComputer.ts";
  import type { LanguageConfigurationService } from "#vscode/editor/common/languages/languageConfigurationRegistry.ts";
  import type { Selection } from "#vscode/editor/common/core/selection.ts";
  import type { Range } from "#vscode/editor/common/core/range.ts";
  const cursorConfigurationBrand: unique symbol;
  const editCommandBrand: unique symbol;
  export type CursorConfiguration = {
    readonly [cursorConfigurationBrand]: true;
    readonly autoIndent: number;
  };
  export type EditCommand = { readonly [editCommandBrand]: true };
  export type EditorConfiguration = {
    readonly options: ComputedOptions;
    readonly onDidChange: Event<never>;
    readonly onDidChangeFast: Event<never>;
    readonly isSimpleWidget: boolean;
    readonly contextMenuId: undefined;
    setViewLineCount(): void;
    setModelLineCount(): void;
    setGlyphMarginDecorationLaneCount(): void;
    setReservedHeight(): void;
    setIsDominatedByLongLines(): void;
    observeContainer(): void;
    updatePixelRatio(): void;
    getRawOptions(): object;
  };
  export type ThemeService = {
    readonly _serviceBrand: undefined;
    getColorTheme(): object;
    readonly onDidColorThemeChange: Event<never>;
  };
  export class ViewModel {
    constructor(
      editorId: number,
      configuration: EditorConfiguration,
      model: TextModel,
      domLineBreaksComputerFactory: LineBreaksComputerFactory,
      monospaceLineBreaksComputerFactory: LineBreaksComputerFactory,
      scheduleAtNextAnimationFrame: (callback: () => void) => IDisposable,
      languageConfigurationService: LanguageConfigurationService,
      themeService: ThemeService,
      attachedView: { setVisibleLines(): void },
      transactionalTarget: { batchChanges(callback: () => void): void },
    );
    readonly cursorConfig: CursorConfiguration;
    setHasFocus(hasFocus: boolean): void;
    type(text: string, source: string): void;
    executeCommands(commands: EditCommand[], source: string): void;
    executeEdits(
      source: string,
      edits: Array<{ range: Range; text: string; forceMoveMarkers: boolean }>,
      cursorStateComputer: () => null,
      reason: import("#vscode/editor/common/textModelEditSource.ts").TextModelEditSource,
    ): void;
    getCursorStates(): ReadonlyArray<{ readonly modelState: { readonly selection: Selection } }>;
    getCursorAutoClosedCharacters(): Range[];
    getPrevEditOperationType(): number;
    setPrevEditOperationType(type: number): void;
    getSelection(): Selection;
    setSelections(source: string, selections: readonly Selection[]): void;
    dispose(): void;
  }
}
