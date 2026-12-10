import path from "node:path";
import { loadLanguages } from "./languages.ts";
import { createRpc } from "./rpc.ts";
import { createServer } from "./server.ts";

const distDir = import.meta.dirname;
const languages = await loadLanguages(
  path.join(distDir, "..", "languages"),
  path.join(distDir, "onig.wasm"),
);
const rpc = createRpc(process.stdin, process.stdout);
const server = createServer(rpc, languages);
rpc.notify("nvim_exec_lua", [
  'return require("vscode_typing.helper").on_ready(...)',
  [process.pid],
]);
await rpc.serve(server);
