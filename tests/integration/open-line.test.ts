import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";
import { structureModes } from "../support/structure.ts";
import { expectBuffer, openTypeScript } from "../support/typescript.ts";

describe.each(structureModes)("with $name", ({ options }) => {
  let nvim: Nvim;
  beforeAll(async () => {
    nvim = await startNvim(options);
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

  describe("o opens the line below as editor.action.insertLineAfter", () => {
    test("indents after an open brace with the engine's rules", async () => {
      await openTypeScript(nvim, ["if (a) {", "}"]);
      await nvim.input("ox;<Esc>");
      await expectBuffer(nvim, ["if (a) {", "  x;", "}"]);
    });

    test("continues a doc comment", async () => {
      await openTypeScript(nvim, ["/**", "function f() {}"]);
      await nvim.input("ox<Esc>");
      await expectBuffer(nvim, ["/**", " * x", "function f() {}"]);
    });

    test("dot-repeats with the typed text", async () => {
      await openTypeScript(nvim, ["a {", "b {"]);
      await nvim.input("ox;<Esc>G.");
      await expectBuffer(nvim, ["a {", "  x;", "b {", "  x;"]);
    });

    test("with a count falls back to Vim's own o", async () => {
      await openTypeScript(nvim, ["a"]);
      await nvim.input("3ox<Esc>");
      await expectBuffer(nvim, ["a", "x", "x", "x"]);
    });

    test("undoes in one step", async () => {
      await openTypeScript(nvim, ["if (a) {", "}"]);
      await nvim.input("ox;<Esc>u");
      await expectBuffer(nvim, ["if (a) {", "}"]);
    });

    test("replays in a macro", async () => {
      await openTypeScript(nvim, ["a {", "}", "b {", "}"]);
      await nvim.input("qqox;<Esc>jjq@q");
      await expectBuffer(nvim, ["a {", "  x;", "}", "b {", "  x;", "}"]);
    });

    test("leaves an auto-closed pair on its line and does not overtype it later", async () => {
      await openTypeScript(nvim);
      await nvim.input("ifoo(<Esc>o)<Esc>");
      await expectBuffer(nvim, ["foo()", ")"]);
    });

    test("from inside an auto-closed pair still in the insert session", async () => {
      await openTypeScript(nvim);
      await nvim.input("ifoo(<C-O>ox<Esc>");
      await expectBuffer(nvim, ["foo()", "x"]);
    });
  });

  describe("O opens the line above as editor.action.insertLineBefore", () => {
    test("keeps the indentation of the current line", async () => {
      await openTypeScript(nvim, ["if (a) {", "  b;", "}"]);
      await nvim.input("jOx;<Esc>");
      await expectBuffer(nvim, ["if (a) {", "  x;", "  b;", "}"]);
    });

    test("dot-repeats with the typed text", async () => {
      await openTypeScript(nvim, ["if (a) {", "  b;", "  c;", "}"]);
      await nvim.input("jOx;<Esc>jj.");
      await expectBuffer(nvim, ["if (a) {", "  x;", "  b;", "  x;", "  c;", "}"]);
    });

    test("undoes in one step", async () => {
      await openTypeScript(nvim, ["if (a) {", "  b;", "}"]);
      await nvim.input("jOx;<Esc>u");
      await expectBuffer(nvim, ["if (a) {", "  b;", "}"]);
    });

    test("with a count falls back to Vim's own O", async () => {
      await openTypeScript(nvim, ["a"]);
      await nvim.input("2Ox<Esc>");
      await expectBuffer(nvim, ["x", "x", "a"]);
    });
  });

  describe("o in Markdown continues a list", () => {
    test("on a bullet item", async () => {
      await openMarkdown(["- a"]);
      await nvim.input("ob<Esc>");
      await expectBuffer(nvim, ["- a", "- b"]);
    });

    test("on an ordered item, renumbering the items below, undone in one step", async () => {
      await openMarkdown(["1. a", "2. b", "3. c"]);
      await nvim.input("ox<Esc>");
      await expectBuffer(nvim, ["1. a", "2. x", "3. b", "4. c"]);
      await nvim.input("u");
      await expectBuffer(nvim, ["1. a", "2. b", "3. c"]);
    });

    test("on a paragraph line opens a plain line", async () => {
      await openMarkdown(["text"]);
      await nvim.input("ox<Esc>");
      await expectBuffer(nvim, ["text", "x"]);
    });
  });

  describe("mappings", () => {
    test("o and O are buffer-local and expose <Plug> mappings", async () => {
      await openTypeScript(nvim);
      const mapped = await nvim.lua(
        "return { vim.fn.maparg('o', 'n', false, true).buffer, vim.fn.maparg('<Plug>(vscode-typing-open-below)', 'n') ~= '', vim.fn.maparg('<Plug>(vscode-typing-open-above)', 'n') ~= '' }",
      );
      expect(mapped).toEqual([1, true, true]);
    });
  });
});
