import { activateListEditing } from "./extension.ts";
import type { EditorUiState, Host } from "./host.ts";
import { keybindings, type Keybinding } from "./manifest.ts";
import { commands } from "./vscode/index.ts";
import { contextKeys, refreshContexts, showHost } from "./vscode/runtime.ts";
import { settingValue } from "./vscode/settings.ts";
import { evaluateWhen, parseWhen, type WhenExpression } from "./when.ts";

export type ListKey =
  | "enter"
  | "ctrl+enter"
  | "shift+enter"
  | "tab"
  | "shift+tab"
  | "backspace"
  | "alt+up"
  | "alt+down"
  | "ctrl+]"
  | "ctrl+[";

export type Platform = "mac" | "linux" | "win";

export type KeyOptions = { readonly platform?: Platform };

type ResolvedBinding = { readonly command: string; readonly when: WhenExpression | undefined };

function uiContext(ui: EditorUiState): ReadonlyMap<string, unknown> {
  const { vimMode, ...flags } = ui;
  return new Map<string, unknown>([...Object.entries(flags), ["vim.mode", vimMode]]);
}

function keyFor(binding: Keybinding, platform: Platform | undefined): string | undefined {
  return (platform === undefined ? undefined : binding[platform]) ?? binding.key;
}

const parsedWhen = new Map(
  keybindings.map((binding) => [
    binding,
    binding.when === undefined ? undefined : parseWhen(binding.when),
  ]),
);

export function bindingsFor(key: ListKey, platform: Platform | undefined): ResolvedBinding[] {
  return keybindings
    .filter((binding) => keyFor(binding, platform) === key)
    .map((binding) => ({ command: binding.command, when: parsedWhen.get(binding) }));
}

export function contextLookup(
  host: Host,
  platform: Platform | undefined,
): (key: string) => unknown {
  const uiValues = uiContext(host.uiState());
  const selections = host.selections();
  const derived = new Map<string, unknown>([
    ["editorLangId", host.languageId],
    ["editorHasMultipleSelections", selections.length > 1],
    [
      "editorHasSelection",
      selections.some(
        ({ anchor, active }) =>
          anchor.line !== active.line || anchor.character !== active.character,
      ),
    ],
    ["isMac", platform === "mac"],
    ["isLinux", platform === "linux"],
    ["isWindows", platform === "win"],
  ]);
  return (key) => {
    if (key.startsWith("config.")) return settingValue(key.slice("config.".length));
    if (derived.has(key)) return derived.get(key);
    if (uiValues.has(key)) return uiValues.get(key);
    return contextKeys.get(key);
  };
}

export function resolveKey(host: Host, key: ListKey, options: KeyOptions = {}): string | undefined {
  const lookup = contextLookup(host, options.platform);
  const matching = bindingsFor(key, options.platform).filter(
    (binding) => binding.when === undefined || evaluateWhen(binding.when, lookup),
  );
  return matching.at(-1)?.command;
}

export function prepareHost(host: Host): void {
  activateListEditing();
  showHost(host);
  refreshContexts(host);
}

export async function handleKey(
  host: Host,
  key: ListKey,
  options: KeyOptions = {},
): Promise<boolean> {
  prepareHost(host);
  const command = resolveKey(host, key, options);
  if (command === undefined) return false;
  await commands.executeCommand(command);
  return true;
}
