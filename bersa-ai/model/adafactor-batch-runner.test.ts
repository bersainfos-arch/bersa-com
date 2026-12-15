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

  it("keeps epoch completion separate from the saved batch cursor on interruption", async () => {
    const store = new MemoryStore();
    const initialized = initializeBersaModelWeights(config, { seed: 23 });
    const secondExample: BersaTrainingExample = {
      ...example,
      recordId: "doc-fr-004",
      inputTokenIds: [2, 3],
      targetTokenIds: [3, 4],
    };
    const examples = [example, secondExample];

    await expect(runBersaAdafactorTrainingBatches(
      store, examples, [example], config, initialized.weights,
      {
        sessionId: "adafactor-fr-004", modelName: "BERSA-LM-test", batchSize: 1,
        onBatchSaved: ({ batch }) => {
          if (batch === 1) throw new Error("simulated interruption after durable save");
        },
      },
    )).rejects.toThrow("simulated interruption");

    const interrupted = JSON.parse(
      new TextDecoder().decode(store.values.get("training-sessions/adafactor-fr-004/session.json")),
    );
    expect(interrupted.completedEpoch).toBe(0);
    expect(interrupted.completedBatch).toBe(1);
    expect(interrupted.optimizerStep).toBe(1);

    const resumed = await resumeBersaAdafactorTrainingBatches(
      store, "adafactor-fr-004", examples, [example], config, { batchSize: 1 },
    );
    expect(resumed.batchesCompleted).toBe(1);
    expect(resumed.nextBatch).toBe(2);
    expect(resumed.manifest.completedEpoch).toBe(1);
    expect(resumed.manifest.completedBatch).toBe(2);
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
  it("produces the same final weights with uninterrupted and interrupted-resumed training", async () => {
    const secondExample: BersaTrainingExample = {
      ...example, recordId: "doc-fr-equivalence",
      inputTokenIds: [2, 3], targetTokenIds: [3, 4],
    };
    const examples = [example, secondExample];
    const baselineStore = new MemoryStore();
    const baselineWeights = initializeBersaModelWeights(config, { seed: 29 }).weights;
    const baseline = await runBersaAdafactorTrainingBatches(
      baselineStore, examples, [example], config, baselineWeights,
      { sessionId: "adafactor-equivalence-base", modelName: "BERSA-LM-test", batchSize: 1 },
    );

    const interruptedStore = new MemoryStore();
    const interruptedWeights = initializeBersaModelWeights(config, { seed: 29 }).weights;
    await expect(runBersaAdafactorTrainingBatches(
      interruptedStore, examples, [example], config, interruptedWeights,
      {
        sessionId: "adafactor-equivalence-resume", modelName: "BERSA-LM-test", batchSize: 1,
        onBatchSaved: ({ batch }) => {
          if (batch === 1) throw new Error("stop after first committed batch");
        },
      },
    )).rejects.toThrow("stop after first committed batch");

    const resumed = await resumeBersaAdafactorTrainingBatches(
      interruptedStore, "adafactor-equivalence-resume", examples, [example], config,
      { batchSize: 1 },
    );
    const collectParameters = (model: typeof baseline.weights) => [
      model.tokenEmbeddings, model.positionEmbeddings,
      ...model.blocks.flatMap((block) => Object.values(block)),
      model.finalNormScale, model.finalNormBias,
    ];
    const baselineParameters = collectParameters(baseline.weights);
    const resumedParameters = collectParameters(resumed.weights);
    expect(resumedParameters).toHaveLength(baselineParameters.length);
    for (let parameterIndex = 0; parameterIndex < baselineParameters.length; parameterIndex += 1) {
      const baselineValue = baselineParameters[parameterIndex]!.value.data;
      const resumedValue = resumedParameters[parameterIndex]!.value.data;
      expect(Array.from(resumedValue)).toEqual(Array.from(baselineValue));
    }
    expect(resumed.optimizerState.step).toBe(baseline.optimizerState.step);
    const compareMomentMaps = (actual: Map<string, Float32Array>, expected: Map<string, Float32Array>) => {
      expect([...actual.keys()].sort()).toEqual([...expected.keys()].sort());
      for (const key of expected.keys()) {
        expect(Array.from(actual.get(key)!)).toEqual(Array.from(expected.get(key)!));
      }
    };
    compareMomentMaps(resumed.optimizerState.rowMoments, baseline.optimizerState.rowMoments);
    compareMomentMaps(resumed.optimizerState.columnMoments, baseline.optimizerState.columnMoments);
    compareMomentMaps(resumed.optimizerState.vectorMoments, baseline.optimizerState.vectorMoments);
    expect(resumed.nextBatch).toBe(2);
  });

});
