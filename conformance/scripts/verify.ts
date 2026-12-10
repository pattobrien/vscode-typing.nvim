import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gitBlobId, sha256 } from '../harness/hash.ts';
import { readManifest, readUpstream, vendorRoot } from '../harness/paths.ts';
import { listUpstreamBlobs } from '../harness/upstreamCheckout.ts';

const upstream = readUpstream();
const manifest = readManifest();
const problems: string[] = [];

if (manifest.repository !== upstream.repository || manifest.tag !== upstream.tag || manifest.commit !== upstream.commit) {
	problems.push(`manifest pins ${manifest.repository}@${manifest.tag} (${manifest.commit}) but upstream.json pins ${upstream.repository}@${upstream.tag} (${upstream.commit})`);
}

const onDisk = readdirSync(vendorRoot, { recursive: true, withFileTypes: true })
	.filter(entry => entry.isFile())
	.map(entry => relative(vendorRoot, join(entry.parentPath, entry.name)))
	.sort();
const listed = new Set(manifest.files.map(file => file.path));
for (const path of onDisk) {
	if (!listed.has(path)) {
		problems.push(`not in manifest: ${path}`);
	}
}

for (const file of manifest.files) {
	let bytes: Buffer;
	try {
		bytes = readFileSync(join(vendorRoot, file.path));
	} catch {
		problems.push(`missing: ${file.path}`);
		continue;
	}
	if (sha256(bytes) !== file.sha256) {
		problems.push(`sha256 differs: ${file.path}`);
	}
	if (gitBlobId(bytes) !== file.gitBlob) {
		problems.push(`git blob differs: ${file.path}`);
	}
}

if (process.argv.includes('--upstream')) {
	const blobs = listUpstreamBlobs(upstream, manifest.files.map(file => file.path));
	for (const file of manifest.files) {
		const blob = blobs.get(file.path);
		if (blob === undefined) {
			problems.push(`not in upstream tree at ${upstream.commit}: ${file.path}`);
		} else if (blob !== file.gitBlob) {
			problems.push(`differs from upstream blob ${blob}: ${file.path}`);
		}
	}
}

for (const problem of problems) {
	console.error(problem);
}
const scope = process.argv.includes('--upstream') ? `manifest and the upstream tree at ${upstream.commit}` : 'manifest';
console.log(problems.length === 0 ? `${manifest.files.length} vendored files match the ${scope}` : `${problems.length} problems`);
process.exitCode = problems.length === 0 ? 0 : 1;
