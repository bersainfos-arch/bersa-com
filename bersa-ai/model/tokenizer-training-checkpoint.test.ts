import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import { createBersaTokenizerCheckpointAdapter } from "./tokenizer-training-checkpoint";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key)?.slice() ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value.slice()); }
}

describe("BERSA durable tokenizer statistics", () => {
  it("persists chat-formatted tokenizer checkpoints without accepting stale raw-format state", async () => {
    const store = new MemoryStore();
    const adapter = createBersaTokenizerCheckpointAdapter(store, "models/tokenizer/run-chat");
    const checkpoint = {
      formatVersion: 1 as const,
      corpusFingerprint: "0123456789abcdef:chat-format-v1",
      vocabularyLimit: 4_096,
      merges: [{ left: "re", right: "cherche", result: "recherche" }],
    };
    await adapter.save(checkpoint);
    expect(await adapter.load()).toEqual(checkpoint);
  });

  it("writes statistics shards and restores the complete frequency table", async () => {
    const store = new MemoryStore();
    const adapter = createBersaTokenizerCheckpointAdapter(store, "models/tokenizer/run-a");
    const entries = Array.from({ length: 10_501 }, (_, index) => ({
      segment: "segment-" + index,
      frequency: index + 1,
    }));
    await adapter.saveStatistics!("0123456789abcdef:chat-format-v1", entries);
    const restored = await adapter.loadStatistics!("0123456789abcdef:chat-format-v1", 11_000);
    expect(restored).toEqual(entries);
    expect([...store.values.keys()].filter((key) => key.endsWith(".json"))).toHaveLength(4);
  });

  it("rejects statistics that exceed the caller's memory ceiling", async () => {
    const store = new MemoryStore();
    const adapter = createBersaTokenizerCheckpointAdapter(store, "models/tokenizer/run-b");
    await adapter.saveStatistics!("fedcba9876543210", [
      { segment: "science", frequency: 3 },
      { segment: "recherche", frequency: 2 },
    ]);
    await expect(adapter.loadStatistics!("fedcba9876543210", 1))
      .rejects.toThrow("incompatible with the current limits");
  });
});
