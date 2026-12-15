import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaModelConfig } from "./architecture";
import { initializeBersaModelWeights } from "./initialize";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import {
  resumeBersaStreamingTrainingFromLatestCheckpoint,
  trainBersaModelFromAsyncStreams,
} from "./streaming-durable-training";

class MemoryStore implements BersaArtifactStore {
  private readonly values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key) ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value); }
}

async function* emptyExamples() {
  // An intentionally empty repeatable stream.
}

describe("BERSA streaming durable trainer", () => {
  it("rejects an empty streamed training split before model execution", async () => {
    await expect(trainBersaModelFromAsyncStreams(
      emptyExamples,
      emptyExamples,
      {} as BersaModelConfig,
      {} as DifferentiableBersaModelWeights,
      {
        store: new MemoryStore(),
        checkpointPrefix: "training/test",
        epochs: 1,
        maximumTrainingExamplesPerEpoch: 8,
      },
    )).rejects.toThrow("Streaming BERSA training source yielded no examples");
  });

  it("rejects unsafe checkpoint prefixes", async () => {
    await expect(trainBersaModelFromAsyncStreams(
      emptyExamples,
      emptyExamples,
      {} as BersaModelConfig,
      {} as DifferentiableBersaModelWeights,
      {
        store: new MemoryStore(),
        checkpointPrefix: "../escape",
        epochs: 1,
        maximumTrainingExamplesPerEpoch: 8,
      },
    )).rejects.toThrow("Invalid BERSA streaming checkpoint prefix");
  });
  it("refuses to resume without a durable journal", async () => {
    await expect(resumeBersaStreamingTrainingFromLatestCheckpoint(
      emptyExamples,
      emptyExamples,
      {} as BersaModelConfig,
      {
        store: new MemoryStore(),
        checkpointPrefix: "training/test",
        epochs: 1,
        maximumTrainingExamplesPerEpoch: 8,
      },
    )).rejects.toThrow("BERSA streaming training journal was not found");
  });

});
