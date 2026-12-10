import { build, type Plugin } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { gitBlobId, sha256 } from '../harness/hash.ts';
import { manifestPath, readUpstream, vendorRoot, type Manifest, type ManifestFile } from '../harness/paths.ts';
import { engineEntry, vscodeSpecifierPlugin } from '../harness/engineSource.ts';
import { transformOptions } from '../harness/transform.ts';
import { ensureCheckout, listUpstreamBlobs, lsTree, readBlob } from '../harness/upstreamCheckout.ts';
import { suiteFiles } from '../suite.ts';

const upstream = readUpstream();
const checkout = ensureCheckout(upstream);

function closurePlugin(root: string): Plugin {
	return {
		name: 'vendor-closure',
		setup(pluginBuild) {
			pluginBuild.onResolve({ filter: /.*/ }, args => {
				if (args.kind === 'entry-point') {
					return undefined;
				}
				if (args.path.endsWith('.css') || !args.path.startsWith('.')) {
					return { external: true };
				}
				const target = resolve(args.resolveDir, args.path);
				const typescript = target.replace(/\.js$/, '.ts');
				if (existsSync(typescript)) {
					return { path: typescript };
				}
				if (existsSync(target)) {
					return { path: target };
				}
				throw new Error(`${relative(root, args.importer)} imports ${args.path}, which is outside the sparse checkout`);
			});
		},
	};
}

const result = await build({
	entryPoints: [...suiteFiles.map(file => join(checkout, file.path)), engineEntry],
	bundle: true,
	write: false,
	metafile: true,
	format: 'esm',
	platform: 'node',
	outdir: join(checkout, '.closure'),
	logLevel: 'silent',
	tsconfigRaw: transformOptions.tsconfigRaw,
	plugins: [vscodeSpecifierPlugin(checkout), closurePlugin(checkout)],
});

const closure = Object.keys(result.metafile.inputs).map(input => relative(checkout, resolve(input))).filter(path => !path.startsWith('..'));
const extras = ['LICENSE.txt', ...lsTree(upstream, 'extensions').filter(path => /language-configuration[^/]*\.json$/.test(path))];
const paths = [...new Set([...closure, ...extras])].sort();

const blobs = listUpstreamBlobs(upstream, paths);
rmSync(vendorRoot, { recursive: true, force: true });
const files: ManifestFile[] = paths.map(path => {
	const blob = blobs.get(path);
	if (blob === undefined) {
		throw new Error(`${path} is not in the upstream tree`);
	}
	const bytes = readBlob(blob);
	if (gitBlobId(bytes) !== blob) {
		throw new Error(`${path} does not hash to its upstream blob ${blob}`);
	}
	const destination = join(vendorRoot, path);
	mkdirSync(dirname(destination), { recursive: true });
	writeFileSync(destination, bytes);
	return { path, sha256: sha256(bytes), gitBlob: blob };
});

const manifest: Manifest = { repository: upstream.repository, tag: upstream.tag, commit: upstream.commit, files };
writeFileSync(manifestPath, JSON.stringify(manifest, null, '\t') + '\n');
const bytes = files.reduce((sum, file) => sum + readFileSync(join(vendorRoot, file.path)).byteLength, 0);
console.log(`vendored ${files.length} files (${(bytes / 1024 / 1024).toFixed(2)} MiB) from ${upstream.repository}@${upstream.tag} (${upstream.commit})`);
