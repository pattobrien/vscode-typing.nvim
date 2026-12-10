import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { luaJson, vimKey } from "./nvim.ts";
import type { BufferSpec, EditorState, MirrorState, Nvim } from "./nvim.ts";

const fixturesDir = path.join(import.meta.dirname, "..", "fixtures", "scenarios");

const Snapshot = z.object({
  lines: z.array(z.string()),
  cursor: z.tuple([z.number(), z.number()]),
});

export const Scenario = z.object({
  id: z.string(),
  lang: z.string(),
  note: z.string(),
  before: Snapshot.extend({ anchor: z.tuple([z.number(), z.number()]).optional() }),
  keys: z.array(z.string()),
  after: Snapshot,
});
export type Scenario = z.infer<typeof Scenario>;

const ModelOptions = z.object({
  tabSize: z.number(),
  indentSize: z.number(),
  insertSpaces: z.boolean(),
});

const CursorTestSetup = z.object({
  languages: z.array(z.object({ languageId: z.string() }).loose()),
  modelOptions: z.record(z.string(), ModelOptions),
});

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(path.join(fixturesDir, file), "utf8"));
}

export const goldenScenarios = z.array(Scenario).parse(readJson("golden.json"));
export const cursorTestScenarios = z.array(Scenario).parse(readJson("cursor-tests.json"));
export const cursorTestSetup = CursorTestSetup.parse(readJson("cursor-test-setup.json"));

export function cursorTestName(scenario: Scenario): string {
  return scenario.note.replace(/ \[[^\]]*\]$/, "");
}

export function cursorTestGroups(): Scenario[][] {
  const groups = new Map<string, Scenario[]>();
  for (const scenario of cursorTestScenarios) {
    const test = scenario.id.replace(/-step-\d+$/, "");
    groups.set(test, [...(groups.get(test) ?? []), scenario]);
  }
  return [...groups.values()];
}

export function goldenBuffer(scenario: Scenario): BufferSpec {
  return {
    filetype: scenario.lang,
    language: scenario.lang,
    lines: scenario.before.lines,
    tabSize: 2,
    indentSize: 2,
    insertSpaces: true,
  };
}

export function cursorTestBuffer(scenario: Scenario): BufferSpec {
  const options = cursorTestSetup.modelOptions[cursorTestName(scenario)];
  if (!options) throw new Error(`no model options for ${scenario.note}`);
  return {
    filetype: scenario.lang,
    language: scenario.lang,
    lines: scenario.before.lines,
    ...options,
  };
}

export type ReplayMode = "keys" | "batch";

export type ReplayResult = { state: EditorState; mirrorFailures: string[] };

export function mirrorFailures(mirror: MirrorState, label: string): string[] {
  const failures: string[] = [];
  if (!mirror.mirror) return [`${label}: no mirror`];
  if (mirror.mirror.stale) failures.push(`${label}: mirror stale`);
  if (mirror.stats.mismatches > 0)
    failures.push(`${label}: ${mirror.stats.mismatches} commit mismatches so far`);
  if (mirror.stats.errors > 0)
    failures.push(`${label}: ${mirror.stats.errors} engine errors so far`);
  if (JSON.stringify(mirror.mirror.lines) !== JSON.stringify(mirror.buffer))
    failures.push(`${label}: model differs from buffer`);
  if (JSON.stringify(mirror.mirror.mirror) !== JSON.stringify(mirror.buffer))
    failures.push(`${label}: mirror differs from buffer`);
  return failures;
}

export async function typeKeys(nvim: Nvim, keys: string[], mode: ReplayMode): Promise<string[]> {
  const failures: string[] = [];
  if (mode === "batch") {
    await nvim.input(keys.map(vimKey).join(""));
    return mirrorFailures(await nvim.mirror(), "after batch");
  }
  for (const [index, key] of keys.entries()) {
    await nvim.input(vimKey(key));
    failures.push(...mirrorFailures(await nvim.mirror(), `after key ${index} ${key}`));
  }
  return failures;
}

export async function replayStep(
  nvim: Nvim,
  scenario: Scenario,
  mode: ReplayMode,
): Promise<ReplayResult> {
  const current = await nvim.state();
  if (JSON.stringify(current.lines) !== JSON.stringify(scenario.before.lines)) {
    await nvim.lua(`vim.api.nvim_buf_set_lines(0, 0, -1, true, ${luaJson(scenario.before.lines)})`);
  }
  const { anchor, cursor } = scenario.before;
  const placed = await nvim.state();
  if (anchor) {
    await nvim.lua("T.use_select_mode()");
    await nvim.place(anchor[0], anchor[1]);
    await nvim.input(
      String(await nvim.lua(`return T.motion_keys(${cursor[0]}, ${cursor[1]}, true)`)),
    );
  } else if (placed.cursor[0] !== cursor[0] || placed.cursor[1] !== cursor[1]) {
    await nvim.place(cursor[0], cursor[1]);
  }
  const mirrorFailures = await typeKeys(nvim, scenario.keys, mode);
  return { state: await nvim.state(), mirrorFailures };
}

export function outcome(scenario: Scenario, result: ReplayResult) {
  return {
    lines: result.state.lines,
    cursor: result.state.cursor,
    mode: result.state.mode,
    mirror: result.mirrorFailures,
  };
}

export function expected(scenario: Scenario) {
  return { lines: scenario.after.lines, cursor: scenario.after.cursor, mode: "i", mirror: [] };
}
