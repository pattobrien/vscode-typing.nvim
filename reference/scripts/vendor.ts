import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import {
  gitBlobId,
  manifestPath,
  readUpstreams,
  sha256,
  sourceRoot,
  vendorRoot,
  type ManifestFile,
  type ManifestSource,
  type Upstream,
} from "./upstream.ts";

const Entry = z.object({ type: z.string(), path: z.string(), sha: z.string() });
const Contents = z.union([z.array(Entry), Entry]);
const Blob = z.object({ content: z.string(), encoding: z.literal("base64") });

function gh(endpoint: string): unknown {
  return JSON.parse(
    execFileSync("gh", ["api", endpoint], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }),
  );
}

function filesAt(upstream: Upstream, path: string) {
  const contents = Contents.parse(
    gh(`repos/${upstream.repository}/contents/${path}?ref=${upstream.commit}`),
  );
  return (Array.isArray(contents) ? contents : [contents]).filter((entry) => entry.type === "file");
}

function vendor(upstream: Upstream): ManifestSource {
  const root = sourceRoot(upstream.name);
  const entries = upstream.paths
    .flatMap((path) => filesAt(upstream, path))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
  const files = entries.map((entry): ManifestFile => {
    const blob = Blob.parse(gh(`repos/${upstream.repository}/git/blobs/${entry.sha}`));
    const bytes = Buffer.from(blob.content, "base64");
    if (gitBlobId(bytes) !== entry.sha)
      throw new Error(`${upstream.name}: ${entry.path} does not hash to ${entry.sha}`);
    const destination = join(root, entry.path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, bytes);
    return { path: entry.path, sha256: sha256(bytes), gitBlob: entry.sha };
  });
  return { ...upstream, files };
}

rmSync(vendorRoot, { recursive: true, force: true });
const sources: ManifestSource[] = [];
for (const upstream of readUpstreams()) {
  const source = vendor(upstream);
  sources.push(source);
  console.log(
    `vendored ${source.files.length} files from ${upstream.repository}@${upstream.commit} (${upstream.license})`,
  );
}
mkdirSync(vendorRoot, { recursive: true });
writeFileSync(manifestPath, `${JSON.stringify({ sources }, null, 2)}\n`);
