const asciiOnly = /^\p{ASCII}*$/u;
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function byteLength(text: string): number {
  return asciiOnly.test(text) ? text.length : Buffer.byteLength(text, "utf8");
}

export function utf16ToByte(line: string, utf16: number): number {
  return byteLength(line.slice(0, utf16));
}

export function byteToUtf16(line: string, bytes: number): number {
  if (asciiOnly.test(line)) return Math.min(bytes, line.length);
  return Buffer.from(line, "utf8").subarray(0, bytes).toString("utf8").length;
}

export function characterCount(text: string): number {
  if (asciiOnly.test(text)) return text.length;
  let count = 0;
  for (const _ of segmenter.segment(text)) count++;
  return count;
}

function graphemeStarts(text: string): number[] {
  if (asciiOnly.test(text)) return Array.from({ length: text.length + 1 }, (_, index) => index);
  return [...[...segmenter.segment(text)].map((segment) => segment.index), text.length];
}

export function graphemeBoundaryAtOrBefore(text: string, offset: number): number {
  return graphemeStarts(text).findLast((start) => start <= offset) ?? 0;
}

export function graphemeBoundaryAtOrAfter(text: string, offset: number): number {
  return graphemeStarts(text).find((start) => start >= offset) ?? text.length;
}

function isHighSurrogate(code: number) {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number) {
  return code >= 0xdc00 && code <= 0xdfff;
}

export function commonPrefixLength(a: string, b: string, limit: number): number {
  const max = Math.min(a.length, b.length, limit);
  let length = 0;
  while (length < max && a.charCodeAt(length) === b.charCodeAt(length)) length++;
  if (length > 0 && length < max && isHighSurrogate(a.charCodeAt(length - 1))) length--;
  return length;
}

export function commonSuffixLength(a: string, b: string, limit: number): number {
  const max = Math.min(a.length, b.length, limit);
  let length = 0;
  while (
    length < max &&
    a.charCodeAt(a.length - 1 - length) === b.charCodeAt(b.length - 1 - length)
  )
    length++;
  if (length > 0 && length < max && isLowSurrogate(a.charCodeAt(a.length - length))) length--;
  return length;
}

export type TextReplacement = { start: number; deleteEnd: number; insertEnd: number };

export function minimalReplacement(before: string, after: string): TextReplacement {
  const prefix = commonPrefixLength(before, after, Number.POSITIVE_INFINITY);
  const suffix = commonSuffixLength(before, after, Math.min(before.length, after.length) - prefix);
  return { start: prefix, deleteEnd: before.length - suffix, insertEnd: after.length - suffix };
}
