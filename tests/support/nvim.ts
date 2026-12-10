import { spawn } from "node:child_process";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { attach } from "neovim";
import type { NeovimClient } from "neovim";
import { z } from "zod";

export const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const driverFile = path.join(import.meta.dirname, "driver.lua");

export const EditorState = z.object({
  lines: z.array(z.string()),
  cursor: z.tuple([z.number(), z.number()]),
  mode: z.string(),
  seq: z.number(),
});
export type EditorState = z.infer<typeof EditorState>;

const MirrorState = z.object({
  buffer: z.array(z.string()),
  mirror: z.union([
    z.object({ lines: z.array(z.string()), mirror: z.array(z.string()), stale: z.boolean() }),
    z.null(),
  ]),
  stats: z.object({
    keys: z.number(),
    resyncs: z.number(),
    mismatches: z.number(),
    errors: z.number(),
    rss: z.number(),
  }),
});
export type MirrorState = z.infer<typeof MirrorState>;

export type BufferSpec = {
  filetype: string;
  language: string;
  lines: string[];
  tabSize: number;
  indentSize: number;
  insertSpaces: boolean;
  editor?: Record<string, unknown>;
};

export type Nvim = Awaited<ReturnType<typeof startNvim>>;

export function luaJson(value: unknown): string {
  return `vim.json.decode(${JSON.stringify(JSON.stringify(value))})`;
}

async function waitFor(check: () => Promise<boolean>, timeoutMs: number) {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    if (await check()) return;
    await sleep(0);
  }
  throw new Error("timed out waiting for neovim");
}

export function vimKey(key: string): string {
  if (key === "<Enter>") return "<CR>";
  if (key === "<") return "<LT>";
  return key;
}

const behaviourDeadlineMs = 1000;

export async function startNvim(options: Record<string, unknown> = {}) {
  const setupOptions = { verify: true, timeout_ms: behaviourDeadlineMs, ...options };
  const proc = spawn(
    "nvim",
    [
      "--clean",
      "-n",
      "--headless",
      "--embed",
      "--cmd",
      `set rtp^=${repoRoot}`,
      "-c",
      `luafile ${driverFile}`,
    ],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  const client: NeovimClient = attach({ proc });
  const lua = (code: string) => client.lua(code);
  await lua(`T.setup(${luaJson(setupOptions)})`);
  await lua("return T.wait_ready()");
  let seq = 0;

  async function state(): Promise<EditorState> {
    return EditorState.parse(await lua("return T.state()"));
  }

  async function input(keys: string) {
    seq++;
    await client.input(`${keys}<Cmd>lua T.done()<CR>`);
    const target = seq;
    await waitFor(
      async () => EditorState.shape.seq.parse(await lua("return T.seq")) >= target,
      10_000,
    );
  }

  return {
    client,
    proc,
    lua,
    state,
    input,
    async open(spec: BufferSpec) {
      await input("<Esc>");
      await lua(`return T.open(${luaJson(spec)})`);
    },
    async place(row: number, col: number) {
      await input(`<Cmd>lua T.place(${row}, ${col})<CR>`);
    },
    async insertMode() {
      await input("i");
    },
    async mirror(): Promise<MirrorState> {
      return MirrorState.parse(await lua("return T.mirror()"));
    },
    async registerTestLanguage(spec: unknown) {
      return lua(`return T.register_test_language(${luaJson(spec)})`);
    },
    async quit() {
      client.quit();
      await new Promise((resolve) => proc.once("exit", resolve));
    },
  };
}
