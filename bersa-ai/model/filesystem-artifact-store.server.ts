/**
 * Private filesystem-backed BERSA artifact store for a BERSA-controlled Node/Bun host.
 *
 * This module is server-only. It never exposes model artifacts through the browser
 * and never falls back to Cloudflare or a third-party inference/storage API.
 */
import { constants } from "node:fs";
import { chmod, link, lstat, mkdir, open, realpath, rename, unlink } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import type { BersaArtifactStore } from "./artifact-store";

export interface BersaFilesystemArtifactStoreOptions {
  /** Absolute directory on a private disk owned by the BERSA compute host. */
  readonly rootDirectory: string;
}

const MUTABLE_REGISTRY_KEYS = [
  /^model-versions\/[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}\/version\.json$/,
  /^model-versions\/active\/[a-zA-Z0-9._%-]+\.json$/,
  /^corpus\/candidate-registry\/(general|education|science|mathematics|law-governance|history-culture|technology|economy-development|health|environment)\.json$/,
  // Corpus IDs are validated separately by safePart(); allow their exact manifest/index paths.
  /^corpus\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}\/manifest\.json$/,
  /^corpus\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}\/index\/(?:ids|content|documents)\/[A-Za-z0-9._%-]+\.json$/,
  /^corpora\/bersa-[a-zA-Z0-9][a-zA-Z0-9._-]{1,78}[a-zA-Z0-9]\/manifest\.json$/,
  /^corpora\/bersa-[a-zA-Z0-9][a-zA-Z0-9._-]{1,78}[a-zA-Z0-9]\/index\/(?:ids|content|documents)\/[A-Za-z0-9._%-]+\.json$/,
];

function validateKey(key: string): string[] {
  if (typeof key !== "string" || !key.trim() || key.startsWith("/")
    || key.includes("\\") || /[\u0000-\u001f\u007f]/.test(key)) {
    throw new Error("Invalid BERSA filesystem artifact key.");
  }
  const segments = key.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new Error("Invalid BERSA filesystem artifact key.");
  }
  return segments;
}

function isWithinRoot(root: string, candidate: string): boolean {
  const path = relative(root, candidate);
  return path === "" || (path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path));
}

async function ensurePrivateRoot(rootDirectory: string): Promise<string> {
  if (!isAbsolute(rootDirectory) || rootDirectory.trim() === "") {
    throw new Error("BERSA artifact root directory must be an absolute path.");
  }
  const absoluteRoot = resolve(rootDirectory);
  await mkdir(absoluteRoot, { recursive: true, mode: 0o700 });
  const rootStat = await lstat(absoluteRoot);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error("BERSA artifact root must be a real directory, not a symbolic link.");
  }
  await chmod(absoluteRoot, 0o700);
  return realpath(absoluteRoot);
}

async function ensureSafeParent(
  root: string,
  segments: readonly string[],
  create: boolean,
): Promise<string | null> {
  let current = root;
  for (const segment of segments) {
    current = join(current, segment);
    if (!isWithinRoot(root, current)) throw new Error("BERSA artifact path escapes its private root.");
    try {
      const info = await lstat(current);
      if (info.isSymbolicLink() || !info.isDirectory()) {
        throw new Error("BERSA artifact path contains a non-directory or symbolic link.");
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      if (!create) return null;
      await mkdir(current, { mode: 0o700 }).catch((createError) => {
        // Concurrent shard writers may create the same parent directory.
        if ((createError as NodeJS.ErrnoException).code !== "EEXIST") throw createError;
      });
      const info = await lstat(current);
      if (info.isSymbolicLink() || !info.isDirectory()) {
        throw new Error("BERSA artifact directory could not be safely created.");
      }
    }
  }
  return current;
}

export function createBersaFilesystemArtifactStore(
  options: BersaFilesystemArtifactStoreOptions,
): BersaArtifactStore {
  const rootDirectory = options.rootDirectory;
  if (typeof rootDirectory !== "string" || !rootDirectory.trim() || !isAbsolute(rootDirectory)) {
    throw new Error("BERSA artifact root directory must be an absolute path.");
  }
  let rootPromise: Promise<string> | undefined;
  const getRoot = () => rootPromise ??= ensurePrivateRoot(rootDirectory);

  return {
    async get(key: string): Promise<Uint8Array | null> {
      const segments = validateKey(key);
      const root = await getRoot();
      const parent = await ensureSafeParent(root, segments.slice(0, -1), false);
      if (!parent) return null;
      const filePath = join(parent, segments[segments.length - 1]!);
      if (!isWithinRoot(root, filePath)) throw new Error("BERSA artifact path escapes its private root.");
      let info;
      try {
        info = await lstat(filePath);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
      if (info.isSymbolicLink() || !info.isFile()) {
        throw new Error("BERSA artifact object must be a regular file, not a symbolic link.");
      }
      const handle = await open(filePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      try {
        const opened = await handle.stat();
        if (!opened.isFile()) throw new Error("BERSA artifact object is not a regular file.");
        return new Uint8Array(await handle.readFile());
      } finally {
        await handle.close();
      }
    },

    async put(
      key: string,
      value: Uint8Array,
      metadata: Readonly<Record<string, string>> = {},
    ): Promise<void> {
      if (!(value instanceof Uint8Array)) throw new Error("BERSA artifact value must be bytes.");
      const segments = validateKey(key);
      const mutableRequested = metadata["bersa-mutable"] === "true";
      const mutableAllowed = MUTABLE_REGISTRY_KEYS.some((pattern) => pattern.test(key));
      if (mutableRequested && !mutableAllowed) {
        throw new Error("Only allowlisted BERSA model or corpus registry records may be updated.");
      }
      const root = await getRoot();
      const parent = await ensureSafeParent(root, segments.slice(0, -1), true);
      if (!parent) throw new Error("BERSA artifact parent directory is unavailable.");
      const target = join(parent, segments[segments.length - 1]!);
      if (!isWithinRoot(root, target)) throw new Error("BERSA artifact path escapes its private root.");
      const temporary = join(parent, "." + segments[segments.length - 1]! + "." + randomUUID() + ".tmp");
      const handle = await open(temporary, "wx", 0o600);
      try {
        await handle.writeFile(value);
        await handle.sync();
      } catch (error) {
        await handle.close();
        await unlink(temporary).catch(() => {});
        throw error;
      }
      await handle.close();
      try {
        if (mutableRequested) {
          await rename(temporary, target);
        } else {
          // link() publishes atomically and fails if an immutable key already exists.
          await link(temporary, target);
          await unlink(temporary);
        }
      } catch (error) {
        await unlink(temporary).catch(() => {});
        if ((error as NodeJS.ErrnoException).code === "EEXIST") {
          throw new Error("BERSA immutable artifact already exists and cannot be overwritten.");
        }
        throw error;
      }
      await chmod(target, 0o600);
    },
  };
}
