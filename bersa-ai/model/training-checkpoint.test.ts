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
    const bytes = encodeBersaTrainingCheckpoint(config, initialized.weights, state, optimizerConfig, undefined, 4);
    const restored = decodeBersaTrainingCheckpoint(bytes, config, new GradientTape());
    expect(restored.optimizerState.step).toBe(1);
    expect(restored.completedEpoch).toBe(4);
    expect(restored.optimizerState.firstMoments.size).toBeGreaterThan(0);
    expect(restored.optimizerState.secondMoments.size).toBe(restored.optimizerState.firstMoments.size);
    expect(restored.optimizerConfig.learningRate).toBe(0.001);
    expect(Array.from(restored.weights.tokenEmbeddings.value.data))
      .toEqual(Array.from(initialized.weights.tokenEmbeddings.value.data));
  });

  it("rejects invalid optimizer settings before checkpoint serialization", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 3 });
    expect(() => encodeBersaTrainingCheckpoint(
      config, initialized.weights, createAdamWState(),
      { learningRate: -1, beta1: 0.9, beta2: 0.999, epsilon: 1e-8, weightDecay: 0, maxGradientNorm: 1 },
    )).toThrow("must be positive");
  });

  it("restores a fresh checkpoint before the first optimizer step", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 5 });
    const bytes = encodeBersaTrainingCheckpoint(config, initialized.weights, createAdamWState());
    expect(() => decodeBersaTrainingCheckpoint(bytes, config)).not.toThrow();
  });

  it("refuses to save an incomplete optimizer state after training has started", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 5 });
    const state = createAdamWState();
    state.step = 1;
    state.firstMoments.set("token_embeddings",
      new Float32Array(initialized.weights.tokenEmbeddings.value.data.length));
    expect(() => encodeBersaTrainingCheckpoint(config, initialized.weights, state))
      .toThrow("complete AdamW moments");
  });

  it("refuses non-finite optimizer moments before saving", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 5 });
    const state = createAdamWState();
    state.step = 1;
    const parameters = [
      ["token_embeddings", initialized.weights.tokenEmbeddings.value.data.length],
      ["position_embeddings", initialized.weights.positionEmbeddings.value.data.length],
      ["final_norm_scale", initialized.weights.finalNormScale.value.data.length],
      ["final_norm_bias", initialized.weights.finalNormBias.value.data.length],
    ] as const;
    for (const [name, length] of parameters) {
      state.firstMoments.set(name, new Float32Array(length));
      state.secondMoments.set(name, new Float32Array(length));
    }
    state.firstMoments.get("token_embeddings")![0] = Number.NaN;
    expect(() => encodeBersaTrainingCheckpoint(config, initialized.weights, state))
      .toThrow("non-finite value");
  });
});
