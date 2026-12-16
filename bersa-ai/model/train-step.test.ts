import { describe, expect, it } from "vitest";
import { GradientTape } from "./autograd";
import type { BersaModelConfig } from "./architecture";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { DifferentiableTransformerBlockWeights } from "./autograd-transformer-block";
import { matrix } from "./tensor";
import { createAdamWState } from "./training";
import { getBersaTrainableParameters, trainBersaSequenceStep } from "./train-step";

const config: BersaModelConfig = {
  name: "tiny-train-test", architecture: "decoder-only-transformer",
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
    positionEmbeddings: zero(4, 2),
    blocks: [block],
    finalNormScale: one(1, 2),
    finalNormBias: zero(1, 2),
  };
}

describe("BERSA sequence training step", () => {
  it("computes loss, backpropagates and updates model parameters", () => {
    const tape = new GradientTape();
    const weights = makeWeights(tape);
    const before = Array.from(weights.tokenEmbeddings.value.data);
    const state = createAdamWState();
    const result = trainBersaSequenceStep(
      [0, 1], [1, 2], config, weights, state,
      { learningRate: 0.001, beta1: 0.9, beta2: 0.999, epsilon: 1e-8, weightDecay: 0, maxGradientNorm: 1 },
    );
    expect(result.loss).toBeGreaterThan(0);
    expect(result.gradientNorm).toBeGreaterThan(0);
    expect(result.optimizerStep).toBe(1);
    expect(Array.from(weights.tokenEmbeddings.value.data)).not.toEqual(before);
    expect(state.step).toBe(1);
    // Training gradients are consumed by the optimizer and cleared with the graph.
    expect(weights.tokenEmbeddings.grad).toBeNull();
    expect(weights.blocks[0]!.queryWeights.grad).toBeNull();
  });

  it("registers every trainable tensor exactly once for optimizer updates", () => {
    const tape = new GradientTape();
    const weights = makeWeights(tape);
    const parameters = getBersaTrainableParameters(weights);
    const names = parameters.map((parameter) => parameter.name);
    expect(names).toHaveLength(20);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(expect.arrayContaining([
      "token_embeddings", "position_embeddings", "final_norm_scale", "final_norm_bias",
      "blocks.0.attention_norm_scale", "blocks.0.attention_norm_bias",
      "blocks.0.query_weights", "blocks.0.query_bias",
      "blocks.0.key_weights", "blocks.0.key_bias",
      "blocks.0.value_weights", "blocks.0.value_bias",
      "blocks.0.attention_output_weights", "blocks.0.attention_output_bias",
      "blocks.0.feed_forward_norm_scale", "blocks.0.feed_forward_norm_bias",
      "blocks.0.feed_forward_up_weights", "blocks.0.feed_forward_up_bias",
      "blocks.0.feed_forward_down_weights", "blocks.0.feed_forward_down_bias",
    ]));
  });

  it("rejects misaligned input and target sequences", () => {
    const tape = new GradientTape();
    const weights = makeWeights(tape);
    expect(() => trainBersaSequenceStep([0, 1], [1], config, weights))
      .toThrow("same non-zero length");
  });
});
