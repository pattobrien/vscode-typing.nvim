import { readdirSync } from "node:fs";
import { join } from "node:path";
import Mocha from "mocha";
import { z } from "zod";
import { loadEngineLanguages, openSession } from "../../engine/scripts/scenario-runner.ts";
import {
  activateListEditing,
  onDidChangeSetting,
  setDocumentProvider,
  settingValue,
} from "../src/index.ts";
import { upstreamTestsRoot } from "./build.ts";

const languages = await loadEngineLanguages();
await languages.ensureTokenizer("markdown");

function modelOptions() {
  const tabSize = z.number().int().parse(settingValue("editor.tabSize"));
  return {
    tabSize,
    indentSize: tabSize,
    insertSpaces: z.boolean().parse(settingValue("editor.insertSpaces")),
  };
}

setDocumentProvider(() => {
  const session = openSession("markdown", [""], modelOptions());
  onDidChangeSetting(() =>
    session.editor.updateModelOptions({ ...modelOptions(), trimAutoWhitespace: true }),
  );
  if (!session.listEditing) throw new Error("markdown sessions have list editing");
  return session.listEditing.host;
});
activateListEditing();

const mocha = new Mocha({ ui: "tdd", color: false, reporter: "dot" });
for (const file of readdirSync(upstreamTestsRoot)
  .filter((name) => name.endsWith(".test.cjs"))
  .sort()) {
  mocha.addFile(join(upstreamTestsRoot, file));
}
await mocha.loadFilesAsync();
const stats = await new Promise<Mocha.Stats | undefined>((resolve) => {
  const runner = mocha.run(() => resolve(runner.stats));
});
console.log(
  JSON.stringify({
    passes: stats?.passes ?? 0,
    failures: stats?.failures ?? 0,
    pending: stats?.pending ?? 0,
  }),
);
process.exitCode = stats && stats.failures === 0 ? 0 : 1;
