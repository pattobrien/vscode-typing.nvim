import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { luaJson, startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";
import { expectBuffer, openTypeScript } from "../support/typescript.ts";

const Status = z.object({
  ready: z.boolean(),
  pid: z.number().optional(),
  failing: z.boolean(),
  buffers: z.array(z.object({ opened: z.boolean() })),
});

let nvim: Nvim;
beforeAll(async () => {
  nvim = await startNvim();
});
afterAll(async () => {
  await nvim.quit();
});

async function status() {
  return Status.parse(await nvim.lua("return require('vscode_typing').status()"));
}

async function notifications() {
  return z.array(z.string()).parse(await nvim.lua("return T.notifications"));
}

async function waitUntil(check: () => Promise<boolean>) {
  const deadline = performance.now() + 10_000;
  while (!(await check())) {
    if (performance.now() > deadline) throw new Error("condition not reached");
    await sleep(1);
  }
}

test("a killed helper degrades to plain Vim, notifies once and restarts", async () => {
  await openTypeScript(nvim, [""]);
  await nvim.input("ia(");
  await expectBuffer(nvim, ["a()"]);
  const { pid } = await status();
  if (pid === undefined) throw new Error("helper has no pid");

  process.kill(pid, "SIGSTOP");
  await nvim.input("<C-G>U<Right>b(");
  process.kill(pid, "SIGKILL");
  await nvim.input("c(");
  expect((await nvim.state()).lines).toEqual(["a()b(c("]);

  await waitUntil(async () => {
    const current = await status();
    return current.ready && current.pid !== pid && current.buffers.every((buffer) => buffer.opened);
  });
  await nvim.input("d(");
  await expectBuffer(nvim, ["a()b(c(d()"]);
  expect(await notifications()).toHaveLength(1);
});

const Fallbacks = z.object({ timeout: z.number(), busy: z.number() }).loose();

test("a stalled helper costs one deadline, counts fallbacks and notifies once per burst", async () => {
  await openTypeScript(nvim, [""]);
  await nvim.input("ia(");
  await expectBuffer(nvim, ["a()"]);
  const before = Fallbacks.parse(
    await nvim.lua("return require('vscode_typing').status().fallbacks"),
  );
  const notified = (await notifications()).length;
  const { pid } = await status();
  if (pid === undefined) throw new Error("helper has no pid");

  process.kill(pid, "SIGSTOP");
  try {
    await nvim.input("<C-G>U<Right>[[[");
  } finally {
    process.kill(pid, "SIGCONT");
  }
  expect((await nvim.state()).lines).toEqual(["a()[[["]);
  const after = Fallbacks.parse(
    await nvim.lua("return require('vscode_typing').status().fallbacks"),
  );
  expect([after.timeout - before.timeout, after.busy - before.busy]).toEqual([1, 2]);
  const added = (await notifications()).slice(notified);
  expect(added).toHaveLength(1);
  expect(added[0]).toMatch(/missed the \d+ ms deadline on 3 keys/);

  await waitUntil(async () =>
    z.boolean().parse(await nvim.lua("return require('vscode_typing.helper').late == nil")),
  );
  await nvim.input("(");
  await expectBuffer(nvim, ["a()[[[()"]);
});

const helperPid = "require('vscode_typing.helper').pid";

test("a late reply that arrives during a batch lands before the next mapped key", async () => {
  await openTypeScript(nvim, [""]);
  const before = Fallbacks.parse(
    await nvim.lua("return require('vscode_typing').status().fallbacks"),
  );
  const keys = [
    `i<Cmd>lua vim.uv.kill(${helperPid}, 'sigstop')<CR>(`,
    `<Cmd>lua vim.uv.kill(${helperPid}, 'sigcont'); vim.uv.sleep(200)<CR>[x<Esc>`,
  ].join("");
  await nvim.lua(`T.feed(${luaJson(keys)})`);
  const after = Fallbacks.parse(
    await nvim.lua("return require('vscode_typing').status().fallbacks"),
  );
  expect([after.timeout - before.timeout, after.busy - before.busy]).toEqual([1, 0]);
  await expectBuffer(nvim, ["([x]"]);
});

test("a key run from inside another key's wait does not leave the helper busy", async () => {
  await openTypeScript(nvim, [""]);
  const before = Fallbacks.parse(
    await nvim.lua("return require('vscode_typing').status().fallbacks"),
  );
  await nvim.lua(
    `T.feed(${luaJson("i<Cmd>lua vim.schedule(function() require('vscode_typing').run('[') end)<CR>(x<Esc>")})`,
  );
  const after = Fallbacks.parse(
    await nvim.lua("return require('vscode_typing').status().fallbacks"),
  );
  expect([after.timeout - before.timeout, after.busy - before.busy]).toEqual([0, 1]);
  expect(await nvim.lua("return require('vscode_typing.helper').late == nil")).toBe(true);
  await nvim.input("A(");
  await expectBuffer(nvim, ["([x)()"]);
});
