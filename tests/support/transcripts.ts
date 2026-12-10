import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { repoRoot } from "./nvim.ts";

const transcriptsDir = path.join(repoRoot, "conformance", "transcripts");

export const Position = z.object({ line: z.number().int(), column: z.number().int() });
export type Position = z.infer<typeof Position>;

export const Selection = z.object({ anchor: Position, active: Position });
export type Selection = z.infer<typeof Selection>;

const TokenSpan = z.tuple([
  z.number().int(),
  z.enum(["other", "comment", "string", "regex"]),
  z.string(),
]);
const LineTokens = z.object({ accurate: z.boolean(), spans: z.array(TokenSpan) });
export type LineTokens = z.infer<typeof LineTokens>;

export const NotReplayableReason = z.enum([
  "api-only",
  "multi-cursor",
  "multi-editor",
  "column-select",
  "ime-composition",
  "hidden-areas",
  "raw-command",
  "non-insert-command",
]);
export type NotReplayableReason = z.infer<typeof NotReplayableReason>;

const AutoClosingStrategy = z.enum(["always", "languageDefined", "beforeWhitespace", "never"]);
const AutoClosingEditStrategy = z.enum(["always", "auto", "never"]);

export const TypingOptions = z
  .object({
    tabSize: z.number(),
    indentSize: z.number(),
    insertSpaces: z.boolean(),
    trimAutoWhitespace: z.boolean(),
    readOnly: z.boolean(),
    stickyTabStops: z.boolean(),
    useTabStops: z.boolean(),
    trimWhitespaceOnDelete: z.boolean(),
    wordSeparators: z.string(),
    emptySelectionClipboard: z.boolean(),
    autoClosingBrackets: AutoClosingStrategy,
    autoClosingComments: AutoClosingStrategy,
    autoClosingQuotes: AutoClosingStrategy,
    autoClosingDelete: AutoClosingEditStrategy,
    autoClosingOvertype: AutoClosingEditStrategy,
    autoSurround: z.enum(["languageDefined", "quotes", "brackets", "never"]),
    autoIndent: z.enum(["none", "keep", "brackets", "advanced", "full"]),
    autoIndentOnPaste: z.boolean(),
    formatOnType: z.boolean(),
    formatOnPaste: z.boolean(),
    columnSelection: z.boolean(),
    overtypeOnPaste: z.boolean(),
  })
  .loose();
export type TypingOptions = z.infer<typeof TypingOptions>;

export const EditorState = z.object({
  versionId: z.number(),
  languageId: z.string(),
  languageConfigurations: z.record(z.string(), z.string()),
  eol: z.enum(["\n", "\r\n"]),
  lines: z.array(z.string()),
  selections: z.array(Selection).nullable(),
  options: z.string().nullable(),
  modelOptions: z.object({
    tabSize: z.number(),
    indentSize: z.number(),
    insertSpaces: z.boolean(),
    trimAutoWhitespace: z.boolean(),
  }),
  inputMode: z.enum(["insert", "overtype"]),
  tokens: z.array(LineTokens).nullable(),
});
export type EditorState = z.infer<typeof EditorState>;

const Json = z.json();

const Edit = z.object({
  range: z.object({ start: Position, end: Position }),
  text: z.string().nullable(),
});
export type Edit = z.infer<typeof Edit>;

