import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  gitBlobId,
  listBlobs,
  manifestPath,
  readManifest,
  readUpstreams,
  sha256,
  sourceRoot,
  vendorRoot,
} from "./upstream.ts";

const upstreams = readUpstreams();
const manifest = readManifest();
const checkUpstream = process.argv.includes("--upstream");
const problems: string[] = [];

const listed = new Set([
  relative(vendorRoot, manifestPath),
  ...manifest.sources.flatMap((source) => source.files.map((file) => join(source.name, file.path))),
]);
const onDisk = readdirSync(vendorRoot, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(vendorRoot, join(entry.parentPath, entry.name)));
for (const path of onDisk) {
  if (!listed.has(path)) problems.push(`not in manifest: ${path}`);
}

for (const upstream of upstreams) {
  const source = manifest.sources.find((candidate) => candidate.name === upstream.name);
  if (source === undefined) {
    problems.push(`manifest has no source ${upstream.name}`);
    continue;
  }
  if (
    source.repository !== upstream.repository ||
    source.release !== upstream.release ||
    source.commit !== upstream.commit
  ) {
    problems.push(
      `${upstream.name}: manifest pins ${source.repository}@${source.release} (${source.commit}), upstream.json pins ${upstream.repository}@${upstream.release} (${upstream.commit})`,
    );
  }
  for (const file of source.files) {
    let bytes: Buffer;
    try {
      bytes = readFileSync(join(sourceRoot(source.name), file.path));
    } catch {
      problems.push(`missing: ${source.name}/${file.path}`);
      continue;
    }
    if (sha256(bytes) !== file.sha256) problems.push(`sha256 differs: ${source.name}/${file.path}`);
    if (gitBlobId(bytes) !== file.gitBlob)
      problems.push(`git blob differs: ${source.name}/${file.path}`);
  }
  if (checkUpstream) {
    const blobs = listBlobs(
      upstream,
      source.files.map((file) => file.path),
    );
    for (const file of source.files) {
      const blob = blobs.get(file.path);
      if (blob !== file.gitBlob)
        problems.push(`differs from ${upstream.repository}@${upstream.commit}: ${file.path}`);
    }
  }
}

for (const problem of problems) console.error(problem);
const count = manifest.sources.reduce((sum, source) => sum + source.files.length, 0);
const scope = checkUpstream ? "the manifest and the upstream trees" : "the manifest";
console.log(
  problems.length === 0 ? `${count} vendored files match ${scope}` : `${problems.length} problems`,
);
process.exitCode = problems.length === 0 ? 0 : 1;
