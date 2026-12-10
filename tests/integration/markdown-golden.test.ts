import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { z } from "zod";
import { markdownOutcomes } from "../fixtures/markdown/outcomes.ts";
import { structureDifferences } from "../fixtures/markdown/structure-differences.ts";
import type { StructureDifference } from "../fixtures/markdown/structure-differences.ts";
import { repoRoot, startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";
import { testWithOutcome } from "../support/outcomes.ts";
import { Scenario, expected, goldenBuffer, outcome, replayStep } from "../support/scenarios.ts";
import type { ReplayMode } from "../support/scenarios.ts";
import { structureOn } from "../support/structure.ts";

const scenarios = z
  .array(Scenario)
  .parse(JSON.parse(readFileSync(path.join(repoRoot, "markdown", "golden.json"), "utf8")));

const modes: ReplayMode[] = ["keys", "batch"];

test("the outcome table lists every markdown scenario exactly once", () => {
  expect(Object.keys(markdownOutcomes).toSorted()).toEqual(
    scenarios.map((scenario) => scenario.id).toSorted(),
  );
});

test("every intended structure difference names a scenario and changes its result", () => {
  const unchanged = Object.entries(structureDifferences).filter(([id, difference]) => {
    const scenario = scenarios.find((candidate) => candidate.id === id);
    return !scenario || JSON.stringify(scenario.after) === JSON.stringify(difference.after);
  });
  expect(unchanged).toEqual([]);
});

function replayScenarios(
  mode: ReplayMode,
  options: Record<string, unknown>,
  differences: Record<string, StructureDifference>,
) {
  let nvim: Nvim;
  beforeAll(async () => {
    nvim = await startNvim(options);
  });
  afterAll(async () => {
    await nvim.quit();
  });

  for (const scenario of scenarios) {
    const scenarioOutcome = markdownOutcomes[scenario.id];
    if (!scenarioOutcome) throw new Error(`${scenario.id} has no outcome`);
    const after = differences[scenario.id]?.after ?? scenario.after;
    testWithOutcome(scenario.id, scenarioOutcome, async () => {
      await nvim.open(goldenBuffer(scenario));
      await nvim.insertMode();
      const result = await replayStep(nvim, scenario, mode);
      expect(outcome(scenario, result)).toEqual(expected({ ...scenario, after }));
    });
  }
}

describe.each(modes)("markdown golden scenarios typed as %s", (mode) => {
  replayScenarios(mode, {}, {});
});

describe.each(modes)("markdown golden scenarios typed as %s with markdown.structure on", (mode) => {
  replayScenarios(mode, structureOn, structureDifferences);
});
