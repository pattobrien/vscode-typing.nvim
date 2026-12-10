import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";
import {
  expected,
  goldenBuffer,
  goldenScenarios,
  outcome,
  replayStep,
} from "../support/scenarios.ts";
import type { ReplayMode } from "../support/scenarios.ts";

const modes: ReplayMode[] = ["keys", "batch"];

describe.each(modes)("golden scenarios typed as %s", (mode) => {
  let nvim: Nvim;
  beforeAll(async () => {
    nvim = await startNvim();
  });
  afterAll(async () => {
    await nvim.quit();
  });

  test.each(goldenScenarios.map((scenario) => [scenario.id, scenario] as const))(
    "%s",
    async (_, scenario) => {
      await nvim.open(goldenBuffer(scenario));
      await nvim.insertMode();
      const result = await replayStep(nvim, scenario, mode);
      expect(outcome(scenario, result)).toEqual(expected(scenario));
    },
  );
});
