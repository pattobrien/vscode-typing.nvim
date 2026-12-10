import path from "node:path";
import { loadLanguages } from "../src/languages.ts";
import { EngineKey } from "../src/protocol.ts";
import { createSession, handleKey, replaceAll } from "../src/session.ts";
import type { Session } from "../src/session.ts";
import { utf16ToByte } from "../src/text.ts";
import type { ModelOptions } from "../src/vscode/engine.ts";

export const repoRoot = path.resolve(import.meta.dirname, "..", "..");

export type Position = readonly [number, number];
export type Snapshot = { lines: string[]; cursor: [number, number] };
export type ScenarioInput = {
  id: string;
  before: { lines: readonly string[]; cursor: Position; anchor?: Position | undefined };
  keys: readonly string[];
};

export function loadEngineLanguages() {
  return loadLanguages(
    path.join(repoRoot, "engine", "languages"),
    path.join(repoRoot, "node_modules", "vscode-oniguruma", "release", "onig.wasm"),
  );
}

function engineKey(key: string) {
  return EngineKey.parse(key === "<Enter>" ? "<CR>" : key);
}

let nextBuffer = 1;

export function openSession(
  lang: string,
  lines: readonly string[],
  modelOptions: Omit<ModelOptions, "trimAutoWhitespace">,
) {
  return createSession({
    buf: nextBuffer++,
    languageId: lang,
    tick: 0,
    lines: [...lines],
    modelOptions: { ...modelOptions, trimAutoWhitespace: true },
    editorOptions: {},
  });
}

function bytePosition(session: Session, [row, character]: Position) {
  return { row, byteCol: utf16ToByte(session.lines[row] ?? "", character) };
}

export async function runScenario(session: Session, scenario: ScenarioInput): Promise<Snapshot> {
  if (JSON.stringify(session.lines) !== JSON.stringify(scenario.before.lines))
    replaceAll(session, scenario.before.lines);
  let cursor: Position = scenario.before.cursor;
  let anchor = scenario.before.anchor;
  for (const key of scenario.keys) {
    const reply = await handleKey(session, {
      tick: session.tick,
      cursor: bytePosition(session, cursor),
      anchor: anchor && bytePosition(session, anchor),
      key: engineKey(key),
    });
    if ("resync" in reply) throw new Error(`${scenario.id}: engine asked for a resync`);
    const { lineNumber, column } = session.editor.cursor();
    cursor = [lineNumber - 1, column - 1];
    anchor = undefined;
  }
  return { lines: session.lines.slice(), cursor: [cursor[0], cursor[1]] };
}
