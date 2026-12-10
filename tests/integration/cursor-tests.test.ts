import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { cursorTestOutcomes } from "../fixtures/scenarios/outcomes.ts";
import { startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";
import { pass, testWithOutcome } from "../support/outcomes.ts";
import {
  cursorTestBuffer,
  cursorTestGroups,
  cursorTestName,
  cursorTestSetup,
  expected,
  outcome,
  replayStep,
} from "../support/scenarios.ts";
import type { ReplayMode } from "../support/scenarios.ts";

const modes: ReplayMode[] = ["keys", "batch"];

test("every cursor test outcome names a recorded step", () => {
  const ids = new Set(
    cursorTestGroups()
      .flat()
      .map((scenario) => scenario.id),
  );
  expect(Object.keys(cursorTestOutcomes).filter((id) => !ids.has(id))).toEqual([]);
});

describe.each(modes)("vscode cursor.test.ts scenarios typed as %s", (mode) => {
  let nvim: Nvim;
  beforeAll(async () => {
    nvim = await startNvim();
    for (const language of cursorTestSetup.languages) await nvim.registerTestLanguage(language);
  });
  afterAll(async () => {
    await nvim.quit();
  });

  describe.each(cursorTestGroups().map((steps) => [cursorTestName(steps[0]!), steps] as const))(
    "%s",
    (_, steps) => {
      beforeAll(async () => {
        await nvim.open(cursorTestBuffer(steps[0]!));
        await nvim.insertMode();
      });

      for (const scenario of steps) {
        testWithOutcome(scenario.id, cursorTestOutcomes[scenario.id] ?? pass, async () => {
          const result = await replayStep(nvim, scenario, mode);
          expect(outcome(scenario, result)).toEqual(expected(scenario));
        });
      }
    },
  );
});
