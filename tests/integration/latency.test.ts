import { availableParallelism, loadavg } from "node:os";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { z } from "zod";
import { startNvim } from "../support/nvim.ts";
import type { Nvim } from "../support/nvim.ts";
import { expectBuffer, openTypeScript, waitForTokens } from "../support/typescript.ts";

const snippet = 'if (a[i] > b) { call("x", [1, 2]); }<CR>';
const measuredKeys = 1000;
const warmupKeys = 50;
const p95BudgetMs = 1;
const maxBudgetMs = 16;
const quietControlMs = 0.5;

const Stats = z.object({ rss: z.number() });
const Timings = z.array(z.number());

let nvim: Nvim;
beforeAll(async () => {
  nvim = await startNvim({ verify: false });
});
afterAll(async () => {
  await nvim.quit();
});

function percentile(sorted: number[], fraction: number) {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? Number.NaN;
}

async function timings() {
  return Timings.parse(await nvim.lua("return require('vscode_typing.transaction').timings"));
}

async function resetTimings() {
  await nvim.lua("require('vscode_typing.transaction').timings = {}");
}

const controlSamples = z.array(z.number());

async function controlRoundTrips(count: number) {
  return controlSamples.parse(
    await nvim.lua(
      `local helper = require('vscode_typing.helper'); local samples = {}; for i = 1, ${count} do local started = vim.uv.hrtime(); helper.request('mirror', -1); samples[i] = (vim.uv.hrtime() - started) / 1e6 end; return samples`,
    ),
  );
}

async function measure(lineCount: number) {
  const lines = Array.from(
    { length: lineCount },
    (_, index) => `const value${index} = compute(${index}, "text");`,
  );
  await openTypeScript(nvim, lines);
  await waitForTokens(nvim);
  await nvim.input(`${Math.floor(lineCount / 2)}Go`);
  await resetTimings();
  while ((await timings()).length < warmupKeys) await nvim.input(snippet);
  await resetTimings();
  const control: number[] = [];
  while ((await timings()).length < measuredKeys) {
    await nvim.input(snippet);
    control.push(...(await controlRoundTrips(8)));
  }
  const wall = (await timings()).slice(0, measuredKeys).sort((a, b) => a - b);
  control.sort((a, b) => a - b);
  const state = await nvim.state();
  await expectBuffer(nvim, state.lines);
  const stats = Stats.parse(
    await nvim.lua("return require('vscode_typing.helper').request('stats')"),
  );
  const startup = z
    .number()
    .parse(await nvim.lua("return require('vscode_typing.helper').startup_ms"));
  const result = {
    lineCount,
    keys: wall.length,
    p50: percentile(wall, 0.5),
    p95: percentile(wall, 0.95),
    max: wall.at(-1) ?? Number.NaN,
    controlP95: percentile(control, 0.95),
    controlMax: control.at(-1) ?? Number.NaN,
    helperStartupMs: startup,
    helperRssMb: stats.rss / 1024 / 1024,
  };
  process.stderr.write(`${JSON.stringify(result)}\n`);
  return result;
}

function oneMinuteLoad() {
  const [load = Number.POSITIVE_INFINITY] = loadavg();
  return load;
}

describe("latency from mapping callback entry to fed keys queued", () => {
  test.for([50, 3000])("%i-line TypeScript buffer", async (lineCount, context) => {
    const loadBefore = oneMinuteLoad();
    const result = await measure(lineCount);
    const load = Math.max(loadBefore, oneMinuteLoad());
    if (load >= availableParallelism() / 2 || result.controlMax >= quietControlMs) {
      context.skip(
        `wall-clock bounds need a quiet machine: load ${load.toFixed(1)} on ${availableParallelism()} CPUs, control round trip max ${result.controlMax.toFixed(2)} ms`,
      );
    }
    expect(result.p95).toBeLessThan(p95BudgetMs);
    expect(result.max).toBeLessThan(maxBudgetMs);
  });
});
