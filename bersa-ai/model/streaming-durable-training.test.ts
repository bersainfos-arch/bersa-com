import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaModelConfig } from "./architecture";
import type { BersaTrainingExample } from "./dataset";
import { initializeBersaModelWeights } from "./initialize";
import { BERSA_CAPACITY_CANDIDATES } from "./capacity-planner";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import {
  evaluateBersaAsyncExamplesByGroup,
  evaluateBersaAsyncExamplesWithGroups,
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
  it("evaluates held-out validation independently by language and dossier", async () => {
    const config: BersaModelConfig = {
      name: "grouped-validation-test", architecture: "decoder-only-transformer",
      vocabularySize: 8, hiddenSize: 4, layerCount: 1, attentionHeadCount: 2,
      feedForwardSize: 8, maximumSequenceLength: 4, tiedTokenEmbeddings: true,
      normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
    };
    const initialized = initializeBersaModelWeights(config, { seed: 12, maxEstimatedTrainingBytes: 1_000_000 });
    const examples: BersaTrainingExample[] = [
      { recordId: "a", language: "fr", dossierId: "general", inputTokenIds: [1, 2], targetTokenIds: [2, 3] },
      { recordId: "b", language: "ln", dossierId: "education", inputTokenIds: [1, 3], targetTokenIds: [3, 2] },
    ];
    const source = async function* () { for (const item of examples) yield item; };
    const grouped = await evaluateBersaAsyncExamplesWithGroups(source(), config, initialized.weights);
    const languages = await evaluateBersaAsyncExamplesByGroup(source, "language", config, initialized.weights);
    const dossiers = await evaluateBersaAsyncExamplesByGroup(source, "dossier", config, initialized.weights);
    expect(languages.map((item) => item.groupId)).toEqual(["fr", "ln"]);
    expect(dossiers.map((item) => item.groupId)).toEqual(["education", "general"]);
    expect(grouped.byLanguage).toEqual(languages);
    expect(grouped.byDossier).toEqual(dossiers);
    expect(grouped.overall.examples).toBe(2);
    expect(languages.reduce((sum, item) => sum + item.examplesEvaluated, 0)).toBe(2);
    expect(dossiers.reduce((sum, item) => sum + item.tokenCount, 0)).toBe(4);
  });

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
      },
    )).rejects.toThrow("Streaming BERSA training source yielded no examples");
  });

  it("stores grouped held-out validation metrics in the durable epoch journal", async () => {
    const config: BersaModelConfig = {
      name: "grouped-journal-test", architecture: "decoder-only-transformer",
      vocabularySize: 8, hiddenSize: 4, layerCount: 1, attentionHeadCount: 2,
      feedForwardSize: 8, maximumSequenceLength: 4, tiedTokenEmbeddings: true,
      normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
    };
    const initialized = initializeBersaModelWeights(config, { seed: 21, maxEstimatedTrainingBytes: 1_000_000 });
    const initialEmbeddingValues = initialized.weights.tokenEmbeddings.value.data.slice();
    const trainExamples: BersaTrainingExample[] = [
      { recordId: "train-fr-1", language: "fr", dossierId: "general", inputTokenIds: [1, 2], targetTokenIds: [2, 3] },
      { recordId: "train-ln-1", language: "ln", dossierId: "education", inputTokenIds: [1, 3], targetTokenIds: [3, 2] },
      { recordId: "train-fr-2", language: "fr", dossierId: "general", inputTokenIds: [1, 2], targetTokenIds: [2, 3] },
      { recordId: "train-ln-2", language: "ln", dossierId: "education", inputTokenIds: [1, 3], targetTokenIds: [3, 2] },
      { recordId: "train-fr-3", language: "fr", dossierId: "general", inputTokenIds: [1, 2], targetTokenIds: [2, 3] },
    ];
    const validationExamples: BersaTrainingExample[] = [
      { recordId: "valid-fr", language: "fr", dossierId: "general", inputTokenIds: [1, 2], targetTokenIds: [2, 3] },
      { recordId: "valid-ln", language: "ln", dossierId: "education", inputTokenIds: [1, 3], targetTokenIds: [3, 2] },
    ];
    const trainingSource = async function* () { for (const item of trainExamples) yield item; };
    const validationSource = async function* () { for (const item of validationExamples) yield item; };
    const store = new MemoryStore();
    const result = await trainBersaModelFromAsyncStreams(
      trainingSource, validationSource, config, initialized.weights, {
        store, checkpointPrefix: "training/grouped-journal",
        epochs: 1, shuffleSeed: 4,
      },
    );
    expect(result.weights).toBe(initialized.weights);
    expect(result.history[0]?.examplesTrained).toBe(5);
    expect(result.optimizerState.step).toBe(5);
    expect(Array.from(result.weights.tokenEmbeddings.value.data)).not.toEqual(Array.from(initialEmbeddingValues));
    expect(result.history[0]?.validationByLanguage?.map((item) => item.groupId)).toEqual(["fr", "ln"]);
    expect(result.history[0]?.validationByDossier?.map((item) => item.groupId)).toEqual(["education", "general"]);
    const journalBytes = await store.get("training/grouped-journal/latest.json");
    const journal = JSON.parse(new TextDecoder().decode(journalBytes!));
    expect(journal.metrics.validationByLanguage).toHaveLength(2);
    expect(journal.metrics.validationByDossier).toHaveLength(2);
  });

  it("runs the authorization recheck before opening each training epoch", async () => {
    const config: BersaModelConfig = {
      name: "before-epoch-test", architecture: "decoder-only-transformer",
      vocabularySize: 8, hiddenSize: 4, layerCount: 1, attentionHeadCount: 2,
      feedForwardSize: 8, maximumSequenceLength: 4, tiedTokenEmbeddings: true,
      normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
    };
    const initialized = initializeBersaModelWeights(config, { seed: 7, maxEstimatedTrainingBytes: 1_000_000 });
    const example: BersaTrainingExample = {
      recordId: "approved-doc", language: "fr", dossierId: "general",
      inputTokenIds: [1, 2], targetTokenIds: [2, 3],
    };
    let opened = 0;
    const source = async function* () {
      opened += 1;
      yield example;
    };
    let checkedEpoch = 0;
    await expect(trainBersaModelFromAsyncStreams(
      source, source, config, initialized.weights, {
        store: new MemoryStore(), checkpointPrefix: "training/rights-recheck",
        epochs: 1,
        beforeEpoch: async (epoch) => {
          checkedEpoch = epoch;
          throw new Error("approval revoked");
        },
      },
    )).rejects.toThrow("approval revoked");
    expect(checkedEpoch).toBe(1);
    expect(opened).toBe(0);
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

  it("performs a complete one-epoch BERSA-MICRO training smoke run on synthetic fixtures", async () => {
    const config = BERSA_CAPACITY_CANDIDATES[0]!.config;
    const initialized = initializeBersaModelWeights(config, {
      seed: 2026,
      maxEstimatedTrainingBytes: 64 * 1024 * 1024,
    });
    const examples: BersaTrainingExample[] = [
      {
        recordId: "synthetic-fr-1", language: "fr", dossierId: "general",
        inputTokenIds: [1, 2, 3], targetTokenIds: [2, 3, 4],
      },
      {
        recordId: "synthetic-ln-1", language: "ln", dossierId: "education",
        inputTokenIds: [1, 3, 2], targetTokenIds: [3, 2, 5],
      },
    ];
    const source = async function* () {
      for (const example of examples) yield example;
    };
    const initialEmbedding = initialized.weights.tokenEmbeddings.value.data.slice();
    const store = new MemoryStore();

    const result = await trainBersaModelFromAsyncStreams(
      source, source, config, initialized.weights, {
        store,
        checkpointPrefix: "training/bersa-micro-smoke",
        epochs: 1,
        shuffleSeed: 2026,
      },
    );

    expect(result.history).toHaveLength(1);
    expect(result.history[0]?.examplesTrained).toBe(2);
    expect(result.history[0]?.validationByLanguage?.map((item) => item.groupId)).toEqual(["fr", "ln"]);
    expect(result.history[0]?.validationByDossier?.map((item) => item.groupId)).toEqual(["education", "general"]);
    expect(result.optimizerState.step).toBe(2);
    expect(Array.from(result.weights.tokenEmbeddings.value.data)).not.toEqual(Array.from(initialEmbedding));
    expect(result.latestCheckpointKey).toBe("training/bersa-micro-smoke/epoch-00000001.bersackp");
    expect(await store.get("training/bersa-micro-smoke/latest.json")).not.toBeNull();
  });

});
