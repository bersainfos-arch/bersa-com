import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import { createBersaTokenizerCheckpointAdapter } from "./tokenizer-training-checkpoint";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key)?.slice() ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value.slice()); }
}

describe("BERSA durable tokenizer statistics", () => {
  it("writes statistics shards and restores the complete frequency table", async () => {
    const store = new MemoryStore();
    const adapter = createBersaTokenizerCheckpointAdapter(store, "models/tokenizer/run-a");
    const entries = Array.from({ length: 10_501 }, (_, index) => ({
      segment: "segment-" + index,
      frequency: index + 1,
    }));
    await adapter.saveStatistics!("0123456789abcdef", entries);
    const restored = await adapter.loadStatistics!("0123456789abcdef", 11_000);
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
