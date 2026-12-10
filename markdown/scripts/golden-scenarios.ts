export type GoldenKey = string;

export type GoldenInput = {
  readonly id: string;
  readonly note: string;
  readonly before: {
    readonly lines: readonly string[];
    readonly cursor: readonly [number, number];
  };
  readonly keys: readonly GoldenKey[];
};

function at(
  id: string,
  note: string,
  lines: readonly string[],
  cursor: [number, number],
  keys: readonly GoldenKey[],
): GoldenInput {
  return { id, note, before: { lines, cursor }, keys };
}

function chars(text: string): string[] {
  return [...text];
}

const bullets: GoldenInput[] = [
  at(
    "bullet-dash-continue",
    "Enter at the end of a - item continues the list",
    ["- item"],
    [0, 6],
    ["<Enter>"],
  ),
  at(
    "bullet-star-continue",
    "Enter at the end of a * item continues the list",
    ["* item"],
    [0, 6],
    ["<Enter>"],
  ),
  at(
    "bullet-plus-continue",
    "Enter at the end of a + item continues the list",
    ["+ item"],
    [0, 6],
    ["<Enter>"],
  ),
  at(
    "bullet-continue-then-type",
    "the continued item accepts typed text",
    ["- one"],
    [0, 5],
    ["<Enter>", ...chars("two")],
  ),
  at(
    "bullet-wide-gap-continue",
    "the gap after the marker is copied",
    ["-   item"],
    [0, 8],
    ["<Enter>"],
  ),
  at(
    "bullet-indented-continue",
    "an indented item continues at its indentation",
    ["- a", "  - nested"],
    [1, 10],
    ["<Enter>"],
  ),
  at(
    "bullet-enter-at-text-start",
    "Enter right after the marker pushes the text to a new item",
    ["- item"],
    [0, 2],
    ["<Enter>"],
  ),
  at(
    "bullet-enter-mid-text",
    "Enter in the middle of an item splits it into two items",
    ["- hello world"],
    [0, 7],
    ["<Enter>"],
  ),
  at(
    "bullet-enter-at-column-zero",
    "Enter before the marker is a plain line break",
    ["- item"],
    [0, 0],
    ["<Enter>"],
  ),
  at(
    "bullet-enter-on-marker",
    "Enter between marker and space is a plain line break",
    ["- item"],
    [0, 1],
    ["<Enter>"],
  ),
  at("bullet-no-space-is-paragraph", "-item is not a list item", ["-item"], [0, 5], ["<Enter>"]),
  at(
    "thematic-break-dashes",
    "a --- line is a thematic break, not a list",
    ["- - -"],
    [0, 5],
    ["<Enter>"],
  ),
  at(
    "thematic-break-stars",
    "a *** line is a thematic break, not a list",
    ["***"],
    [0, 3],
    ["<Enter>"],
  ),
  at(
    "bullet-unicode-continue",
    "UTF-16 columns past an astral character",
    ["- héllo 😀"],
    [0, 10],
    ["<Enter>", "x"],
  ),
  at(
    "bullet-tab-indented-continue",
    "a tab-indented item keeps its tab",
    ["\t- a"],
    [0, 4],
    ["<Enter>"],
  ),
];

