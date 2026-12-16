import { describe, expect, it } from "vitest";
import {
  loadBersaQuantizedArtifacts,
  readBersaArtifactManifest,
  verifyBersaArtifactShards,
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

  it("resumes an interrupted immutable upload without replacing matching shards", async () => {
    class InterruptOnceStore extends MemoryArtifactStore {
      interrupted = false;
      override async put(key: string, value: Uint8Array): Promise<void> {
        if (key.includes("/norm/") && !this.interrupted) {
          this.interrupted = true;
          throw new Error("simulated network interruption");
        }
        if (this.values.has(key)) throw new Error("Object already exists");
        await super.put(key, value);
      }
    }
    const store = new InterruptOnceStore();
    const options = {
      prefix: "models/resumable-upload",
      modelName: "BERSA-test",
      shardBytes: 1024,
    };

    await expect(writeBersaQuantizedArtifacts(store, tensors, options))
      .rejects.toThrow("simulated network interruption");
    expect(store.values.has("models/resumable-upload/manifest.json")).toBe(false);

    await expect(writeBersaQuantizedArtifacts(store, tensors, options))
      .resolves.toMatchObject({ modelName: "BERSA-test", totalParameterCount: 20 });
    expect(store.values.has("models/resumable-upload/manifest.json")).toBe(true);
  });

  it("does not publish a manifest when storage corrupts a shard during upload", async () => {
    const store = new MemoryArtifactStore();
    const originalGet = store.get.bind(store);
    store.get = async (key: string) => {
      const persisted = await originalGet(key);
      if (!persisted || !key.endsWith(".i8")) return persisted;
      const corrupted = new Uint8Array(persisted);
      corrupted[0] = corrupted[0]! ^ 0x01;
      return corrupted;
    };

    await expect(writeBersaQuantizedArtifacts(store, tensors, {
      prefix: "models/read-after-write-failure",
      modelName: "BERSA-test",
      shardBytes: 1024,
    })).rejects.toThrow("immutable write verification failed");
    expect(store.values.has("models/read-after-write-failure/manifest.json")).toBe(false);
  });

  it("refuses a different model payload at an already published version prefix", async () => {
    const store = new MemoryArtifactStore();
    const options = {
      prefix: "models/immutable-version",
      modelName: "BERSA-test",
      createdAt: "2026-12-16T00:00:00.000Z",
      shardBytes: 1024,
    };
    await writeBersaQuantizedArtifacts(store, tensors, options);
    const manifestKey = "models/immutable-version/manifest.json";
    const originalManifest = new Uint8Array(store.values.get(manifestKey)!);
    const changedTensors = tensors.map((tensor, index) => index === 0
      ? { ...tensor, values: new Float32Array(tensor.values.map((value) => value + 0.125)) }
      : tensor);

    await expect(writeBersaQuantizedArtifacts(store, changedTensors, options))
      .rejects.toThrow("Object already exists");
    expect(store.values.get(manifestKey)).toEqual(originalManifest);
  });

  it("verifies every published shard without loading tensor values", async () => {
    const store = new MemoryArtifactStore();
    const manifest = await writeBersaQuantizedArtifacts(store, tensors, {
      prefix: "models/verify-shards",
      modelName: "BERSA-test",
      shardBytes: 1024,
    });
    await expect(verifyBersaArtifactShards(store, "models/verify-shards"))
      .resolves.toBeUndefined();

    const shardKey = manifest.tensors[0]!.shards[0]!.key;
    store.values.delete(shardKey);
    await expect(verifyBersaArtifactShards(store, "models/verify-shards"))
      .rejects.toThrow("Missing or corrupted");
  });

  it("rejects shard keys that escape the model artifact prefix", async () => {
    const store = new MemoryArtifactStore();
    const valid = await writeBersaQuantizedArtifacts(store, tensors, {
      prefix: "models/unsafe-shard-key",
      modelName: "BERSA-test",
      shardBytes: 1024,
    });
    const altered = {
      ...valid,
      tensors: valid.tensors.map((tensor, tensorIndex) => tensorIndex === 0
        ? {
            ...tensor,
            shards: tensor.shards.map((shard, shardIndex) => shardIndex === 0
              ? { ...shard, key: "models/unsafe-shard-key/tensors/../outside.i8" }
              : shard),
          }
        : tensor),
    };
    const manifestBytes = new TextEncoder().encode(JSON.stringify(altered));
    await expect(verifyBersaArtifactShards(store, "models/unsafe-shard-key", manifestBytes))
      .rejects.toThrow("escapes its model prefix");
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

  it("rejects a shard altered without changing its length", async () => {
    const store = new MemoryArtifactStore();
    const manifest = await writeBersaQuantizedArtifacts(store, tensors, {
      prefix: "models/sha256-tamper",
      modelName: "BERSA-test",
      shardBytes: 1024,
    });
    const shardKey = manifest.tensors[0]!.shards[0]!.key;
    const original = store.values.get(shardKey)!;
    const altered = new Uint8Array(original);
    altered[0] = altered[0]! ^ 0xff;
    store.values.set(shardKey, altered);
    const iterator = loadBersaQuantizedArtifacts(store, { prefix: "models/sha256-tamper" });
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

  it("rejects legacy version-1 manifests instead of loading shards without SHA-256", async () => {
    const store = new MemoryArtifactStore();
    store.values.set("models/legacy/manifest.json", new TextEncoder().encode(JSON.stringify({
      format: "BERSA-INT8-ARTIFACT",
      version: 1,
      modelName: "BERSA-legacy",
      createdAt: new Date().toISOString(),
      totalParameterCount: 1,
      tensors: [{ name: "weight", shape: [1], scale: 1, byteLength: 1, shards: [
        { key: "models/legacy/tensors/weight/000000.i8", offset: 0, byteLength: 1, checksum: 0 },
      ] }],
    })));
    await expect(readBersaArtifactManifest(store, "models/legacy")).rejects.toThrow("Unsupported BERSA artifact manifest");
  });

  it.each([
    "../unsafe",
    "models//version",
    "models/./version",
    "models/../outside",
    "models\\version",
    "models/\u0000/version",
  ])("rejects malformed artifact prefixes: %s", async (prefix) => {
    const store = new MemoryArtifactStore();
    await expect(readBersaArtifactManifest(store, prefix)).rejects.toThrow("prefix");
  });});
