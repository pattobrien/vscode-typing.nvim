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

export function settingValue(
  key: string,
  defaults: ReadonlyMap<string, unknown> = configurationDefaults,
): unknown {
  if (userValues.has(key)) return userValues.get(key);
  if (defaults.has(key)) return defaults.get(key);
  return coreDefaults.get(key);
}

export function updateSetting(key: string, value: unknown): void {
  if (value === undefined) userValues.delete(key);
  else userValues.set(key, value);
  changed.fire(key);
}

export function configurationWith(defaults: ReadonlyMap<string, unknown>) {
  return (section?: string) => {
    const qualify = (key: string) =>
      section === undefined || section === "" ? key : `${section}.${key}`;
    return {
      get(key: string, defaultValue?: unknown): unknown {
        const value = settingValue(qualify(key), defaults);
        return value === undefined ? defaultValue : value;
      },
      has: (key: string) => settingValue(qualify(key), defaults) !== undefined,
      update: async (key: string, value: unknown) => updateSetting(qualify(key), value),
    };
  };
}

export const getConfiguration = configurationWith(configurationDefaults);
