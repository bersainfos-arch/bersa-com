import { describe, expect, it } from "vitest";
import { corpusFingerprint, type CorpusInputRecord } from "../src/corpus-preparation";
import type { BersaModelConfig } from "./architecture";
import type { BersaArtifactStore } from "./artifact-store";
import { encodeDifferentiableBersaModelCheckpoint } from "./model-checkpoint";
import { encodeBersaTokenizer } from "./tokenizer-checkpoint";
import { trainBersaFromAuthorizedCorpus } from "./train-from-corpus";
import { exportBersaCandidateArtifacts } from "./candidate-export";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string): Promise<Uint8Array | null> {
    return this.values.get(key)?.slice() ?? null;
  }
  async put(key: string, value: Uint8Array): Promise<void> {
    if (this.values.has(key)) throw new Error("Immutable artifact key already exists.");
    this.values.set(key, value.slice());
  }
}

const config: BersaModelConfig = {
  name: "BERSA-LM-PILOT-TINY",
  architecture: "decoder-only-transformer",
  vocabularySize: 128,
  hiddenSize: 4,
  layerCount: 1,
  attentionHeadCount: 2,
  feedForwardSize: 8,
  maximumSequenceLength: 8,
  tiedTokenEmbeddings: true,
  normalization: "layernorm",
  positionEncoding: "learned",
  parameterDtype: "float32",
};

function textForSplit(split: "train" | "validation" | "test"): string {
  for (let index = 0; index < 10_000; index += 1) {
    const text = `Données autorisées BERSA pour essai expérimental de génération scientifique numéro ${index}, avec un contenu assez long pour former des séquences.`;
    const bucket = Number.parseInt(corpusFingerprint(text).slice(0, 2), 16) % 100;
    if ((split === "train" && bucket < 80)
      || (split === "validation" && bucket >= 80 && bucket < 90)
      || (split === "test" && bucket >= 90)) return text;
  }
  throw new Error("Unable to create deterministic pilot corpus fixture.");
}

function record(id: string, split: "train" | "validation" | "test"): CorpusInputRecord {
  return {
    id,
    title: `Fixture ${id}`,
    text: textForSplit(split),
    language: "fr",
    authorization: "cc-by",
    attribution: "Synthetic test fixture authored for BERSA automated tests.",
    includeInTraining: true,
    sourceUrl: "https://example.org/" + id,
    rightsReview: {
      reviewId: "review-" + id, reviewerId: "test-reviewer",
      reviewedAt: "2026-12-15T12:00:00.000Z", authorization: "cc-by",
      evidenceUrl: "https://creativecommons.org/licenses/by/4.0/",
      evidenceDescription: "Synthetic test fixture; license evidence is mocked.",
      commercialUseConfirmed: true, derivativeUseConfirmed: true,
    },
  };
}

describe("BERSA tiny pilot to immutable candidate artifacts", () => {
  it("trains a tiny model, serializes the matching tokenizer and verifies every published shard", async () => {
    const trained = trainBersaFromAuthorizedCorpus([
      record("train", "train"),
      record("validation", "validation"),
      record("test", "test"),
    ], config, {
      epochs: 1,
      initializationSeed: 2026,
      maxEstimatedTrainingBytes: 10_000_000,
      optimizerConfig: {
        learningRate: 0.001,
        beta1: 0.9,
        beta2: 0.999,
        epsilon: 1e-8,
        weightDecay: 0,
        maxGradientNorm: 1,
      },
    });

    expect(trained.training.history).toHaveLength(1);
    expect(trained.testEvaluation.examplesEvaluated).toBeGreaterThan(0);

    const store = new MemoryStore();
    const exported = await exportBersaCandidateArtifacts({
      store,
      config,
      checkpointBytes: encodeDifferentiableBersaModelCheckpoint(config, trained.weights),
      tokenizerBytes: encodeBersaTokenizer(trained.dataset.tokenizer),
      prefix: "models/bersa/pilot-tiny/v1",
      shardBytes: 1024,
    });

    expect(exported.verified).toBe(true);
    expect(store.values.has(exported.manifestKey)).toBe(true);
    expect(store.values.has(exported.tokenizerKey)).toBe(true);
    expect(exported.manifest.modelName).toBe(config.name);
    expect(exported.manifest.totalParameterCount).toBe(trained.initialization.parameterCount);
  });
});
