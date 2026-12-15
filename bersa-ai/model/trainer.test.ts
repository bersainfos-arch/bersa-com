import { describe, expect, it } from "vitest";
import { GradientTape } from "./autograd";
import type { BersaModelConfig } from "./architecture";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { DifferentiableTransformerBlockWeights } from "./autograd-transformer-block";
import type { BersaTrainingExample } from "./dataset";
import { matrix } from "./tensor";
import { evaluateBersaExamples, trainBersaModel } from "./trainer";

const config: BersaModelConfig = {
  name: "tiny-trainer-test", architecture: "decoder-only-transformer",
  vocabularySize: 4, hiddenSize: 2, layerCount: 1, attentionHeadCount: 1,
  feedForwardSize: 3, maximumSequenceLength: 4, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};

function makeWeights(tape: GradientTape): DifferentiableBersaModelWeights {
  const variable = (rows: number, columns: number, values?: number[]) =>
    tape.variable(matrix(rows, columns, values ? new Float32Array(values) : new Float32Array(rows * columns)));
  const zero = (rows: number, columns: number) => variable(rows, columns);
  const one = (rows: number, columns: number) => variable(rows, columns, new Array(rows * columns).fill(1));
  const block: DifferentiableTransformerBlockWeights = {
    attentionNormScale: one(1, 2), attentionNormBias: zero(1, 2),
    queryWeights: zero(2, 2), queryBias: zero(1, 2),
    keyWeights: zero(2, 2), keyBias: zero(1, 2),
    valueWeights: zero(2, 2), valueBias: zero(1, 2),
    attentionOutputWeights: zero(2, 2), attentionOutputBias: zero(1, 2),
    feedForwardNormScale: one(1, 2), feedForwardNormBias: zero(1, 2),
    feedForwardUpWeights: zero(2, 3), feedForwardUpBias: zero(1, 3),
    feedForwardDownWeights: zero(3, 2), feedForwardDownBias: zero(1, 2),
  };
  return {
    tokenEmbeddings: variable(4, 2, [1, 0, 0, 1, 1, 1, -1, 0]),
    positionEmbeddings: zero(4, 2), blocks: [block],
    finalNormScale: one(1, 2), finalNormBias: zero(1, 2),
  };
}

const examples: BersaTrainingExample[] = [
  { recordId: "a", language: "fr", inputTokenIds: [0, 1], targetTokenIds: [1, 2] },
  { recordId: "b", language: "fr", inputTokenIds: [1, 2], targetTokenIds: [2, 3] },
];

describe("BERSA epoch trainer", () => {
  it("trains epochs and reports held-out validation loss and perplexity", () => {
    const weights = makeWeights(new GradientTape());
    const result = trainBersaModel(
      examples, [examples[1]!], config, weights,
      { epochs: 2, shuffleSeed: 42, optimizerConfig: {
        learningRate: 0.001, beta1: 0.9, beta2: 0.999, epsilon: 1e-8,
        weightDecay: 0, maxGradientNorm: 1,
      } },
    );
    expect(result.history).toHaveLength(2);
    expect(result.history[1]!.optimizerStep).toBe(4);
    expect(result.history[0]!.validationLoss).not.toBeNull();
    expect(result.history[0]!.validationPerplexity).toBeGreaterThan(0);
  });

  it("emits durable per-epoch snapshots with dossier and language metrics", () => {
    const weights = makeWeights(new GradientTape());
    const snapshots: Array<{ epoch: number; bytes: number; languages: number; dossiers: number }> = [];
    const result = trainBersaModel(
      [{ ...examples[0]!, dossierId: "education" }, { ...examples[1]!, dossierId: "science" }],
      [{ ...examples[1]!, dossierId: "science" }],
      config, weights,
      {
        epochs: 1, startingEpoch: 2, shuffleSeed: 9,
        optimizerConfig: {
          learningRate: 0.001, beta1: 0.9, beta2: 0.999, epsilon: 1e-8,
          weightDecay: 0, maxGradientNorm: 1,
        },
        onEpochEnd: (snapshot) => snapshots.push({
          epoch: snapshot.metrics.epoch,
          bytes: snapshot.checkpointBytes.length,
          languages: snapshot.languageMetrics.length,
          dossiers: snapshot.dossierMetrics.length,
        }),
      },
    );
    expect(result.history[0]!.epoch).toBe(3);
    expect(snapshots).toEqual([{ epoch: 3, bytes: expect.any(Number), languages: 1, dossiers: 1 }]);
    expect(snapshots[0]!.bytes).toBeGreaterThan(0);
  });

  it("evaluates without training examples", () => {
    const weights = makeWeights(new GradientTape());
    const result = evaluateBersaExamples([], config, weights);
    expect(result.examplesEvaluated).toBe(0);
    expect(result.perplexity).toBe(1);
  });

  it("rejects an empty training split", () => {
    const weights = makeWeights(new GradientTape());
    expect(() => trainBersaModel([], [], config, weights, { epochs: 1 }))
      .toThrow("At least one training example");
  });
});
