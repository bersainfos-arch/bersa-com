import { describe, expect, it } from "vitest";
import { corpusFingerprint, type CorpusInputRecord } from "../src/corpus-preparation";
import type { BersaModelConfig } from "./architecture";
import { trainBersaFromAuthorizedCorpus } from "./train-from-corpus";

const config: BersaModelConfig = {
  name: "tiny-corpus-training", architecture: "decoder-only-transformer",
  vocabularySize: 128, hiddenSize: 4, layerCount: 1, attentionHeadCount: 2,
  feedForwardSize: 8, maximumSequenceLength: 8, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};

function inputRecord(id: string, text: string): CorpusInputRecord {
  return {
    id, title: id, text, language: "fr", authorization: "cc-by",
    attribution: "Test corpus", includeInTraining: true,
  };
}

function findTextForSplit(split: "train" | "validation" | "test"): string {
  for (let index = 0; index < 10_000; index += 1) {
    const text = `Corpus autorisé BERSA pour apprentissage linguistique numéro ${index}, avec des connaissances scientifiques et une rédaction cohérente.`;
    const bucket = Number.parseInt(corpusFingerprint(text).slice(0, 2), 16) % 100;
    if ((split === "train" && bucket < 80)
      || (split === "validation" && bucket >= 80 && bucket < 90)
      || (split === "test" && bucket >= 90)) return text;
  }
  throw new Error("Unable to generate deterministic corpus fixture.");
}

describe("BERSA from-authorized-corpus pipeline", () => {
  it("prepares, tokenizes, initializes, trains and evaluates a tiny native model", () => {
    const inputs = [
      inputRecord("train", findTextForSplit("train")),
      inputRecord("validation", findTextForSplit("validation")),
      inputRecord("test", findTextForSplit("test")),
    ];
    const result = trainBersaFromAuthorizedCorpus(inputs, config, {
      epochs: 1,
      initializationSeed: 11,
      maxEstimatedTrainingBytes: 10_000_000,
      optimizerConfig: {
        learningRate: 0.001, beta1: 0.9, beta2: 0.999, epsilon: 1e-8,
        weightDecay: 0, maxGradientNorm: 1,
      },
    });
    expect(result.corpus.records).toHaveLength(3);
    expect(result.dataset.splits.train.examples.length).toBeGreaterThan(0);
    expect(result.initialization.parameterCount).toBeGreaterThan(0);
    expect(result.training.history).toHaveLength(1);
    expect(result.testEvaluation.examplesEvaluated).toBeGreaterThan(0);
  });

  it("rejects records without explicit training authorization", () => {
    const rejected = inputRecord("private", "Ce texte privé ne doit jamais être utilisé sans consentement explicite.");
    rejected.authorization = "unknown";
    expect(() => trainBersaFromAuthorizedCorpus([rejected], config, { epochs: 1 }))
      .toThrow("No authorized corpus records");
  });
});
