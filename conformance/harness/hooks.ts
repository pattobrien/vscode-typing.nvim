import { transformSync } from 'esbuild';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { vscodeSpecifier } from './engineSource.ts';
import { vendorUrl } from './paths.ts';
import { transformOptions } from './transform.ts';

const cssStub = 'vscode-conformance-css:';

export const stubbedCss = new Set<string>();

registerHooks({
	resolve(specifier, context, nextResolve) {
		const parent = context.parentURL;
		if (specifier.startsWith(vscodeSpecifier)) {
			return { url: new URL(`src/vs/${specifier.slice(vscodeSpecifier.length)}`, vendorUrl).href, format: 'module', shortCircuit: true };
		}
		if (parent?.startsWith(vendorUrl) && specifier.startsWith('.')) {
			const target = new URL(specifier, parent);
			if (target.pathname.endsWith('.css')) {
				return { url: cssStub + target.href, format: 'module', shortCircuit: true };
			}
			if (target.pathname.endsWith('.js')) {
				const typescript = new URL(target.href.replace(/\.js$/, '.ts'));
				if (existsSync(fileURLToPath(typescript))) {
					return { url: typescript.href, format: 'module', shortCircuit: true };
				}
			}
		}
		return nextResolve(specifier, context);
	},
	load(url, context, nextLoad) {
		if (url.startsWith(cssStub)) {
			stubbedCss.add(url.slice(cssStub.length).slice(vendorUrl.length));
			return { format: 'module', source: '', shortCircuit: true };
		}
		if (url.startsWith(vendorUrl) && url.endsWith('.ts')) {
			const path = fileURLToPath(url);
			const { code } = transformSync(readFileSync(path, 'utf8'), { ...transformOptions, sourcefile: path });
			return { format: 'module', source: code.replace(/\.ts(\?esm['"])/g, '.js$1'), shortCircuit: true };
		}
		return nextLoad(url, context);
	},
});
