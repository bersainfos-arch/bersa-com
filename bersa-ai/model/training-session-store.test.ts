import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import { createBersaSupabaseArtifactStore } from "./supabase-artifact-store";
import {
  loadBersaTrainingSession, openBersaTrainingSessionCheckpointStream,
  saveBersaTrainingSession, saveBersaTrainingSessionChunks,
} from "./training-session-store";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string): Promise<Uint8Array | null> {
    const value = this.values.get(key);
    return value ? value.slice() : null;
  }
  async put(key: string, value: Uint8Array): Promise<void> {
    this.values.set(key, value.slice());
  }
}

const metrics = {
  epoch: 2, trainingLoss: 1.2, validationLoss: 1.4,
  validationPerplexity: 4.05, examplesTrained: 12, optimizerStep: 24,
};

describe("BERSA persistent training sessions", () => {
  it("saves a checkpoint revision and reloads verified bytes", async () => {
    const store = new MemoryStore();
    const checkpointBytes = new Uint8Array([1, 2, 3, 4]);
    const manifest = await saveBersaTrainingSession(store, {
      sessionId: "session-fr-001",
      modelName: "BERSA-LM-110M",
      checkpointBytes,
      metrics,
      languageMetrics: [{ groupId: "fr", loss: 1.4, perplexity: 4.05, examplesEvaluated: 3, tokenCount: 12 }],
      dossierMetrics: [],
      updatedAt: "2026-12-15T12:00:00.000Z",
    });
    expect(manifest.revision).toBe(1);
    const loaded = await loadBersaTrainingSession(store, "session-fr-001");
    expect(Array.from(loaded.checkpointBytes)).toEqual([1, 2, 3, 4]);
    expect(loaded.manifest.completedEpoch).toBe(2);
    expect(loaded.manifest.status).toBe("paused");
  });

  it("keeps older immutable revisions when a new checkpoint is saved", async () => {
    const store = new MemoryStore();
    const input = {
      sessionId: "session-fr-002",
      modelName: "BERSA-LM-110M",
      metrics,
      languageMetrics: [],
      dossierMetrics: [],
    };
    await saveBersaTrainingSession(store, { ...input, checkpointBytes: new Uint8Array([1]) });
    const second = await saveBersaTrainingSession(store, {
      ...input, checkpointBytes: new Uint8Array([2, 3]), status: "running",
    });
    expect(second.revision).toBe(2);
    expect(store.values.has("training-sessions/session-fr-002/revisions/checkpoint-00000001.bin")).toBe(true);
    expect((await loadBersaTrainingSession(store, "session-fr-002")).manifest.status).toBe("running");
  });

  it("detects checkpoint corruption", async () => {
    const store = new MemoryStore();
    await saveBersaTrainingSession(store, {
      sessionId: "session-fr-003", modelName: "BERSA-LM-110M",
      checkpointBytes: new Uint8Array([7, 8]), metrics,
      languageMetrics: [], dossierMetrics: [],
    });
    store.values.set(
      "training-sessions/session-fr-003/revisions/checkpoint-00000001.bin",
      new Uint8Array([7, 9]),
    );
    await expect(loadBersaTrainingSession(store, "session-fr-003")).rejects.toThrow("missing or corrupted");
  });

  it("rejects unsafe session IDs", async () => {
    const store = new MemoryStore();
    await expect(loadBersaTrainingSession(store, "../escape")).rejects.toThrow("safe characters");
  });
  it("streams v2 chunks in order without joining them in the session store", async () => {
    const store = new MemoryStore();
    const bytes = new Uint8Array([10, 11, 12, 13, 14, 15, 16]);
    const manifest = await saveBersaTrainingSessionChunks(store, {
      sessionId: "session-stream-001", modelName: "BERSA-LM-110M",
      checkpointChunks: [bytes.subarray(0, 2), bytes.subarray(2, 5), bytes.subarray(5)],
      metrics, languageMetrics: [], dossierMetrics: [], corpusFingerprint: "1234abcd",
    });
    expect(manifest.version).toBe(2);
    const opened = await openBersaTrainingSessionCheckpointStream(store, manifest.sessionId);
    const received: number[] = [];
    for await (const chunk of opened.checkpointChunks) received.push(...chunk);
    expect(received).toEqual(Array.from(bytes));
  });

  it("refuses to publish an interrupted checkpoint revision", async () => {
    const store = new MemoryStore();
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const first = await saveBersaTrainingSessionChunks(store, {
      sessionId: "session-stream-002", modelName: "BERSA-LM-110M",
      checkpointChunks: [bytes], metrics, languageMetrics: [], dossierMetrics: [],
      corpusFingerprint: "1234abcd",
    });
    async function* interrupted() {
      yield new Uint8Array([9, 8]);
      throw new Error("simulated interruption");
    }
    await expect(saveBersaTrainingSessionChunks(store, {
      sessionId: "session-stream-002", modelName: "BERSA-LM-110M",
      checkpointChunks: interrupted(), metrics, languageMetrics: [], dossierMetrics: [],
      corpusFingerprint: "1234abcd",
    })).rejects.toThrow("simulated interruption");
    const current = await openBersaTrainingSessionCheckpointStream(store, "session-stream-002");
    expect(current.manifest.revision).toBe(first.revision);
    const received: number[] = [];
    for await (const chunk of current.checkpointChunks) received.push(...chunk);
    expect(received).toEqual(Array.from(bytes));
  });

  it("detects missing or corrupted chunks during streamed restore", async () => {
    const store = new MemoryStore();
    const manifest = await saveBersaTrainingSessionChunks(store, {
      sessionId: "session-stream-003", modelName: "BERSA-LM-110M",
      checkpointChunks: [new Uint8Array([1, 2]), new Uint8Array([3, 4])],
      metrics, languageMetrics: [], dossierMetrics: [], corpusFingerprint: "1234abcd",
    });
    const key = manifest.checkpointChunkKeys![1]!;
    store.values.delete(key);
    const missing = await openBersaTrainingSessionCheckpointStream(store, manifest.sessionId);
    const consume = async (stream: AsyncIterable<Uint8Array>) => {
      for await (const _chunk of stream) { /* consume and verify */ }
    };
    await expect(consume(missing.checkpointChunks)).rejects.toThrow("chunk is missing");

    const replacement = await saveBersaTrainingSessionChunks(store, {
      sessionId: "session-stream-004", modelName: "BERSA-LM-110M",
      checkpointChunks: [new Uint8Array([1, 2, 3, 4])],
      metrics, languageMetrics: [], dossierMetrics: [], corpusFingerprint: "1234abcd",
    });
    store.values.set(replacement.checkpointChunkKeys![0]!, new Uint8Array([4, 3, 2, 1]));
    const corrupted = await openBersaTrainingSessionCheckpointStream(store, replacement.sessionId);
    await expect(consume(corrupted.checkpointChunks)).rejects.toThrow("checksum mismatch");
  });

  it("exposes legacy v1 checkpoints as a one-chunk stream", async () => {
    const store = new MemoryStore();
    const bytes = new Uint8Array([5, 6, 7]);
    await saveBersaTrainingSession(store, {
      sessionId: "session-stream-005", modelName: "BERSA-LM-110M",
      checkpointBytes: bytes, metrics, languageMetrics: [], dossierMetrics: [],
    });
    const opened = await openBersaTrainingSessionCheckpointStream(store, "session-stream-005");
    expect(opened.manifest.version).toBe(1);
    const received: number[] = [];
    for await (const chunk of opened.checkpointChunks) received.push(...chunk);
    expect(received).toEqual(Array.from(bytes));
  });

  it("rejects a chunk manifest that points outside its immutable revision", async () => {
    const store = new MemoryStore();
    const manifest = await saveBersaTrainingSessionChunks(store, {
      sessionId: "session-stream-escape", modelName: "BERSA-LM-110M",
      checkpointChunks: [new Uint8Array([1, 2, 3])],
      metrics, languageMetrics: [], dossierMetrics: [], corpusFingerprint: "1234abcd",
    });
    const manifestKey = "training-sessions/session-stream-escape/session.json";
    const tampered = { ...manifest, checkpointChunkKeys: ["training-sessions/another-session/revisions/chunk.bin"] };
    store.values.set(manifestKey, new TextEncoder().encode(JSON.stringify(tampered)));
    await expect(openBersaTrainingSessionCheckpointStream(store, manifest.sessionId))
      .rejects.toThrow("chunk manifest is invalid");
  });
  it("keeps the previous published revision when a chunk write fails", async () => {
    class FailingChunkStore extends MemoryStore {
      fail = false;
      override async put(key: string, value: Uint8Array): Promise<void> {
        if (this.fail && key.endsWith("chunk-000001.bin")) throw new Error("simulated chunk write failure");
        await super.put(key, value);
      }
    }
    const store = new FailingChunkStore();
    const original = new Uint8Array([1, 2, 3]);
    const first = await saveBersaTrainingSessionChunks(store, {
      sessionId: "session-durable-001", modelName: "BERSA-LM-110M",
      checkpointChunks: [original], metrics, languageMetrics: [], dossierMetrics: [],
      corpusFingerprint: "1234abcd",
    });
    store.fail = true;
    await expect(saveBersaTrainingSessionChunks(store, {
      sessionId: "session-durable-001", modelName: "BERSA-LM-110M",
      checkpointChunks: [new Uint8Array([4]), new Uint8Array([5])],
      metrics, languageMetrics: [], dossierMetrics: [], corpusFingerprint: "1234abcd",
    })).rejects.toThrow("simulated chunk write failure");
    const current = await openBersaTrainingSessionCheckpointStream(store, "session-durable-001");
    expect(current.manifest.revision).toBe(first.revision);
    const restored: number[] = [];
    for await (const chunk of current.checkpointChunks) restored.push(...chunk);
    expect(restored).toEqual(Array.from(original));
  });

  it("does not advance the manifest when publishing the new manifest fails", async () => {
    class FailingManifestStore extends MemoryStore {
      fail = false;
      override async put(key: string, value: Uint8Array): Promise<void> {
        if (this.fail && key.endsWith("/session.json")) throw new Error("simulated manifest write failure");
        await super.put(key, value);
      }
    }
    const store = new FailingManifestStore();
    const original = new Uint8Array([8, 9, 10]);
    const first = await saveBersaTrainingSessionChunks(store, {
      sessionId: "session-durable-002", modelName: "BERSA-LM-110M",
      checkpointChunks: [original], metrics, languageMetrics: [], dossierMetrics: [],
      corpusFingerprint: "1234abcd",
    });
    store.fail = true;
    await expect(saveBersaTrainingSessionChunks(store, {
      sessionId: "session-durable-002", modelName: "BERSA-LM-110M",
      checkpointChunks: [new Uint8Array([11, 12])],
      metrics, languageMetrics: [], dossierMetrics: [], corpusFingerprint: "1234abcd",
    })).rejects.toThrow("simulated manifest write failure");
    const current = await openBersaTrainingSessionCheckpointStream(store, "session-durable-002");
    expect(current.manifest.revision).toBe(first.revision);
    const restored: number[] = [];
    for await (const chunk of current.checkpointChunks) restored.push(...chunk);
    expect(restored).toEqual(Array.from(original));
  });

  it("refuses to publish a chunk that fails read-after-write verification", async () => {
    class CorruptingStore extends MemoryStore {
      corrupt = false;
      override async get(key: string): Promise<Uint8Array | null> {
        const value = await super.get(key);
        if (this.corrupt && key.endsWith("chunk-000000.bin") && value) {
          value[0] = (value[0] ?? 0) ^ 0xff;
        }
        return value;
      }
    }
    const store = new CorruptingStore();
    store.corrupt = true;
    await expect(saveBersaTrainingSessionChunks(store, {
      sessionId: "session-durable-003", modelName: "BERSA-LM-110M",
      checkpointChunks: [new Uint8Array([1, 2, 3])],
      metrics, languageMetrics: [], dossierMetrics: [], corpusFingerprint: "1234abcd",
    })).rejects.toThrow("immutable write verification failed");
    expect(store.values.has("training-sessions/session-durable-003/session.json")).toBe(false);
  });
  it("never overwrites an immutable checkpoint revision after a lost manifest", async () => {
    const store = new MemoryStore();
    const input = {
      sessionId: "session-immutable-001", modelName: "BERSA-LM-110M",
      metrics, languageMetrics: [], dossierMetrics: [],
    };
    const original = new Uint8Array([1, 2, 3]);
    await saveBersaTrainingSession(store, { ...input, checkpointBytes: original });
    store.values.delete("training-sessions/session-immutable-001/session.json");

    await expect(saveBersaTrainingSession(store, {
      ...input, checkpointBytes: new Uint8Array([9, 8, 7]),
    })).rejects.toThrow("already exists with different bytes");

    expect(store.values.get(
      "training-sessions/session-immutable-001/revisions/checkpoint-00000001.bin",
    )).toEqual(original);
    expect(store.values.has("training-sessions/session-immutable-001/session.json")).toBe(false);
  });


  it("saves successive revisions through Supabase without making checkpoint objects mutable", async () => {
    const objects = new Map<string, Blob>();
    const bucket = {
      async download(key: string) {
        const data = objects.get(key) ?? null;
        return { data, error: data ? null : { message: "Object not found" } };
      },
      async upload(key: string, body: Blob, options?: { upsert?: boolean }) {
        if (objects.has(key) && !options?.upsert) {
          return { data: null, error: { message: "Object already exists" } };
        }
        objects.set(key, body);
        return { data: { path: key }, error: null };
      },
    };
    const store = createBersaSupabaseArtifactStore({ bucket });
    const input = {
      sessionId: "session-supabase-001", modelName: "BERSA-LM-110M",
      metrics, languageMetrics: [], dossierMetrics: [],
    };
    const first = await saveBersaTrainingSession(store, {
      ...input, checkpointBytes: new Uint8Array([1, 2, 3]),
    });
    const second = await saveBersaTrainingSession(store, {
      ...input, checkpointBytes: new Uint8Array([4, 5, 6]),
    });
    expect(first.revision).toBe(1);
    expect(second.revision).toBe(2);
    expect((await loadBersaTrainingSession(store, input.sessionId)).checkpointBytes)
      .toEqual(new Uint8Array([4, 5, 6]));
    expect(objects.has("training-sessions/session-supabase-001/revisions/checkpoint-00000001.bin")).toBe(true);
  });

  it("rejects model changes and backwards epoch, optimizer, or batch progress", async () => {
    const store = new MemoryStore();
    const input = {
      sessionId: "session-progress-001", modelName: "BERSA-LM-110M",
      metrics, languageMetrics: [], dossierMetrics: [], completedBatch: 8,
    };
    await saveBersaTrainingSession(store, {
      ...input, checkpointBytes: new Uint8Array([1]),
    });
    await expect(saveBersaTrainingSession(store, {
      ...input, checkpointBytes: new Uint8Array([2]),
      metrics: { ...metrics, epoch: 1 },
    })).rejects.toThrow("progress cannot move backwards");
    await expect(saveBersaTrainingSession(store, {
      ...input, checkpointBytes: new Uint8Array([3]),
      metrics: { ...metrics, optimizerStep: 23 },
    })).rejects.toThrow("progress cannot move backwards");
    await expect(saveBersaTrainingSession(store, {
      ...input, checkpointBytes: new Uint8Array([4]), completedBatch: 7,
    })).rejects.toThrow("batch progress cannot move backwards");
    await expect(saveBersaTrainingSession(store, {
      ...input, modelName: "BERSA-MICRO", checkpointBytes: new Uint8Array([5]),
    })).rejects.toThrow("model changed");
    const nextEpoch = await saveBersaTrainingSession(store, {
      ...input, checkpointBytes: new Uint8Array([6]), completedBatch: 0,
      metrics: { ...metrics, epoch: 3, optimizerStep: 25 },
    });
    expect(nextEpoch.completedBatch).toBe(0);
  });

  it("resets the streamed batch cursor when a new epoch begins", async () => {
    const store = new MemoryStore();
    await saveBersaTrainingSessionChunks(store, {
      sessionId: "session-progress-stream-001", modelName: "BERSA-LM-110M",
      checkpointChunks: [new Uint8Array([1])], metrics,
      languageMetrics: [], dossierMetrics: [], completedBatch: 8,
      corpusFingerprint: "1234abcd",
    });
    const nextEpoch = await saveBersaTrainingSessionChunks(store, {
      sessionId: "session-progress-stream-001", modelName: "BERSA-LM-110M",
      checkpointChunks: [new Uint8Array([2])],
      metrics: { ...metrics, epoch: 3, optimizerStep: 25 },
      languageMetrics: [], dossierMetrics: [], corpusFingerprint: "1234abcd",
    });
    expect(nextEpoch.completedBatch).toBe(0);
  });

  it("rejects an invalid batch cursor even on the first saved revision", async () => {
    const store = new MemoryStore();
    await expect(saveBersaTrainingSession(store, {
      sessionId: "session-progress-002", modelName: "BERSA-LM-110M",
      checkpointBytes: new Uint8Array([1]), metrics,
      languageMetrics: [], dossierMetrics: [], completedBatch: -1,
    })).rejects.toThrow("progress counters must be non-negative safe integers");
    expect(store.values.has("training-sessions/session-progress-002/session.json")).toBe(false);
  });
});