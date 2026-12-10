import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { repoRoot } from "../support/nvim.ts";

const Summary = z.object({ passes: z.number(), failures: z.number(), pending: z.number() });

test("Markdown All in One's own list and blockquote tests pass on the engine host", async () => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "--import",
      "./conformance/harness/hooks.ts",
      path.join("markdown", "scripts", "test-upstream.ts"),
    ],
    { cwd: repoRoot },
  );
  const summary = Summary.parse(JSON.parse(stdout.trim().split("\n").at(-1) ?? ""));
  expect(summary).toEqual({ passes: 59, failures: 0, pending: 0 });
});
