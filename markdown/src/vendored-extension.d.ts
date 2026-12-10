export type ExtensionContext = { readonly subscriptions: { dispose(): unknown }[] };
export declare function activate(context: ExtensionContext): void;
export declare const contextServiceManager: { activate(context: ExtensionContext): void };