const ordered: GoldenInput[] = [
  at("ordered-dot-increment", "1. continues as 2.", ["1. one"], [0, 6], ["<Enter>"]),
  at("ordered-paren-increment", "1) continues as 2)", ["1) one"], [0, 6], ["<Enter>"]),
  at("ordered-nine-to-ten", "9. continues as 10. with one space", ["9. nine"], [0, 7], ["<Enter>"]),
  at("ordered-ten-continue", "10. continues as 11.", ["10. ten"], [0, 7], ["<Enter>"]),
  at("ordered-wide-gap-continue", "the text column is kept", ["1.  one"], [0, 7], ["<Enter>"]),
  at(
    "ordered-renumber-below-first",
    "Enter on the first item renumbers the items below",
    ["1. one", "2. two", "3. three"],
    [0, 6],
    ["<Enter>"],
  ),
  at(
    "ordered-renumber-below-middle",
    "Enter on a middle item renumbers the items below",
    ["1. one", "2. two", "3. three"],
    [1, 6],
    ["<Enter>"],
  ),
  at(
    "ordered-enter-mid-text",
    "Enter in the middle of an ordered item splits and renumbers",
    ["1. hello world", "2. next"],
    [0, 8],
    ["<Enter>"],
  ),
  at(
    "ordered-nested-renumber",
    "Enter in a nested ordered list renumbers only its level",
    ["1. a", "   1. b", "   2. c", "2. d"],
    [1, 7],
    ["<Enter>"],
  ),
  at(
    "ordered-empty-exit-last",
    "Enter on an empty last item ends the list",
    ["1. one", "2. "],
    [1, 3],
    ["<Enter>"],
  ),
  at(
    "ordered-empty-exit-middle",
    "Enter on an empty middle item removes it and renumbers",
    ["1. one", "2. ", "3. three"],
    [1, 3],
    ["<Enter>"],
  ),
  at(
    "ordered-continue-then-type",
    "typing after continuation",
    ["1. one"],
    [0, 6],
    ["<Enter>", ...chars("two")],
  ),
  at("ordered-paren-renumber", "1) lists renumber too", ["1) a", "2) b"], [0, 4], ["<Enter>"]),
  at(
    "ordered-start-at-five",
    "a list starting at 5 continues from the previous marker",
    ["5. five"],
    [0, 7],
    ["<Enter>"],
  ),
];

const tasks: GoldenInput[] = [
  at(
    "task-unchecked-continue",
    "a task item continues with [ ]",
    ["- [ ] task"],
    [0, 10],
    ["<Enter>"],
  ),
  at(
    "task-checked-resets",
    "a checked item continues with [ ]",
    ["- [x] done"],
    [0, 10],
    ["<Enter>"],
  ),
  at(
    "task-ordered-checked-resets",
    "an ordered checked item continues as 2. [ ]",
    ["1. [x] done"],
    [0, 11],
    ["<Enter>"],
  ),
  at(
    "task-cursor-after-checkbox",
    "Enter right after the checkbox moves the item down",
    ["- [x] item"],
    [0, 6],
    ["<Enter>"],
  ),
  at("task-star-checked", "* [x] continues as * [ ]", ["* [x] star"], [0, 10], ["<Enter>"]),
  at(
    "task-empty-removes-checkbox",
    "Enter on an empty task item removes the checkbox first",
    ["- [ ] a", "- [ ] "],
    [1, 6],
    ["<Enter>"],
  ),
  at(
    "task-empty-then-exit",
    "a second Enter ends the list",
    ["- [ ] a", "- [ ] "],
    [1, 6],
    ["<Enter>", "<Enter>"],
  ),
  at(
    "task-backspace-checkbox",
    "Backspace after an empty checkbox removes it",
    ["- [ ] "],
    [0, 6],
    ["<BS>"],
  ),
  at(
    "task-nested-empty-outdent",
    "Enter on an empty nested task item outdents it",
    ["- [ ] a", "  - [ ] "],
    [1, 8],
    ["<Enter>"],
  ),
  at(
    "task-tab-empty",
    "Tab on an empty task item nests it",
    ["- [ ] a", "- [ ] "],
    [1, 6],
    ["<Tab>"],
  ),
];

