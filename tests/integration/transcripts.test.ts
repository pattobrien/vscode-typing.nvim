import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { transcriptOutcomes } from "../fixtures/transcripts/outcomes.ts";
import { startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";
import { testWithOutcome } from "../support/outcomes.ts";
import { replayTest } from "../support/replay.ts";
import { readIndex, readTranscript } from "../support/transcripts.ts";

const index = readIndex();

test("the outcome table lists every recorded test exactly once", () => {
  const recorded = Object.entries(index.files).flatMap(([file, tests]) =>
    Object.keys(tests).map((title) => `${file} :: ${title}`),
  );
  const listed = Object.entries(transcriptOutcomes).flatMap(([file, tests]) =>
    Object.keys(tests).map((title) => `${file} :: ${title}`),
  );
  expect(listed.toSorted()).toEqual(recorded.toSorted());
});

test("not-replayable outcomes carry the index reasons, and only for tests the index rules out", () => {
  const disagreements = Object.entries(index.files).flatMap(([file, tests]) =>
    Object.entries(tests).flatMap(([title, entry]) => {
      const outcome = transcriptOutcomes[file]?.[title];
      const listedReasons = outcome?.outcome === "not-replayable" ? outcome.reasons : [];
      return JSON.stringify(listedReasons) === JSON.stringify(entry.reasons)
        ? []
        : [
            `${file} :: ${title}: listed ${JSON.stringify(listedReasons)}, index ${JSON.stringify(entry.reasons)}`,
          ];
    }),
  );
  expect(disagreements).toEqual([]);
});

describe.each(Object.keys(index.files))("VS Code %s replayed through Neovim", (file) => {
  const transcript = readTranscript(file);
  const outcomes = transcriptOutcomes[file] ?? {};
  let nvim: Nvim;
  beforeAll(async () => {
    nvim = await startNvim();
  });
  afterAll(async () => {
    await nvim.quit();
  });

  for (const [title, recorded] of Object.entries(transcript.tests)) {
    const outcome = outcomes[title];
    if (!outcome) throw new Error(`${file} :: ${title} has no outcome`);
    testWithOutcome(title, outcome, async () => {
      expect(await replayTest(nvim, transcript, recorded)).toEqual([]);
    });
  }
});
