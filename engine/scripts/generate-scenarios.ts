import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { TestLanguage } from "../src/protocol.ts";
import type { Session } from "../src/session.ts";
import { registerTestLanguage } from "../src/test-language.ts";
import {
  loadEngineLanguages,
  openSession,
  repoRoot as root,
  runScenario,
} from "./scenario-runner.ts";
const fixturesDir = path.join(root, "tests", "fixtures", "scenarios");

const Upstream = z.object({ repository: z.string(), tag: z.string(), commit: z.string() });
const upstream = Upstream.parse(
  JSON.parse(readFileSync(path.join(root, "conformance", "upstream.json"), "utf8")),
);

const Position = z.tuple([z.number(), z.number()]);

const Snapshot = z.object({
  lines: z.array(z.string()),
  cursor: Position,
});
type Snapshot = z.infer<typeof Snapshot>;

const Expectation = z
  .object({
    cursor: Position.optional(),
    line: z.tuple([z.number(), z.string()]).optional(),
    line2: z.tuple([z.number(), z.string()]).optional(),
    value: z.string().optional(),
  })
  .loose();

const Scenario = z
  .object({
    id: z.string(),
    lang: z.string(),
    note: z.string(),
    before: Snapshot.safeExtend({ anchor: Position.optional() }),
    keys: z.array(z.string()),
    after: Snapshot,
    expected: Expectation.optional(),
  })
  .loose();
type Scenario = z.infer<typeof Scenario>;

const CursorTestSetup = z.object({
  languages: z.array(TestLanguage),
  modelOptions: z.record(
    z.string(),
    z.object({ tabSize: z.number(), indentSize: z.number(), insertSpaces: z.boolean() }),
  ),
});

const Manifest = z
  .object({ files: z.record(z.string(), z.record(z.string(), z.unknown())) })
  .loose();

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(path.join(fixturesDir, file), "utf8"));
}

function meetsExpectation(after: Snapshot, expected: Scenario["expected"]) {
  if (!expected) return true;
  const lineHolds = (line: [number, string] | undefined) =>
    line === undefined || after.lines[line[0] - 1] === line[1];
  const cursorHolds =
    expected.cursor === undefined ||
    (after.cursor[0] === expected.cursor[0] - 1 && after.cursor[1] === expected.cursor[1] - 1);
  const valueHolds = expected.value === undefined || after.lines.join("\n") === expected.value;
  return cursorHolds && valueHolds && lineHolds(expected.line) && lineHolds(expected.line2);
}

const changes: string[] = [];

function regenerate(scenario: Scenario, after: Snapshot): Scenario {
  if (JSON.stringify(after) !== JSON.stringify(scenario.after))
    changes.push(`${scenario.id}: ${JSON.stringify(scenario.after)} -> ${JSON.stringify(after)}`);
  return scenario.expected === undefined
    ? { ...scenario, after }
    : { ...scenario, after, pass: meetsExpectation(after, scenario.expected) };
}

const languages = await loadEngineLanguages();

const golden = z.array(Scenario).parse(readJson("golden.json"));
const goldenOut: Scenario[] = [];
for (const scenario of golden) {
  await languages.ensureTokenizer(scenario.lang);
  const session = openSession(scenario.lang, scenario.before.lines, {
    tabSize: 2,
    indentSize: 2,
    insertSpaces: true,
  });
  goldenOut.push(regenerate(scenario, await runScenario(session, scenario)));
}

const setup = CursorTestSetup.parse(readJson("cursor-test-setup.json"));
for (const language of setup.languages) registerTestLanguage(language);

const cursorTests = z.array(Scenario).parse(readJson("cursor-tests.json"));
const sessions = new Map<string, Session>();
const cursorTestsOut: Scenario[] = [];
for (const scenario of cursorTests) {
  const group = scenario.id.replace(/-step-\d+$/, "");
  let session = sessions.get(group);
  if (!session) {
    const options = setup.modelOptions[scenario.note.replace(/ \[[^\]]*\]$/, "")];
    if (!options) throw new Error(`no model options for ${scenario.note}`);
    session = openSession(scenario.lang, scenario.before.lines, options);
    sessions.set(group, session);
  }
  cursorTestsOut.push(regenerate(scenario, await runScenario(session, scenario)));
}

function write(file: string, scenarios: Scenario[]) {
  const text = `${JSON.stringify(scenarios, null, 2)}\n`;
  writeFileSync(path.join(fixturesDir, file), text);
  return createHash("sha256").update(text).digest("hex");
}

const manifest = Manifest.parse(readJson("manifest.json"));
const producedBy = "engine/scripts/generate-scenarios.ts";
const regenerated = {
  ...manifest,
  engine: { source: "conformance/vendor/vscode", tag: upstream.tag, vscodeCommit: upstream.commit },
  files: {
    ...manifest.files,
    "golden.json": {
      ...manifest.files["golden.json"],
      sha256: write("golden.json", goldenOut),
      producedBy,
    },
    "cursor-tests.json": {
      ...manifest.files["cursor-tests.json"],
      sha256: write("cursor-tests.json", cursorTestsOut),
      producedBy,
    },
  },
};
writeFileSync(path.join(fixturesDir, "manifest.json"), `${JSON.stringify(regenerated, null, 2)}\n`);

for (const change of changes) console.log(change);
console.log(`${goldenOut.length + cursorTestsOut.length} scenarios, ${changes.length} changed`);
