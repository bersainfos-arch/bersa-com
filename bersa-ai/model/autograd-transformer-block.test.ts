import { describe, expect, it } from "vitest";
import { GradientTape } from "./autograd";
import { differentiableTransformerBlockForward, type DifferentiableTransformerBlockWeights } from "./autograd-transformer-block";
import { matrix } from "./tensor";

function tensor(rows: number, columns: number, fill = 0) {
  const data = new Float32Array(rows * columns);
  data.fill(fill);
  return matrix(rows, columns, data);
}

function weights(): DifferentiableTransformerBlockWeights {
  const tape = new GradientTape();
  const variable = (rows: number, columns: number, fill = 0) => tape.variable(tensor(rows, columns, fill));
  return {
    attentionNormScale: variable(1, 2, 1),
    attentionNormBias: variable(1, 2),
    queryWeights: variable(2, 2), queryBias: variable(1, 2),
    keyWeights: variable(2, 2), keyBias: variable(1, 2),
    valueWeights: variable(2, 2), valueBias: variable(1, 2),
    attentionOutputWeights: variable(2, 2), attentionOutputBias: variable(1, 2),
    feedForwardNormScale: variable(1, 2, 1),
    feedForwardNormBias: variable(1, 2),
    feedForwardUpWeights: variable(2, 3), feedForwardUpBias: variable(1, 3),
    feedForwardDownWeights: variable(3, 2), feedForwardDownBias: variable(1, 2),
  };
}

describe("Differentiable BERSA Transformer block", () => {
  it("builds a complete reverse-mode graph and propagates finite gradients", () => {
    const tape = new GradientTape();
    const input = tape.variable(tensor(2, 2, 0.5));
    const blockWeights = weights();
    const output = differentiableTransformerBlockForward(tape, input, blockWeights, 1);
    tape.backward(output, new Float32Array([1, 1, 1, 1]));
    expect(output.value.rows).toBe(2);
    expect(input.grad?.every(Number.isFinite)).toBe(true);
    expect(blockWeights.attentionNormScale.grad?.every(Number.isFinite)).toBe(true);
    expect(blockWeights.queryWeights.grad?.every(Number.isFinite)).toBe(true);
    expect(blockWeights.feedForwardUpWeights.grad?.every(Number.isFinite)).toBe(true);
    expect(tape.nodeCount).toBeGreaterThan(20);
  });
});
