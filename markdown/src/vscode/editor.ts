import type { Host, HostEdit, HostPosition, HostSelection } from "../host.ts";
import type { TextDocument } from "./document.ts";
import { settingValue } from "./settings.ts";
import { Position, Range, Selection } from "./types.ts";

type CollectedEdit = {
  readonly range: Range;
  readonly text: string;
  readonly forceMoveMarkers: boolean;
};
type EditOptions = { readonly undoStopBefore: boolean; readonly undoStopAfter: boolean };

export function toHostPosition(position: Position): HostPosition {
  return { line: position.line, character: position.character };
}

export function toHostEdit(edit: CollectedEdit): HostEdit {
  return {
    range: { start: toHostPosition(edit.range.start), end: toHostPosition(edit.range.end) },
    text: edit.text,
    forceMoveMarkers: edit.forceMoveMarkers,
  };
}

function fromHostSelection(selection: HostSelection): Selection {
  const { anchor, active } = selection;
  return new Selection(anchor.line, anchor.character, active.line, active.character);
}

function toHostSelection(selection: Selection): HostSelection {
  return { anchor: toHostPosition(selection.anchor), active: toHostPosition(selection.active) };
}

function createEditBuilder(document: TextDocument) {
  const edits: CollectedEdit[] = [];
  let finalized = false;
  const push = (range: Range, text: string, forceMoveMarkers: boolean) => {
    if (finalized) throw new Error("Edit is only valid while callback runs");
    edits.push({ range: document.validateRange(range), text, forceMoveMarkers });
  };
  const builder = {
    replace(location: Position | Range, value: string) {
      push(location instanceof Position ? new Range(location, location) : location, value, false);
    },
    insert(location: Position, value: string) {
      push(new Range(location, location), value, true);
    },
    delete(location: Range) {
      push(location, "", true);
    },
  };
  const finalize = () => {
    finalized = true;
    return edits;
  };
  return { builder, finalize };
}

function overlaps(edits: readonly CollectedEdit[]): boolean {
  const ranges = edits
    .map((edit) => edit.range)
    .sort((a, b) => a.end.compareTo(b.end) || a.start.compareTo(b.start));
  return ranges.some((range, index) => {
    const next = ranges[index + 1];
    return next !== undefined && next.start.isBefore(range.end);
  });
}

export type TextEditor = ReturnType<typeof createTextEditor>;

export function createTextEditor(host: Host, document: TextDocument) {
  return {
    document,
    get selection(): Selection {
      const [primary] = host.selections();
      if (primary === undefined) throw new Error("editor has no selections");
      return fromHostSelection(primary);
    },
    set selection(value: Selection) {
      host.setSelections([toHostSelection(value)]);
    },
    get selections(): Selection[] {
      return host.selections().map(fromHostSelection);
    },
    set selections(value: readonly Selection[]) {
      host.setSelections(value.map(toHostSelection));
    },
    get options() {
      return {
        tabSize: settingValue("editor.tabSize"),
        insertSpaces: settingValue("editor.insertSpaces"),
      };
    },
    edit(
      callback: (builder: ReturnType<typeof createEditBuilder>["builder"]) => void,
      options: EditOptions = { undoStopBefore: true, undoStopAfter: true },
    ): Promise<boolean> {
      const versionId = document.version;
      const { builder, finalize } = createEditBuilder(document);
      callback(builder);
      const edits = finalize();
      if (edits.length === 0) return Promise.resolve(true);
      if (overlaps(edits)) return Promise.reject(new Error("Overlapping ranges are not allowed!"));
      const undoStops = { before: options.undoStopBefore, after: options.undoStopAfter };
      return Promise.resolve(host.applyEdits(versionId, edits.map(toHostEdit), undoStops));
    },
    revealRange(): void {},
  };
}
