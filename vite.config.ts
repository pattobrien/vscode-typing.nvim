import { defineConfig } from "vite-plus";

const generated = [
  "conformance/**",
  "markdown/vendor/**",
  "reference/vendor/**",
  "markdown/dist/**",
  "markdown/golden.json",
  "engine/dist/**",
  "engine/languages/**",
  "tests/fixtures/**",
];

export default defineConfig({
  lint: { ignorePatterns: generated },
  fmt: { ignorePatterns: generated },
  test: {
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    globalSetup: ["tests/support/build-engine.ts"],
    tags: [{ name: "unit" }, { name: "integration" }],
    testTimeout: 120_000,
    hookTimeout: 60_000,
  },
});
