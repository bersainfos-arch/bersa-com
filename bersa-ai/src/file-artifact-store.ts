/**
 * Private local-disk artifact store for a BERSA-controlled compute host.
 *
 * The root directory must be owned by the BERSA service account and must not
 * be writable by untrusted users. Writes are atomic within the same volume.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import type { BersaArtifactStore } from "../model/artifact-store";

export interface BersaFileArtifactStoreOptions {
  readonly rootDirectory: string;
}

function resolveArtifactPath(root: string, key: string): string {
  if (!key.trim() || key.includes("\0") || key.includes("\\") || isAbsolute(key)) {
    throw new Error("Invalid BERSA artifact key.");
  }
  const segments = key.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new Error("Invalid BERSA artifact key.");
  }
  const target = resolve(root, ...segments);
  const rel = relative(root, target);
  if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) {
    throw new Error("BERSA artifact key escapes the configured storage root.");
  }
  return target;
}

/** Creates a storage adapter rooted in a BERSA-owned directory. */
export function createBersaFileArtifactStore(
  options: BersaFileArtifactStoreOptions,
): BersaArtifactStore {
  if (!options.rootDirectory.trim()) throw new Error("BERSA artifact storage root is required.");
  const root = resolve(options.rootDirectory);

  return {
    async get(key) {
      const path = resolveArtifactPath(root, key);
      try {
        return new Uint8Array(await readFile(path));
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return null;
        throw error;
      }
    },
    async put(key, value) {
      const path = resolveArtifactPath(root, key);
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      const temporary = path + "." + randomUUID() + ".tmp";
      try {
        await writeFile(temporary, value, { flag: "wx", mode: 0o600 });
        await rename(temporary, path);
      } finally {
        await rm(temporary, { force: true }).catch(() => undefined);
      }
    },
  };
}