export const Operation = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("type"), text: z.string(), source: z.string().nullable() }),
  z.object({ kind: z.literal("compositionStart") }),
  z.object({ kind: z.literal("compositionEnd") }),
  z.object({ kind: z.literal("compositionType"), text: z.string() }).loose(),
  z.object({ kind: z.literal("replacePreviousChar"), text: z.string() }).loose(),
  z.object({
    kind: z.literal("paste"),
    text: z.string(),
    pasteOnNewLine: z.boolean(),
    multicursorText: z.array(z.string()).nullable(),
    isBlock: z.boolean(),
  }),
  z.object({ kind: z.literal("cut") }),
  z.object({ kind: z.literal("command"), id: z.string(), args: Json }),
  z.object({ kind: z.literal("executeCommands"), commands: z.array(Json) }),
  z.object({ kind: z.literal("executeEdits"), edits: Json, endCursorState: Json }),
  z.object({ kind: z.literal("setSelections"), selections: z.array(Selection) }),
  z.object({ kind: z.literal("setCursorStates"), states: Json }),
  z.object({ kind: z.literal("restoreCursorState"), states: Json }),
  z.object({ kind: z.literal("pushUndoStop") }),
  z.object({ kind: z.literal("setHiddenAreas"), ranges: Json }),
  z.object({ kind: z.literal("updateEditorOptions"), options: z.record(z.string(), Json) }),
  z.object({
    kind: z.literal("model.applyEdits"),
    edits: z.array(Edit),
    computeUndoEdits: z.boolean(),
  }),
  z.object({
    kind: z.literal("model.pushEditOperations"),
    beforeCursorState: Json,
    edits: z.array(Edit),
    cursorStateComputer: Json,
  }),
  z.object({ kind: z.literal("model.setValue"), value: z.string() }),
  z.object({ kind: z.literal("model.setEOL"), eol: z.enum(["\n", "\r\n"]) }),
  z.object({ kind: z.literal("model.pushEOL"), eol: z.enum(["\n", "\r\n"]) }),
  z.object({ kind: z.literal("model.undo") }),
  z.object({ kind: z.literal("model.redo") }),
  z.object({ kind: z.literal("model.pushStackElement") }),
  z.object({ kind: z.literal("model.updateOptions"), options: z.record(z.string(), Json) }),
  z.object({
    kind: z.literal("model.detectIndentation"),
    defaultInsertSpaces: z.boolean(),
    defaultTabSize: z.number(),
  }),
  z.object({ kind: z.literal("model.setLanguage"), languageId: z.string() }),
]);
export type Operation = z.infer<typeof Operation>;

export const LineTokensQuery = z.object({
  kind: z.literal("lineTokens"),
  versionId: z.number(),
  line: z.number(),
  tokens: LineTokens,
});

export const InsertionTokenQuery = z.object({
  kind: z.literal("tokenTypeIfInsertingCharacter"),
  versionId: z.number(),
  position: Position,
  character: z.string(),
  type: z.enum(["other", "comment", "string", "regex"]),
});

const TokenQuery = z.union([
  LineTokensQuery,
  InsertionTokenQuery,
  z.object({ kind: z.string() }).loose(),
]);

export const Step = z.object({
  model: z.number(),
  editor: z.number().nullable(),
  op: Operation,
  before: EditorState,
  after: EditorState,
  tokenQueries: z.array(TokenQuery),
});
export type Step = z.infer<typeof Step>;

export const RecordedTest = z.object({
  title: z.string(),
  titlePath: z.array(z.string()),
  replayable: z.boolean(),
  reasons: z.array(NotReplayableReason),
  commands: z.array(z.string()),
  steps: z.array(Step),
});
export type RecordedTest = z.infer<typeof RecordedTest>;

export const Transcript = z.object({
  file: z.string(),
  languageConfigurations: z.record(z.string(), Json),
  options: z.record(z.string(), TypingOptions),
  tests: z.record(z.string(), RecordedTest),
});
export type Transcript = z.infer<typeof Transcript>;

const IndexEntry = z.object({
  replayable: z.boolean(),
  reasons: z.array(NotReplayableReason),
  steps: z.number(),
});

export const ApplicabilityIndex = z.object({
  files: z.record(z.string(), z.record(z.string(), IndexEntry)),
});

export function readIndex() {
  return ApplicabilityIndex.parse(
    JSON.parse(readFileSync(path.join(transcriptsDir, "index.json"), "utf8")),
  );
}

export function readTranscript(file: string): Transcript {
  const json = path.join(transcriptsDir, file.replace(/\.ts$/, ".json"));
  return Transcript.parse(JSON.parse(readFileSync(json, "utf8")));
}
