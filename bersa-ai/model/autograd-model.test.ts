import { describe, expect, it } from "vitest";
import { GradientTape } from "./autograd";
import { tokenCrossEntropy } from "./training";
import { differentiableBersaForward, type DifferentiableBersaModelWeights } from "./autograd-model";
import type { BersaModelConfig } from "./architecture";
import type { DifferentiableTransformerBlockWeights } from "./autograd-transformer-block";
import { matrix } from "./tensor";

const config: BersaModelConfig = {
  name: "tiny-test", architecture: "decoder-only-transformer",
  vocabularySize: 4, hiddenSize: 2, layerCount: 1, attentionHeadCount: 1,
  feedForwardSize: 3, maximumSequenceLength: 4, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};

function createWeights(tape: GradientTape): DifferentiableBersaModelWeights {
  const variable = (rows: number, columns: number, values?: number[]) =>
    tape.variable(matrix(rows, columns, values ? new Float32Array(values) : new Float32Array(rows * columns)));
  const zeros = (rows: number, columns: number) => variable(rows, columns);
  const ones = (rows: number, columns: number) => variable(rows, columns, new Array(rows * columns).fill(1));
  const block: DifferentiableTransformerBlockWeights = {
    attentionNormScale: ones(1, 2), attentionNormBias: zeros(1, 2),
    queryWeights: zeros(2, 2), queryBias: zeros(1, 2),
    keyWeights: zeros(2, 2), keyBias: zeros(1, 2),
    valueWeights: zeros(2, 2), valueBias: zeros(1, 2),
    attentionOutputWeights: zeros(2, 2), attentionOutputBias: zeros(1, 2),
    feedForwardNormScale: ones(1, 2), feedForwardNormBias: zeros(1, 2),
    feedForwardUpWeights: zeros(2, 3), feedForwardUpBias: zeros(1, 3),
    feedForwardDownWeights: zeros(3, 2), feedForwardDownBias: zeros(1, 2),
  };
  return {
    tokenEmbeddings: variable(4, 2, [1, 0, 0, 1, 1, 1, -1, 0]),
    positionEmbeddings: zeros(4, 2),
    blocks: [block],
    finalNormScale: ones(1, 2),
    finalNormBias: zeros(1, 2),
  };
}

describe("Differentiable BERSA language model", () => {
  it("propagates next-token loss through the complete model to trainable embeddings", () => {
    const tape = new GradientTape();
    const weights = createWeights(tape);
    const logits = differentiableBersaForward(tape, [0, 1], config, weights);
    expect(logits.value.rows).toBe(2);
    expect(logits.value.columns).toBe(4);

    const loss = tokenCrossEntropy(logits.value.data, 2, 4, [1, 2]);
    tape.backward(logits, loss.gradient);

    expect(weights.tokenEmbeddings.grad?.some((value) => value !== 0)).toBe(true);
    expect(weights.positionEmbeddings.grad?.some((value) => value !== 0)).toBe(true);
    expect(weights.finalNormScale.grad?.every(Number.isFinite)).toBe(true);
    expect(weights.blocks[0]!.queryWeights.grad?.every(Number.isFinite)).toBe(true);
    expect(weights.blocks[0]!.feedForwardUpWeights.grad?.every(Number.isFinite)).toBe(true);
  });

  it("rejects invalid input tokens", () => {
    const tape = new GradientTape();
    const weights = createWeights(tape);
    expect(() => differentiableBersaForward(tape, [4], config, weights))
      .toThrow("outside the vocabulary");
  });
});
