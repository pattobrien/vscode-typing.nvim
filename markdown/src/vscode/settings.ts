import { configurationDefaults } from "../manifest.ts";
import { EventEmitter } from "./types.ts";

export const coreDefaults: ReadonlyMap<string, unknown> = new Map<string, unknown>([
  ["editor.tabSize", 4],
  ["editor.insertSpaces", true],
  ["editor.acceptSuggestionOnEnter", "on"],
  ["emmet.triggerExpansionOnTab", false],
]);

const userValues = new Map<string, unknown>();
const changed = new EventEmitter<string>();

export const onDidChangeSetting = changed.event;

export function settingValue(key: string): unknown {
  if (userValues.has(key)) return userValues.get(key);
  if (configurationDefaults.has(key)) return configurationDefaults.get(key);
  return coreDefaults.get(key);
}

export function updateSetting(key: string, value: unknown): void {
  if (value === undefined) userValues.delete(key);
  else userValues.set(key, value);
  changed.fire(key);
}

export function getConfiguration(section?: string) {
  const qualify = (key: string) =>
    section === undefined || section === "" ? key : `${section}.${key}`;
  return {
    get(key: string, defaultValue?: unknown): unknown {
      const value = settingValue(qualify(key));
      return value === undefined ? defaultValue : value;
    },
    has: (key: string) => settingValue(qualify(key)) !== undefined,
    update: async (key: string, value: unknown) => updateSetting(qualify(key), value),
  };
}
