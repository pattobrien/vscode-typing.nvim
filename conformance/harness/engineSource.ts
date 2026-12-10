import type { Plugin } from 'esbuild';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
export const engineEntry = join(repoRoot, 'engine', 'src', 'vscode', 'engine.ts');
export const vscodeSpecifier = '#vscode/';

export function vscodeSpecifierPlugin(sourceRoot: string): Plugin {
	return {
		name: 'vscode-specifier',
		setup(pluginBuild) {
			pluginBuild.onResolve({ filter: /^#vscode\// }, args => {
				const target = join(sourceRoot, 'src', 'vs', args.path.slice(vscodeSpecifier.length));
				if (!existsSync(target)) {
					throw new Error(`${args.importer} imports ${args.path}, which is not at ${target}`);
				}
				return { path: target };
			});
		},
	};
}

export const emptyCssPlugin: Plugin = {
	name: 'empty-css',
	setup(pluginBuild) {
		pluginBuild.onResolve({ filter: /\.css$/ }, args => ({ path: resolve(args.resolveDir, args.path), namespace: 'empty-css' }));
		pluginBuild.onLoad({ filter: /.*/, namespace: 'empty-css' }, () => ({ contents: '', loader: 'js' }));
	},
};
