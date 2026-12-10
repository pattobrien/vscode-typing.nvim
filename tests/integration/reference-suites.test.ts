import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { readVendored } from "../../reference/scripts/upstream.ts";
import { codeMirrorCases } from "../../reference/src/codemirror.ts";
import { intellijCases, intellijSources } from "../../reference/src/intellij.ts";
import { codeMirrorOutcomes, intellijOutcomes } from "../fixtures/reference/outcomes.ts";
import { startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";
import { testWithOutcome } from "../support/outcomes.ts";
import {
  codeMirrorSkips,
  intellijSkips,
  replayCodeMirror,
  replayIntellij,
} from "../support/reference.ts";
import type { ReferenceOutcome, ReferenceSkip } from "../support/reference.ts";
import { structureOn } from "../support/structure.ts";

function replaySuite<Case extends { readonly id: string }>(
  name: string,
  cases: readonly Case[],
  outcomes: Record<string, ReferenceOutcome>,
  skips: (testCase: Case) => ReferenceSkip[],
  replay: (nvim: Nvim, testCase: Case) => Promise<string[]>,
) {
  describe(`${name} replayed through Neovim with markdown.structure on`, () => {
    test("the outcome table lists every case exactly once", () => {
      expect(Object.keys(outcomes).toSorted()).toEqual(cases.map(({ id }) => id).toSorted());
    });

    test("not-replayable outcomes carry the reasons the cases give, and only for cases that give one", () => {
      const disagreements = cases.flatMap((testCase) => {
        const outcome = outcomes[testCase.id];
        const listed = outcome?.outcome === "not-replayable" ? outcome.reasons : [];
        return JSON.stringify(listed) === JSON.stringify(skips(testCase)) ? [] : [testCase.id];
      });
      expect(disagreements).toEqual([]);
    });

    let nvim: Nvim;
    beforeAll(async () => {
      nvim = await startNvim(structureOn);
    });
    afterAll(async () => {
      await nvim.quit();
    });

    for (const testCase of cases) {
      const outcome = outcomes[testCase.id];
      if (!outcome) throw new Error(`${testCase.id} has no outcome`);
      testWithOutcome(testCase.id, outcome, async () => {
        expect(await replay(nvim, testCase)).toEqual([]);
      });
    }
  });
}

const codeMirror = codeMirrorCases();
const intellij = intellijCases();

test("the CodeMirror extractor finds every assertion in the vendored file", () => {
  const source = readVendored("codemirror-lang-markdown", "test/test-commands.ts");
  expect(codeMirror).toHaveLength(source.match(/^\s+test\(/gm)?.length ?? 0);
  expect(codeMirror).toHaveLength(57);
});

test("the IntelliJ extractor finds every @Test method in the vendored classes", () => {
  const annotations = intellijSources.reduce(
    (sum, path) =>
      sum + (readVendored("intellij-community", path).match(/^\s*@Test\s*$/gm)?.length ?? 0),
    0,
  );
  expect(intellij).toHaveLength(annotations);
  expect(intellij).toHaveLength(96);
});

replaySuite(
  "CodeMirror lang-markdown commands",
  codeMirror,
  codeMirrorOutcomes,
  codeMirrorSkips,
  replayCodeMirror,
);
replaySuite(
  "IntelliJ Markdown list and Enter handlers",
  intellij,
  intellijOutcomes,
  intellijSkips,
  replayIntellij,
);
