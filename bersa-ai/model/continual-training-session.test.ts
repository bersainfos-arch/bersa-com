import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaModelConfig } from "./architecture";
import type { BersaTrainingExample } from "./dataset";
import { buildBersaReplayBuffer } from "./continual-learning";
import { initializeBersaModelWeights } from "./initialize";
import { runBersaContinualTrainingSession } from "./continual-training-session";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string): Promise<Uint8Array | null> {
    return this.values.get(key)?.slice() ?? null;
  }
  async put(key: string, value: Uint8Array): Promise<void> {
    this.values.set(key, value.slice());
  }
}

const config: BersaModelConfig = {
  name: "tiny-continual-session", architecture: "decoder-only-transformer",
  vocabularySize: 4, hiddenSize: 2, layerCount: 1, attentionHeadCount: 1,
  feedForwardSize: 3, maximumSequenceLength: 4, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};
const priorExample: BersaTrainingExample = {
  recordId: "prior-001", language: "fr", dossierId: "law",
  inputTokenIds: [0, 1], targetTokenIds: [1, 2],
};
const validationExample: BersaTrainingExample = {\n  recordId: "validation-001", language: "ln", dossierId: "education",\n  inputTokenIds: [0, 2], targetTokenIds: [2, 3],\n};\nconst newExample: BersaTrainingExample = {
  recordId: "new-001", language: "ln", dossierId: "education",
  inputTokenIds: [1, 2], targetTokenIds: [2, 3],
};

describe("BERSA continual training session", () => {
  it("trains on new examples and replay while keeping validation separate", async () => {
    const store = new MemoryStore();
    const replayBuffer = buildBersaReplayBuffer([priorExample], { maximumExamples: 10 });
    const initialized = initializeBersaModelWeights(config, { seed: 23 });
    const result = await runBersaContinualTrainingSession(
      store,
      [newExample],
      [newExample],
      config,
      initialized.weights,
      {
        sessionId: "continual-fr-ln-01",
        modelName: config.name,
        epochs: 1,
        replayBuffer,
      },
    );

    expect(result.history[0]!.examplesTrained).toBe(2);
    expect(result.manifest.completedEpoch).toBe(1);
    expect(result.manifest.revision).toBe(1);
  });

  it("rejects an empty new training set", async () => {
    const replayBuffer = buildBersaReplayBuffer([priorExample], { maximumExamples: 10 });
    const initialized = initializeBersaModelWeights(config, { seed: 23 });
    await expect(runBersaContinualTrainingSession(
      new MemoryStore(), [], [], config, initialized.weights,
      {
        sessionId: "continual-empty-01",
        modelName: config.name,
        epochs: 1,
        replayBuffer,
      },
    )).rejects.toThrow("At least one new authorized BERSA training example is required.");
  });
});
