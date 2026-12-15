import { describe, expect, it } from "vitest";
import {
  loadBersaQuantizedArtifacts,
  readBersaArtifactManifest,
  writeBersaQuantizedArtifacts,
  type BersaArtifactStore,
} from "./artifact-store";
import type { BersaCheckpointTensor } from "./checkpoint";

class MemoryArtifactStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();

  async get(key: string): Promise<Uint8Array | null> {
    const value = this.values.get(key);
    return value ? new Uint8Array(value) : null;
  }

  async put(key: string, value: Uint8Array): Promise<void> {
    this.values.set(key, new Uint8Array(value));
  }
}

const tensors: BersaCheckpointTensor[] = [
  { name: "embedding", shape: [4, 4], values: new Float32Array([
    -1, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1,
    0.1, 0.2, 0.3, 0.4, -0.1, -0.2, -0.3, -0.4,
  ]) },
  { name: "norm", shape: [4], values: new Float32Array([1, 1, 1, 1]) },
];

describe("BERSA progressive artifact storage", () => {
  it("writes the manifest last and reloads quantized tensors progressively", async () => {
    const store = new MemoryArtifactStore();
    const manifest = await writeBersaQuantizedArtifacts(store, tensors, {
      prefix: "models/bersa-lm/test-v1",
      modelName: "BERSA-LM-test",
      shardBytes: 1024,
    });
    expect(manifest.totalParameterCount).toBe(20);
    expect(store.values.has("models/bersa-lm/test-v1/manifest.json")).toBe(true);

    const restored: Float32Array[] = [];
    for await (const tensor of loadBersaQuantizedArtifacts(store, {
      prefix: "models/bersa-lm/test-v1",
      maximumTotalBytes: 1024,
      maximumTensorBytes: 1024,
    })) restored.push(tensor.values);

    expect(restored).toHaveLength(2);
    for (let i = 0; i < tensors.length; i += 1) {
      const original = tensors[i]!.values;
      for (let j = 0; j < original.length; j += 1) {
        expect(Math.abs(restored[i]![j]! - original[j]!)).toBeLessThanOrEqual(0.01);
      }
    }
  });

  it("rejects corrupted shards", async () => {
    const store = new MemoryArtifactStore();
    await writeBersaQuantizedArtifacts(store, tensors, {
      prefix: "models/corrupt",
      modelName: "BERSA-test",
      shardBytes: 1024,
    });
    const shardKey = [...store.values.keys()].find((key) => key.endsWith(".i8"))!;
    store.values.set(shardKey, new Uint8Array([1, 2, 3]));
    const iterator = loadBersaQuantizedArtifacts(store, { prefix: "models/corrupt" });
    await expect(iterator.next()).rejects.toThrow("corrupted");
  });

  it("rejects a shard whose SHA-256 digest no longer matches", async () => {
    const store = new MemoryArtifactStore();
    const manifest = await writeBersaQuantizedArtifacts(store, tensors, {
      prefix: "models/sha256-corrupt",
      modelName: "BERSA-test",
      shardBytes: 1024,
    });
    expect(manifest.version).toBe(2);
    expect(manifest.tensors[0]!.shards[0]!.sha256).toMatch(/^[a-f0-9]{64}$/);
    const shardKey = manifest.tensors[0]!.shards[0]!.key;
    const original = await store.get(shardKey);
    if (!original) throw new Error("Test shard missing.");
    const changed = original.slice();
    changed[0] = changed[0]! ^ 0xff;
    await store.put(shardKey, changed);
    // Recompute the legacy checksum so this test reaches the SHA-256 comparison.
    let legacyChecksum = 0x811c9dc5;
    for (const byte of changed) {
      legacyChecksum ^= byte;
      legacyChecksum = Math.imul(legacyChecksum, 0x01000193);
    }
    const manifestBytes = await store.get("models/sha256-corrupt/manifest.json");
    if (!manifestBytes) throw new Error("Test manifest missing.");
    const alteredManifest = JSON.parse(new TextDecoder().decode(manifestBytes));
    alteredManifest.tensors[0].shards[0].checksum = legacyChecksum >>> 0;
    await store.put("models/sha256-corrupt/manifest.json",
      new TextEncoder().encode(JSON.stringify(alteredManifest)));
    const iterator = loadBersaQuantizedArtifacts(store, { prefix: "models/sha256-corrupt" });
    await expect(iterator.next()).rejects.toThrow("corrupted");
  });

  it("checks memory limits before loading tensor payloads", async () => {
    const store = new MemoryArtifactStore();
    await writeBersaQuantizedArtifacts(store, tensors, {
      prefix: "models/limited",
      modelName: "BERSA-test",
    });
    await expect(readBersaArtifactManifest(store, "models/limited")).resolves.toMatchObject({
      modelName: "BERSA-test",
    });
    const iterator = loadBersaQuantizedArtifacts(store, {
      prefix: "models/limited",
      maximumTotalBytes: 4,
    });
    await expect(iterator.next()).rejects.toThrow("total loading limit");
  });


  it("rejects manifests with invalid creation dates", async () => {
    const store = new MemoryArtifactStore();
    const valid = await writeBersaQuantizedArtifacts(store, tensors, {
      prefix: "models/bad-date",
      modelName: "BERSA-test",
    });
    store.values.set("models/bad-date/manifest.json", new TextEncoder().encode(JSON.stringify({
      ...valid,
      createdAt: "not-a-date",
    })));
    await expect(readBersaArtifactManifest(store, "models/bad-date")).rejects.toThrow("manifest");
  });

  it("rejects manifests that reuse a shard key or exceed the checksum range", async () => {
    const store = new MemoryArtifactStore();
    const valid = await writeBersaQuantizedArtifacts(store, tensors, {
      prefix: "models/bad-shards",
      modelName: "BERSA-test",
    });
    const first = valid.tensors[0]!;
    const second = valid.tensors[1]!;
    store.values.set("models/bad-shards/manifest.json", new TextEncoder().encode(JSON.stringify({
      ...valid,
      tensors: [
        first,
        {
          ...second,
          shards: second.shards.map((shard, index) => ({
            ...shard,
            key: index === 0 ? first.shards[0]!.key : shard.key,
            checksum: 0x1_0000_0000,
          })),
        },
      ],
    })));
    await expect(readBersaArtifactManifest(store, "models/bad-shards")).rejects.toThrow("shard");
  });

  it("rejects malformed artifact prefixes", async () => {
    const store = new MemoryArtifactStore();
    await expect(readBersaArtifactManifest(store, "../unsafe")).rejects.toThrow("prefix");
  });
});
