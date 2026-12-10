import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { luaJson, startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";

let nvim: Nvim;
beforeAll(async () => {
  nvim = await startNvim();
});
afterAll(async () => {
  await nvim.quit();
});

async function attachedLanguage(filetype: string) {
  return nvim.lua(`
    local buf = vim.api.nvim_create_buf(true, false)
    vim.api.nvim_win_set_buf(0, buf)
    vim.bo[buf].expandtab = true
    vim.bo[buf].tabstop = 2
    vim.bo[buf].shiftwidth = 2
    vim.bo[buf].filetype = ${luaJson(filetype)}
    local states = require("vscode_typing.buffer").states
    vim.wait(10000, function() return states[buf] ~= nil and states[buf].opened end, 1)
    return states[buf] and states[buf].opened and states[buf].language or vim.NIL
  `);
}

describe("default filetype map", () => {
  test.each([
    ["toml", "toml"],
    ["env", "dotenv"],
    ["conf", "properties"],
    ["gitconfig", "properties"],
    ["editorconfig", "properties"],
    ["jsonl", "jsonl"],
  ])("a %s buffer attaches as %s", async (filetype, language) => {
    expect(await attachedLanguage(filetype)).toBe(language);
  });

  test("a toml buffer auto-closes and expands an array", async () => {
    await attachedLanguage("toml");
    await nvim.input('iarr = [<CR>"a",<Esc>');
    expect((await nvim.state()).lines).toEqual(["arr = [", '  "a",', "]"]);
  });
});
