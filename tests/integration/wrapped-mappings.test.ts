import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vite-plus/test";
import { z } from "zod";
import { luaJson, startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";
import { structureModes } from "../support/structure.ts";
import { expectBuffer, openTypeScript } from "../support/typescript.ts";

const Fallbacks = z.record(z.string(), z.number());

describe.each(structureModes)("with $name", ({ options }) => {
  let nvim: Nvim;
  let before: Record<string, number>;

  beforeAll(async () => {
    nvim = await startNvim(options);
    await nvim.client.uiAttach(80, 24, { ext_linegrid: true });
    await nvim.lua(
      `T.wrap_mappings_on_insert(${luaJson({ i: ["<CR>", "<Tab>", "<S-Tab>"], s: ["<Tab>", "<S-Tab>"] })})`,
    );
  });
  afterAll(async () => {
    await nvim.quit();
  });

  async function fallbacks() {
    return Fallbacks.parse(await nvim.lua("return require('vscode_typing').status().fallbacks"));
  }

  beforeEach(async () => {
    before = await fallbacks();
  });
  afterEach(async () => {
    expect(await fallbacks()).toEqual(before);
  });

  async function feed(keys: string) {
    await nvim.lua(`T.feed(${luaJson(keys)})`);
  }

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

  describe("keys a completion plugin wraps as expr mappings, typed in one batch", () => {
    test("Enter between brackets keeps the keys typed after it in order", async () => {
      await openTypeScript(nvim);
      await feed("ifunction f(a<Right> {<CR>return [1, 2<Right>;<Esc>");
      await expectBuffer(nvim, ["function f(a) {", "  return [1, 2];", "}"]);
    });

    test("Tab and Shift-Tab indent and outdent in order", async () => {
      await openTypeScript(nvim);
      await feed("iif (a) {<CR>b;<CR><Tab>c;<CR><S-Tab>d;<Esc>");
      await expectBuffer(nvim, ["if (a) {", "  b;", "    c;", "  d;", "}"]);
    });

    test("a doc comment continues after Enter", async () => {
      await openTypeScript(nvim);
      await feed("i/**<CR>hello<Esc>");
      await expectBuffer(nvim, ["/**", " * hello", " */"]);
    });

    test("Enter continues and ends a Markdown list", async () => {
      await openMarkdown([""]);
      await feed("i- one<CR>two<CR><CR>plain<Esc>");
      await expectBuffer(nvim, ["- one", "- two", "plain"]);
    });

    test("Tab and Shift-Tab nest and unnest Markdown list items", async () => {
      await openMarkdown([""]);
      await feed("i- a<CR><Tab>b<CR><S-Tab>c<Esc>");
      await expectBuffer(nvim, ["- a", "  - b", "- c"]);
    });
  });

  describe("keys a completion plugin wraps as expr mappings, replayed by Vim", () => {
    test("a macro with Enter replays in order", async () => {
      await openTypeScript(nvim, ["a", "b"]);
      await nvim.input("qqA {<CR>x;<Esc>Gq@q");
      await expectBuffer(nvim, ["a {", "  x;", "}", "b {", "  x;", "}"]);
    });

    test("a macro set from a register replays Enter and Tab in order", async () => {
      await openTypeScript(nvim, ["foo(a);"]);
      await nvim.lua(
        `vim.fn.setreg("q", vim.api.nvim_replace_termcodes(${luaJson("A<CR>if (x) {<CR>y();<CR><Tab>z();<Esc>")}, true, false, true))`,
      );
      await nvim.input("@q");
      await expectBuffer(nvim, ["foo(a);", "if (x) {", "  y();", "    z();", "}"]);
    });

    test("a macro builds a nested Markdown list and replays it", async () => {
      await openMarkdown(["", ""]);
      await nvim.input("qqi- a<CR><Tab>b<CR><S-Tab>c<Esc>jq@q");
      await expectBuffer(nvim, ["- a", "  - b", "- c", "- a", "  - b", "- c"]);
    });

    test("dot-repeat after Enter between brackets", async () => {
      await openTypeScript(nvim, ["a", "b"]);
      await nvim.input("A {<CR>x<Esc>G.");
      await expectBuffer(nvim, ["a {", "  x", "}", "b {", "  x", "}"]);
    });

    test("dot-repeat after Enter continues a Markdown list", async () => {
      await openMarkdown(["- a", "- b"]);
      await nvim.input("A<CR>x<Esc>G.");
      await expectBuffer(nvim, ["- a", "- x", "- b", "- x"]);
    });

    test("dot-repeat after Tab and Shift-Tab on Markdown list items", async () => {
      await openMarkdown(["- a", "- ", "- "]);
      await nvim.input("jA<Tab><Esc>j.");
      await expectBuffer(nvim, ["- a", "  - ", "  - "]);
      await nvim.input("A<S-Tab><Esc>k.");
      await expectBuffer(nvim, ["- a", "- ", "- "]);
    });
  });
});
