import type Mocha from 'mocha';
import { createHash } from 'node:crypto';
import type {
	AutoClosedState,
	AutoClosingEditStrategy,
	AutoClosingStrategy,
	AutoSurroundStrategy,
	AutoIndentStrategy,
	EditorState,
	JsonValue,
	LineTokens,
	NotReplayableReason,
	Operation,
	RecordedTest,
	Selection,
	StandardTokenType,
	Step,
	TokenQuery,
	Transcript,
	TypingOptions,
} from '../schema/transcript.ts';
import { relativeFile, type Upstream } from './paths.ts';
import { toJson, toPosition, toRange, toSelection, isRangeLike, isSelectionLike, isPositionLike } from './serialize.ts';
import {
	booleanField,
	call,
	field,
	isFunction,
	isRecord,
	numberField,
	stringField,
	vendorClass,
	vendorExport,
	vendorModule,
	type AnyFunction,
	type VendorClass,
} from './vendorModules.ts';

interface Context {
	readonly model: object;
	readonly viewModel: object | null;
	readonly editor: object | null;
}

interface Described {
	readonly context: Context;
	readonly op: Operation;
}

interface CurrentTest {
	readonly file: string;
	readonly fullTitle: string;
	readonly titlePath: readonly string[];
	readonly steps: Step[];
	readonly editors: Set<object>;
	readonly models: Map<object, number>;
	readonly editorIds: Map<object, number>;
	readonly errors: string[];
}

interface ActiveStep {
	readonly queries: TokenQuery[];
	readonly seen: Set<string>;
}

export interface RecordingResult {
	readonly transcripts: ReadonlyMap<string, Transcript>;
	readonly recorderErrors: readonly string[];
}

export interface Recorder {
	attach(runner: Mocha.Runner): void;
	result(): RecordingResult;
}

const tokenTypes: readonly StandardTokenType[] = ['other', 'comment', 'string', 'regex'];
const autoIndentNames: readonly AutoIndentStrategy[] = ['none', 'keep', 'brackets', 'advanced', 'full'];

const insertModeCommands = new Set(['deleteLeft', 'deleteRight', 'tab', 'outdent', 'undo', 'redo', '_moveTo', '_moveToSelect', 'cursorMove']);
const insertModeCommandPatterns: readonly RegExp[] = [
	/^cursor(Left|Right|Up|Down|Home|End|Top|Bottom|PageUp|PageDown|LineStart|LineEnd)(Select)?$/,
	/^cursorWord(Start|End|Accessibility)?(Left|Right)(Select)?$/,
];

function isInsertModeCommand(id: string): boolean {
	return insertModeCommands.has(id) || insertModeCommandPatterns.some(pattern => pattern.test(id));
}

function describeError(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
	return isRecord(value) && isFunction(Reflect.get(value, 'then'));
}

function eolOf(value: unknown): '\n' | '\r\n' {
	return value === 1 ? '\r\n' : '\n';
}

function oneOf<T extends string>(allowed: readonly T[], value: unknown): T {
	const match = allowed.find(candidate => candidate === value);
	if (match === undefined) {
		throw new Error(`unexpected option value ${String(value)}`);
	}
	return match;
}

const autoClosingStrategies: readonly AutoClosingStrategy[] = ['always', 'languageDefined', 'beforeWhitespace', 'never'];
const autoClosingEditStrategies: readonly AutoClosingEditStrategy[] = ['always', 'auto', 'never'];
const autoSurroundStrategies: readonly AutoSurroundStrategy[] = ['languageDefined', 'quotes', 'brackets', 'never'];

const autoClosingStrategy = (value: unknown): AutoClosingStrategy => oneOf(autoClosingStrategies, value);
const autoClosingEditStrategy = (value: unknown): AutoClosingEditStrategy => oneOf(autoClosingEditStrategies, value);
const autoSurroundStrategy = (value: unknown): AutoSurroundStrategy => oneOf(autoSurroundStrategies, value);

function stringOrNull(value: unknown): string | null {
	return typeof value === 'string' ? value : null;
}

function asSelections(value: unknown): Selection[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return value.map(item => {
		if (isSelectionLike(item)) {
			return toSelection(item);
		}
		const range = toRange(item);
		return { anchor: range.start, active: range.end };
	});
}

function selectionFromSetSelection(value: unknown): Selection {
	if (isSelectionLike(value)) {
		return toSelection(value);
	}
	if (isRangeLike(value)) {
		const range = toRange(value);
		return { anchor: range.start, active: range.end };
	}
	throw new Error('setSelection argument is neither a selection nor a range');
}

