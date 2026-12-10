import { diffArrays } from "diff";
import {
  characterCount,
  commonPrefixLength,
  commonSuffixLength,
  graphemeBoundaryAtOrAfter,
  graphemeBoundaryAtOrBefore,
  minimalReplacement,
  utf16ToByte,
} from "./text.ts";

export type Cursor = { line: number; character: number };

export type RemoteEdit =
  | { kind: "text"; row: number; startCol: number; endCol: number; text: string }
  | { kind: "lines"; start: number; end: number; lines: string[] };

export type Segment = {
  before: readonly string[];
  after: readonly string[];
  undoStopBefore: boolean;
};

export type Translation = { keys: string; remoteEdits: RemoteEdit[] };

type Hunk = { beforeStart: number; beforeEnd: number; afterStart: number; afterEnd: number };

const breakUndo = "<C-G>u";

export function remoteEditKeys(index: number): string {
  return `<Cmd>lua require("vscode_typing.transaction").apply_remote(${index})<CR>`;
}

export function literalKeys(text: string): string {
  let keys = "";
  for (const character of text) {
    if (character === "\n") keys += "<CR>";
    else if (character === "\t") keys += "<C-V><Tab>";
    else if (character === "<") keys += "<lt>";
    else if (character < " " || character === "\x7f") keys += `<C-V>${character}`;
    else keys += character;
  }
  return keys;
}

function lineHunks(before: readonly string[], after: readonly string[]): Hunk[] {
  let top = 0;
  while (top < before.length && top < after.length && before[top] === after[top]) top++;
  let bottom = 0;
  while (
    bottom < before.length - top &&
    bottom < after.length - top &&
    before[before.length - 1 - bottom] === after[after.length - 1 - bottom]
  ) {
    bottom++;
  }
  const beforeBlock = before.slice(top, before.length - bottom);
  const afterBlock = after.slice(top, after.length - bottom);
  if (beforeBlock.length === 0 && afterBlock.length === 0) return [];
  if (beforeBlock.length <= 1 || afterBlock.length <= 1) {
    return splitEqualHunk(before, after, {
      beforeStart: top,
      beforeEnd: before.length - bottom,
      afterStart: top,
      afterEnd: after.length - bottom,
    });
  }
  const hunks: Hunk[] = [];
  let beforeLine = top;
  let afterLine = top;
  let open: Hunk | undefined;
  for (const change of diffArrays(beforeBlock, afterBlock)) {
    const count = change.value.length;
    if (!change.added && !change.removed) {
      if (open) hunks.push(open);
      open = undefined;
      beforeLine += count;
      afterLine += count;
      continue;
    }
    open ??= {
      beforeStart: beforeLine,
      beforeEnd: beforeLine,
      afterStart: afterLine,
      afterEnd: afterLine,
    };
    if (change.removed) beforeLine += count;
    else afterLine += count;
    open.beforeEnd = beforeLine;
    open.afterEnd = afterLine;
  }
  if (open) hunks.push(open);
  return hunks.flatMap((hunk) => splitEqualHunk(before, after, hunk));
}

function splitEqualHunk(before: readonly string[], after: readonly string[], hunk: Hunk): Hunk[] {
  const count = hunk.beforeEnd - hunk.beforeStart;
  if (count <= 1 || count !== hunk.afterEnd - hunk.afterStart) return [hunk];
  const hunks: Hunk[] = [];
  for (let offset = 0; offset < count; offset++) {
    const beforeLine = hunk.beforeStart + offset;
    const afterLine = hunk.afterStart + offset;
    if (before[beforeLine] === after[afterLine]) continue;
    hunks.push({
      beforeStart: beforeLine,
      beforeEnd: beforeLine + 1,
      afterStart: afterLine,
      afterEnd: afterLine + 1,
    });
  }
  return hunks;
}

function changesLineCount(hunk: Hunk) {
  return hunk.beforeEnd - hunk.beforeStart !== hunk.afterEnd - hunk.afterStart;
}

function isLocal(hunk: Hunk, cursor: Cursor) {
  if (cursor.line >= hunk.beforeStart && cursor.line < hunk.beforeEnd) return true;
  return (
    changesLineCount(hunk) &&
    (hunk.beforeStart === cursor.line + 1 || hunk.beforeEnd === cursor.line)
  );
}

function remoteEditsFor(
  before: readonly string[],
  after: readonly string[],
  hunk: Hunk,
): RemoteEdit[] {
  const beforeCount = hunk.beforeEnd - hunk.beforeStart;
  if (beforeCount === 1 && hunk.afterEnd - hunk.afterStart === 1) {
    const oldLine = before[hunk.beforeStart] ?? "";
    const newLine = after[hunk.afterStart] ?? "";
    const replacement = minimalReplacement(oldLine, newLine);
    return [
      {
        kind: "text",
        row: hunk.beforeStart,
        startCol: utf16ToByte(oldLine, replacement.start),
        endCol: utf16ToByte(oldLine, replacement.deleteEnd),
        text: newLine.slice(replacement.start, replacement.insertEnd),
      },
    ];
  }
  return [
    {
      kind: "lines",
      start: hunk.beforeStart,
      end: hunk.beforeEnd,
      lines: after.slice(hunk.afterStart, hunk.afterEnd),
    },
  ];
}

function offsetIn(lines: readonly string[], firstLine: number, position: Cursor) {
  let offset = position.character;
  for (let line = firstLine; line < position.line; line++) offset += (lines[line] ?? "").length + 1;
  return offset;
}

function positionAt(lines: readonly string[], firstLine: number, offset: number): Cursor {
  let line = firstLine;
  let remaining = offset;
  while (remaining > (lines[line] ?? "").length && line < lines.length - 1) {
    remaining -= (lines[line] ?? "").length + 1;
    line++;
  }
  return { line, character: remaining };
}

