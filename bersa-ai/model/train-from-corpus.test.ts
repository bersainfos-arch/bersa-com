import { describe, expect, it } from "vitest";
import { corpusFingerprint, type CorpusInputRecord } from "../src/corpus-preparation";
import type { BersaModelConfig } from "./architecture";
import { trainBersaFromAuthorizedCorpus } from "./train-from-corpus";
import { prepareTrainingCorpus } from "../src/corpus-preparation";
import { buildBersaDataset } from "./dataset";
import { trainBersaModelWithDurableCheckpoints, resumeBersaModelTrainingFromLatestCheckpoint } from "./durable-training-runner";
import type { BersaArtifactStore } from "./artifact-store";
import { encodeDifferentiableBersaModelCheckpoint, decodeBersaModelCheckpoint } from "./model-checkpoint";
import { generateBersaTokens } from "./generation";

const config: BersaModelConfig = {
  name: "tiny-corpus-training", architecture: "decoder-only-transformer",
  vocabularySize: 128, hiddenSize: 4, layerCount: 1, attentionHeadCount: 2,
  feedForwardSize: 8, maximumSequenceLength: 8, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};

function inputRecord(id: string, text: string): CorpusInputRecord {
  return {
    id, title: id, text, language: "fr", authorization: "cc-by",
    attribution: "Synthetic test fixture only", includeInTraining: true,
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

function findTextForSplit(split: "train" | "validation" | "test"): string {
  for (let index = 0; index < 10_000; index += 1) {
    const text = `Corpus synthétique de test BERSA numéro ${index}, pour vérifier apprentissage linguistique et rédaction scientifique.`;
    const bucket = Number.parseInt(corpusFingerprint(text).slice(0, 2), 16) % 100;
    if ((split === "train" && bucket < 80)
      || (split === "validation" && bucket >= 80 && bucket < 90)
      || (split === "test" && bucket >= 90)) return text;
  }
  throw new Error("Unable to generate deterministic corpus fixture.");
}

class MemoryArtifactStore implements BersaArtifactStore {
  private readonly values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key) ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value); }
}

function prepareTinyRun() {
  return trainBersaFromAuthorizedCorpus([
    inputRecord("train", findTextForSplit("train")),
    inputRecord("validation", findTextForSplit("validation")),
    inputRecord("test", findTextForSplit("test")),
  ], config, {
    epochs: 1,
    initializationSeed: 11,
    maxEstimatedTrainingBytes: 10_000_000,
    optimizerConfig: {
      learningRate: 0.001, beta1: 0.9, beta2: 0.999, epsilon: 1e-8,
      weightDecay: 0, maxGradientNorm: 1,
    },
  });
}

describe("BERSA from-authorized-corpus pipeline", () => {
  it("prepares, tokenizes, initializes, trains and evaluates a tiny native model", () => {
    const result = prepareTinyRun();
    expect(result.corpus.records).toHaveLength(3);
    expect(result.dataset.splits.train.examples.length).toBeGreaterThan(0);
    expect(result.initialization.parameterCount).toBeGreaterThan(0);
    expect(result.training.history).toHaveLength(1);
    expect(result.testEvaluation.examplesEvaluated).toBeGreaterThan(0);
  });

  it("blocks strict corpus training when generated next-token examples are below target", () => {
    expect(() => trainBersaFromAuthorizedCorpus([
      inputRecord("train", findTextForSplit("train")),
      inputRecord("validation", findTextForSplit("validation")),
      inputRecord("test", findTextForSplit("test")),
    ], config, { epochs: 1, minimumGeneratedExamplesPerDossier: 1_000, requiredDossierIds: ["general"] }))
      .toThrow("generated next-token examples");
  });

  it("does not let validation and test examples satisfy the training-example quota", () => {
    const records = [
      inputRecord("train", findTextForSplit("train")),
      inputRecord("validation", findTextForSplit("validation")),
      inputRecord("test", findTextForSplit("test")),
    ];
    const prepared = prepareTrainingCorpus(records);
    const dataset = buildBersaDataset(
      prepared.records,
      config.vocabularySize,
      config.maximumSequenceLength,
      config.maximumSequenceLength,
    );
    const trainCount = dataset.splits.train.examples.length;
    const allSplitCount = trainCount
      + dataset.splits.validation.examples.length
      + dataset.splits.test.examples.length;
    expect(allSplitCount).toBeGreaterThan(trainCount);

    expect(() => trainBersaFromAuthorizedCorpus(records, config, {
      epochs: 1,
      minimumGeneratedExamplesPerDossier: trainCount + 1,
      requiredDossierIds: ["general"],
    })).toThrow("generated next-token examples");
  });

  it("trains from imported records without a separate licence classification", () => {
    const rejected = inputRecord("private", "Texte privé interdit sans consentement explicite.");
    rejected.authorization = "unknown";
    const result = trainBersaFromAuthorizedCorpus([rejected], config, { epochs: 1 });
    expect(result.corpus.records).toHaveLength(1);
    expect(result.training.history).toHaveLength(1);
  });

  it("saves, restores, resumes training state and generates tokens using only BERSA weights", async () => {
    const prepared = prepareTinyRun();
    const store: BersaArtifactStore = new MemoryArtifactStore();
    const training = prepared.dataset.splits.train.examples;
    const validation = prepared.dataset.splits.validation.examples;
    const first = await trainBersaModelWithDurableCheckpoints(
      training, validation, config, prepared.weights,
      {
        store, checkpointPrefix: "tests/tiny-bersa-lm", epochs: 1,
        shuffleSeed: 23,
        optimizerConfig: {
          learningRate: 0.001, beta1: 0.9, beta2: 0.999, epsilon: 1e-8,
          weightDecay: 0, maxGradientNorm: 1,
        },
      },
    );
    expect(first.history).toHaveLength(1);
    expect(first.latestCheckpointKey).toContain("epoch-00000001");

    const resumed = await resumeBersaModelTrainingFromLatestCheckpoint(
      training, validation,
      { store, checkpointPrefix: "tests/tiny-bersa-lm", epochs: 1, shuffleSeed: 23, config },
    );
    expect(resumed.resumedFromEpoch).toBe(1);
    expect(resumed.history[0]?.epoch).toBe(2);
    expect(resumed.optimizerState.step).toBeGreaterThan(first.optimizerState.step);

    const modelCheckpoint = encodeDifferentiableBersaModelCheckpoint(config, resumed.weights);
    const rawWeights = decodeBersaModelCheckpoint(modelCheckpoint, config);
    const generated = generateBersaTokens([1, 2], config, rawWeights, {
      maxNewTokens: 2, temperature: 0, eosTokenId: 3, bannedTokenIds: [0, 1, 2],
    });
    expect(generated.generatedTokenIds.length).toBeGreaterThan(0);
    expect(generated.generatedTokenIds.length).toBeLessThanOrEqual(2);
    expect(generated.allTokenIds.slice(0, 2)).toEqual([1, 2]);
    expect(generated.generatedTokenIds.every((token) => token >= 0 && token < config.vocabularySize)).toBe(true);
  });
});
