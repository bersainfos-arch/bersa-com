import { describe, expect, it } from "vitest";
import { initializeBersaModelWeights } from "./initialize";
import type { BersaModelConfig } from "./architecture";

const config: BersaModelConfig = {
  name: "tiny-init", architecture: "decoder-only-transformer",
  vocabularySize: 8, hiddenSize: 4, layerCount: 2, attentionHeadCount: 2,
  feedForwardSize: 8, maximumSequenceLength: 16, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};

describe("BERSA from-scratch initialization", () => {
  it("creates correctly shaped trainable weights with deterministic seed", () => {
    const first = initializeBersaModelWeights(config, { seed: 17 });
    const second = initializeBersaModelWeights(config, { seed: 17 });
    expect(first.parameterCount).toBeGreaterThan(0);
    expect(first.weights.tokenEmbeddings.value.rows).toBe(8);
    expect(first.weights.tokenEmbeddings.value.columns).toBe(4);
    expect(first.weights.blocks).toHaveLength(2);
    expect(Array.from(first.weights.tokenEmbeddings.value.data))
      .toEqual(Array.from(second.weights.tokenEmbeddings.value.data));
    expect(Array.from(first.weights.finalNormScale.value.data)).toEqual([1, 1, 1, 1]);
  });

  it("rejects a model whose estimated training memory exceeds the safety ceiling", () => {
    expect(() => initializeBersaModelWeights(config, { maxEstimatedTrainingBytes: 1 }))
      .toThrow("exceeds the configured safety ceiling");
  });

  it("rejects invalid initialization seeds", () => {
    expect(() => initializeBersaModelWeights(config, { seed: Number.NaN }))
      .toThrow("safe integer");
  });
});
