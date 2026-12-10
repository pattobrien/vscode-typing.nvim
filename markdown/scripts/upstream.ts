import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export const packageRoot = fileURLToPath(new URL("..", import.meta.url));
export const vendorRoot = join(packageRoot, "vendor");
export const manifestPath = join(vendorRoot, "manifest.json");
const cacheRoot = join(packageRoot, ".cache", "upstream");

const Commit = z.string().regex(/^[0-9a-f]{40}$/);

const Upstream = z.object({
  name: z.enum(["markdown-all-in-one", "markdown-language-features"]),
  repository: z.string(),
  release: z.string(),
  commit: Commit,
});
export type Upstream = z.infer<typeof Upstream>;
export type UpstreamName = Upstream["name"];

const ManifestFile = z.object({ path: z.string(), sha256: z.string(), gitBlob: Commit });
export type ManifestFile = z.infer<typeof ManifestFile>;

const ManifestSource = Upstream.extend({ files: z.array(ManifestFile) });
export type ManifestSource = z.infer<typeof ManifestSource>;

const Manifest = z.object({ sources: z.array(ManifestSource) });
export type Manifest = z.infer<typeof Manifest>;

export const sparsePatterns = {
  "markdown-all-in-one": [
    "/LICENSE",
    "/package.json",
    "/tsconfig.json",
    "/tsconfig.base.json",
    "/src/",
  ],
  "markdown-language-features": [
    "/LICENSE.txt",
    "/extensions/tsconfig.base.json",
    "/extensions/markdown-language-features/package.json",
    "/extensions/markdown-language-features/tsconfig.json",
    "/extensions/markdown-language-features/src/",
    "/extensions/markdown-math/package.json",
    "/extensions/markdown-math/tsconfig.json",
    "/extensions/markdown-math/src/",
  ],
} satisfies Record<UpstreamName, readonly string[]>;

const VscodePin = z.object({ repository: z.string(), tag: z.string(), commit: Commit });

function languageFeatures(): Upstream {
  const pin = VscodePin.parse(
    JSON.parse(readFileSync(join(packageRoot, "..", "conformance", "upstream.json"), "utf8")),
  );
  return {
    name: "markdown-language-features",
    repository: pin.repository,
    release: pin.tag,
    commit: pin.commit,
  };
}

export function readUpstreams(): Upstream[] {
  const pinned = z
    .array(Upstream)
    .parse(JSON.parse(readFileSync(join(packageRoot, "upstream.json"), "utf8")));
  return [...pinned, languageFeatures()];
}

export function readManifest(): Manifest {
  return Manifest.parse(JSON.parse(readFileSync(manifestPath, "utf8")));
}

export function sourceRoot(name: UpstreamName): string {
  return join(vendorRoot, name);
}

export function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function gitBlobId(bytes: Uint8Array): string {
  return createHash("sha1").update(`blob ${bytes.byteLength}\0`).update(bytes).digest("hex");
}

function checkoutDir(upstream: Upstream): string {
  return join(cacheRoot, upstream.name);
}

function git(upstream: Upstream, args: readonly string[]): string {
  return execFileSync("git", args, {
    cwd: checkoutDir(upstream),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 256 * 1024 * 1024,
  });
}

function headCommit(upstream: Upstream): string | undefined {
  try {
    return execFileSync("git", ["rev-parse", "--verify", "--quiet", "HEAD"], {
      cwd: checkoutDir(upstream),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return undefined;
  }
}

export function ensureCheckout(upstream: Upstream): string {
  const dir = checkoutDir(upstream);
  if (!existsSync(join(dir, ".git"))) {
    mkdirSync(dir, { recursive: true });
    git(upstream, ["init", "--quiet"]);
    git(upstream, ["remote", "add", "origin", `https://github.com/${upstream.repository}.git`]);
  }
  git(upstream, ["sparse-checkout", "set", "--no-cone", ...sparsePatterns[upstream.name]]);
  if (headCommit(upstream) !== upstream.commit) {
    git(upstream, [
      "fetch",
      "--quiet",
      "--depth",
      "1",
      "--filter=blob:none",
      "origin",
      upstream.commit,
    ]);
    git(upstream, ["checkout", "--quiet", "--detach", upstream.commit]);
  }
  const resolved = headCommit(upstream);
  if (resolved !== upstream.commit) {
    throw new Error(`${upstream.name} checkout is at ${resolved}, expected ${upstream.commit}`);
  }
  return dir;
}

export function listBlobs(upstream: Upstream, paths: readonly string[]): Map<string, string> {
  ensureCheckout(upstream);
  const blobs = new Map<string, string>();
  const out = git(upstream, ["ls-tree", "-r", "--full-tree", upstream.commit, "--", ...paths]);
  for (const line of out.split("\n")) {
    const match = /^\d+ blob ([0-9a-f]{40})\t(.+)$/.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined) {
      blobs.set(match[2], match[1]);
    }
  }
  return blobs;
}

export function readBlob(upstream: Upstream, blob: string): Buffer {
  return execFileSync("git", ["cat-file", "blob", blob], {
    cwd: checkoutDir(upstream),
    maxBuffer: 256 * 1024 * 1024,
  });
}
