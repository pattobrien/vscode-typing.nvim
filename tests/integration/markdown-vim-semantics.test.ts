import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";
import { structureModes } from "../support/structure.ts";
import { expectBuffer } from "../support/typescript.ts";

describe.each(structureModes)("with $name", ({ options }) => {
  let nvim: Nvim;
  beforeAll(async () => {
    nvim = await startNvim(options);
    await nvim.client.uiAttach(80, 24, { ext_linegrid: true });
  });
  afterAll(async () => {
    await nvim.quit();
  });

  async function openMarkdown(lines: string[]) {
    await nvim.open({
      filetype: "markdown",
      language: "markdown",
      lines,
      tabSize: 2,
      indentSize: 2,
      insertSpaces: true,
    });
  }

  describe("Markdown list editing keeps Vim semantics", () => {
    test("dot-repeat after Enter continues a list", async () => {
      await openMarkdown(["- a", "- b"]);
      await nvim.input("A<CR>x<Esc>G.");
      await expectBuffer(nvim, ["- a", "- x", "- b", "- x"]);
    });

    test("one undo restores the list after a renumbering Enter", async () => {
      await openMarkdown(["1. a", "2. b", "3. c"]);
      await nvim.input("A<CR><Esc>");
      await expectBuffer(nvim, ["1. a", "2. ", "3. b", "4. c"]);
      await nvim.input("u");
      await expectBuffer(nvim, ["1. a", "2. b", "3. c"]);
    });

    test("text typed after a renumbering Enter is its own undo step, as in VS Code", async () => {
      await openMarkdown(["1. a", "2. b", "3. c"]);
      await nvim.input("A<CR>x<Esc>");
      await expectBuffer(nvim, ["1. a", "2. x", "3. b", "4. c"]);
      await nvim.input("u");
      await expectBuffer(nvim, ["1. a", "2. ", "3. b", "4. c"]);
      await nvim.input("u");
      await expectBuffer(nvim, ["1. a", "2. b", "3. c"]);
    });

    test("redo after undo reapplies the renumbering", async () => {
      await openMarkdown(["1. a", "2. b"]);
      await nvim.input("A<CR>x<Esc>u<C-R>");
      await expectBuffer(nvim, ["1. a", "2. x", "3. b"]);
    });

    test("a macro builds a nested list and replays it", async () => {
      await openMarkdown(["", ""]);
      await nvim.input("qqi- a<CR><Tab>b<CR><S-Tab>c<Esc>jq@q");
      await expectBuffer(nvim, ["- a", "  - b", "- c", "- a", "  - b", "- c"]);
    });

    test("Tab and Shift-Tab on list items repeat with a count-free dot", async () => {
      await openMarkdown(["- a", "- ", "- "]);
      await nvim.input("jA<Tab><Esc>j.");
      await expectBuffer(nvim, ["- a", "  - ", "  - "]);
      await nvim.input("A<S-Tab><Esc>k.");
      await expectBuffer(nvim, ["- a", "- ", "- "]);
    });

    test("Enter with the completion popup visible accepts the completion, not the list", async () => {
      await openMarkdown(["- apple", "- apricot", "- ap"]);
      await nvim.input("GA<C-N>");
      await nvim.input("<C-N>");
      expect(await nvim.lua("return vim.fn.pumvisible()")).toBe(1);
      await nvim.input("<CR>x<Esc>");
      await expectBuffer(nvim, ["- apple", "- apricot", "- apricot", "x"]);
    });

    test("Enter in a read-only buffer is not list editing", async () => {
      await openMarkdown(["- a"]);
      await nvim.lua("vim.bo.readonly = true");
      await nvim.input("A<CR>x<Esc>");
      await nvim.lua("vim.bo.readonly = false");
      await expectBuffer(nvim, ["- a", "x"]);
    });

    test("Tab during an active snippet jumps to the next tabstop instead of indenting the item", async () => {
      await openMarkdown(["- a"]);
      await nvim.input("A<Cmd>lua vim.snippet.expand('b$1c$0')<CR>");
      expect(await nvim.lua("return vim.snippet.active()")).toBe(true);
      await nvim.input("<Tab>x<Esc>");
      await expectBuffer(nvim, ["- abcx"]);
    });

    test("Enter in Replace mode is not list editing", async () => {
      await openMarkdown(["- a"]);
      await nvim.input("A<Esc>R<CR>x<Esc>");
      const state = await nvim.state();
      expect(state.lines[1]).not.toMatch(/^- /);
    });
  });

  describe("Markdown filetypes", () => {
    test.each(["rmd", "quarto", "mdx"])("%s buffers get list editing", async (filetype) => {
      await nvim.open({
        filetype,
        language: "markdown",
        lines: ["- a"],
        tabSize: 2,
        indentSize: 2,
        insertSpaces: true,
      });
      await nvim.input("A<CR>b<Esc>");
      await expectBuffer(nvim, ["- a", "- b"]);
    });
  });
});
