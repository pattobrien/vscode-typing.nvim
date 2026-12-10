import { test } from "vite-plus/test";
import type { NotReplayableReason } from "./transcripts.ts";

export type ExpectedFailCategory =
  | "vim-undo-cursor"
  | "native-typing"
  | "external-edit-cursor"
  | "paste"
  | "overtype"
  | "eol-undo"
  | "editor-options-change"
  | "listener-edit"
  | "unrecorded-tokens";

export type OutcomeOf<Category extends string, Reason extends string> =
  | { readonly outcome: "pass" }
  | {
      readonly outcome: "expected-fail";
      readonly category: Category;
      readonly reason: string;
    }
  | { readonly outcome: "not-replayable"; readonly reasons: readonly Reason[] };

export type Outcome = OutcomeOf<ExpectedFailCategory, NotReplayableReason>;

export const pass = { outcome: "pass" } as const satisfies Outcome;

export function testWithOutcome(
  name: string,
  outcome: OutcomeOf<string, string>,
  body: () => Promise<void>,
) {
  switch (outcome.outcome) {
    case "pass":
      return test(name, body);
    case "expected-fail":
      return test.fails(`${name} [expected-fail ${outcome.category}: ${outcome.reason}]`, body);
    case "not-replayable":
      return test.skip(`${name} [not-replayable: ${outcome.reasons.join(", ")}]`, body);
  }
}
