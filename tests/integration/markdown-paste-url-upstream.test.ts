import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { beforeAll, expect, test } from "vite-plus/test";
import { z } from "zod";
import { pasteUrlOutcomes } from "../fixtures/markdown/paste-url-outcomes.ts";
import { repoRoot } from "../support/nvim.ts";
import { testWithOutcome } from "../support/outcomes.ts";

const Case = z.object({
  title: z.string(),
  state: z.enum(["passed", "failed", "pending"]),
  error: z.string().optional(),
});

const results = new Map<string, z.infer<typeof Case>>();
beforeAll(async () => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "--import",
      "./conformance/harness/hooks.ts",
      path.join("markdown", "scripts", "test-language-features.ts"),
    ],
    { cwd: repoRoot },
  );
  for (const result of z.array(Case).parse(JSON.parse(stdout.trim().split("\n").at(-1) ?? "")))
    results.set(result.title, result);
});

test("the outcome table lists every upstream paste URL test exactly once", () => {
  expect(Object.keys(pasteUrlOutcomes).toSorted()).toEqual([...results.keys()].toSorted());
});

for (const [title, outcome] of Object.entries(pasteUrlOutcomes)) {
  testWithOutcome(title, outcome, async () => {
    expect(results.get(title)).toEqual({ title, state: "passed" });
  });
}
