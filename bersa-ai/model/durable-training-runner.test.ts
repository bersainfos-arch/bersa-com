import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaModelConfig } from "./architecture";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import {
  resumeBersaModelTrainingFromLatestCheckpoint,
  trainBersaModelWithDurableCheckpoints,
} from "./durable-training-runner";

class MemoryStore implements BersaArtifactStore {
  private readonly values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key) ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value); }
}

describe("durable BERSA training runner", () => {
  it("refuses an empty training set before model execution", async () => {
    await expect(trainBersaModelWithDurableCheckpoints(
      [], [], {} as BersaModelConfig, {} as DifferentiableBersaModelWeights,
      { store: new MemoryStore(), checkpointPrefix: "runs/test", epochs: 1 },
    )).rejects.toThrow("Durable training requires training examples");
  });

  it("rejects unsafe checkpoint prefixes", async () => {
    await expect(trainBersaModelWithDurableCheckpoints(
      [{ recordId: "r1", language: "fr", inputTokenIds: [1], targetTokenIds: [2] }],
      [], {} as BersaModelConfig, {} as DifferentiableBersaModelWeights,
      { store: new MemoryStore(), checkpointPrefix: "../escape", epochs: 1 },
    )).rejects.toThrow("Invalid BERSA durable checkpoint prefix");
  });

  it("refuses to resume when no durable journal exists", async () => {
    await expect(resumeBersaModelTrainingFromLatestCheckpoint(
      [], [], {
        store: new MemoryStore(),
        checkpointPrefix: "runs/test",
        epochs: 1,
        config: {} as BersaModelConfig,
      },
    )).rejects.toThrow("BERSA training journal was not found");
  });

  it("refuses a journal pointing to a missing checkpoint", async () => {
    const store = new MemoryStore();
    await store.put("runs/test/latest.json", new TextEncoder().encode(JSON.stringify({
      format: "BERSA-TRAINING-JOURNAL",
      version: 1,
      completedEpoch: 2,
      optimizerStep: 40,
      checkpointKey: "runs/test/epoch-00000002.bersackp",
    })));
    await expect(resumeBersaModelTrainingFromLatestCheckpoint(
      [], [], {
        store,
        checkpointPrefix: "runs/test",
        epochs: 1,
        config: {} as BersaModelConfig,
      },
    )).rejects.toThrow("BERSA durable training checkpoint was not found");
  });
});
