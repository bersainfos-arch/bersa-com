import { mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createBersaFilesystemArtifactStore } from "./filesystem-artifact-store";

const temporaryDirectories: string[] = [];

async function createRoot(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "bersa-artifacts-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true }),
  ));
});

describe("BERSA filesystem artifact store", () => {
  it("persists bytes and returns independent copies", async () => {
    const root = await createRoot();
    const store = createBersaFilesystemArtifactStore({ rootDirectory: root });
    const source = new Uint8Array([3, 5, 8]);
    await store.put("models/v1/weights.bin", source);
    source[0] = 99;
    const loaded = await store.get("models/v1/weights.bin");
    expect([...loaded!]).toEqual([3, 5, 8]);
    loaded![1] = 99;
    expect([...(await store.get("models/v1/weights.bin"))!]).toEqual([3, 5, 8]);
    expect(await readFile(path.join(root, "models/v1/weights.bin"))).toEqual(Buffer.from([3, 5, 8]));
  });

  it("replaces an artifact atomically and returns null for missing keys", async () => {
    const root = await createRoot();
    const store = createBersaFilesystemArtifactStore({ rootDirectory: root });
    await store.put("model/manifest.json", new Uint8Array([1]));
    await store.put("model/manifest.json", new Uint8Array([2, 3]));
    expect([...(await store.get("model/manifest.json"))!]).toEqual([2, 3]);
    expect(await store.get("model/missing.bin")).toBeNull();
  });

  it("rejects relative roots and unsafe artifact keys", async () => {
    expect(() => createBersaFilesystemArtifactStore({ rootDirectory: "relative/path" }))
      .toThrow("absolute");
    const store = createBersaFilesystemArtifactStore({ rootDirectory: await createRoot() });
    for (const key of ["../outside", "/absolute", "a//b", "a/./b", "a\\b"]) {
      await expect(store.get(key)).rejects.toThrow("key");
    }
  });

  it("rejects a symbolic link inside the artifact tree", async () => {
    const root = await createRoot();
    const outside = await createRoot();
    await symlink(outside, path.join(root, "linked"), "dir");
    const store = createBersaFilesystemArtifactStore({ rootDirectory: root });
    await expect(store.put("linked/escape.bin", new Uint8Array([1])))
      .rejects.toThrow("symbolic link");
  });
});
