import { configurationDefaults } from "../language-features-manifest.ts";
import { commands } from "./index.ts";
import { registerDocumentPasteEditProvider } from "./paste.ts";
import { configurationWith, onDidChangeSetting } from "./settings.ts";
import { EventEmitter } from "./types.ts";

export { URI as Uri } from "vscode-uri";
export { commands };
export {
  DataTransfer,
  DataTransferItem,
  DocumentDropOrPasteEditKind,
  DocumentPasteEdit,
  DocumentPasteTriggerKind,
  SnippetString,
  SnippetTextEdit,
  WorkspaceEdit,
} from "./paste.ts";
export { EventEmitter, Position, Range, Selection } from "./types.ts";

type ConfigurationChangeEvent = { affectsConfiguration(section: string): boolean };

const configurationChanged = new EventEmitter<ConfigurationChangeEvent>();
onDidChangeSetting((key) =>
  configurationChanged.fire({
    affectsConfiguration: (section) => key === section || key.startsWith(`${section}.`),
  }),
);

export const workspace = {
  getConfiguration: configurationWith(configurationDefaults),
  onDidChangeConfiguration: configurationChanged.event,
  workspaceFolders: undefined,
  notebookDocuments: [],
};

export const languages = { registerDocumentPasteEditProvider };

export const env = { uriScheme: "vscode" };

export const l10n = {
  t(message: string, ...args: (string | number | boolean)[]): string {
    return message.replace(/\{(\d+)\}/g, (match, index: string) =>
      Number(index) < args.length ? String(args[Number(index)]) : match,
    );
  },
};
