import { z } from "zod";

const BufferId = z.number().int();
const Tick = z.number().int();
const Lines = z.array(z.string());

export const ModelOptions = z.object({
  tabSize: z.number().int().positive(),
  indentSize: z.number().int().positive(),
  insertSpaces: z.boolean(),
});

const AutoClosingStrategy = z.enum(["always", "languageDefined", "beforeWhitespace", "never"]);
const AutoClosingEditStrategy = z.enum(["always", "auto", "never"]);

export const EditorOptions = z
  .object({
    autoClosingBrackets: AutoClosingStrategy,
    autoClosingQuotes: AutoClosingStrategy,
    autoClosingComments: AutoClosingStrategy,
    autoClosingDelete: AutoClosingEditStrategy,
    autoClosingOvertype: AutoClosingEditStrategy,
    autoSurround: z.enum(["languageDefined", "quotes", "brackets", "never"]),
    autoIndent: z.enum(["none", "keep", "brackets", "advanced", "full"]),
    useTabStops: z.boolean(),
    stickyTabStops: z.boolean(),
    trimWhitespaceOnDelete: z.boolean(),
    trimAutoWhitespace: z.boolean(),
    wordSeparators: z.string(),
  })
  .partial();

export const EngineKey = z.union([
  z.enum(["<CR>", "<BS>", "<Del>", "<Tab>", "<S-Tab>", "<OpenBelow>", "<OpenAbove>"]),
  z.string().length(1),
  z.string().length(2),
]);

export const OpenParams = z.tuple([BufferId, Tick, z.string(), Lines, ModelOptions, EditorOptions]);
export const EditType = z.union([
  z.literal(0),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
]);

export const LinesParams = z.tuple([
  BufferId,
  Tick,
  z.number().int(),
  z.number().int(),
  Lines,
  z.union([z.literal(false), EditType]),
]);
export const TickParams = z.tuple([BufferId, Tick]);
export const CommitParams = z.tuple([BufferId, Tick, z.number().int(), Lines, z.number().int()]);
export const CursorParams = z.tuple([BufferId, z.number().int(), z.number().int()]);
export const OptionsParams = z.tuple([BufferId, ModelOptions]);
export const ResetParams = z.tuple([BufferId, Tick, Lines]);
export const CloseParams = z.tuple([BufferId]);
const BytePosition = z.tuple([z.number().int(), z.number().int()]);

const UiState = z
  .object({
    suggestWidgetVisible: z.boolean(),
    inSnippetMode: z.boolean(),
    editorReadonly: z.boolean(),
    vimMode: z.enum(["Insert", "Replace", "Normal"]),
  })
  .partial();

export const Structure = z.object({
  view: z.object({ first: z.number().int(), prefixes: z.array(z.number().int()) }).optional(),
  itemLast: z.number().int().optional(),
  edits: z
    .array(z.object({ first: z.number().int(), last: z.number().int(), lines: Lines }))
    .optional(),
  cursor: BytePosition.optional(),
});

const KeyExtras = z.object({
  anchor: BytePosition.optional(),
  ui: UiState.optional(),
  structure: Structure.optional(),
});

export const KeyParams = z.tuple([
  z.number().int(),
  BufferId,
  Tick,
  z.number().int(),
  z.number().int(),
  EngineKey,
  KeyExtras,
]);
export const PasteParams = z.tuple([
  z.number().int(),
  BufferId,
  Tick,
  BytePosition,
  BytePosition,
  z.string(),
]);
export const MirrorParams = z.tuple([BufferId]);

const SerializedRegExp = z.object({ source: z.string(), flags: z.string() });

export const TokenType = z.enum(["other", "comment", "string", "regex"]);

export const TestLanguage = z.object({
  languageId: z.string(),
  configuration: z.record(z.string(), z.unknown()),
  tokens: z
    .array(
      z.object({
        text: z.string(),
        spans: z.array(z.tuple([z.number().int(), TokenType, z.string()])),
      }),
    )
    .optional(),
});

export const RegisterTestLanguageParams = z.tuple([TestLanguage]);

export type TestLanguage = z.infer<typeof TestLanguage>;
export type SerializedRegExp = z.infer<typeof SerializedRegExp>;
export type EngineKey = z.infer<typeof EngineKey>;
export type Structure = z.infer<typeof Structure>;