function localKeys(
  before: readonly string[],
  after: readonly string[],
  hunk: Hunk,
  cursor: Cursor,
  target?: Cursor,
) {
  let { beforeStart, beforeEnd, afterStart, afterEnd } = hunk;
  if (changesLineCount(hunk)) {
    if (beforeStart > 0 && afterStart > 0) {
      beforeStart--;
      afterStart--;
    }
    if (beforeEnd < before.length && afterEnd < after.length) {
      beforeEnd++;
      afterEnd++;
    }
  }
  if (cursor.line < beforeStart) {
    afterStart -= beforeStart - cursor.line;
    beforeStart = cursor.line;
  }
  if (cursor.line >= beforeEnd) {
    afterEnd += cursor.line + 1 - beforeEnd;
    beforeEnd = cursor.line + 1;
  }
  const beforeText = before.slice(beforeStart, beforeEnd).join("\n");
  const afterText = after.slice(afterStart, afterEnd).join("\n");
  const cursorOffset = offsetIn(before, beforeStart, cursor);
  const prefix = graphemeBoundaryAtOrBefore(
    beforeText,
    commonPrefixLength(beforeText, afterText, cursorOffset),
  );
  const deleteEnd = graphemeBoundaryAtOrAfter(
    beforeText,
    beforeText.length -
      commonSuffixLength(
        beforeText,
        afterText,
        Math.min(beforeText.length - cursorOffset, afterText.length - prefix),
      ),
  );
  const suffix = beforeText.length - deleteEnd;
  const deleteBackward = characterCount(beforeText.slice(prefix, cursorOffset));
  const deleteForward = characterCount(beforeText.slice(cursorOffset, beforeText.length - suffix));
  const inserted = afterText.slice(prefix, afterText.length - suffix);
  const deletions = "<BS>".repeat(deleteBackward) + "<Del>".repeat(deleteForward);
  const end = positionAt(after, afterStart, prefix + inserted.length);
  const tailLength = target && target.line === end.line ? end.character - target.character : 0;
  const headLength = inserted.length - tailLength;
  if (
    target &&
    tailLength > 0 &&
    headLength > 0 &&
    !inserted.includes("\n") &&
    graphemeBoundaryAtOrBefore(inserted, headLength) === headLength
  ) {
    const head = inserted.slice(0, headLength);
    const tail = inserted.slice(headLength);
    return {
      keys:
        deletions +
        literalKeys(tail) +
        "<C-G>U<Left>".repeat(characterCount(tail)) +
        literalKeys(head),
      end: target,
    };
  }
  return { keys: deletions + literalKeys(inserted), end };
}

export function moveCursor(lines: readonly string[], from: Cursor, to: Cursor): string {
  if (from.line === to.line) {
    const text = lines[to.line] ?? "";
    if (to.character > from.character) {
      return "<C-G>U<Right>".repeat(characterCount(text.slice(from.character, to.character)));
    }
    return "<C-G>U<Left>".repeat(characterCount(text.slice(to.character, from.character)));
  }
  const vertical =
    to.line < from.line ? "<Up>".repeat(from.line - to.line) : "<Down>".repeat(to.line - from.line);
  const target = lines[to.line] ?? "";
  if (to.character === target.length) return `${vertical}<End>`;
  if (to.character === 0) return `${vertical}<Home>`;
  const fromStart = characterCount(target.slice(0, to.character));
  const fromEnd = characterCount(target.slice(to.character));
  return fromStart <= fromEnd
    ? `${vertical}<Home>${"<C-G>U<Right>".repeat(fromStart)}`
    : `${vertical}<End>${"<C-G>U<Left>".repeat(fromEnd)}`;
}

export function translateSegment(
  before: readonly string[],
  after: readonly string[],
  cursor: Cursor,
  target?: Cursor,
): { keys: string; remoteEdits: RemoteEdit[]; end: Cursor } {
  const hunks = lineHunks(before, after);
  const local =
    hunks.find((hunk) => cursor.line >= hunk.beforeStart && cursor.line < hunk.beforeEnd) ??
    hunks.find((hunk) => isLocal(hunk, cursor));
  const remoteEdits = hunks
    .filter((hunk) => hunk !== local)
    .reverse()
    .flatMap((hunk) => remoteEditsFor(before, after, hunk));
  if (!local) {
    const lineShift = hunks
      .filter((hunk) => hunk.beforeEnd <= cursor.line)
      .reduce(
        (shift, hunk) =>
          shift + (hunk.afterEnd - hunk.afterStart) - (hunk.beforeEnd - hunk.beforeStart),
        0,
      );
    return {
      keys: "",
      remoteEdits,
      end: { line: cursor.line + lineShift, character: cursor.character },
    };
  }
  const { keys, end } = localKeys(before, after, local, cursor, target);
  return { keys, remoteEdits, end };
}

export function translate(
  segments: readonly Segment[],
  finalLines: readonly string[],
  start: Cursor,
  end: Cursor,
  undoStopAfter: boolean,
): Translation {
  let keys = "";
  const remoteEdits: RemoteEdit[] = [];
  let cursor = start;
  for (const [index, segment] of segments.entries()) {
    if (segment.undoStopBefore) keys += breakUndo;
    const result = translateSegment(
      segment.before,
      segment.after,
      cursor,
      index === segments.length - 1 ? end : undefined,
    );
    for (const edit of result.remoteEdits) {
      remoteEdits.push(edit);
      keys += remoteEditKeys(remoteEdits.length);
    }
    keys += result.keys;
    cursor = result.end;
  }
  keys += moveCursor(finalLines, cursor, end);
  if (undoStopAfter && segments.length > 0) keys += breakUndo;
  return { keys, remoteEdits };
}
