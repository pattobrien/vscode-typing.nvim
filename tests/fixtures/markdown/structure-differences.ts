export type StructureBehaviour =
  | "list continues inside a blockquote"
  | "O opens a list item"
  | "normal-mode edits renumber"
  | "Tab moves an item with its children";

export type StructureDifference = {
  readonly behaviour: StructureBehaviour;
  readonly reason: string;
  readonly after: { lines: string[]; cursor: [number, number] };
};

export const structureDifferences: Record<string, StructureDifference> = {
  "quote-list-continue": {
    behaviour: "list continues inside a blockquote",
    reason: "Enter after `> - item` keeps the bullet instead of leaving a bare quote line.",
    after: { lines: ["> - item", "> - "], cursor: [1, 4] },
  },
  "quote-ordered-continue": {
    behaviour: "list continues inside a blockquote",
    reason: "Enter after `> 1. one` opens item 2 instead of leaving a bare quote line.",
    after: { lines: ["> 1. one", "> 2. "], cursor: [1, 5] },
  },
};
