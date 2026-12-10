import { pathToFileURL } from "node:url";

export class Position {
  readonly line: number;
  readonly character: number;

  constructor(line: number, character: number) {
    if (line < 0) throw new Error("Illegal argument: line must be non-negative");
    if (character < 0) throw new Error("Illegal argument: character must be non-negative");
    this.line = line;
    this.character = character;
  }

  isBefore(other: Position): boolean {
    if (this.line !== other.line) return this.line < other.line;
    return this.character < other.character;
  }

  isBeforeOrEqual(other: Position): boolean {
    if (this.line !== other.line) return this.line < other.line;
    return this.character <= other.character;
  }

  isAfter(other: Position): boolean {
    return !this.isBeforeOrEqual(other);
  }

  isAfterOrEqual(other: Position): boolean {
    return !this.isBefore(other);
  }

  isEqual(other: Position): boolean {
    return this.line === other.line && this.character === other.character;
  }

  compareTo(other: Position): number {
    if (this.isBefore(other)) return -1;
    return this.isEqual(other) ? 0 : 1;
  }

  translate(
    lineDelta: number | { lineDelta?: number; characterDelta?: number } = 0,
    characterDelta = 0,
  ): Position {
    const lines = typeof lineDelta === "number" ? lineDelta : (lineDelta.lineDelta ?? 0);
    const characters =
      typeof lineDelta === "number" ? characterDelta : (lineDelta.characterDelta ?? 0);
    if (lines === 0 && characters === 0) return this;
    return new Position(this.line + lines, this.character + characters);
  }

  with(
    line?: number | { line?: number; character?: number },
    character: number = this.character,
  ): Position {
    const nextLine =
      line === undefined ? this.line : typeof line === "number" ? line : (line.line ?? this.line);
    const nextCharacter = typeof line === "object" ? (line.character ?? this.character) : character;
    if (nextLine === this.line && nextCharacter === this.character) return this;
    return new Position(nextLine, nextCharacter);
  }
}

function orderedEnds(first: Position, second: Position): [Position, Position] {
  return first.isBefore(second) ? [first, second] : [second, first];
}

export class Range {
  readonly start: Position;
  readonly end: Position;

  constructor(
    start: Position | number,
    end: Position | number,
    endLine?: number,
    endCharacter?: number,
  ) {
    const [from, to] = Range.ends(start, end, endLine, endCharacter);
    [this.start, this.end] = orderedEnds(from, to);
  }

  protected static ends(
    a: Position | number,
    b: Position | number,
    c?: number,
    d?: number,
  ): [Position, Position] {
    if (typeof a === "number" && typeof b === "number" && c !== undefined && d !== undefined) {
      return [new Position(a, b), new Position(c, d)];
    }
    if (a instanceof Position && b instanceof Position) return [a, b];
    throw new Error("Invalid arguments");
  }

  get isEmpty(): boolean {
    return this.start.isEqual(this.end);
  }

  get isSingleLine(): boolean {
    return this.start.line === this.end.line;
  }

  contains(value: Position | Range): boolean {
    if (value instanceof Range) return this.contains(value.start) && this.contains(value.end);
    return !value.isBefore(this.start) && !this.end.isBefore(value);
  }

  isEqual(other: Range): boolean {
    return this.start.isEqual(other.start) && this.end.isEqual(other.end);
  }

  with(start?: Position | { start?: Position; end?: Position }, end: Position = this.end): Range {
    const nextStart =
      start === undefined
        ? this.start
        : start instanceof Position
          ? start
          : (start.start ?? this.start);
    const nextEnd =
      start !== undefined && !(start instanceof Position) ? (start.end ?? this.end) : end;
    if (nextStart.isEqual(this.start) && nextEnd.isEqual(this.end)) return this;
    return new Range(nextStart, nextEnd);
  }
}

export class Selection extends Range {
  readonly anchor: Position;
  readonly active: Position;

  constructor(
    a: Position | number,
    b: Position | number,
    activeLine?: number,
    activeCharacter?: number,
  ) {
    const [anchor, active] = Range.ends(a, b, activeLine, activeCharacter);
    super(anchor, active);
    this.anchor = anchor;
    this.active = active;
  }

  get isReversed(): boolean {
    return this.anchor === this.end;
  }
}

export class Uri {
  readonly scheme: string;
  readonly path: string;

  private constructor(scheme: string, path: string) {
    this.scheme = scheme;
    this.path = path;
  }

  static file(path: string): Uri {
    return new Uri("file", pathToFileURL(path).pathname);
  }

  static parse(value: string): Uri {
    const url = new URL(value);
    return new Uri(url.protocol.slice(0, -1), url.pathname);
  }

  static joinPath(base: Uri, ...segments: string[]): Uri {
    return new Uri(
      base.scheme,
      new URL(segments.join("/"), `${base.scheme}://${base.path}/`).pathname,
    );
  }

  get fsPath(): string {
    return decodeURIComponent(this.path);
  }

  toString(): string {
    return `${this.scheme}://${this.path}`;
  }
}

export type Disposable = { dispose(): unknown };

export type Event<T> = (
  listener: (event: T) => unknown,
  thisArgs?: unknown,
  disposables?: Disposable[],
) => Disposable;

export class EventEmitter<T> {
  private readonly listeners = new Set<(event: T) => unknown>();

  readonly event: Event<T> = (listener, thisArgs, disposables) => {
    const bound = (event: T) => listener.call(thisArgs, event);
    this.listeners.add(bound);
    const subscription = { dispose: () => void this.listeners.delete(bound) };
    disposables?.push(subscription);
    return subscription;
  };

  fire(event: T): void {
    for (const listener of [...this.listeners]) listener(event);
  }

  dispose(): void {
    this.listeners.clear();
  }
}

export type WorkspaceTextEdit = {
  readonly uri: Uri;
  readonly range: Range;
  readonly newText: string;
};

export class WorkspaceEdit {
  private readonly edits: WorkspaceTextEdit[] = [];

  replace(uri: Uri, range: Range, newText: string): void {
    this.edits.push({ uri, range, newText });
  }

  insert(uri: Uri, position: Position, newText: string): void {
    this.replace(uri, new Range(position, position), newText);
  }

  delete(uri: Uri, range: Range): void {
    this.replace(uri, range, "");
  }

  get size(): number {
    return new Set(this.edits.map((edit) => edit.uri.toString())).size;
  }

  textEdits(): readonly WorkspaceTextEdit[] {
    return this.edits;
  }
}