const exits: GoldenInput[] = [
  at(
    "empty-dash-exit",
    "Enter on an empty - item ends the list",
    ["- a", "- "],
    [1, 2],
    ["<Enter>"],
  ),
  at(
    "empty-star-exit",
    "Enter on an empty * item ends the list",
    ["* a", "* "],
    [1, 2],
    ["<Enter>"],
  ),
  at(
    "empty-nested-outdent",
    "Enter on an empty nested item outdents it first",
    ["- a", "  - "],
    [1, 4],
    ["<Enter>"],
  ),
  at(
    "empty-nested-outdent-then-exit",
    "a second Enter ends the list",
    ["- a", "  - "],
    [1, 4],
    ["<Enter>", "<Enter>"],
  ),
  at(
    "empty-three-deep-unwind",
    "Enter unwinds three levels and then ends the list",
    ["- a", "  - b", "    - "],
    [2, 6],
    ["<Enter>", "<Enter>", "<Enter>"],
  ),
  at(
    "empty-ordered-nested-outdent",
    "an empty nested ordered item outdents and renumbers",
    ["1. a", "   1. "],
    [1, 6],
    ["<Enter>"],
  ),
  at(
    "empty-item-trailing-spaces",
    "trailing spaces after the cursor still count as empty",
    ["- a", "-    "],
    [1, 2],
    ["<Enter>"],
  ),
];

const backspace: GoldenInput[] = [
  at(
    "bs-dash-text-start",
    "Backspace at the start of an item's text blanks the marker",
    ["- item"],
    [0, 2],
    ["<BS>"],
  ),
  at(
    "bs-dash-empty",
    "Backspace on an empty top-level item blanks the marker",
    ["- "],
    [0, 2],
    ["<BS>"],
  ),
  at(
    "bs-nested-text-start",
    "Backspace at the start of a nested item outdents it",
    ["- a", "  - b"],
    [1, 4],
    ["<BS>"],
  ),
  at("bs-ordered-text-start", "Backspace after 1. blanks the marker", ["1. one"], [0, 3], ["<BS>"]),
  at(
    "bs-ordered-renumber",
    "Backspace on a middle ordered item renumbers below",
    ["1. one", "2. two", "3. three"],
    [1, 3],
    ["<BS>"],
  ),
  at(
    "bs-task-text-start",
    "Backspace after a checkbox removes the checkbox",
    ["- [ ] task"],
    [0, 6],
    ["<BS>"],
  ),
  at(
    "bs-mid-text",
    "Backspace inside item text deletes one character",
    ["- item"],
    [0, 4],
    ["<BS>"],
  ),
  at("bs-paragraph", "Backspace in a paragraph deletes one character", ["hello"], [0, 5], ["<BS>"]),
  at(
    "bs-double-gap",
    "Backspace in a wide gap after the marker deletes one space",
    ["-  item"],
    [0, 3],
    ["<BS>"],
  ),
  at(
    "bs-twice-after-blank",
    "Backspace twice: blank the marker, then delete indentation",
    ["- item"],
    [0, 2],
    ["<BS>", "<BS>"],
  ),
];

