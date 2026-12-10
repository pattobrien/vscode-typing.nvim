import { setTimeout as sleep } from "node:timers/promises";
import { expect } from "vite-plus/test";
import { z } from "zod";
import type { Nvim } from "./nvim.ts";
import { mirrorFailures } from "./scenarios.ts";

export async function openTypeScript(nvim: Nvim, lines: string[] = [""]) {
  await nvim.open({
    filetype: "typescript",
    language: "typescript",
    lines,
    tabSize: 2,
    indentSize: 2,
    insertSpaces: true,
  });
}

export async function expectBuffer(nvim: Nvim, lines: string[]) {
  const state = await nvim.state();
  expect(state.lines).toEqual(lines);
  expect(mirrorFailures(await nvim.mirror(), "mirror")).toEqual([]);
  return state;
}

const Warming = z.object({ warmingBuffers: z.array(z.number()) });

export async function waitForTokens(nvim: Nvim) {
  const buf = z.number().parse(await nvim.lua("return vim.api.nvim_get_current_buf()"));
  while (
    Warming.parse(
      await nvim.lua("return require('vscode_typing.helper').request('stats')"),
    ).warmingBuffers.includes(buf)
  ) {
    await sleep(5);
  }
}
