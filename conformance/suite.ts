export type SuiteClass = 'a' | 'b' | 'c';

export interface SuiteFile {
	readonly path: string;
	readonly class: SuiteClass;
	readonly reason: string;
}

export const suiteFiles: readonly SuiteFile[] = [
	{
		path: 'src/vs/editor/test/browser/controller/cursor.test.ts',
		class: 'a',
		reason: 'The typing engine end to end: type, auto-closing pairs, type-over, auto-surround, Enter rules, auto-indent, DeleteLeft/DeleteRight, Tab, paste, composition, undo stops.',
	},
	{
		path: 'src/vs/editor/contrib/indentation/test/browser/indentation.test.ts',
		class: 'a',
		reason: 'Auto-indent on type and on paste across TS, Ruby, PHP, Go, C++, HTML, VB, LaTeX and Lua rules; indent-with-Tab.',
	},
	{
		path: 'src/vs/editor/contrib/indentation/test/browser/indentationLineProcessor.test.ts',
		class: 'a',
		reason: 'How indentation rules ignore brackets inside strings, comments and regexes; feeds auto-indent decisions.',
	},
	{
		path: 'src/vs/editor/test/browser/commands/shiftCommand.test.ts',
		class: 'a',
		reason: 'ShiftCommand is what Tab and Shift+Tab run on a selection: indent and outdent with tabSize, indentSize, insertSpaces and useTabStops.',
	},
	{
		path: 'src/vs/editor/test/common/controller/cursorAtomicMoveOperations.test.ts',
		class: 'a',
		reason: 'Atomic soft-tab positions behind stickyTabStops, which decide how DeleteLeft and cursor moves treat indentation spaces.',
	},
	{
		path: 'src/vs/editor/test/common/modes/supports/characterPair.test.ts',
		class: 'a',
		reason: 'Auto-closing pair rules: notIn token contexts and autoCloseBefore.',
	},
	{
		path: 'src/vs/editor/test/common/modes/supports/onEnter.test.ts',
		class: 'a',
		reason: 'onEnterRules and bracket-based Enter actions (Indent, IndentOutdent, Outdent, appendText, removeText).',
	},
	{
		path: 'src/vs/editor/test/common/modes/supports/electricCharacter.test.ts',
		class: 'a',
		reason: 'Electric characters: re-indenting a line when a closing bracket is typed.',
	},
	{
		path: 'src/vs/editor/test/common/modes/supports/richEditBrackets.test.ts',
		class: 'a',
		reason: 'Bracket search inside tokens that electric characters and Enter rules rely on.',
	},
	{
		path: 'src/vs/editor/test/common/modes/languageConfiguration.test.ts',
		class: 'a',
		reason: 'StandardAutoClosingPairConditional notIn semantics and language configuration merge priorities.',
	},
	{
		path: 'src/vs/editor/test/browser/controller/cursorMoveCommand.test.ts',
		class: 'b',
		reason: 'The cursorMove command: navigation, not text entry.',
	},
	{
		path: 'src/vs/editor/contrib/wordOperations/test/browser/wordOperations.test.ts',
		class: 'b',
		reason: 'deleteWordLeft/Right (Ctrl+Backspace, Ctrl+Delete) and word moves; editing keys outside the core typing engine.',
	},
	{
		path: 'src/vs/editor/test/browser/commands/trimTrailingWhitespaceCommand.test.ts',
		class: 'b',
		reason: 'Trim-trailing-whitespace command used on save; trimAutoWhitespace itself is covered by cursor.test.ts.',
	},
	{
		path: 'src/vs/editor/contrib/comment/test/browser/lineCommentCommand.test.ts',
		class: 'b',
		reason: 'Toggle line comment from the language configuration comments; an editing command, not typing.',
	},
	{
		path: 'src/vs/editor/contrib/comment/test/browser/blockCommentCommand.test.ts',
		class: 'b',
		reason: 'Toggle block comment; an editing command, not typing.',
	},
	{
		path: 'src/vs/editor/contrib/linesOperations/test/browser/linesOperations.test.ts',
		class: 'b',
		reason: 'Line commands: delete all left/right, join, transpose, insert line above/below, indent/outdent lines.',
	},
	{
		path: 'src/vs/editor/contrib/linesOperations/test/browser/moveLinesCommand.test.ts',
		class: 'b',
		reason: 'Move lines up/down, including auto-indent of moved lines from indentationRules.',
	},
	{
		path: 'src/vs/editor/contrib/linesOperations/test/browser/copyLinesCommand.test.ts',
		class: 'b',
		reason: 'Duplicate lines up/down.',
	},
	{
		path: 'src/vs/editor/contrib/linesOperations/test/browser/sortLinesCommand.test.ts',
		class: 'c',
		reason: 'Sorting lines has no typing behaviour.',
	},
	{
		path: 'src/vs/editor/test/browser/controller/columnSelectionPaste.test.ts',
		class: 'c',
		reason: 'Column selection and multi-cursor paste distribution.',
	},
	{
		path: 'src/vs/editor/test/browser/commands/sideEditing.test.ts',
		class: 'c',
		reason: 'How selections react to API edits (executeEdits from extensions) touching the cursor, not keystrokes.',
	},
	{
		path: 'src/vs/editor/test/common/modes/supports/tokenization.test.ts',
		class: 'c',
		reason: 'TextMate theme matching and token font CSS: rendering.',
	},
	{
		path: 'src/vs/editor/test/common/languages/defaultDocumentColorsComputer.test.ts',
		class: 'c',
		reason: 'Color decorator detection: rendering.',
	},
];

export const recordedClasses: readonly SuiteClass[] = ['a', 'b'];
