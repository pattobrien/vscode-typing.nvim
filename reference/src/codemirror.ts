import { readVendored } from "../scripts/upstream.ts";

export type CodeMirrorCase = {
  readonly id: string;
  readonly command: string;
  readonly name: string;
  readonly from: string;
  readonly to: string;
  readonly tabs: boolean;
};

const section = /describe\("(\w+)"/g;
const title = /\bit\(("(?:[^"\\]|\\.)*")/g;
const assertion = /\btest\(\s*("(?:[^"\\]|\\.)*")\s*,\s*("(?:[^"\\]|\\.)*")\s*(,\s*tabs)?\s*\)/g;

function literal(source: string | undefined): string {
  const value: unknown = JSON.parse(source ?? '""');
  if (typeof value !== "string") throw new Error(`${source} is not a string literal`);
  return value;
}

function lastBefore(matches: readonly RegExpExecArray[], index: number) {
  return matches.findLast((match) => match.index < index);
}

export function codeMirrorCases(): CodeMirrorCase[] {
  const source = readVendored("codemirror-lang-markdown", "test/test-commands.ts");
  const sections = [...source.matchAll(section)];
  const titles = [...source.matchAll(title)];
  const ordinals = new Map<string, number>();
  return [...source.matchAll(assertion)].map((match) => {
    const command = lastBefore(sections, match.index)?.[1];
    if (command === undefined) throw new Error(`assertion at ${match.index} is outside a describe`);
    const name = literal(lastBefore(titles, match.index)?.[1]);
    const ordinal = (ordinals.get(command) ?? 0) + 1;
    ordinals.set(command, ordinal);
    return {
      id: `${command} ${String(ordinal).padStart(2, "0")}: ${name}`,
      command,
      name,
      from: literal(match[1]),
      to: literal(match[2]),
      tabs: match[3] !== undefined,
    };
  });
}
