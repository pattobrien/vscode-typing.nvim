import { readdirSync } from "node:fs";
import { join } from "node:path";
import Mocha from "mocha";
import { languageFeatureTestsRoot } from "./build.ts";

type CaseResult = { title: string; state: "passed" | "failed" | "pending"; error?: string };

const mocha = new Mocha({ ui: "tdd", color: false, reporter: "dot" });
for (const file of readdirSync(languageFeatureTestsRoot)
  .filter((name) => name.endsWith(".test.cjs"))
  .sort()) {
  mocha.addFile(join(languageFeatureTestsRoot, file));
}
await mocha.loadFilesAsync();
const cases = await new Promise<CaseResult[]>((resolve) => {
  const results: CaseResult[] = [];
  const runner = mocha.run(() => resolve(results));
  runner.on("pass", (test) => results.push({ title: test.fullTitle(), state: "passed" }));
  runner.on("pending", (test) => results.push({ title: test.fullTitle(), state: "pending" }));
  runner.on("fail", (test, error: Error) =>
    results.push({ title: test.fullTitle(), state: "failed", error: error.message }),
  );
});
console.log(JSON.stringify(cases));
