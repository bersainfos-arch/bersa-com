import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createBersaFileArtifactStore } from "./file-artifact-store";

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true }),
  ));
});

async function createStore() {
  const rootDirectory = await mkdtemp(join(tmpdir(), "bersa-artifacts-"));
  directories.push(rootDirectory);
  return { rootDirectory, store: createBersaFileArtifactStore({ rootDirectory }) };
}

describe("BERSA private filesystem artifact store", () => {
  it("writes and reads binary artifacts under its configured root", async () => {
    const { rootDirectory, store } = await createStore();
    const bytes = new Uint8Array([0, 1, 2, 127, 255]);
    await store.put("models/v1/shard-000001.i8", bytes);
    expect(await store.get("models/v1/shard-000001.i8")).toEqual(bytes);
    expect(new Uint8Array(await readFile(join(rootDirectory, "models/v1/shard-000001.i8")))).toEqual(bytes);
  });

  it("returns null for a missing artifact", async () => {
    const { store } = await createStore();
    await expect(store.get("models/missing/manifest.json")).resolves.toBeNull();
  });

  it.each(["../outside", "/absolute/path", "models/../../outside", "models\\\\outside", "models//empty"])(
    "rejects unsafe artifact key %s",
    async (key) => {
      const { store } = await createStore();
      await expect(store.get(key)).rejects.toThrow("Invalid BERSA artifact key");
    },
  );

  it("replaces an artifact atomically without leaving temporary files", async () => {
    const { rootDirectory, store } = await createStore();
    await store.put("active/manifest.json", new TextEncoder().encode("old"));
    await store.put("active/manifest.json", new TextEncoder().encode("new"));
    await expect(store.get("active/manifest.json")).resolves.toEqual(new TextEncoder().encode("new"));
    const files = await (await import("node:fs/promises")).readdir(join(rootDirectory, "active"));
    expect(files).toEqual(["manifest.json"]);
  });
});