const indentation: GoldenInput[] = [
  at(
    "tab-empty-item",
    "Tab on an empty item nests it under the previous item",
    ["- a", "- "],
    [1, 2],
    ["<Tab>"],
  ),
  at(
    "tab-item-text-start",
    "Tab at the start of an item's text nests it",
    ["- a", "- b"],
    [1, 2],
    ["<Tab>"],
  ),
  at(
    "tab-inside-item-text",
    "Tab inside item text inserts spaces",
    ["- a", "- bc"],
    [1, 3],
    ["<Tab>"],
  ),
  at(
    "tab-first-item",
    "Tab on the first item has no parent, so it indents by tab size",
    ["- a"],
    [0, 2],
    ["<Tab>"],
  ),
  at(
    "tab-ordered-renumber",
    "Tab on an ordered item nests it and renumbers both levels",
    ["1. a", "2. b", "3. c"],
    [1, 3],
    ["<Tab>"],
  ),
  at(
    "tab-ordered-paren",
    "Tab on a 1) item nests it by the parent marker width",
    ["1) a", "2) b"],
    [1, 3],
    ["<Tab>"],
  ),
  at(
    "tab-twice",
    "a second Tab nests one level deeper",
    ["- a", "  - b", "- "],
    [2, 2],
    ["<Tab>", "<Tab>"],
  ),
  at(
    "tab-then-shift-tab",
    "Shift-Tab undoes the nesting",
    ["- a", "- b"],
    [1, 2],
    ["<Tab>", "<S-Tab>"],
  ),
  at("tab-star-nested", "Tab on a * item", ["* a", "* b"], [1, 2], ["<Tab>"]),
  at(
    "stab-nested-item",
    "Shift-Tab on a nested item outdents it",
    ["- a", "  - b"],
    [1, 4],
    ["<S-Tab>"],
  ),
  at(
    "stab-nested-mid-text",
    "Shift-Tab works anywhere in the item",
    ["- a", "  - bcd"],
    [1, 6],
    ["<S-Tab>"],
  ),
  at("stab-top-level", "Shift-Tab on a top-level item does nothing", ["- a"], [0, 2], ["<S-Tab>"]),
  at(
    "stab-ordered-renumber",
    "Shift-Tab on a nested ordered item renumbers",
    ["1. a", "   1. b", "2. c"],
    [1, 6],
    ["<S-Tab>"],
  ),
  at("tab-paragraph", "Tab in a paragraph is the core tab", ["hello"], [0, 0], ["<Tab>"]),
  at(
    "stab-paragraph",
    "Shift-Tab in a paragraph is the core outdent",
    ["    text"],
    [0, 4],
    ["<S-Tab>"],
  ),
  at(
    "tab-mid-paragraph",
    "Tab in the middle of a paragraph inserts spaces",
    ["hello"],
    [0, 2],
    ["<Tab>"],
  ),
];

const nested: GoldenInput[] = [
  at(
    "nested-three-continue",
    "Enter on the third level continues at that level",
    ["- a", "  - b", "    - c"],
    [2, 7],
    ["<Enter>"],
  ),
  at(
    "nested-three-ordered",
    "Enter on a third-level ordered item",
    ["1. a", "   1. b", "      1. c"],
    [2, 10],
    ["<Enter>"],
  ),
  at(
    "nested-three-mixed",
    "ordered inside bullet inside ordered",
    ["1. a", "   - b", "     1. c"],
    [2, 9],
    ["<Enter>"],
  ),
  at(
    "nested-build-by-typing",
    "build three levels with Enter, Tab and text",
    ["- a"],
    [0, 3],
    ["<Enter>", "<Tab>", "b", "<Enter>", "<Tab>", "c"],
  ),
  at(
    "nested-ordered-build",
    "build nested ordered levels",
    ["1. a"],
    [0, 4],
    ["<Enter>", "<Tab>", "b", "<Enter>", "c"],
  ),
  at(
    "nested-renumber-after-outdent",
    "outdenting a nested item renumbers the outer list",
    ["1. a", "   1. b", "   2. c", "2. d"],
    [2, 6],
    ["<S-Tab>"],
  ),
];

const quotes: GoldenInput[] = [
  at("quote-continue", "Enter in a blockquote continues it", ["> quote"], [0, 7], ["<Enter>"]),
  at(
    "quote-empty-continues",
    "Enter on one empty > line still continues",
    ["> a", "> "],
    [1, 2],
    ["<Enter>"],
  ),
  at(
    "quote-two-empty-ends",
    "two empty > lines end the blockquote",
    ["> a", "> "],
    [1, 2],
    ["<Enter>", "<Enter>"],
  ),
  at(
    "quote-list-continue",
    "a list inside a blockquote continues as a quote line",
    ["> - item"],
    [0, 8],
    ["<Enter>"],
  ),
  at(
    "quote-ordered-continue",
    "an ordered list inside a blockquote",
    ["> 1. one"],
    [0, 8],
    ["<Enter>"],
  ),
  at(
    "quote-first-line-empty",
    "an empty > on the first line is removed",
    ["> "],
    [0, 2],
    ["<Enter>"],
  ),
  at(
    "quote-list-tab",
    "Tab on a quoted list item is not list editing",
    ["> - a", "> - "],
    [1, 4],
    ["<Tab>"],
  ),
  at(
    "quote-list-backspace",
    "Backspace after a quoted marker deletes one character",
    ["> - item"],
    [0, 4],
    ["<BS>"],
  ),
];

