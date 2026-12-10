import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const conformanceRoot = fileURLToPath(new URL('..', import.meta.url));
export const vendorRoot = join(conformanceRoot, 'vendor', 'vscode');
export const vendorUrl = pathToFileURL(vendorRoot + '/').href;
export const manifestPath = join(conformanceRoot, 'vendor', 'manifest.json');
export const cacheCheckout = join(conformanceRoot, '.cache', 'vscode');
export const transcriptsRoot = join(conformanceRoot, 'transcripts');

export interface Upstream {
	readonly repository: string;
	readonly tag: string;
	readonly commit: string;
}

export function readUpstream(): Upstream {
	const raw: unknown = JSON.parse(readFileSync(join(conformanceRoot, 'upstream.json'), 'utf8'));
	if (typeof raw !== 'object' || raw === null || !('repository' in raw) || !('tag' in raw) || !('commit' in raw)) {
		throw new Error('upstream.json must have repository, tag and commit');
	}
	const { repository, tag, commit } = raw;
	if (typeof repository !== 'string' || typeof tag !== 'string' || typeof commit !== 'string') {
		throw new Error('upstream.json fields must be strings');
	}
	return { repository, tag, commit };
}

export interface ManifestFile {
	readonly path: string;
	readonly sha256: string;
	readonly gitBlob: string;
}

export interface Manifest {
	readonly repository: string;
	readonly tag: string;
	readonly commit: string;
	readonly files: readonly ManifestFile[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isManifestFile(value: unknown): value is ManifestFile {
	return isRecord(value) && typeof value['path'] === 'string' && typeof value['sha256'] === 'string' && typeof value['gitBlob'] === 'string';
}

export function readManifest(): Manifest {
	const raw: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
	if (!isRecord(raw)) {
		throw new Error('manifest.json must be an object');
	}
	const { repository, tag, commit, files } = raw;
	if (typeof repository !== 'string' || typeof tag !== 'string' || typeof commit !== 'string' || !Array.isArray(files) || !files.every(isManifestFile)) {
		throw new Error('manifest.json has an unexpected shape');
	}
	return { repository, tag, commit, files };
}

export function relativeFile(file: string | undefined): string {
	return file === undefined ? '' : file.startsWith(vendorRoot) ? file.slice(vendorRoot.length + 1) : file;
}
