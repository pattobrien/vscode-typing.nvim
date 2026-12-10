import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { cacheCheckout, type Upstream } from './paths.ts';

export const sparsePatterns: readonly string[] = [
	'/LICENSE.txt',
	'/src/vs/*.ts',
	'/src/vs/base/',
	'/src/vs/editor/',
	'/src/vs/platform/',
	'/extensions/**/*language-configuration*.json',
];

function git(args: readonly string[]): string {
	return execFileSync('git', args, { cwd: cacheCheckout, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 256 * 1024 * 1024 });
}

export function ensureCheckout(upstream: Upstream): string {
	if (!existsSync(join(cacheCheckout, '.git'))) {
		mkdirSync(cacheCheckout, { recursive: true });
		git(['init', '--quiet']);
		git(['remote', 'add', 'origin', `https://github.com/${upstream.repository}.git`]);
	}
	git(['sparse-checkout', 'set', '--no-cone', ...sparsePatterns]);
	if (tryRevParse() !== upstream.commit) {
		git(['fetch', '--quiet', '--depth', '1', '--filter=blob:none', 'origin', upstream.commit]);
		git(['checkout', '--quiet', '--detach', upstream.commit]);
	}
	const resolved = git(['rev-parse', 'HEAD']).trim();
	if (resolved !== upstream.commit) {
		throw new Error(`checkout is at ${resolved}, expected ${upstream.commit}`);
	}
	return cacheCheckout;
}

function tryRevParse(): string | undefined {
	try {
		return execFileSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: cacheCheckout, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
	} catch {
		return undefined;
	}
}

export function listUpstreamBlobs(upstream: Upstream, paths: readonly string[]): Map<string, string> {
	ensureCheckout(upstream);
	const blobs = new Map<string, string>();
	const chunk = 500;
	for (let i = 0; i < paths.length; i += chunk) {
		const out = git(['ls-tree', '-r', '--full-tree', upstream.commit, '--', ...paths.slice(i, i + chunk)]);
		for (const line of out.split('\n')) {
			const match = /^\d+ blob ([0-9a-f]{40})\t(.+)$/.exec(line);
			if (match?.[1] !== undefined && match[2] !== undefined) {
				blobs.set(match[2], match[1]);
			}
		}
	}
	return blobs;
}

export function readBlob(blob: string): Buffer {
	return execFileSync('git', ['cat-file', 'blob', blob], { cwd: cacheCheckout, maxBuffer: 256 * 1024 * 1024 });
}

export function lsTree(upstream: Upstream, prefix: string): string[] {
	return git(['ls-tree', '-r', '--name-only', '--full-tree', upstream.commit, '--', prefix]).split('\n').filter(line => line.length > 0);
}