export async function createRecorder(upstream: Upstream): Promise<Recorder> {
	const codeEditorWidgetModule = await vendorModule('src/vs/editor/browser/widget/codeEditor/codeEditorWidget.ts');
	const testCodeEditorModule = await vendorModule('src/vs/editor/test/browser/testCodeEditor.ts');
	const viewModelModule = await vendorModule('src/vs/editor/common/viewModel/viewModelImpl.ts');
	const textModelModule = await vendorModule('src/vs/editor/common/model/textModel.ts');
	const tokenizationModule = await vendorModule('src/vs/editor/common/model/tokens/tokenizationTextModelPart.ts');
	const coreCommandsModule = await vendorModule('src/vs/editor/browser/coreCommands.ts');
	const editorOptionsModule = await vendorModule('src/vs/editor/common/config/editorOptions.ts');
	const inputModeModule = await vendorModule('src/vs/editor/common/inputMode.ts');
	const registryModule = await vendorModule('src/vs/platform/registry/common/platform.ts');

	const CodeEditorWidget = vendorClass(codeEditorWidgetModule, 'CodeEditorWidget', ['trigger', 'setSelection', 'setSelections', 'setPosition', 'executeEdits', 'executeCommand', 'executeCommands', 'pushUndoStop', 'updateOptions', 'setValue', 'setModel', 'getModel', '_getViewModel', 'getOption']);
	const TestCodeEditor = vendorClass(testCodeEditorModule, 'TestCodeEditor', ['runCommand', 'runAction']);
	const ViewModel = vendorClass(viewModelModule, 'ViewModel', ['type', 'compositionType', 'startComposition', 'endComposition', 'paste', 'cut', 'executeEdits', 'executeCommand', 'executeCommands', 'setSelections', 'setCursorStates', 'restoreCursorState', 'setHiddenAreas', 'getCursorStates', 'getCursorAutoClosedCharacters']);
	const TextModel = vendorClass(textModelModule, 'TextModel', ['applyEdits', 'pushEditOperations', 'setValue', 'setEOL', 'pushEOL', 'undo', 'redo', 'pushStackElement', 'updateOptions', 'detectIndentation', 'setLanguage', 'getLinesContent', 'getEOL', 'getVersionId', 'getLanguageId', 'getOptions', 'getDecorationRange', 'isDisposed']);
	const TokenizationTextModelPart = vendorClass(tokenizationModule, 'TokenizationTextModelPart', ['getLineTokens', 'hasAccurateTokensForLine', 'getTokenTypeIfInsertingCharacter', 'tokenizeLinesAt', 'getLanguageIdAtPosition']);
	const EditorOptions = vendorExport(editorOptionsModule, 'EditorOptions');
	const InputMode = vendorExport(inputModeModule, 'InputMode');
	const Registry = vendorExport(registryModule, 'Registry');

	const isInstance = (value: unknown, cls: VendorClass): value is object => isRecord(value) && cls.prototype.isPrototypeOf(value);

	const editorOptionId = (name: string): number => numberField(field(EditorOptions, name), 'id');
	const editorOptionIds = {
		autoIndentOnPaste: editorOptionId('autoIndentOnPaste'),
		autoIndentOnPasteWithinString: editorOptionId('autoIndentOnPasteWithinString'),
		formatOnType: editorOptionId('formatOnType'),
		formatOnPaste: editorOptionId('formatOnPaste'),
		columnSelection: editorOptionId('columnSelection'),
	};

	let current: CurrentTest | undefined;
	let depth = 0;
	let activeStep: ActiveStep | undefined;
	let snapshotting = false;
	const transcripts = new Map<string, { file: string; configurations: Map<string, JsonValue>; options: Map<string, TypingOptions>; tests: Map<string, RecordedTest> }>();
	const recorderErrors: string[] = [];

	const opaque = (value: object): string | undefined => {
		if (isInstance(value, TextModel)) {
			return 'TextModel';
		}
		if (isInstance(value, ViewModel)) {
			return 'ViewModel';
		}
		if (isInstance(value, CodeEditorWidget)) {
			return 'CodeEditor';
		}
		const constructor: unknown = Reflect.get(value, 'constructor');
		const name = isFunction(constructor) ? constructor.name : '';
		return name.endsWith('Service') ? name : undefined;
	};
	const json = (value: unknown): JsonValue => toJson(value, opaque);

	const viewModelOf = (editor: object): object | null => {
		const viewModel = call(editor, '_getViewModel');
		return isRecord(viewModel) ? viewModel : null;
	};

	const editorForViewModel = (viewModel: object): object | null => {
		for (const editor of current?.editors ?? []) {
			if (viewModelOf(editor) === viewModel) {
				return editor;
			}
		}
		return null;
	};

	const editorForModel = (model: object): object | null => {
		for (const editor of current?.editors ?? []) {
			if (call(editor, 'getModel') === model) {
				return editor;
			}
		}
		return null;
	};

	const editorContext = (editor: object): Context | undefined => {
		current?.editors.add(editor);
		const model = call(editor, 'getModel');
		if (!isRecord(model)) {
			return undefined;
		}
		return { model, viewModel: viewModelOf(editor), editor };
	};

	const viewModelContext = (viewModel: object): Context | undefined => {
		const model = field(viewModel, 'model');
		if (!isRecord(model)) {
			return undefined;
		}
		return { model, viewModel, editor: editorForViewModel(viewModel) };
	};

	const modelContext = (model: object): Context => {
		const editor = editorForModel(model);
		return { model, viewModel: editor === null ? null : viewModelOf(editor), editor };
	};

	const contextFromArgs = (args: readonly unknown[]): Context | undefined => {
		for (const arg of args) {
			if (isInstance(arg, CodeEditorWidget)) {
				return editorContext(arg);
			}
			if (isInstance(arg, ViewModel)) {
				return viewModelContext(arg);
			}
		}
		return undefined;
	};

	const lineTokens = (tokens: unknown, accurate: boolean): LineTokens => {
		const count = Number(call(tokens, 'getCount'));
		const spans: [number, StandardTokenType, string][] = [];
		for (let index = 0; index < count; index++) {
			const type = tokenTypes[Number(call(tokens, 'getStandardTokenType', index))] ?? 'other';
			spans.push([Number(call(tokens, 'getStartOffset', index)), type, String(call(tokens, 'getLanguageId', index))]);
		}
		return { accurate, spans };
	};

	const languageConfigurationService = (context: Context): unknown => {
		if (context.viewModel !== null) {
			return field(field(context.viewModel, 'cursorConfig'), 'languageConfigurationService');
		}
		return field(context.model, '_languageConfigurationService');
	};

	const contentKey = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

	const configurationKey = (file: string, context: Context, languageId: string): string => {
		const service = languageConfigurationService(context);
		const resolved = call(service, 'getLanguageConfiguration', languageId);
		const configuration = json(field(resolved, 'underlyingConfig'));
		const key = contentKey(configuration);
		const transcript = transcriptFor(file);
		if (!transcript.configurations.has(key)) {
			transcript.configurations.set(key, configuration);
		}
		return key;
	};

	const optionsKey = (file: string, context: Context): string | null => {
		const options = typingOptions(context);
		if (options === null) {
			return null;
		}
		const key = contentKey(options);
		const transcript = transcriptFor(file);
		if (!transcript.options.has(key)) {
			transcript.options.set(key, options);
		}
		return key;
	};

	const typingOptions = (context: Context): TypingOptions | null => {
		if (context.viewModel === null || context.editor === null) {
			return null;
		}
		const config = field(context.viewModel, 'cursorConfig');
		const modelOptions = call(context.model, 'getOptions');
		const editorOption = (id: number): boolean => call(context.editor, 'getOption', id) === true;
		const locales = field(config, 'wordSegmenterLocales');
		return {
			tabSize: numberField(config, 'tabSize'),
			indentSize: numberField(config, 'indentSize'),
			insertSpaces: booleanField(config, 'insertSpaces'),
			trimAutoWhitespace: booleanField(modelOptions, 'trimAutoWhitespace'),
			defaultEOL: numberField(modelOptions, 'defaultEOL') === 2 ? 'crlf' : 'lf',
			readOnly: booleanField(config, 'readOnly'),
			stickyTabStops: booleanField(config, 'stickyTabStops'),
			useTabStops: booleanField(config, 'useTabStops'),
			trimWhitespaceOnDelete: booleanField(config, 'trimWhitespaceOnDelete'),
			wordSeparators: stringField(config, 'wordSeparators'),
			wordSegmenterLocales: Array.isArray(locales) ? locales.map(String) : [],
			emptySelectionClipboard: booleanField(config, 'emptySelectionClipboard'),
			multiCursorMergeOverlapping: booleanField(config, 'multiCursorMergeOverlapping'),
			multiCursorPaste: field(config, 'multiCursorPaste') === 'full' ? 'full' : 'spread',
			multiCursorLimit: numberField(config, 'multiCursorLimit'),
			autoClosingBrackets: autoClosingStrategy(field(config, 'autoClosingBrackets')),
			autoClosingComments: autoClosingStrategy(field(config, 'autoClosingComments')),
			autoClosingQuotes: autoClosingStrategy(field(config, 'autoClosingQuotes')),
			autoClosingDelete: autoClosingEditStrategy(field(config, 'autoClosingDelete')),
			autoClosingOvertype: autoClosingEditStrategy(field(config, 'autoClosingOvertype')),
			autoSurround: autoSurroundStrategy(field(config, 'autoSurround')),
			autoIndent: autoIndentNames[numberField(config, 'autoIndent')] ?? 'full',
			autoIndentOnPaste: editorOption(editorOptionIds.autoIndentOnPaste),
			autoIndentOnPasteWithinString: editorOption(editorOptionIds.autoIndentOnPasteWithinString),
			formatOnType: editorOption(editorOptionIds.formatOnType),
			formatOnPaste: editorOption(editorOptionIds.formatOnPaste),
			columnSelection: editorOption(editorOptionIds.columnSelection),
			overtypeOnPaste: booleanField(config, 'overtypeOnPaste'),
			blockCommentStartToken: stringOrNull(field(config, 'blockCommentStartToken')),
		};
	};

	const autoClosed = (context: Context): AutoClosedState | null => {
		if (context.viewModel === null) {
			return null;
		}
		const actions = field(field(context.viewModel, '_cursor'), '_autoClosedActions');
		const characters = call(context.viewModel, 'getCursorAutoClosedCharacters');
		const enclosing = Array.isArray(actions) ? actions.flatMap(action => {
			const ids = field(action, '_autoClosedEnclosingDecorations');
			return Array.isArray(ids) ? ids.map(id => call(context.model, 'getDecorationRange', id)).filter(isRangeLike).map(toRange) : [];
		}) : [];
		return { characters: Array.isArray(characters) ? characters.map(toRange) : [], enclosing };
	};

	const snapshot = (file: string, context: Context): EditorState => {
		snapshotting = true;
		try {
			const model = context.model;
			const lines = call(model, 'getLinesContent');
			if (!Array.isArray(lines)) {
				throw new Error('getLinesContent did not return an array');
			}
			const languageId = String(call(model, 'getLanguageId'));
			const tokenization = field(model, 'tokenization');
			const tokens = lines.map((_, index) => lineTokens(call(tokenization, 'getLineTokens', index + 1), call(tokenization, 'hasAccurateTokensForLine', index + 1) === true));
			const trivial = tokens.every(line => line.accurate && line.spans.length === 1 && line.spans[0]?.[0] === 0 && line.spans[0][1] === 'other' && line.spans[0][2] === languageId);
			const languageIds = new Set([languageId, ...tokens.flatMap(line => line.spans.map(span => span[2]))]);
			const languageConfigurations = Object.fromEntries([...languageIds].sort().map(id => [id, configurationKey(file, context, id)]));
			const modelOptions = call(model, 'getOptions');
			const selections = context.viewModel === null ? null : (() => {
				const states = call(context.viewModel, 'getCursorStates');
				return Array.isArray(states) ? states.map(state => toSelection(field(field(state, 'modelState'), 'selection'))) : [];
			})();
			return {
				versionId: Number(call(model, 'getVersionId')),
				languageId,
				languageConfigurations,
				eol: call(model, 'getEOL') === '\r\n' ? '\r\n' : '\n',
				lines: lines.map(String),
				selections,
				options: optionsKey(file, context),
				modelOptions: {
					tabSize: numberField(modelOptions, 'tabSize'),
					indentSize: numberField(modelOptions, 'indentSize'),
					insertSpaces: booleanField(modelOptions, 'insertSpaces'),
					trimAutoWhitespace: booleanField(modelOptions, 'trimAutoWhitespace'),
					defaultEOL: numberField(modelOptions, 'defaultEOL') === 2 ? 'crlf' : 'lf',
				},
				inputMode: call(InputMode, 'getInputMode') === 'overtype' ? 'overtype' : 'insert',
				autoClosed: autoClosed(context),
				tokens: trivial ? null : tokens,
			};
		} finally {
			snapshotting = false;
		}
	};

	const transcriptFor = (file: string) => {
		let transcript = transcripts.get(file);
		if (transcript === undefined) {
			transcript = { file, configurations: new Map(), options: new Map(), tests: new Map() };
			transcripts.set(file, transcript);
		}
		return transcript;
	};

	const wrapped = new Set<string>();
	const wrappedPrototypes = new WeakMap<object, Set<string>>();

	const wrap = (prototype: object, method: string, describe: (self: object, args: unknown[]) => Described | undefined): void => {
		const done = wrappedPrototypes.get(prototype) ?? new Set<string>();
		if (done.has(method) || !Object.hasOwn(prototype, method)) {
			return;
		}
		done.add(method);
		wrappedPrototypes.set(prototype, done);
		const original: unknown = Reflect.get(prototype, method);
		if (!isFunction(original)) {
			throw new Error(`cannot wrap ${method}`);
		}
		wrapped.add(method);
		const replacement: AnyFunction = function (this: unknown, ...args: unknown[]): unknown {
			const test = current;
			if (test === undefined || depth > 0 || !isRecord(this)) {
				return Reflect.apply(original, this, args);
			}
			let described: Described | undefined;
			let before: EditorState | undefined;
			try {
				described = describe(this, args);
				before = described === undefined ? undefined : snapshot(test.file, described.context);
			} catch (error) {
				test.errors.push(`describe ${method}: ${describeError(error)}`);
				described = undefined;
			}
			if (described === undefined || before === undefined) {
				return Reflect.apply(original, this, args);
			}
			const { context, op } = described;
			const step: ActiveStep = { queries: [], seen: new Set() };
			activeStep = step;
			depth++;
			const finish = (threw: unknown, didThrow: boolean): void => {
				depth--;
				activeStep = undefined;
				try {
					const after = snapshot(test.file, context);
					const model = test.models.get(context.model) ?? test.models.size;
					test.models.set(context.model, model);
					const editor = context.editor === null ? null : test.editorIds.get(context.editor) ?? test.editorIds.size;
					if (context.editor !== null && editor !== null) {
						test.editorIds.set(context.editor, editor);
					}
					const recorded: Step = { model, editor, op, before, after, tokenQueries: step.queries };
					test.steps.push(didThrow ? { ...recorded, threw: describeError(threw) } : recorded);
				} catch (error) {
					test.errors.push(`snapshot after ${op.kind}: ${describeError(error)}`);
				}
			};
			let result: unknown;
			try {
				result = Reflect.apply(original, this, args);
			} catch (error) {
				finish(error, true);
				throw error;
			}
			if (isThenable(result)) {
				return Promise.resolve(result).then(value => {
					finish(undefined, false);
					return value;
				}, (error: unknown) => {
					finish(error, true);
					throw error;
				});
			}
			finish(undefined, false);
			return result;
		};
		Object.defineProperty(prototype, method, { value: replacement, writable: true, configurable: true, enumerable: false });
	};

	const withEditor = (self: object, op: Operation): Described | undefined => {
		const context = editorContext(self);
		return context === undefined ? undefined : { context, op };
	};
	const withViewModel = (self: object, op: Operation): Described | undefined => {
		const context = viewModelContext(self);
		return context === undefined ? undefined : { context, op };
	};
	const withModel = (self: object, op: Operation): Described => ({ context: modelContext(self), op });

	const triggerOp = (source: unknown, handlerId: unknown, payload: unknown): Operation => {
		const text = stringOrNull(field(payload, 'text')) ?? '';
		switch (handlerId) {
			case 'type':
				return { kind: 'type', text, source: stringOrNull(source) };
			case 'compositionStart':
				return { kind: 'compositionStart' };
			case 'compositionEnd':
				return { kind: 'compositionEnd' };
			case 'replacePreviousChar':
				return { kind: 'replacePreviousChar', text, replaceCharCnt: Number(field(payload, 'replaceCharCnt')) };
			case 'compositionType':
				return { kind: 'compositionType', text, replacePrevCharCnt: Number(field(payload, 'replacePrevCharCnt') ?? 0), replaceNextCharCnt: Number(field(payload, 'replaceNextCharCnt') ?? 0), positionDelta: Number(field(payload, 'positionDelta') ?? 0) };
			case 'paste': {
				const multicursorText = field(payload, 'multicursorText');
				return { kind: 'paste', text, pasteOnNewLine: field(payload, 'pasteOnNewLine') === true, multicursorText: Array.isArray(multicursorText) ? multicursorText.map(String) : null, isBlock: field(payload, 'isBlock') === true };
			}
			case 'cut':
				return { kind: 'cut' };
			default:
				return { kind: 'command', id: String(handlerId), args: json(payload) };
		}
	};

	const editorPrototype = CodeEditorWidget.prototype;
	wrap(editorPrototype, 'trigger', (self, [source, handlerId, payload]) => withEditor(self, triggerOp(source, handlerId, payload)));
	wrap(editorPrototype, 'setSelection', (self, [selection]) => withEditor(self, { kind: 'setSelections', selections: [selectionFromSetSelection(selection)] }));
	wrap(editorPrototype, 'setSelections', (self, [selections]) => withEditor(self, { kind: 'setSelections', selections: asSelections(selections) }));
	wrap(editorPrototype, 'setPosition', (self, [position]) => {
		if (!isPositionLike(position) && !isRecord(position)) {
			return undefined;
		}
		const at = toPosition(numberField(position, 'lineNumber'), numberField(position, 'column'));
		return withEditor(self, { kind: 'setSelections', selections: [{ anchor: at, active: at }] });
	});
	wrap(editorPrototype, 'executeEdits', (self, [, edits, endCursorState]) => withEditor(self, { kind: 'executeEdits', edits: json(edits), endCursorState: json(endCursorState) }));
	wrap(editorPrototype, 'executeCommand', (self, [, command]) => withEditor(self, { kind: 'executeCommands', commands: [json(command)] }));
	wrap(editorPrototype, 'executeCommands', (self, [, commands]) => withEditor(self, { kind: 'executeCommands', commands: Array.isArray(commands) ? commands.map(json) : [] }));
	wrap(editorPrototype, 'pushUndoStop', self => withEditor(self, { kind: 'pushUndoStop' }));
	wrap(editorPrototype, 'updateOptions', (self, [options]) => withEditor(self, { kind: 'updateEditorOptions', options: json(options) }));
	wrap(editorPrototype, 'setValue', (self, [value]) => withEditor(self, { kind: 'model.setValue', value: String(value) }));
	wrap(editorPrototype, 'setHiddenAreas', (self, [ranges]) => withEditor(self, { kind: 'setHiddenAreas', ranges: json(ranges) }));

	const setModel: unknown = Reflect.get(editorPrototype, 'setModel');
	if (!isFunction(setModel)) {
		throw new Error('CodeEditorWidget.prototype.setModel is not a function');
	}
	Object.defineProperty(editorPrototype, 'setModel', {
		value: function (this: unknown, ...args: unknown[]): unknown {
			const result = Reflect.apply(setModel, this, args);
			if (isRecord(this)) {
				current?.editors.add(this);
			}
			return result;
		},
		writable: true,
		configurable: true,
		enumerable: false,
	});

	const commandMethods = ['runCoreEditorCommand', 'runEditorCommand', 'run'];
	const unnamedCommandIds = new Map<object, string>();
	const commandId = (command: unknown): string => {
		const id = field(command, 'id');
		return typeof id === 'string' ? id : isRecord(command) ? unnamedCommandIds.get(command) ?? '$unnamed' : '$unnamed';
	};

	wrap(TestCodeEditor.prototype, 'runCommand', (self, [command, args]) => withEditor(self, { kind: 'command', id: commandId(command), args: json(args) }));
	wrap(TestCodeEditor.prototype, 'runAction', (self, [action, args]) => withEditor(self, { kind: 'command', id: commandId(action), args: json(args) }));

	const viewModelPrototype = ViewModel.prototype;
	wrap(viewModelPrototype, 'type', (self, [text, source]) => withViewModel(self, { kind: 'type', text: String(text), source: stringOrNull(source) }));
	wrap(viewModelPrototype, 'compositionType', (self, [text, replacePrevCharCnt, replaceNextCharCnt, positionDelta]) => withViewModel(self, { kind: 'compositionType', text: String(text), replacePrevCharCnt: Number(replacePrevCharCnt), replaceNextCharCnt: Number(replaceNextCharCnt), positionDelta: Number(positionDelta) }));
	wrap(viewModelPrototype, 'startComposition', self => withViewModel(self, { kind: 'compositionStart' }));
	wrap(viewModelPrototype, 'endComposition', self => withViewModel(self, { kind: 'compositionEnd' }));
	wrap(viewModelPrototype, 'paste', (self, [text, pasteOnNewLine, multicursorText, , isBlock]) => withViewModel(self, { kind: 'paste', text: String(text), pasteOnNewLine: pasteOnNewLine === true, multicursorText: Array.isArray(multicursorText) ? multicursorText.map(String) : null, isBlock: isBlock === true }));
	wrap(viewModelPrototype, 'cut', self => withViewModel(self, { kind: 'cut' }));
	wrap(viewModelPrototype, 'executeEdits', (self, [, edits, cursorStateComputer]) => withViewModel(self, { kind: 'executeEdits', edits: json(edits), endCursorState: json(cursorStateComputer) }));
	wrap(viewModelPrototype, 'executeCommand', (self, [command]) => withViewModel(self, { kind: 'executeCommands', commands: [json(command)] }));
	wrap(viewModelPrototype, 'executeCommands', (self, [commands]) => withViewModel(self, { kind: 'executeCommands', commands: Array.isArray(commands) ? commands.map(json) : [] }));
	wrap(viewModelPrototype, 'setSelections', (self, [, selections]) => withViewModel(self, { kind: 'setSelections', selections: asSelections(selections) }));
	wrap(viewModelPrototype, 'setCursorStates', (self, [, , states]) => withViewModel(self, { kind: 'setCursorStates', states: json(states) }));
	wrap(viewModelPrototype, 'restoreCursorState', (self, [states]) => withViewModel(self, { kind: 'restoreCursorState', states: json(states) }));
	wrap(viewModelPrototype, 'setHiddenAreas', (self, [ranges]) => withViewModel(self, { kind: 'setHiddenAreas', ranges: json(ranges) }));

	const modelPrototype = TextModel.prototype;
	wrap(modelPrototype, 'applyEdits', (self, [edits, computeUndoEdits]) => withModel(self, { kind: 'model.applyEdits', edits: json(edits), computeUndoEdits: computeUndoEdits === true }));
	wrap(modelPrototype, 'pushEditOperations', (self, [beforeCursorState, edits, cursorStateComputer]) => withModel(self, { kind: 'model.pushEditOperations', beforeCursorState: json(beforeCursorState), edits: json(edits), cursorStateComputer: json(cursorStateComputer) }));
	wrap(modelPrototype, 'setValue', (self, [value]) => withModel(self, { kind: 'model.setValue', value: typeof value === 'string' ? value : String(json(value)) }));
	wrap(modelPrototype, 'setEOL', (self, [eol]) => withModel(self, { kind: 'model.setEOL', eol: eolOf(eol) }));
	wrap(modelPrototype, 'pushEOL', (self, [eol]) => withModel(self, { kind: 'model.pushEOL', eol: eolOf(eol) }));
	wrap(modelPrototype, 'undo', self => withModel(self, { kind: 'model.undo' }));
	wrap(modelPrototype, 'redo', self => withModel(self, { kind: 'model.redo' }));
	wrap(modelPrototype, 'pushStackElement', self => withModel(self, { kind: 'model.pushStackElement' }));
	wrap(modelPrototype, 'updateOptions', (self, [options]) => withModel(self, { kind: 'model.updateOptions', options: json(options) }));
	wrap(modelPrototype, 'detectIndentation', (self, [defaultInsertSpaces, defaultTabSize]) => withModel(self, { kind: 'model.detectIndentation', defaultInsertSpaces: defaultInsertSpaces === true, defaultTabSize: Number(defaultTabSize) }));
	wrap(modelPrototype, 'setLanguage', (self, [languageIdOrSelection]) => withModel(self, { kind: 'model.setLanguage', languageId: typeof languageIdOrSelection === 'string' ? languageIdOrSelection : String(field(languageIdOrSelection, 'languageId')) }));

	const commandOp = (self: object, args: unknown[]): Described | undefined => {
		const context = contextFromArgs(args);
		if (context === undefined) {
			return undefined;
		}
		const commandArgs = isInstance(args[0], ViewModel) ? args[1] : args[2];
		return { context, op: { kind: 'command', id: commandId(self), args: json(commandArgs) } };
	};
	const wrapCommandChain = (instance: unknown): void => {
		for (let prototype: unknown = Object.getPrototypeOf(Object(instance)); isRecord(prototype) && prototype !== Object.prototype; prototype = Object.getPrototypeOf(prototype)) {
			for (const method of commandMethods) {
				wrap(prototype, method, commandOp);
			}
		}
	};
	for (const namespace of [vendorExport(coreCommandsModule, 'CoreEditingCommands'), vendorExport(coreCommandsModule, 'CoreNavigationCommands')]) {
		if (isRecord(namespace)) {
			for (const [name, value] of Object.entries(namespace)) {
				if (isRecord(value) && isFunction(field(value, 'runEditorCommand'))) {
					if (typeof field(value, 'id') !== 'string') {
						unnamedCommandIds.set(value, name.charAt(0).toLowerCase() + name.slice(1));
					}
					wrapCommandChain(value);
				}
			}
		}
	}
	const contributions = call(Registry, 'as', 'editor.contributions');
	const editorActions = field(contributions, 'editorActions');
	const editorCommands = field(contributions, 'editorCommands');
	for (const command of [...(Array.isArray(editorActions) ? editorActions : []), ...(isRecord(editorCommands) ? Object.values(editorCommands) : [])]) {
		wrapCommandChain(command);
	}

	const tokenizationPrototype = TokenizationTextModelPart.prototype;
	const observeTokens = (method: string, record: (self: object, args: unknown[], result: unknown, versionId: number) => TokenQuery | undefined): void => {
		const original: unknown = Reflect.get(tokenizationPrototype, method);
		if (!isFunction(original)) {
			throw new Error(`TokenizationTextModelPart.prototype.${method} is not a function`);
		}
		Object.defineProperty(tokenizationPrototype, method, {
			value: function (this: unknown, ...args: unknown[]): unknown {
				const result = Reflect.apply(original, this, args);
				const step = activeStep;
				if (step !== undefined && !snapshotting && isRecord(this)) {
					snapshotting = true;
					try {
						const versionId = Number(call(field(this, '_textModel'), 'getVersionId'));
						const query = record(this, args, result, versionId);
						if (query !== undefined) {
							const key = JSON.stringify(query);
							if (!step.seen.has(key)) {
								step.seen.add(key);
								step.queries.push(query);
							}
						}
					} catch (error) {
						current?.errors.push(`token query ${method}: ${describeError(error)}`);
					} finally {
						snapshotting = false;
					}
				}
				return result;
			},
			writable: true,
			configurable: true,
			enumerable: false,
		});
	};
	observeTokens('getLineTokens', (self, [lineNumber], result, versionId) => ({ kind: 'lineTokens', versionId, line: Number(lineNumber) - 1, tokens: lineTokens(result, call(self, 'hasAccurateTokensForLine', lineNumber) === true) }));
	observeTokens('getTokenTypeIfInsertingCharacter', (_, [lineNumber, column, character], result, versionId) => ({ kind: 'tokenTypeIfInsertingCharacter', versionId, position: toPosition(Number(lineNumber), Number(column)), character: String(character), type: tokenTypes[Number(result)] ?? 'other' }));
	observeTokens('tokenizeLinesAt', (_, [lineNumber, lines], result, versionId) => ({ kind: 'tokenizeLinesAt', versionId, line: Number(lineNumber) - 1, lines: Array.isArray(lines) ? lines.map(String) : [], tokens: Array.isArray(result) ? result.map(tokens => lineTokens(tokens, true)) : null }));
	observeTokens('getLanguageIdAtPosition', (_, [lineNumber, column], result, versionId) => ({ kind: 'languageIdAtPosition', versionId, position: toPosition(Number(lineNumber), Number(column)), languageId: String(result) }));

	const reasonsFor = (test: CurrentTest): NotReplayableReason[] => {
		const reasons = new Set<NotReplayableReason>();
		if (test.steps.length === 0) {
			reasons.add('api-only');
		}
		const finishedTargets = new Set<string>();
		const editorsPerModel = new Map<number, Set<number | null>>();
		let previousTarget: string | undefined;
		for (const step of test.steps) {
			const target = `${step.model}:${step.editor ?? ''}`;
			if (target !== previousTarget) {
				if (finishedTargets.has(target)) {
					reasons.add('multi-editor');
				}
				if (previousTarget !== undefined) {
					finishedTargets.add(previousTarget);
				}
				previousTarget = target;
			}
			const editors = editorsPerModel.get(step.model) ?? new Set<number | null>();
			editors.add(step.editor);
			editorsPerModel.set(step.model, editors);
		}
		if ([...editorsPerModel.values()].some(editors => editors.size > 1)) {
			reasons.add('multi-editor');
		}
		for (const step of test.steps) {
			const { op, before, after } = step;
			if ((before.selections?.length ?? 0) > 1 || (after.selections?.length ?? 0) > 1 || (op.kind === 'setSelections' && op.selections.length > 1) || (op.kind === 'paste' && op.multicursorText !== null)) {
				reasons.add('multi-cursor');
			}
			const optionSet = before.options === null ? undefined : transcriptFor(test.file).options.get(before.options);
			if (optionSet?.columnSelection === true || (op.kind === 'paste' && op.isBlock) || (op.kind === 'command' && /columnSelect/i.test(op.id))) {
				reasons.add('column-select');
			}
			switch (op.kind) {
				case 'compositionStart':
				case 'compositionEnd':
				case 'compositionType':
				case 'replacePreviousChar':
					reasons.add('ime-composition');
					break;
				case 'setHiddenAreas':
					reasons.add('hidden-areas');
					break;
				case 'executeCommands':
				case 'executeEdits':
				case 'setCursorStates':
				case 'restoreCursorState':
					reasons.add('raw-command');
					break;
				case 'model.pushEditOperations':
					if (op.cursorStateComputer !== null) {
						reasons.add('raw-command');
					}
					break;
				case 'command':
					if (!isInsertModeCommand(op.id)) {
						reasons.add('non-insert-command');
					}
					break;
				default:
					break;
			}
		}
		return [...reasons].sort();
	};

	const attach = (runner: Mocha.Runner): void => {
		runner.on('test', test => {
			current = { file: relativeFile(test.file), fullTitle: test.fullTitle(), titlePath: test.titlePath(), steps: [], editors: new Set(), models: new Map(), editorIds: new Map(), errors: [] };
		});
		runner.on('pass', test => {
			const finished = current;
			if (finished === undefined || finished.fullTitle !== test.fullTitle()) {
				return;
			}
			if (finished.errors.length > 0) {
				recorderErrors.push(...finished.errors.map(error => `${finished.fullTitle}: ${error}`));
				return;
			}
			const transcript = transcriptFor(finished.file);
			let key = finished.fullTitle;
			for (let index = 2; transcript.tests.has(key); index++) {
				key = `${finished.fullTitle} [${index}]`;
			}
			const reasons = reasonsFor(finished);
			const commands = [...new Set(finished.steps.flatMap(step => step.op.kind === 'command' ? [step.op.id] : []))].sort();
			transcript.tests.set(key, { title: test.title, titlePath: finished.titlePath, replayable: reasons.length === 0, reasons, commands, steps: finished.steps });
		});
		runner.on('test end', () => {
			current = undefined;
		});
	};

	const result = (): RecordingResult => {
		const output = new Map<string, Transcript>();
		for (const [file, transcript] of transcripts) {
			if (transcript.tests.size === 0) {
				continue;
			}
			const configurations = Object.fromEntries([...transcript.configurations.entries()].sort(([a], [b]) => a.localeCompare(b)));
			const options = Object.fromEntries([...transcript.options.entries()].sort(([a], [b]) => a.localeCompare(b)));
			output.set(file, { upstream, file, languageConfigurations: configurations, options, tests: Object.fromEntries(transcript.tests) });
		}
		return { transcripts: output, recorderErrors };
	};

	return { attach, result };
}
