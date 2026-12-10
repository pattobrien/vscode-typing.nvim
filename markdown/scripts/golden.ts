import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  loadEngineLanguages,
  openSession,
  runScenario,
} from "../../engine/scripts/scenario-runner.ts";
import { goldenInputs } from "./golden-scenarios.ts";
import { packageRoot } from "./upstream.ts";

const languages = await loadEngineLanguages();
await languages.ensureTokenizer("markdown");

const ids = new Set<string>();
const scenarios = [];
for (const input of goldenInputs) {
  if (ids.has(input.id)) throw new Error(`duplicate golden id ${input.id}`);
  ids.add(input.id);
  const session = openSession("markdown", input.before.lines, {
    tabSize: 2,
    indentSize: 2,
    insertSpaces: true,
  });
  const before = { lines: [...input.before.lines], cursor: input.before.cursor };
  const after = await runScenario(session, { id: input.id, before, keys: input.keys });
  scenarios.push({
    id: input.id,
    lang: "markdown",
    note: input.note,
    before,
    keys: input.keys,
    after,
  });
}
writeFileSync(join(packageRoot, "golden.json"), `${JSON.stringify(scenarios, null, 2)}\n`);
console.log(`wrote ${scenarios.length} scenarios to golden.json`);
