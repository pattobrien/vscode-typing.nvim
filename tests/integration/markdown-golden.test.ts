import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { z } from "zod";
import { markdownOutcomes } from "../fixtures/markdown/outcomes.ts";
import { repoRoot, startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";
import { testWithOutcome } from "../support/outcomes.ts";
import { Scenario, expected, goldenBuffer, outcome, replayStep } from "../support/scenarios.ts";
import type { ReplayMode } from "../support/scenarios.ts";

const scenarios = z
  .array(Scenario)
  .parse(JSON.parse(readFileSync(path.join(repoRoot, "markdown", "golden.json"), "utf8")));

const modes: ReplayMode[] = ["keys", "batch"];

test("the outcome table lists every markdown scenario exactly once", () => {
  expect(Object.keys(markdownOutcomes).toSorted()).toEqual(
    scenarios.map((scenario) => scenario.id).toSorted(),
  );
});

describe.each(modes)("markdown golden scenarios typed as %s", (mode) => {
  let nvim: Nvim;
  beforeAll(async () => {
    nvim = await startNvim();
  });
  afterAll(async () => {
    await nvim.quit();
  });

  for (const scenario of scenarios) {
    const scenarioOutcome = markdownOutcomes[scenario.id];
    if (!scenarioOutcome) throw new Error(`${scenario.id} has no outcome`);
    testWithOutcome(scenario.id, scenarioOutcome, async () => {
      await nvim.open(goldenBuffer(scenario));
      await nvim.insertMode();
      const result = await replayStep(nvim, scenario, mode);
      expect(outcome(scenario, result)).toEqual(expected(scenario));
    });
  }
});