const fences: GoldenInput[] = [
  at(
    "fence-enter",
    "Enter inside a fenced block is the core Enter",
    ["```", "- item", "```"],
    [1, 6],
    ["<Enter>"],
  ),
  at(
    "fence-tilde-enter",
    "Enter inside a ~~~ block is the core Enter",
    ["~~~", "1. one", "~~~"],
    [1, 6],
    ["<Enter>"],
  ),
  at(
    "fence-unclosed",
    "an unclosed fence runs to the end of the document",
    ["```", "- item"],
    [1, 6],
    ["<Enter>"],
  ),
  at(
    "fence-indented-enter",
    "core Enter keeps indentation inside a fence",
    ["```", "  - item", "```"],
    [1, 8],
    ["<Enter>"],
  ),
  at("fence-tab", "Tab inside a fence is the core tab", ["```", "- a", "```"], [1, 2], ["<Tab>"]),
  at(
    "fence-backspace",
    "Backspace inside a fence is the core deleteLeft",
    ["```", "- a", "```"],
    [1, 2],
    ["<BS>"],
  ),
  at(
    "fence-shift-tab",
    "Shift-Tab inside a fence is the core outdent",
    ["```", "  - a", "```"],
    [1, 4],
    ["<S-Tab>"],
  ),
  at(
    "fence-info-string",
    "a fence with an info string",
    ["```text", "- a", "```"],
    [1, 3],
    ["<Enter>"],
  ),
  at(
    "after-fence-continues",
    "a list after a closed fence is list editing again",
    ["```", "x", "```", "- a"],
    [3, 3],
    ["<Enter>"],
  ),
];

const fencedLanguages: GoldenInput[] = [
  at(
    "fence-ts-squote-model-pairs",
    "' inside a ts fence follows the auto-closing pairs of the model language, markdown",
    ["```ts", "const a = ", "```"],
    [1, 10],
    ["'"],
  ),
  at(
    "fence-ts-angle-model-pairs",
    "< inside a ts fence follows the auto-closing pairs of the model language, markdown",
    ["```ts", "let a = b ", "```"],
    [1, 10],
    ["<"],
  ),
  at(
    "fence-ts-brace-enter",
    "Enter between braces inside a ts fence uses TypeScript indentation",
    ["```ts", "function f() {}", "```"],
    [1, 14],
    ["<Enter>"],
  ),
  at(
    "fence-ts-jsdoc-enter",
    "Enter after /** inside a ts fence continues the doc comment",
    ["```ts", "/**", "```"],
    [1, 3],
    ["<Enter>"],
  ),
  at(
    "prose-jsdoc-enter",
    "Enter after /** in markdown prose is a plain line break",
    ["/**"],
    [0, 3],
    ["<Enter>"],
  ),
  at(
    "fence-python-colon-enter",
    "Enter after a colon inside a python fence indents",
    ["```python", "def f():", "```"],
    [1, 8],
    ["<Enter>"],
  ),
  at(
    "prose-colon-enter",
    "Enter after a colon in markdown prose does not indent",
    ["def f():"],
    [0, 8],
    ["<Enter>"],
  ),
  at(
    "fence-ts-list-like-enter",
    "a list-like line inside a ts fence gets the TypeScript Enter",
    ["```ts", "- a", "```"],
    [1, 3],
    ["<Enter>"],
  ),
  at(
    "fence-ts-closing-brace-outdent",
    "typing } on an indented line inside a ts fence outdents it",
    ["```ts", "if (a) {", "  b;", "  ", "```"],
    [3, 2],
    ["}"],
  ),
];

