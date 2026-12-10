import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { build } from "esbuild";
import { extensionEntries, extensionFiles, testEntries, vendoredGraph } from "./resolution.ts";
import {
  ensureCheckout,
  gitBlobId,
  listBlobs,
  manifestPath,
  readBlob,
  readUpstreams,
  sha256,
  sourceRoot,
  vendorRoot,
  type ManifestFile,
  type ManifestSource,
  type Upstream,
} from "./upstream.ts";

async function moduleClosure(checkout: string): Promise<string[]> {
  const result = await build({
    absWorkingDir: checkout,
    entryPoints: [...extensionEntries, ...testEntries],
    bundle: true,
    write: false,
    metafile: true,
    format: "esm",
    platform: "node",
    outdir: join(checkout, ".closure"),
    logLevel: "silent",
    plugins: [vendoredGraph({ vscodeImport: "vscode", packages: "external" })],
  });
  return Object.keys(result.metafile.inputs)
    .map((input) => relative(checkout, resolve(checkout, input)))
    .filter((path) => !path.startsWith(".."));
}

async function filesFor(checkout: string): Promise<string[]> {
  return [...extensionFiles, ...(await moduleClosure(checkout))];
}

async function vendor(upstream: Upstream): Promise<ManifestSource> {
  const checkout = ensureCheckout(upstream);
  const paths = [...new Set(await filesFor(checkout))].sort();
  const blobs = listBlobs(upstream, paths);
  const root = sourceRoot(upstream.name);
  const files = paths.map((path): ManifestFile => {
    const blob = blobs.get(path);
    if (blob === undefined)
      throw new Error(`${upstream.name}: ${path} is not in the upstream tree`);
    const bytes = readBlob(upstream, blob);
    if (gitBlobId(bytes) !== blob)
      throw new Error(`${upstream.name}: ${path} does not hash to ${blob}`);
    const destination = join(root, path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, bytes);
    return { path, sha256: sha256(bytes), gitBlob: blob };
  });
  return { ...upstream, files };
}

rmSync(vendorRoot, { recursive: true, force: true });
const sources: ManifestSource[] = [];
for (const upstream of readUpstreams()) {
  const source = await vendor(upstream);
  sources.push(source);
  console.log(
    `vendored ${source.files.length} files from ${upstream.repository}@${upstream.release} (${upstream.commit})`,
  );
}
writeFileSync(manifestPath, `${JSON.stringify({ sources }, null, 2)}\n`);
