import { describe, expect, it } from "vitest";
import { GradientTape } from "./autograd";
import type { BersaModelConfig } from "./architecture";
import { initializeBersaModelWeights } from "./initialize";
import { decodeBersaTrainingCheckpoint, encodeBersaTrainingCheckpoint } from "./training-checkpoint";
import { createAdamWState } from "./training";
import { decodeBersaCheckpoint, encodeBersaCheckpoint } from "./checkpoint";
import { getBersaTrainableParameters, trainBersaSequenceStep } from "./train-step";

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
    const trainableParameters = getBersaTrainableParameters(initialized.weights);
    const expectedParameterNames = trainableParameters.map((parameter) => parameter.name).sort();
    expect([...restored.optimizerState.firstMoments.keys()].sort()).toEqual(expectedParameterNames);
    expect([...restored.optimizerState.secondMoments.keys()].sort()).toEqual(expectedParameterNames);
    expect(restored.optimizerState.secondMoments.size).toBe(restored.optimizerState.firstMoments.size);
    expect(restored.optimizerConfig.learningRate).toBe(0.001);
    expect(Array.from(restored.weights.tokenEmbeddings.value.data))
      .toEqual(Array.from(initialized.weights.tokenEmbeddings.value.data));
  });

  it("resumes with an identical next AdamW update after serialization", () => {
    const original = initializeBersaModelWeights(config, { seed: 17 });
    const optimizerConfig = {
      learningRate: 0.0005, beta1: 0.9, beta2: 0.999, epsilon: 1e-8,
      weightDecay: 0.01, maxGradientNorm: 1,
    };
    const uninterruptedState = createAdamWState();
    trainBersaSequenceStep([0, 1, 2], [1, 2, 3], config, original.weights,
      uninterruptedState, optimizerConfig);

    const bytes = encodeBersaTrainingCheckpoint(
      config, original.weights, uninterruptedState, optimizerConfig, undefined, 2,
    );
    const restored = decodeBersaTrainingCheckpoint(bytes, config, new GradientTape());
    trainBersaSequenceStep([2, 3, 4], [3, 4, 5], config, original.weights,
      uninterruptedState, optimizerConfig);
    trainBersaSequenceStep([2, 3, 4], [3, 4, 5], config, restored.weights,
      restored.optimizerState, restored.optimizerConfig);

    const expected = getBersaTrainableParameters(original.weights);
    const actual = getBersaTrainableParameters(restored.weights);
    expect(actual.map((parameter) => parameter.name)).toEqual(expected.map((parameter) => parameter.name));
    for (let index = 0; index < expected.length; index += 1) {
      expect(Array.from(actual[index]!.values)).toEqual(Array.from(expected[index]!.values));
      expect(Array.from(restored.optimizerState.firstMoments.get(expected[index]!.name) ?? []))
        .toEqual(Array.from(uninterruptedState.firstMoments.get(expected[index]!.name) ?? []));
      expect(Array.from(restored.optimizerState.secondMoments.get(expected[index]!.name) ?? []))
        .toEqual(Array.from(uninterruptedState.secondMoments.get(expected[index]!.name) ?? []));
    }
    expect(restored.optimizerState.step).toBe(uninterruptedState.step);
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

  it("rejects a restored checkpoint with a missing second-moment tensor", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 23 });
    const state = createAdamWState();
    trainBersaSequenceStep([0, 1], [1, 2], config, initialized.weights, state);
    const validBytes = encodeBersaTrainingCheckpoint(config, initialized.weights, state);
    const checkpoint = decodeBersaCheckpoint(validBytes);
    const incomplete = {
      ...checkpoint,
      tensors: checkpoint.tensors.filter((tensor) => !tensor.name.startsWith("optimizer.second.")),
    };
    const corruptedBytes = encodeBersaCheckpoint(incomplete);
    expect(() => decodeBersaTrainingCheckpoint(corruptedBytes, config))
      .toThrow("incomplete or unexpected AdamW moments");
  });

  it("rejects negative second moments when restoring a checkpoint", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 29 });
    const state = createAdamWState();
    trainBersaSequenceStep([0, 1], [1, 2], config, initialized.weights, state);
    const validBytes = encodeBersaTrainingCheckpoint(config, initialized.weights, state);
    const checkpoint = decodeBersaCheckpoint(validBytes);
    const corrupted = {
      ...checkpoint,
      tensors: checkpoint.tensors.map((tensor) => tensor.name.startsWith("optimizer.second.")
        ? { ...tensor, values: new Float32Array([-1, ...tensor.values.slice(1)]) }
        : tensor),
    };
    const corruptedBytes = encodeBersaCheckpoint(corrupted);
    expect(() => decodeBersaTrainingCheckpoint(corruptedBytes, config))
      .toThrow("invalid optimizer moment");
  });

  it("refuses non-finite optimizer moments before saving", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 5 });
    const state = createAdamWState();
    state.step = 1;
    for (const parameter of getBersaTrainableParameters(initialized.weights)) {
      state.firstMoments.set(parameter.name, new Float32Array(parameter.values.length));
      state.secondMoments.set(parameter.name, new Float32Array(parameter.values.length));
    }
    state.firstMoments.get("token_embeddings")![0] = Number.NaN;
    expect(() => encodeBersaTrainingCheckpoint(config, initialized.weights, state))
      .toThrow("non-finite value");
  });

  it("rejects optimizer moments for parameter names absent from the model", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 31 });
    const state = createAdamWState();
    trainBersaSequenceStep([0, 1], [1, 2], config, initialized.weights, state);
    const checkpoint = decodeBersaCheckpoint(
      encodeBersaTrainingCheckpoint(config, initialized.weights, state),
    );
    const corrupted = {
      ...checkpoint,
      tensors: [...checkpoint.tensors, {
        name: "optimizer.first.unknown_parameter",
        shape: [1],
        values: new Float32Array([0]),
      }],
    };
    expect(() => decodeBersaTrainingCheckpoint(encodeBersaCheckpoint(corrupted), config))
      .toThrow("optimizer tensor shape mismatch: unknown_parameter");
  });

  it("rejects duplicate optimizer moment tensors during restoration", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 37 });
    const state = createAdamWState();
    trainBersaSequenceStep([0, 1], [1, 2], config, initialized.weights, state);
    const checkpoint = decodeBersaCheckpoint(
      encodeBersaTrainingCheckpoint(config, initialized.weights, state),
    );
    const firstMoment = checkpoint.tensors.find((tensor) => tensor.name.startsWith("optimizer.first."))!;
    const corrupted = { ...checkpoint, tensors: [...checkpoint.tensors, firstMoment] };
    expect(() => decodeBersaTrainingCheckpoint(encodeBersaCheckpoint(corrupted), config))
      .toThrow("Tensor names must be non-empty and unique");
  });

});