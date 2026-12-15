import { describe, expect, it } from "vitest";
import { matrix } from "./tensor";
import { transformerBlockForward, type BersaTransformerBlockWeights } from "./transformer-block";

function identity(size: number) {
  const data = new Float32Array(size * size);
  for (let i = 0; i < size; i += 1) data[i * size + i] = 1;
  return matrix(size, size, data);
}

function zero(rows: number, columns: number) {
  return matrix(rows, columns);
}

function zeros(size: number) {
  return new Float32Array(size);
}

function ones(size: number) {
  const data = new Float32Array(size);
  data.fill(1);
  return data;
}

function smallWeights(): BersaTransformerBlockWeights {
  return {
    attentionNormScale: ones(2),
    attentionNormBias: zeros(2),
    queryWeights: identity(2),
    queryBias: zeros(2),
    keyWeights: identity(2),
    keyBias: zeros(2),
    valueWeights: identity(2),
    valueBias: zeros(2),
    attentionOutputWeights: zero(2, 2),
    attentionOutputBias: zeros(2),
    feedForwardNormScale: ones(2),
    feedForwardNormBias: zeros(2),
    feedForwardUpWeights: zero(2, 3),
    feedForwardUpBias: zeros(3),
    feedForwardDownWeights: zero(3, 2),
    feedForwardDownBias: zeros(2),
  };
}

describe("BERSA Transformer block", () => {
  it("preserves the residual stream when both output projections are zero", () => {
    const input = matrix(2, 2, new Float32Array([1, 2, 3, 4]));
    const output = transformerBlockForward(input, smallWeights(), 1);
    expect(Array.from(output.data)).toEqual(Array.from(input.data));
  });

  it("rejects invalid projection dimensions", () => {
    const weights = smallWeights();
    const invalid = { ...weights, queryWeights: matrix(3, 2) };
    expect(() => transformerBlockForward(matrix(1, 2), invalid, 1)).toThrow("query has an incompatible shape");
  });

  it("rejects invalid head counts", () => {
    expect(() => transformerBlockForward(matrix(1, 2), smallWeights(), 3))
      .toThrow("divisible by attention head count");
  });
});
