import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, symlink, lstat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBersaFilesystemArtifactStore } from "./filesystem-artifact-store.server";

const roots: string[] = [];
async function makeRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "bersa-private-artifacts-"));
  roots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("BERSA private filesystem artifact store", () => {
  it("writes private files and reads back exact artifact bytes", async () => {
    const root = await makeRoot();
    const store = createBersaFilesystemArtifactStore({ rootDirectory: root });
    const bytes = new Uint8Array([4, 8, 15, 16, 23, 42]);
    await store.put("models/version-001/tensors/weights.i8", bytes);
    expect([...(await store.get("models/version-001/tensors/weights.i8"))!]).toEqual([...bytes]);
    const file = await lstat(join(root, "models/version-001/tensors/weights.i8"));
    expect(file.isFile()).toBe(true);
    expect(file.mode & 0o077).toBe(0);
    expect(await store.get("models/version-001/missing.i8")).toBeNull();
  });

  it("never overwrites immutable versioned artifact keys", async () => {
    const root = await makeRoot();
    const store = createBersaFilesystemArtifactStore({ rootDirectory: root });
    await store.put("models/version-001/manifest.json", new Uint8Array([1]));
    await expect(store.put("models/version-001/manifest.json", new Uint8Array([2])))
      .rejects.toThrow("cannot be overwritten");
    expect([...(await store.get("models/version-001/manifest.json"))!]).toEqual([1]);
  });

  it("atomically updates only allowlisted model registry control records", async () => {
    const root = await makeRoot();
    const store = createBersaFilesystemArtifactStore({ rootDirectory: root });
    const key = "model-versions/version-001/version.json";
    await store.put(key, new Uint8Array([1]), { "bersa-mutable": "true" });
    await store.put(key, new Uint8Array([2]), { "bersa-mutable": "true" });
    expect([...(await store.get(key))!]).toEqual([2]);
    await expect(store.put("models/version-001/manifest.json", new Uint8Array([3]), {
      "bersa-mutable": "true",
    })).rejects.toThrow("allowlisted");
  });

  it("atomically advances only validated corpus generation manifests", async () => {
    const root = await makeRoot();
    const store = createBersaFilesystemArtifactStore({ rootDirectory: root });
    const key = "corpus/bersa-science-v1/manifest.json";
    await store.put(key, new Uint8Array([1]), { "bersa-mutable": "true" });
    await store.put(key, new Uint8Array([2]), { "bersa-mutable": "true" });
    expect([...(await store.get(key))!]).toEqual([2]);
    await expect(store.put("corpus/bersa-science-v1/batches/0001.json", new Uint8Array([3]), {
      "bersa-mutable": "true",
    })).rejects.toThrow("allowlisted");
  });

  it("rejects path traversal, absolute keys, backslashes and empty segments", async () => {
    const root = await makeRoot();
    const store = createBersaFilesystemArtifactStore({ rootDirectory: root });
    for (const key of ["../outside", "/absolute", "models//weights", "models/./weights", "models\\weights"]) {
      await expect(store.get(key)).rejects.toThrow("key");
    }
  });

  it("rejects symbolic links in artifact parent paths and object paths", async () => {
    const root = await makeRoot();
    const outside = await makeRoot();
    await mkdir(join(root, "models"));
    await writeFile(join(outside, "secret.bin"), new Uint8Array([9]));
    await symlink(outside, join(root, "models", "linked"));
    await symlink(join(outside, "secret.bin"), join(root, "models", "secret-link.bin"));
    const store = createBersaFilesystemArtifactStore({ rootDirectory: root });
    await expect(store.get("models/linked/secret.bin")).rejects.toThrow("symbolic link");
    await expect(store.get("models/secret-link.bin")).rejects.toThrow("symbolic link");
  });

  it("rejects a symbolic link as the configured artifact root", async () => {
    const realRoot = await makeRoot();
    const alias = join(await makeRoot(), "alias");
    await symlink(realRoot, alias);
    const store = createBersaFilesystemArtifactStore({ rootDirectory: alias });
    await expect(store.get("models/missing")).rejects.toThrow("symbolic link");
  });

  it("requires an absolute private root directory", () => {
    expect(() => createBersaFilesystemArtifactStore({ rootDirectory: "relative/path" }))
      .toThrow("absolute path");
  });
});
