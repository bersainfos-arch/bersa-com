import { describe, expect, it } from "vitest";
import { GradientTape } from "./autograd";
import type { BersaModelConfig } from "./architecture";
import { decodeBersaModelCheckpoint, decodeDifferentiableBersaModelCheckpoint, encodeDifferentiableBersaModelCheckpoint, getBersaModelCheckpointTensors } from "./model-checkpoint";
import { initializeBersaModelWeights } from "./initialize";

const config: BersaModelConfig = {
  name: "tiny-checkpoint-model", architecture: "decoder-only-transformer",
  vocabularySize: 8, hiddenSize: 4, layerCount: 2, attentionHeadCount: 2,
  feedForwardSize: 8, maximumSequenceLength: 16, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};

describe("BERSA model checkpoint mapping", () => {
  it("saves and restores every model tensor", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 91 });
    const bytes = encodeDifferentiableBersaModelCheckpoint(config, initialized.weights, "2026-12-15T00:00:00.000Z");
    const restored = decodeBersaModelCheckpoint(bytes, config);
    expect(Array.from(restored.tokenEmbeddings.data))
      .toEqual(Array.from(initialized.weights.tokenEmbeddings.value.data));
    expect(restored.blocks).toHaveLength(2);
    expect(Array.from(restored.blocks[1]!.feedForwardUpWeights.data))
      .toEqual(Array.from(initialized.weights.blocks[1]!.feedForwardUpWeights.value.data));
  });

  it("restores weights as trainable autodiff tensors", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 13 });
    const bytes = encodeDifferentiableBersaModelCheckpoint(config, initialized.weights);
    const tape = new GradientTape();
    const restored = decodeDifferentiableBersaModelCheckpoint(bytes, config, tape);
    expect(restored.tokenEmbeddings.value.rows).toBe(config.vocabularySize);
    expect(restored.blocks[0]!.queryWeights.value.rows).toBe(config.hiddenSize);
  });

  it("rejects a checkpoint for a different model architecture", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 1 });
    const bytes = encodeDifferentiableBersaModelCheckpoint(config, initialized.weights);
    const incompatible = { ...config, hiddenSize: 8, attentionHeadCount: 2 };
    expect(() => decodeBersaModelCheckpoint(bytes, incompatible)).toThrow("architecture mismatch");
  });
});
