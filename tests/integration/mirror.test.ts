import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { luaJson, startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";
import { expectBuffer, openTypeScript, waitForTokens } from "../support/typescript.ts";

let nvim: Nvim;
beforeAll(async () => {
  nvim = await startNvim();
});
afterAll(async () => {
  await nvim.quit();
});

async function typeBlockAtEnd(lines: string[]) {
  await nvim.input("<Esc>Go");
  await nvim.input("if (x) {<CR>y");
  await expectBuffer(nvim, [...lines, "if (x) {", "  y", "}"]);
  await nvim.input("<Esc>");
}

describe("mirror stays equal to the buffer", () => {
  test("after undo and redo", async () => {
    await openTypeScript(nvim, ["const a = 1;"]);
    await nvim.input("A foo(bar)<Esc>uu<C-r>");
    await expectBuffer(nvim, ["const a = 1; foo"]);
    await typeBlockAtEnd(["const a = 1; foo"]);
  });

  test("after :s", async () => {
    await openTypeScript(nvim, ["foo foo", "bar foo"]);
    await nvim.input(":%s/foo/baz/g<CR>");
    await expectBuffer(nvim, ["baz baz", "bar baz"]);
    await typeBlockAtEnd(["baz baz", "bar baz"]);
  });

  test("after dd and p", async () => {
    await openTypeScript(nvim, ["one", "two", "three"]);
    await nvim.input("ddp");
    await expectBuffer(nvim, ["two", "one", "three"]);
    await typeBlockAtEnd(["two", "one", "three"]);
  });

  test("after :e! reloads from disk", async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "vscode-typing-")), "reload.ts");
    writeFileSync(file, "let disk = 1;\n");
    await nvim.input("<Esc>");
    await nvim.lua(`vim.cmd.edit(${luaJson(file)})`);
    await nvim.lua("vim.bo.expandtab = true; vim.bo.shiftwidth = 2; vim.bo.tabstop = 2");
    await nvim.lua(
      "vim.wait(5000, function() local s = require('vscode_typing.buffer').states[vim.api.nvim_get_current_buf()]; return s and s.opened end, 1)",
    );
    await nvim.input("ochanged<Esc>");
    writeFileSync(file, "let disk = 2;\nlet more = 3;\n");
    await nvim.input(":e!<CR>");
    await expectBuffer(nvim, ["let disk = 2;", "let more = 3;"]);
    await typeBlockAtEnd(["let disk = 2;", "let more = 3;"]);
  });

  test("after an LSP-style nvim_buf_set_text edit in insert mode", async () => {
    await openTypeScript(nvim, ["call(arg)", ""]);
    await nvim.input("jifoo(");
    await nvim.lua("vim.api.nvim_buf_set_text(0, 0, 5, 0, 8, { 'renamed' })");
    await expectBuffer(nvim, ["call(renamed)", "foo()"]);
    await nvim.input(")");
    await expectBuffer(nvim, ["call(renamed)", "foo()"]);
    await typeBlockAtEnd(["call(renamed)", "foo()"]);
  });

  test("in a 3,000-line buffer", async () => {
    const lines = Array.from(
      { length: 3000 },
      (_, index) => `const value${index} = compute(${index}, "text");`,
    );
    await openTypeScript(nvim, lines);
    await waitForTokens(nvim);
    await nvim.input("1500Gofunction f() {<CR>return [1, 2];<Esc>");
    const state = await nvim.state();
    expect(state.lines.slice(1499, 1503)).toEqual([
      lines[1499],
      "function f() {",
      "  return [1, 2];",
      "}",
    ]);
    await expectBuffer(nvim, state.lines);
    await nvim.input("ggdG");
    await expectBuffer(nvim, [""]);
  });
});
