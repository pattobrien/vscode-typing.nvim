import type { URI } from "vscode-uri";
import type { CancellationToken } from "./vscode/paste.ts";
import type { Disposable, Event } from "./vscode/types.ts";

export type MarkdownItPlugin = (md: unknown) => unknown;

export type ContributionProvider = {
  readonly extensionUri: URI;
  readonly contributions: {
    readonly previewScripts: readonly never[];
    readonly previewStyles: readonly never[];
    readonly previewResourceRoots: readonly never[];
    readonly markdownItPlugins: ReadonlyMap<string, Promise<MarkdownItPlugin>>;
    readonly codeBlockEditorProviders: readonly never[];
  };
  readonly onContributionsChanged: Event<unknown>;
  dispose(): void;
};

declare const slugifier: unique symbol;
export type Slugifier = { readonly [slugifier]: true };

export declare class MarkdownItEngine {
  constructor(
    contributionProvider: ContributionProvider,
    slugifier: Slugifier,
    logger: { trace(title: string, message: string): void },
  );
  reloadPlugins(): void;
}

export declare const githubSlugifier: Slugifier;
export declare const noopToken: CancellationToken;
export declare const markdownLanguageIds: readonly string[];

export declare function registerPasteUrlSupport(
  selector: readonly string[],
  parser: MarkdownItEngine,
): Disposable;

export declare function activateMath(context: { readonly subscriptions: Disposable[] }): {
  extendMarkdownIt: MarkdownItPlugin;
};
