import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export { gitBlobId, sha256 } from "../../markdown/scripts/upstream.ts";

export const referenceRoot = fileURLToPath(new URL("..", import.meta.url));
export const vendorRoot = join(referenceRoot, "vendor");
export const manifestPath = join(vendorRoot, "manifest.json");

const Commit = z.string().regex(/^[0-9a-f]{40}$/);

const Upstream = z.object({
  name: z.enum(["codemirror-lang-markdown", "intellij-community"]),
  repository: z.string(),
  commit: Commit,
  license: z.string(),
  paths: z.array(z.string()),
});
export type Upstream = z.infer<typeof Upstream>;
export type UpstreamName = Upstream["name"];

const ManifestFile = z.object({ path: z.string(), sha256: z.string(), gitBlob: Commit });
export type ManifestFile = z.infer<typeof ManifestFile>;

const ManifestSource = Upstream.extend({ files: z.array(ManifestFile) });
export type ManifestSource = z.infer<typeof ManifestSource>;

const Manifest = z.object({ sources: z.array(ManifestSource) });
export type Manifest = z.infer<typeof Manifest>;

export function readUpstreams(): Upstream[] {
  return z
    .array(Upstream)
    .parse(JSON.parse(readFileSync(join(referenceRoot, "upstream.json"), "utf8")));
}

export function readManifest(): Manifest {
  return Manifest.parse(JSON.parse(readFileSync(manifestPath, "utf8")));
}

export function sourceRoot(name: UpstreamName): string {
  return join(vendorRoot, name);
}

export function readVendored(name: UpstreamName, path: string): string {
  return readFileSync(join(sourceRoot(name), path), "utf8");
}
