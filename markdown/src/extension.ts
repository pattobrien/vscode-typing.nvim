import { activate, contextServiceManager, type ExtensionContext } from "#markdown-all-in-one";

let context: ExtensionContext | undefined;

export function activateListEditing(): void {
  if (context !== undefined) return;
  context = { subscriptions: [] };
  contextServiceManager.activate(context);
  activate(context);
}
