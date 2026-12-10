import { parseLanguageConfiguration } from "./language-configuration.ts";
import type { TestLanguage } from "./protocol.ts";
import {
  encodeLanguageId,
  encodeTokenMetadata,
  registerLanguageConfiguration,
  registerTokenizer,
  StandardTokenType,
} from "./vscode/engine.ts";
import type { IDisposable, LanguageConfiguration, TokenizerState } from "./vscode/engine.ts";

const testPriority = 100;
const registrations = new Map<string, IDisposable[]>();

class RecordedLineState implements TokenizerState {
  readonly nextLine: number;
  constructor(nextLine: number) {
    this.nextLine = nextLine;
  }
  clone() {
    return this;
  }
  equals(other: TokenizerState) {
    return other instanceof RecordedLineState && other.nextLine === this.nextLine;
  }
}

type RecordedLine = NonNullable<TestLanguage["tokens"]>[number];

function encodeSpans(line: RecordedLine | undefined, fallbackLanguage: number) {
  if (!line || line.spans.length === 0)
    return new Uint32Array([0, encodeTokenMetadata(fallbackLanguage, StandardTokenType.other)]);
  const tokens = new Uint32Array(line.spans.length * 2);
  line.spans.forEach(([startColumn, type, languageId], index) => {
    tokens[index * 2] = startColumn;
    tokens[index * 2 + 1] = encodeTokenMetadata(
      encodeLanguageId(languageId),
      StandardTokenType[type],
    );
  });
  return tokens;
}

export function registerTestLanguage(spec: TestLanguage): LanguageConfiguration {
  const configuration = parseLanguageConfiguration(spec.configuration);
  for (const registration of registrations.get(spec.languageId) ?? []) registration.dispose();
  const current = [registerLanguageConfiguration(spec.languageId, configuration, testPriority)];
  registrations.set(spec.languageId, current);
  const recorded = spec.tokens;
  if (recorded) {
    const fallbackLanguage = encodeLanguageId(spec.languageId);
    current.push(
      registerTokenizer(spec.languageId, {
        initialState: new RecordedLineState(0),
        tokenizeLine(text, state) {
          const atState = recorded[state.nextLine];
          const index =
            atState?.text === text
              ? state.nextLine
              : recorded.findIndex((line) => line.text === text);
          return {
            tokens: encodeSpans(recorded[index], fallbackLanguage),
            endState: new RecordedLineState(index >= 0 ? index + 1 : state.nextLine + 1),
          };
        },
      }),
    );
  }
  return configuration;
}
