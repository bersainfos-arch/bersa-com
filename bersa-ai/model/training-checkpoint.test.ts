import { describe, expect, it } from "vitest";
import { GradientTape } from "./autograd";
import type { BersaModelConfig } from "./architecture";
import { initializeBersaModelWeights } from "./initialize";
import { decodeBersaTrainingCheckpoint, encodeBersaTrainingCheckpoint } from "./training-checkpoint";
import { createAdamWState } from "./training";
import { trainBersaSequenceStep } from "./train-step";

const config: BersaModelConfig = {
  name: "tiny-resume-model", architecture: "decoder-only-transformer",
  vocabularySize: 8, hiddenSize: 4, layerCount: 1, attentionHeadCount: 2,
  feedForwardSize: 8, maximumSequenceLength: 8, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};

describe("BERSA resumable training checkpoint", () => {
  it("persists model weights, AdamW moments, step and optimizer settings", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 5 });
    const state = createAdamWState();
    const optimizerConfig = {
      learningRate: 0.001, beta1: 0.9, beta2: 0.999, epsilon: 1e-8,
      weightDecay: 0.01, maxGradientNorm: 1,
    };
    trainBersaSequenceStep([0, 1], [1, 2], config, initialized.weights, state, optimizerConfig);
    const bytes = encodeBersaTrainingCheckpoint(config, initialized.weights, state, optimizerConfig);
    const restored = decodeBersaTrainingCheckpoint(bytes, config, new GradientTape());
    expect(restored.optimizerState.step).toBe(1);
    expect(restored.optimizerState.firstMoments.size).toBeGreaterThan(0);
    expect(restored.optimizerState.secondMoments.size).toBe(restored.optimizerState.firstMoments.size);
    expect(restored.optimizerConfig.learningRate).toBe(0.001);
    expect(Array.from(restored.weights.tokenEmbeddings.value.data))
      .toEqual(Array.from(initialized.weights.tokenEmbeddings.value.data));
  });

  it("restores a fresh checkpoint before the first optimizer step", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 5 });
    const bytes = encodeBersaTrainingCheckpoint(config, initialized.weights, createAdamWState());
    expect(() => decodeBersaTrainingCheckpoint(bytes, config)).not.toThrow();
  });
});
