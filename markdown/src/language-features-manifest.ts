import { z } from "zod";
import languageFeaturesPackage from "../vendor/markdown-language-features/extensions/markdown-language-features/package.json" with { type: "json" };
import mathPackage from "../vendor/markdown-language-features/extensions/markdown-math/package.json" with { type: "json" };

const ExtensionManifest = z.object({
  contributes: z.object({
    configuration: z.array(
      z.object({ properties: z.record(z.string(), z.object({ default: z.unknown().optional() })) }),
    ),
  }),
});

export const configurationDefaults: ReadonlyMap<string, unknown> = new Map(
  [languageFeaturesPackage, mathPackage]
    .flatMap((manifest) => ExtensionManifest.parse(manifest).contributes.configuration)
    .flatMap((section) => Object.entries(section.properties))
    .filter(([, schema]) => schema.default !== undefined)
    .map(([key, schema]) => [key, schema.default]),
);
