import { execFileSync } from "node:child_process";
import { repoRoot } from "./nvim.ts";

export default function buildEngine() {
  execFileSync("node", ["engine/scripts/build.ts"], { cwd: repoRoot, stdio: "ignore" });
}
