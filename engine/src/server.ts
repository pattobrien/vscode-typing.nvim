import type { Languages } from "./languages.ts";
import { handlePaste } from "./paste-url.ts";
import {
  CloseParams,
  CommitParams,
  CursorParams,
  KeyParams,
  LinesParams,
  MirrorParams,
  OpenParams,
  OptionsParams,
  PasteParams,
  RegisterTestLanguageParams,
  ResetParams,
  TickParams,
} from "./protocol.ts";
import type { createRpc } from "./rpc.ts";
import {
  createSession,
  disposeSession,
  handleKey,
  linesMatch,
  replaceAll,
  replaceLines,
  syncCursor,
  utf16Column,
} from "./session.ts";
import type { Session } from "./session.ts";
import { registerTestLanguage } from "./test-language.ts";
import { selectTriggerCharacters, triggerCharacters, withEmbedded } from "./triggers.ts";
import { effectiveLanguageConfiguration, isRegisteredLanguage } from "./vscode/engine.ts";
import type { EditorOptions } from "./vscode/engine.ts";

type Rpc = ReturnType<typeof createRpc>;

const luaCallback = (fn: string) => `return require("vscode_typing.helper").${fn}(...)`;

const warmupBudgetMs = 4;
const warmupStepLines = 100;

export function createServer(rpc: Rpc, languages: Languages) {
  const sessions = new Map<number, Session>();
  const stats = { keys: 0, resyncs: 0, mismatches: 0, errors: 0 };

  const callLua = (fn: string, ...args: unknown[]) =>
    rpc.notify("nvim_exec_lua", [luaCallback(fn), args]);

  function warmUp(session: Session) {
    const step = () => {
      if (sessions.get(session.buf) !== session) return;
      const lineCount = session.editor.lineCount();
      const deadline = performance.now() + warmupBudgetMs;
      let line = Math.min(warmupStepLines, lineCount);
      while (line < lineCount && session.editor.hasTokens(line))
        line = Math.min(line + warmupStepLines, lineCount);
      while (!session.editor.hasTokens(lineCount) && performance.now() < deadline) {
        session.editor.tokenize(line);
        line = Math.min(line + warmupStepLines, lineCount);
      }
      if (!session.editor.hasTokens(lineCount)) setImmediate(step);
    };
    step();
  }

  async function open(params: unknown[]) {
    const [buf, tick, languageId, lines, modelOptions, editorOptions] = OpenParams.parse(params);
    if (!isRegisteredLanguage(languageId))
      return callLua("on_open_failed", buf, "unknown-language");
    if (lines.some((line) => line.includes("\r")))
      return callLua("on_open_failed", buf, "carriage-return");
    await languages.ensureTokenizer(languageId);
    const previous = sessions.get(buf);
    if (previous) disposeSession(previous);
    const { trimAutoWhitespace, ...viewOptions } = editorOptions;
    const session = createSession({
      buf,
      languageId,
      tick,
      lines,
      modelOptions: { ...modelOptions, trimAutoWhitespace: trimAutoWhitespace ?? true },
      editorOptions: viewOptions satisfies EditorOptions,
    });
    sessions.set(buf, session);
    warmUp(session);
    session.listEditing?.prepare();
    const configuration = effectiveLanguageConfiguration(languageId);
    const embedded = languages.embeddedLanguages(languageId).map(effectiveLanguageConfiguration);
    callLua(
      "on_opened",
      buf,
      withEmbedded(triggerCharacters, configuration, embedded),
      withEmbedded(selectTriggerCharacters, configuration, embedded),
      session.listEditing !== undefined,
    );
  }

  async function key(params: unknown[]) {
    const [id, buf, tick, row, col, engineKey, { anchor, ui, structure }] = KeyParams.parse(params);
    const session = sessions.get(buf);
    if (!session) return callLua("resolve", id, { resync: true });
    stats.keys++;
    try {
      const reply = await handleKey(session, {
        tick,
        cursor: { row, byteCol: col },
        anchor: anchor && { row: anchor[0], byteCol: anchor[1] },
        key: engineKey,
        ui,
        structure,
      });
      if ("resync" in reply) stats.resyncs++;
      callLua("resolve", id, reply);
    } catch (error) {
      stats.errors++;
      session.stale = true;
      callLua("resolve", id, {
        error: error instanceof Error ? (error.stack ?? error.message) : String(error),
      });
    }
  }

  async function paste(params: unknown[]) {
    const [id, buf, tick, start, end, text] = PasteParams.parse(params);
    const session = sessions.get(buf);
    if (!session) return callLua("resolve", id, { resync: true });
    try {
      const reply = await handlePaste(session, {
        tick,
        start: { row: start[0], byteCol: start[1] },
        end: { row: end[0], byteCol: end[1] },
        text,
      });
      if ("resync" in reply) stats.resyncs++;
      callLua("resolve", id, reply);
    } catch (error) {
      stats.errors++;
      callLua("resolve", id, {
        error: error instanceof Error ? (error.stack ?? error.message) : String(error),
      });
    }
  }

  const notifications: Record<string, (params: unknown[]) => unknown> = {
    open,
    key,
    paste,
    lines(params) {
      const [buf, tick, first, last, lines, typing] = LinesParams.parse(params);
      const session = sessions.get(buf);
      if (!session) return;
      session.tick = tick;
      if (session.stale) return;
      replaceLines(session, first, last, lines);
      if (!linesMatch(session, first, lines, session.lines.length)) session.stale = true;
      if (typing !== false) session.editor.setEditType(typing);
    },
    tick(params) {
      const [buf, tick] = TickParams.parse(params);
      const session = sessions.get(buf);
      if (session) session.tick = tick;
    },
    commit(params) {
      const [buf, tick, first, lines, lineCount] = CommitParams.parse(params);
      const session = sessions.get(buf);
      if (!session) return;
      session.tick = tick;
      if (!linesMatch(session, first, lines, lineCount)) {
        stats.mismatches++;
        session.stale = true;
      }
    },
    cursor(params) {
      const [buf, row, col] = CursorParams.parse(params);
      const session = sessions.get(buf);
      if (!session || session.stale || session.lines[row] === undefined) return;
      syncCursor(session, { line: row, character: utf16Column(session, row, col) });
    },
    options(params) {
      const [buf, modelOptions] = OptionsParams.parse(params);
      const session = sessions.get(buf);
      if (!session) return;
      session.modelOptions = { ...modelOptions, trimAutoWhitespace: session.trimAutoWhitespace };
      session.editor.updateModelOptions(session.modelOptions);
    },
    reset(params) {
      const [buf, tick, lines] = ResetParams.parse(params);
      const session = sessions.get(buf);
      if (!session) return;
      stats.resyncs++;
      replaceAll(session, lines);
      session.tick = tick;
      session.stale = !linesMatch(session, 0, lines, lines.length);
    },
    close(params) {
      const [buf] = CloseParams.parse(params);
      const session = sessions.get(buf);
      if (session) disposeSession(session);
      sessions.delete(buf);
    },
  };

  const requests: Record<string, (params: unknown[]) => unknown> = {
    register_test_language(params) {
      const [spec] = RegisterTestLanguageParams.parse(params);
      registerTestLanguage(spec);
      return { triggers: triggerCharacters(effectiveLanguageConfiguration(spec.languageId)) };
    },
    mirror(params) {
      const [buf] = MirrorParams.parse(params);
      const session = sessions.get(buf);
      if (!session) return null;
      return { lines: session.editor.linesContent(), mirror: session.lines, stale: session.stale };
    },
    stats: () => {
      const warming = [...sessions.values()]
        .filter((session) => !session.editor.hasTokens(session.editor.lineCount()))
        .map((session) => session.buf);
      return {
        ...stats,
        sessions: sessions.size,
        warming: warming.length,
        warmingBuffers: warming,
        rss: process.memoryUsage().rss,
      };
    },
  };

  return {
    notification(method: string, params: unknown[]) {
      const handler = notifications[method];
      if (!handler) throw new Error(`unknown notification ${method}`);
      return handler(params);
    },
    request(method: string, params: unknown[]) {
      const handler = requests[method];
      if (!handler) throw new Error(`unknown request ${method}`);
      return handler(params);
    },
  };
}
