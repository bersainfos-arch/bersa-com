import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaModelConfig } from "./architecture";
import type { BersaTrainingExample } from "./dataset";
import { initializeBersaModelWeights } from "./initialize";
import { resumeBersaTrainingSession, runBersaTrainingSession } from "./training-session-runner";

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
  name: "tiny-session-runner", architecture: "decoder-only-transformer",
  vocabularySize: 4, hiddenSize: 2, layerCount: 1, attentionHeadCount: 1,
  feedForwardSize: 3, maximumSequenceLength: 4, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};
const examples: BersaTrainingExample[] = [{
  recordId: "fr-001", language: "fr", dossierId: "education",
  inputTokenIds: [0, 1], targetTokenIds: [1, 2],
}];

describe("BERSA persistent training session runner", () => {
  it("persists each completed epoch and resumes from the saved epoch", async () => {
    const store = new MemoryStore();
    const initialized = initializeBersaModelWeights(config, { seed: 19 });
    const first = await runBersaTrainingSession(
      store, examples, examples, config, initialized.weights,
      { sessionId: "runner-fr-01", modelName: config.name, epochs: 1 },
    );
    expect(first.manifest.completedEpoch).toBe(1);
    expect(first.manifest.revision).toBe(1);

    const second = await resumeBersaTrainingSession(
      store, "runner-fr-01", examples, examples, config, { epochs: 1 },
    );
    expect(second.manifest.completedEpoch).toBe(2);
    expect(second.manifest.revision).toBe(2);
    expect(second.history[0]!.epoch).toBe(2);
    expect(second.manifest.optimizerStep).toBe(2);
  });
});
