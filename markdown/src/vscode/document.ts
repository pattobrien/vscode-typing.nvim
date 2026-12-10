import type { Host } from "../host.ts";
import { Position, Range, Uri } from "./types.ts";

export type TextLine = {
  readonly lineNumber: number;
  readonly text: string;
  readonly range: Range;
  readonly rangeIncludingLineBreak: Range;
  readonly firstNonWhitespaceCharacterIndex: number;
  readonly isEmptyOrWhitespace: boolean;
};

export type TextDocument = ReturnType<typeof createTextDocument>;

export function createTextDocument(host: Host, uri: Uri) {
  const lineCount = () => host.lineCount();

  function lineAt(lineOrPosition: number | Position): TextLine {
    const line = typeof lineOrPosition === "number" ? lineOrPosition : lineOrPosition.line;
    if (line < 0 || line >= lineCount() || !Number.isInteger(line))
      throw new Error("Illegal value for `line`");
    const text = host.lineText(line);
    const firstNonWhitespaceCharacterIndex = /^(\s*)/.exec(text)?.[1]?.length ?? 0;
    const isLast = line === lineCount() - 1;
    return {
      lineNumber: line,
      text,
      range: new Range(line, 0, line, text.length),
      rangeIncludingLineBreak: isLast
        ? new Range(line, 0, line, text.length)
        : new Range(line, 0, line + 1, 0),
      firstNonWhitespaceCharacterIndex,
      isEmptyOrWhitespace: firstNonWhitespaceCharacterIndex === text.length,
    };
  }

  function validatePosition(position: Position): Position {
    const last = lineCount() - 1;
    if (position.line > last) return new Position(last, host.lineText(last).length);
    const length = host.lineText(position.line).length;
    return position.character > length ? new Position(position.line, length) : position;
  }

  function validateRange(range: Range): Range {
    const start = validatePosition(range.start);
    const end = validatePosition(range.end);
    return start === range.start && end === range.end ? range : new Range(start, end);
  }

  function lines(): string[] {
    return Array.from({ length: lineCount() }, (_, line) => host.lineText(line));
  }

  function getText(range?: Range): string {
    const eol = host.eol();
    if (range === undefined) return lines().join(eol);
    const { start, end } = validateRange(range);
    if (start.line === end.line)
      return host.lineText(start.line).slice(start.character, end.character);
    const middle = lines().slice(start.line + 1, end.line);
    const first = host.lineText(start.line).slice(start.character);
    const last = host.lineText(end.line).slice(0, end.character);
    return [first, ...middle, last].join(eol);
  }

  function offsetAt(position: Position): number {
    const { line, character } = validatePosition(position);
    const eolLength = host.eol().length;
    let offset = character;
    for (let index = 0; index < line; index++) offset += host.lineText(index).length + eolLength;
    return offset;
  }

  function positionAt(offset: number): Position {
    const eolLength = host.eol().length;
    let remaining = Math.max(0, Math.floor(offset));
    for (let line = 0; line < lineCount(); line++) {
      const length = host.lineText(line).length;
      if (remaining <= length || line === lineCount() - 1)
        return new Position(line, Math.min(remaining, length));
      remaining -= length + eolLength;
    }
    return new Position(0, 0);
  }

  return {
    uri,
    fileName: uri.fsPath,
    isUntitled: false,
    get languageId() {
      return host.languageId;
    },
    get version() {
      return host.version();
    },
    get lineCount() {
      return lineCount();
    },
    get eol() {
      return host.eol() === "\n" ? 1 : 2;
    },
    lineAt,
    getText,
    offsetAt,
    positionAt,
    validatePosition,
    validateRange,
  };
}
