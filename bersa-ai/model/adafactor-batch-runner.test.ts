import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaModelConfig } from "./architecture";
import { initializeBersaModelWeights } from "./initialize";
import {
  runBersaAdafactorTrainingBatches, resumeBersaAdafactorTrainingBatches,
} from "./adafactor-batch-runner";
import type { BersaTrainingExample } from "./dataset";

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
  name: "tiny-adafactor-batch", architecture: "decoder-only-transformer",
  vocabularySize: 8, hiddenSize: 4, layerCount: 1, attentionHeadCount: 2,
  feedForwardSize: 8, maximumSequenceLength: 8, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};
const example: BersaTrainingExample = {
  recordId: "doc-fr-001", language: "fr", dossierId: "science",
  inputTokenIds: [0, 1], targetTokenIds: [1, 2],
};

describe("BERSA durable Adafactor batches", () => {
  it("saves each batch and restores optimizer state for a safe resume", async () => {
    const store = new MemoryStore();
    const initialized = initializeBersaModelWeights(config, { seed: 17 });
    const options = { sessionId: "adafactor-fr-001", modelName: "BERSA-LM-test", batchSize: 1 };
    const result = await runBersaAdafactorTrainingBatches(
      store, [example], [example], config, initialized.weights, options,
    );
    expect(result.batchesCompleted).toBe(1);
    expect(result.optimizerState.step).toBe(1);
    expect(result.manifest.completedEpoch).toBe(1);
    expect(result.manifest.optimizerStep).toBe(1);

    const resumed = await resumeBersaAdafactorTrainingBatches(
      store, options.sessionId, [example], [example], config, { batchSize: 1 },
    );
    expect(resumed.batchesCompleted).toBe(0);
    expect(resumed.nextBatch).toBe(1);
    expect(resumed.optimizerState.step).toBe(1);
  });

  it("advances optimizer state once per example inside a multi-example batch", async () => {
    const store = new MemoryStore();
    const initialized = initializeBersaModelWeights(config, { seed: 19 });
    const secondExample: BersaTrainingExample = {
      ...example,
      recordId: "doc-fr-002",
      inputTokenIds: [2, 3],
      targetTokenIds: [3, 4],
    };
    const result = await runBersaAdafactorTrainingBatches(
      store, [example, secondExample], [example], config, initialized.weights,
      { sessionId: "adafactor-fr-003", modelName: "BERSA-LM-test", batchSize: 2 },
    );

    expect(result.batchesCompleted).toBe(1);
    expect(result.optimizerState.step).toBe(2);
    expect(result.manifest.optimizerStep).toBe(2);
    expect(result.manifest.latestMetrics?.examplesTrained).toBe(2);
    expect(result.manifest.latestMetrics?.optimizerStep).toBe(2);

    const resumed = await resumeBersaAdafactorTrainingBatches(
      store, "adafactor-fr-003", [example, secondExample], [example], config, { batchSize: 2 },
    );
    expect(resumed.nextBatch).toBe(1);
    expect(resumed.optimizerState.step).toBe(2);
  });

  it("refuses to resume if the corpus changes", async () => {
    const store = new MemoryStore();
    const initialized = initializeBersaModelWeights(config, { seed: 18 });
    await runBersaAdafactorTrainingBatches(
      store, [example], [example], config, initialized.weights,
      { sessionId: "adafactor-fr-002", modelName: "BERSA-LM-test", batchSize: 1 },
    );
    const changed = { ...example, targetTokenIds: [2, 3] };
    await expect(resumeBersaAdafactorTrainingBatches(
      store, "adafactor-fr-002", [changed], [example], config, { batchSize: 1 },
    )).rejects.toThrow("changed; resume was refused");
  });
});
