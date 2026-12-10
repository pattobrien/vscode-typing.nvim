import { z } from "zod";
import extensionPackage from "../vendor/markdown-all-in-one/package.json" with { type: "json" };

const Keybinding = z.object({
  command: z.string(),
  key: z.string().optional(),
  mac: z.string().optional(),
  linux: z.string().optional(),
  win: z.string().optional(),
  when: z.string().optional(),
});
export type Keybinding = z.infer<typeof Keybinding>;

const ExtensionManifest = z.object({
  activationEvents: z.array(z.string()),
  contributes: z.object({
    keybindings: z.array(Keybinding),
    configuration: z.object({
      properties: z.record(z.string(), z.object({ default: z.unknown() })),
    }),
  }),
});

const extensionManifest = ExtensionManifest.parse(extensionPackage);

export const keybindings: readonly Keybinding[] = extensionManifest.contributes.keybindings;

export const configurationDefaults: ReadonlyMap<string, unknown> = new Map(
  Object.entries(extensionManifest.contributes.configuration.properties).map(([key, schema]) => [
    key,
    schema.default,
  ]),
);

const languageActivation = "onLanguage:";

export const activationLanguages: ReadonlySet<string> = new Set(
  extensionManifest.activationEvents
    .filter((event) => event.startsWith(languageActivation))
    .map((event) => event.slice(languageActivation.length)),
);