const paragraphs: GoldenInput[] = [
  at(
    "paragraph-enter",
    "Enter in a paragraph splits the line",
    ["hello world"],
    [0, 5],
    ["<Enter>"],
  ),
  at(
    "paragraph-indented-enter",
    "core Enter keeps paragraph indentation",
    ["  indented"],
    [0, 10],
    ["<Enter>"],
  ),
  at("heading-enter", "Enter after a heading", ["# Title"], [0, 7], ["<Enter>"]),
  at("paragraph-type", "typing into an empty document", [""], [0, 0], chars("abc")),
  at("paragraph-bracket-autoclose", "[ auto-closes and ] types over", [""], [0, 0], chars("[x]")),
  at("list-paren-autoclose", "( auto-closes inside a list item", ["- "], [0, 2], ["("]),
  at("list-backtick", "a backtick does not auto-close", ["- "], [0, 2], ["`"]),
  at("paragraph-angle-autoclose", "< auto-closes outside strings", [""], [0, 0], ["<"]),
  at("inline-code-angle", "< does not auto-close inside inline code", ["`code `"], [0, 6], ["<"]),
  at(
    "bracket-backspace-pair",
    "Backspace between auto-closed brackets deletes both",
    [""],
    [0, 0],
    ["[", "<BS>"],
  ),
];

const continuations: GoldenInput[] = [
  at(
    "continuation-enter",
    "Enter on a wrapped continuation line keeps its indentation",
    ["- item", "  continued"],
    [1, 11],
    ["<Enter>"],
  ),
  at(
    "continuation-ordered-enter",
    "Enter on an ordered continuation line",
    ["1. item", "   more"],
    [1, 7],
    ["<Enter>"],
  ),
  at(
    "continuation-renumber-enter",
    "a new item before a continuation line renumbers below it",
    ["1. a", "   more", "2. b"],
    [0, 4],
    ["<Enter>"],
  ),
  at(
    "continuation-renumber-tab",
    "Tab after a continuation line",
    ["1. a", "   more", "2. b"],
    [2, 3],
    ["<Tab>"],
  ),
  at(
    "continuation-lazy",
    "a lazy continuation line is a paragraph line",
    ["- item", "continued"],
    [1, 9],
    ["<Enter>"],
  ),
  at(
    "continuation-blank-separated",
    "renumbering crosses a blank line inside an indented item",
    ["1. a", "", "   para", "2. b"],
    [0, 4],
    ["<Enter>"],
  ),
];

const typing: GoldenInput[] = [
  at("type-into-item", "typing words into an item", ["- "], [0, 2], chars("hello")),
  at(
    "type-marker-then-tab",
    "typing - and space makes a list item that Tab indents",
    [""],
    [0, 0],
    ["-", " ", "<Tab>"],
  ),
  at(
    "type-ordered-then-enter",
    "typing 1. a then Enter continues with 2.",
    [""],
    [0, 0],
    [...chars("1. a"), "<Enter>"],
  ),
  at(
    "type-star-then-enter",
    "typing * x then Enter continues with *",
    [""],
    [0, 0],
    [...chars("* x"), "<Enter>"],
  ),
  at(
    "type-task-then-enter",
    "typing a task item then Enter",
    [""],
    [0, 0],
    [...chars("- [x] y"), "<Enter>"],
  ),
  at(
    "type-marker-backspace",
    "typing - space then Backspace blanks the marker",
    [""],
    [0, 0],
    ["-", " ", "<BS>"],
  ),
  at(
    "type-full-list",
    "write a two-item list and leave it",
    [""],
    [0, 0],
    [...chars("- a"), "<Enter>", "b", "<Enter>", "<Enter>", "c"],
  ),
];

export const goldenInputs: readonly GoldenInput[] = [
  ...bullets,
  ...ordered,
  ...tasks,
  ...exits,
  ...backspace,
  ...indentation,
  ...nested,
  ...quotes,
  ...fences,
  ...fencedLanguages,
  ...paragraphs,
  ...continuations,
  ...typing,
];
