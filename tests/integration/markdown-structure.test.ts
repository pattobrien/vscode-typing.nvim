import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";
import { structureOn } from "../support/structure.ts";
import { expectBuffer, openTypeScript } from "../support/typescript.ts";

let nvim: Nvim;
let plain: Nvim;
beforeAll(async () => {
  nvim = await startNvim(structureOn);
  plain = await startNvim();
});
afterAll(async () => {
  await nvim.quit();
  await plain.quit();
});

async function openMarkdown(lines: string[], row = 0, editor = nvim) {
  await editor.open({
    filetype: "markdown",
    language: "markdown",
    lines,
    tabSize: 2,
    indentSize: 2,
    insertSpaces: true,
  });
  await editor.place(row, 0);
}

async function expectCursor(lines: string[], cursor: [number, number]) {
  expect((await expectBuffer(nvim, lines)).cursor).toEqual(cursor);
}

describe("Enter continues a list inside a blockquote", () => {
  test("on a bullet item", async () => {
    await openMarkdown(["> - one"]);
    await nvim.input("A<CR>");
    await expectCursor(["> - one", "> - "], [1, 4]);
  });

  test("on an ordered item, renumbering the items below", async () => {
    await openMarkdown(["> 1. one", "> 2. two"]);
    await nvim.input("A<CR>");
    await expectCursor(["> 1. one", "> 2. ", "> 3. two"], [1, 5]);
  });

  test("on a task item, with an unchecked box", async () => {
    await openMarkdown(["> - [x] one"]);
    await nvim.input("A<CR>");
    await expectCursor(["> - [x] one", "> - [ ] "], [1, 8]);
  });

  test("in a nested blockquote", async () => {
    await openMarkdown(["> > 1. one"]);
    await nvim.input("A<CR>");
    await expectCursor(["> > 1. one", "> > 2. "], [1, 7]);
  });

  test("in a blockquote inside a list item", async () => {
    await openMarkdown(["- a", "  > - b", "  > - c", "- d"], 1);
    await nvim.input("A<CR>");
    await expectCursor(["- a", "  > - b", "  > - ", "  > - c", "- d"], [2, 6]);
  });

  test("in the middle of the item text", async () => {
    await openMarkdown(["> 1. one two", "> 2. three"]);
    await nvim.input("0fti<CR>");
    await expectCursor(["> 1. one ", "> 2. two", "> 3. three"], [1, 5]);
  });

  test("on an empty item ends the list and keeps the quote", async () => {
    await openMarkdown(["> - one", "> - "], 1);
    await nvim.input("A<CR>");
    await expectCursor(["> - one", "> "], [1, 2]);
  });

  test("o opens the next item", async () => {
    await openMarkdown(["> 1. one", "> 2. two"]);
    await nvim.input("ox<Esc>");
    await expectBuffer(nvim, ["> 1. one", "> 2. x", "> 3. two"]);
  });

  test("a plain quote line continues as before", async () => {
    await openMarkdown(["> one"]);
    await nvim.input("A<CR>");
    await expectCursor(["> one", "> "], [1, 2]);
  });

  test("the second line of a wrapped item continues as before", async () => {
    await openMarkdown(["- one", "  two"], 1);
    await nvim.input("A<CR>");
    await expectCursor(["- one", "  two", "  "], [2, 2]);
  });

  test("one undo restores the list after a renumbering Enter, and redo reapplies it", async () => {
    await openMarkdown(["> 1. one", "> 2. two"]);
    await nvim.input("A<CR><Esc>");
    await expectBuffer(nvim, ["> 1. one", "> 2. ", "> 3. two"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["> 1. one", "> 2. two"]);
    await nvim.input("<C-R>");
    await expectBuffer(nvim, ["> 1. one", "> 2. ", "> 3. two"]);
  });

  test("dot-repeat continues the list as typing it again does", async () => {
    await openMarkdown(["> - a", "> - b"]);
    await nvim.input("A<CR>x<Esc>G.");
    await expectBuffer(nvim, ["> - a", "> - x", "> - b", "> - x"]);
  });

  test("a macro replays it with the numbers of its new place", async () => {
    await openMarkdown(["> 1. a", "> 2. b"]);
    await nvim.input("qqA<CR>x<Esc>jq@q");
    await expectBuffer(nvim, ["> 1. a", "> 2. x", "> 3. b", "> 4. x"]);
  });
});

describe("O opens a list item above", () => {
  test("in an ordered list, renumbering the items below", async () => {
    await openMarkdown(["1. one", "2. two", "3. three"], 1);
    await nvim.input("O");
    await expectCursor(["1. one", "2. ", "3. two", "4. three"], [1, 3]);
    await nvim.input("<Esc>");
  });

  test("above the first item, keeping the number the list starts at", async () => {
    await openMarkdown(["5. one", "6. two"]);
    await nvim.input("Ox<Esc>");
    await expectBuffer(nvim, ["5. x", "6. one", "7. two"]);
  });

  test("in a nested ordered list, leaving the outer list alone", async () => {
    await openMarkdown(["1. one", "   1. a", "   2. b", "2. two"], 2);
    await nvim.input("Ox<Esc>");
    await expectBuffer(nvim, ["1. one", "   1. a", "   2. x", "   3. b", "2. two"]);
  });

  test("in an ordered list inside a blockquote", async () => {
    await openMarkdown(["> 1. one", "> 2. two"], 1);
    await nvim.input("Ox<Esc>");
    await expectBuffer(nvim, ["> 1. one", "> 2. x", "> 3. two"]);
  });

  test("in a bullet list", async () => {
    await openMarkdown(["- one", "- two"], 1);
    await nvim.input("Ox<Esc>");
    await expectBuffer(nvim, ["- one", "- x", "- two"]);
  });

  test("in a task list, with an unchecked box", async () => {
    await openMarkdown(["- [x] one", "- [ ] two"]);
    await nvim.input("Ox<Esc>");
    await expectBuffer(nvim, ["- [ ] x", "- [x] one", "- [ ] two"]);
  });

  test("on a paragraph line opens a plain line", async () => {
    await openMarkdown(["text", "more"], 1);
    await nvim.input("Ox<Esc>");
    await expectBuffer(nvim, ["text", "x", "more"]);
  });

  test("on the second line of an item opens the same line as before", async () => {
    await openMarkdown(["1. one", "   more", "2. two"], 1);
    await nvim.input("Ox<Esc>");
    await expectBuffer(nvim, ["1. one", "x", "   more", "2. two"]);
    await openMarkdown(["1. one", "   more", "2. two"], 1, plain);
    await plain.input("Ox<Esc>");
    await expectBuffer(plain, ["1. one", "x", "   more", "2. two"]);
  });

  test("inside a fenced block opens a plain line", async () => {
    await openMarkdown(["```", "1. one", "2. two", "```"], 2);
    await nvim.input("Ox<Esc>");
    await expectBuffer(nvim, ["```", "1. one", "x", "2. two", "```"]);
  });

  test("one undo removes the item and its renumbering, and redo restores both", async () => {
    await openMarkdown(["1. one", "2. two", "3. three"], 1);
    await nvim.input("Ox<Esc>");
    await expectBuffer(nvim, ["1. one", "2. x", "3. two", "4. three"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["1. one", "2. two", "3. three"]);
    await nvim.input("<C-R>");
    await expectBuffer(nvim, ["1. one", "2. x", "3. two", "4. three"]);
  });

  test("dot-repeat opens another item with the number of its place", async () => {
    await openMarkdown(["1. a", "2. b", "3. c"], 1);
    await nvim.input("Ox<Esc>G.");
    await expectBuffer(nvim, ["1. a", "2. x", "3. b", "4. x", "5. c"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["1. a", "2. x", "3. b", "4. c"]);
  });

  test("a macro replays it", async () => {
    await openMarkdown(["1. a", "2. b", "3. c"], 1);
    await nvim.input("qqOx<Esc>jq@q");
    await expectBuffer(nvim, ["1. a", "2. x", "3. x", "4. b", "5. c"]);
  });

  test("with a count falls back to Vim's own O", async () => {
    await openMarkdown(["1. a", "2. b", "3. c"], 1);
    await nvim.input("2Ox<Esc>");
    await expectBuffer(nvim, ["1. a", "x", "x", "2. b", "3. c"]);
  });

  test("o still opens the next item", async () => {
    await openMarkdown(["1. a", "2. b", "3. c"]);
    await nvim.input("ox<Esc>");
    await expectBuffer(nvim, ["1. a", "2. x", "3. b", "4. c"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["1. a", "2. b", "3. c"]);
  });
});

describe("normal-mode edits renumber the ordered list they change", () => {
  test("dd on a middle item", async () => {
    await openMarkdown(["1. one", "2. two", "3. three"], 1);
    await nvim.input("dd");
    await expectBuffer(nvim, ["1. one", "2. three"]);
  });

  test("dd on the first item keeps the number the list starts at", async () => {
    await openMarkdown(["4. one", "5. two", "6. three"]);
    await nvim.input("dd");
    await expectBuffer(nvim, ["4. two", "5. three"]);
  });

  test("dd with a count", async () => {
    await openMarkdown(["1. a", "2. b", "3. c", "4. d", "5. e"], 1);
    await nvim.input("3dd");
    await expectBuffer(nvim, ["1. a", "2. e"]);
  });

  test("dd in a nested list leaves the outer list alone", async () => {
    await openMarkdown(["1. a", "   1. x", "   2. y", "   3. z", "2. b"], 2);
    await nvim.input("dd");
    await expectBuffer(nvim, ["1. a", "   1. x", "   2. z", "2. b"]);
  });

  test("dd in a list inside a blockquote", async () => {
    await openMarkdown(["> 1. one", "> 2. two", "> 3. three"], 1);
    await nvim.input("dd");
    await expectBuffer(nvim, ["> 1. one", "> 2. three"]);
  });

  test("dd keeps the alignment of a marker that loses a digit", async () => {
    await openMarkdown(["8. a", "9. b", "10. c", "11. d"], 1);
    await nvim.input("dd");
    await expectBuffer(nvim, ["8. a", "9.  c", "10. d"]);
  });

  test("a Visual-mode delete", async () => {
    await openMarkdown(["1. a", "2. b", "3. c", "4. d"], 1);
    await nvim.input("Vjd");
    await expectBuffer(nvim, ["1. a", "2. d"]);
  });

  test("yyp on the first item", async () => {
    await openMarkdown(["1. one", "2. two"]);
    await nvim.input("yyp");
    await expectBuffer(nvim, ["1. one", "2. one", "3. two"]);
  });

  test("yyP above the first item keeps the number the list starts at", async () => {
    await openMarkdown(["5. one", "6. two"]);
    await nvim.input("yyP");
    await expectBuffer(nvim, ["5. one", "6. one", "7. two"]);
  });

  test("a paste with a count", async () => {
    await openMarkdown(["1. a", "2. b"]);
    await nvim.input("yy3p");
    await expectBuffer(nvim, ["1. a", "2. a", "3. a", "4. a", "5. b"]);
  });

  test("a paste of several items", async () => {
    await openMarkdown(["1. a", "2. b", "3. c"]);
    await nvim.input("yjGp");
    await expectBuffer(nvim, ["1. a", "2. b", "3. c", "4. a", "5. b"]);
  });

  test("ddp swaps two items", async () => {
    await openMarkdown(["1. a", "2. b", "3. c"]);
    await nvim.input("ddp");
    await expectBuffer(nvim, ["1. b", "2. a", "3. c"]);
  });

  test(":move keeps the number the list starts at", async () => {
    await openMarkdown(["1. a", "2. b", "3. c"]);
    await nvim.input(":move +1<CR>");
    await expectBuffer(nvim, ["1. b", "2. a", "3. c"]);
  });

  test("J on two items", async () => {
    await openMarkdown(["1. a", "2. b", "3. c"]);
    await nvim.input("J");
    await expectBuffer(nvim, ["1. a 2. b", "2. c"]);
  });

  test("cc on an item that becomes a paragraph line", async () => {
    await openMarkdown(["1. a", "2. b", "3. c"], 1);
    await nvim.input("ccplain<Esc>");
    await expectBuffer(nvim, ["1. a", "plain", "2. c"]);
  });

  test("a new number on the first item restarts the list from it", async () => {
    await openMarkdown(["1. a", "2. b", "3. c"]);
    await nvim.input("r5");
    await expectBuffer(nvim, ["5. a", "6. b", "7. c"]);
  });

  test("a new number on a later item is put back in sequence", async () => {
    await openMarkdown(["1. a", "2. b", "3. c"], 1);
    await nvim.input("r7");
    await expectBuffer(nvim, ["1. a", "2. b", "3. c"]);
  });

  test("one undo restores a deleted item and the old numbers, and redo removes both again", async () => {
    await openMarkdown(["1. one", "2. two", "3. three"], 1);
    await nvim.input("dd");
    await expectBuffer(nvim, ["1. one", "2. three"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["1. one", "2. two", "3. three"]);
    await nvim.input("<C-R>");
    await expectBuffer(nvim, ["1. one", "2. three"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["1. one", "2. two", "3. three"]);
  });

  test("one undo removes a pasted item and its renumbering, and redo restores both", async () => {
    await openMarkdown(["1. one", "2. two"]);
    await nvim.input("yyp");
    await expectBuffer(nvim, ["1. one", "2. one", "3. two"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["1. one", "2. two"]);
    await nvim.input("<C-R>");
    await expectBuffer(nvim, ["1. one", "2. one", "3. two"]);
  });

  test("each undo steps back through one edit with its renumbering", async () => {
    await openMarkdown(["1. a", "2. b", "3. c", "4. d"], 1);
    await nvim.input("ddjdd");
    await expectBuffer(nvim, ["1. a", "2. c"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["1. a", "2. c", "3. d"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["1. a", "2. b", "3. c", "4. d"]);
    await nvim.input("<C-R><C-R>");
    await expectBuffer(nvim, ["1. a", "2. c"]);
  });

  test("dot-repeat of dd renumbers again", async () => {
    await openMarkdown(["1. a", "2. b", "3. c", "4. d"], 1);
    await nvim.input("dd.");
    await expectBuffer(nvim, ["1. a", "2. d"]);
  });

  test("dot-repeat of a paste renumbers again", async () => {
    await openMarkdown(["1. a", "2. b"]);
    await nvim.input("yyp.");
    await expectBuffer(nvim, ["1. a", "2. a", "3. a", "4. b"]);
  });

  test("a macro of dd renumbers after every replay, and one undo takes back the whole replay", async () => {
    await openMarkdown(["1. a", "2. b", "3. c", "4. d", "5. e"], 1);
    await nvim.input("qqddq");
    await expectBuffer(nvim, ["1. a", "2. c", "3. d", "4. e"]);
    await nvim.input("2@q");
    await expectBuffer(nvim, ["1. a", "2. e"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["1. a", "2. c", "3. d", "4. e"]);
  });

  test("a macro of a paste renumbers after every replay", async () => {
    await openMarkdown(["1. a", "2. b"]);
    await nvim.input("qqyypq@q");
    await expectBuffer(nvim, ["1. a", "2. a", "3. a", "4. b"]);
  });

  test("the change marks stay on the user's edit", async () => {
    await openMarkdown(["1. a", "2. b", "3. c", "4. d"]);
    await nvim.input("yyp");
    await expectBuffer(nvim, ["1. a", "2. a", "3. b", "4. c", "5. d"]);
    expect(await nvim.lua('return { vim.fn.line("\'["), vim.fn.line("\']") }')).toEqual([2, 2]);
  });
});

describe("renumbering leaves everything else alone", () => {
  const irregular = ["text", "1. a", "3. b", "7. c", "", "- x", "- y"];

  test("an edit on a paragraph line next to an ordered list", async () => {
    await openMarkdown(irregular);
    await nvim.input("dd");
    await expectBuffer(nvim, irregular.slice(1));
  });

  test("an edit to the text of an ordered item", async () => {
    await openMarkdown(irregular, 2);
    await nvim.input("$x");
    await expectBuffer(nvim, ["text", "1. a", "3. ", "7. c", "", "- x", "- y"]);
  });

  test("an edit in a bullet list", async () => {
    await openMarkdown(irregular, 5);
    await nvim.input("ddyyp");
    await expectBuffer(nvim, ["text", "1. a", "3. b", "7. c", "", "- y", "- y"]);
  });

  test("numbered lines inside a fenced block", async () => {
    await openMarkdown(["```", "1. a", "2. b", "3. c", "```"], 2);
    await nvim.input("dd");
    await expectBuffer(nvim, ["```", "1. a", "3. c", "```"]);
  });

  test("undo and redo, which bring back numbers exactly as they were", async () => {
    await openMarkdown(["1. a", "3. b", "7. c", "9. d"], 1);
    await nvim.input("dd");
    await expectBuffer(nvim, ["1. a", "2. c", "3. d"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["1. a", "3. b", "7. c", "9. d"]);
    await nvim.input("<C-R>");
    await expectBuffer(nvim, ["1. a", "2. c", "3. d"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["1. a", "3. b", "7. c", "9. d"]);
    expect(await nvim.lua("return vim.fn.undotree().seq_cur < vim.fn.undotree().seq_last")).toBe(
      true,
    );
  });

  test("a number typed over in Insert mode", async () => {
    await openMarkdown(["1. a", "2. b", "3. c"], 1);
    await nvim.input("I<Del>7<Esc>");
    await expectBuffer(nvim, ["1. a", "7. b", "3. c"]);
  });

  test("lines joined with Backspace in Insert mode", async () => {
    await openMarkdown(["1. a", "", "3. c"], 1);
    await nvim.input("I<BS><Esc>");
    await expectBuffer(nvim, ["1. a", "3. c"]);
  });

  test("a buffer that is not Markdown", async () => {
    await openTypeScript(nvim, ["1. a", "2. b", "3. c"]);
    await nvim.place(1, 0);
    await nvim.input("ddyyp");
    await expectBuffer(nvim, ["1. a", "3. c", "3. c"]);
  });

  test("a Markdown buffer that is not the current one", async () => {
    await openMarkdown(["1. a", "2. b", "3. c"]);
    const buf = await nvim.lua("return vim.api.nvim_get_current_buf()");
    await nvim.lua("vim.cmd('new')");
    await nvim.lua(`vim.api.nvim_buf_set_lines(${String(buf)}, 1, 2, true, {})`);
    await nvim.lua("vim.cmd('bwipeout!')");
    await expectBuffer(nvim, ["1. a", "3. c"]);
  });
});

describe("Tab and Shift-Tab move a list item with its children", () => {
  test("Tab at the start of the item text indents the item, its lines and its nested items", async () => {
    await openMarkdown(["- above", "- parent", "  detail", "", "  - child", "- below"], 1);
    await nvim.input("0Wi<Tab>");
    await expectCursor(
      ["- above", "  - parent", "    detail", "", "    - child", "- below"],
      [1, 4],
    );
    await nvim.input("<Esc>");
  });

  test("Shift-Tab anywhere in the item text outdents them", async () => {
    await openMarkdown(["- above", "  - parent", "    detail", "    - child", "- below"], 1);
    await nvim.input("A<S-Tab>");
    await expectCursor(["- above", "- parent", "  detail", "  - child", "- below"], [1, 8]);
    await nvim.input("<Esc>");
  });

  test("Tab on an ordered item renumbers both lists", async () => {
    await openMarkdown(["1. above", "2. parent", "   1. child", "3. below"], 1);
    await nvim.input("0Wi<Tab><Esc>");
    await expectBuffer(nvim, ["1. above", "   1. parent", "      1. child", "2. below"]);
  });

  test("Shift-Tab on an ordered item renumbers both lists", async () => {
    await openMarkdown(["1. a", "   1. b", "      1. c", "   2. d", "2. e"], 1);
    await nvim.input("A<S-Tab><Esc>");
    await expectBuffer(nvim, ["1. a", "2. b", "   1. c", "   2. d", "3. e"]);
  });

  test("Tab inside a blockquote", async () => {
    await openMarkdown(["> 1. Outer", "> 2. Inner", ">    1. Child"], 1);
    await nvim.input("0WWi<Tab><Esc>");
    await expectBuffer(nvim, ["> 1. Outer", ">    1. Inner", ">       1. Child"]);
  });

  test("Shift-Tab inside a blockquote", async () => {
    await openMarkdown(["> 1. Outer", ">    1. Inner", ">       1. Child"], 1);
    await nvim.input("A<S-Tab><Esc>");
    await expectBuffer(nvim, ["> 1. Outer", "> 2. Inner", ">    1. Child"]);
  });

  test("Tab before the marker moves only that line, as before", async () => {
    await openMarkdown(["- above", "- parent", "  - child"], 1);
    await nvim.input("I<Tab><Esc>");
    await expectBuffer(nvim, ["- above", "  - parent", "  - child"]);
  });

  test("Tab after the start of the item text inserts whitespace, as before", async () => {
    await openMarkdown(["- above", "- parent", "  - child"], 1);
    await nvim.input("A<Tab>x<Esc>");
    await expectBuffer(nvim, ["- above", "- parent  x", "  - child"]);
  });

  test("Tab on an item without children is unchanged", async () => {
    await openMarkdown(["- a", "- b"], 1);
    await nvim.input("0Wi<Tab><Esc>");
    await expectBuffer(nvim, ["- a", "  - b"]);
  });

  test("Shift-Tab on a top-level item leaves its children where they are", async () => {
    await openMarkdown(["- a", "  - b", "- c"]);
    await nvim.input("A<S-Tab>x<Esc>");
    await expectBuffer(nvim, ["- ax", "  - b", "- c"]);
  });

  test("a move that would not keep the item's shape falls back to the single line", async () => {
    await openMarkdown(["- a", "  10. b", "  11. c", "      - d"], 2);
    await nvim.input("A<S-Tab><Esc>");
    const withStructure = (await nvim.state()).lines;
    await openMarkdown(["- a", "  10. b", "  11. c", "      - d"], 2, plain);
    await plain.input("A<S-Tab><Esc>");
    expect(withStructure).toEqual((await plain.state()).lines);
  });

  test("one undo puts a bullet item and its children back, and redo moves them again", async () => {
    await openMarkdown(["- above", "- parent", "  detail", "  - child"], 1);
    await nvim.input("0Wi<Tab><Esc>");
    await expectBuffer(nvim, ["- above", "  - parent", "    detail", "    - child"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["- above", "- parent", "  detail", "  - child"]);
    await nvim.input("<C-R>");
    await expectBuffer(nvim, ["- above", "  - parent", "    detail", "    - child"]);
  });

  test("an ordered item undoes in the two steps Tab already takes: the renumbering, then the move", async () => {
    await openMarkdown(["1. above", "2. parent", "   1. child", "3. below"], 1);
    await nvim.input("0Wi<Tab><Esc>u");
    await expectBuffer(nvim, ["1. above", "   2. parent", "      1. child", "3. below"]);
    await nvim.input("u");
    await expectBuffer(nvim, ["1. above", "2. parent", "   1. child", "3. below"]);
    await nvim.input("<C-R><C-R>");
    await expectBuffer(nvim, ["1. above", "   1. parent", "      1. child", "2. below"]);
  });

  test("a macro replays the move with the children", async () => {
    await openMarkdown(["- a", "- b", "  - c", "- d", "  - e"], 1);
    await nvim.input("qq0Wi<Tab><Esc>q4G@q");
    await expectBuffer(nvim, ["- a", "  - b", "    - c", "  - d", "    - e"]);
  });

  test("a macro replays Shift-Tab with the children", async () => {
    await openMarkdown(["- a", "  - b", "    - c", "  - d", "    - e"], 1);
    await nvim.input("qqA<S-Tab><Esc>q4G@q");
    await expectBuffer(nvim, ["- a", "- b", "  - c", "- d", "  - e"]);
  });

  test.fails("dot-repeat moves the children too", async () => {
    await openMarkdown(["- a", "- b", "  - c", "- d", "  - e"], 1);
    await nvim.input("0Wi<Tab><Esc>4G0W.");
    await expectBuffer(nvim, ["- a", "  - b", "    - c", "  - d", "    - e"]);
  });
});

describe("with markdown.structure off", () => {
  test("Enter in a quoted list leaves a bare quote line", async () => {
    await openMarkdown(["> - one"], 0, plain);
    await plain.input("A<CR><Esc>");
    await expectBuffer(plain, ["> - one", "> "]);
  });

  test("O opens a plain line", async () => {
    await openMarkdown(["1. one", "2. two"], 1, plain);
    await plain.input("Ox<Esc>");
    await expectBuffer(plain, ["1. one", "x", "2. two"]);
  });

  test("dd and yyp do not renumber", async () => {
    await openMarkdown(["1. one", "2. two", "3. three"], 1, plain);
    await plain.input("ddyyp");
    await expectBuffer(plain, ["1. one", "3. three", "3. three"]);
  });

  test("Tab moves only the marker line", async () => {
    await openMarkdown(["- above", "- parent", "  - child"], 1, plain);
    await plain.input("0Wi<Tab><Esc>");
    await expectBuffer(plain, ["- above", "  - parent", "  - child"]);
  });

  test("no TextChanged hook is registered and the structure modules stay unloaded", async () => {
    await openMarkdown(["1. one"], 0, plain);
    await plain.input("A<CR><Tab><Esc>O<Esc>dd");
    expect(
      await plain.lua(
        "return #vim.api.nvim_get_autocmds({ group = 'vscode_typing', event = 'TextChanged' })",
      ),
    ).toBe(0);
    expect(
      await plain.lua(
        "return vim.tbl_filter(function(name) return name:find('^vscode_typing%.structure') ~= nil end, vim.tbl_keys(package.loaded))",
      ),
    ).toEqual([]);
  });
});
