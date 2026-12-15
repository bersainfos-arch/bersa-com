/**
 * BERSA-owned filesystem artifact store for a private Node.js/Bun compute host.
 *
 * This module is intentionally not re-exported from the Worker/browser model
 * barrel: importing node:fs must remain an explicit server-only decision.
 */
import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import type { BersaArtifactStore } from "./artifact-store";

export interface BersaFilesystemArtifactStoreOptions {
  /** Absolute directory owned by the BERSA compute process. */
  readonly rootDirectory: string;
}

function validateKey(key: string): string[] {
  if (typeof key !== "string" || !key.trim() || key.includes("\\") || key.includes("\0")) {
    throw new Error("Invalid BERSA artifact key.");
  }
  const parts = key.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || part.includes(":"))) {
    throw new Error("Invalid BERSA artifact key.");
  }
  return parts;
}

async function ensureDirectory(directory: string): Promise<void> {
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error("BERSA artifact path contains a non-directory or symbolic link.");
  }
}

export function createBersaFilesystemArtifactStore(
  options: BersaFilesystemArtifactStoreOptions,
): BersaArtifactStore {
  if (!path.isAbsolute(options.rootDirectory)) {
    throw new Error("BERSA artifact root directory must be absolute.");
  }
  const root = path.resolve(options.rootDirectory);

  async function resolveKey(key: string, createParents: boolean): Promise<string> {
    const parts = validateKey(key);
    await ensureDirectory(root);
    let current = root;
    for (const part of parts.slice(0, -1)) {
      current = path.join(current, part);
      if (createParents) {
        await ensureDirectory(current);
      } else {
        try {
          const info = await lstat(current);
          if (!info.isDirectory() || info.isSymbolicLink()) {
            throw new Error("BERSA artifact path contains a non-directory or symbolic link.");
          }
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return path.join(current, parts.at(-1)!);
          throw error;
        }
      }
    }
    const target = path.resolve(current, parts.at(-1)!);
    if (!target.startsWith(root + path.sep)) throw new Error("BERSA artifact key escapes its storage root.");
    return target;
  }

  return {
    async get(key: string): Promise<Uint8Array | null> {
      const target = await resolveKey(key, false);
      try {
        const info = await lstat(target);
        if (!info.isFile() || info.isSymbolicLink()) {
          throw new Error("BERSA artifact target is not a regular file.");
        }
        const bytes = await readFile(target);
        return new Uint8Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },

    async put(key: string, value: Uint8Array): Promise<void> {
      if (!(value instanceof Uint8Array)) throw new Error("BERSA artifact value must be bytes.");
      const target = await resolveKey(key, true);
      const temporary = target + ".tmp-" + randomUUID();
      let handle: Awaited<ReturnType<typeof open>> | undefined;
      try {
        handle = await open(temporary, "wx", 0o600);
        await handle.writeFile(value);
        await handle.sync();
        await handle.close();
        handle = undefined;
        await rename(temporary, target);
      } finally {
        if (handle) await handle.close().catch(() => undefined);
        await rm(temporary, { force: true }).catch(() => undefined);
      }
    },
  };
}
