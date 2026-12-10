import { execFile, spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { availableParallelism } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";

const root = path.resolve(import.meta.dirname, "..", "..");
const script = path.join(import.meta.dirname, "measure-deadline.lua");
const cpus = availableParallelism();

const Samples = z.object({
  typescript: z.array(z.number()),
  markdown: z.array(z.number()),
  cold: z.array(z.number()),
  fallbacks: z.record(z.string(), z.number()),
});

function busyLoops(count: number): ChildProcess[] {
  return Array.from({ length: count }, () =>
    spawn(process.execPath, ["-e", "for (;;) {}"], { stdio: "ignore" }),
  );
}

function percentile(sorted: readonly number[], fraction: number) {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? Number.NaN;
}

function summary(samples: readonly number[]) {
  const sorted = samples.toSorted((a, b) => a - b);
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    keys: sorted.length,
    p50: round(percentile(sorted, 0.5)),
    p95: round(percentile(sorted, 0.95)),
    p99: round(percentile(sorted, 0.99)),
    p999: round(percentile(sorted, 0.999)),
    max: round(sorted.at(-1) ?? Number.NaN),
    over50: sorted.filter((value) => value > 50).length,
    over100: sorted.filter((value) => value > 100).length,
  };
}

for (const loops of [0, cpus / 2, cpus, cpus * 2, cpus * 4].map(Math.round)) {
  const load = busyLoops(loops);
  try {
    const { stdout } = await promisify(execFile)(
      "nvim",
      ["--clean", "--headless", "-n", "-c", `luafile ${script}`],
      { env: { ...process.env, VSCODE_TYPING_ROOT: root }, maxBuffer: 64 * 1024 * 1024 },
    );
    const samples = Samples.parse(JSON.parse(stdout));
    const all = [...samples.typescript, ...samples.markdown];
    console.log(
      JSON.stringify({
        busyLoops: loops,
        cpus,
        typescript: summary(samples.typescript),
        markdown: summary(samples.markdown),
        all: summary(all),
        firstKeyInNewEmbeddedLanguage: samples.cold.map((value) => Math.round(value * 100) / 100),
        fallbacks: samples.fallbacks,
      }),
    );
  } finally {
    for (const child of load) child.kill();
  }
}
