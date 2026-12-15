import { describe, expect, it } from "vitest";
import { GradientTape } from "./autograd";
import type { BersaModelConfig } from "./architecture";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { DifferentiableTransformerBlockWeights } from "./autograd-transformer-block";
import type { BersaTrainingExample } from "./dataset";
import { initializeBersaModelWeights } from "./initialize";
import { matrix } from "./tensor";
import { encodeBersaTrainingCheckpoint } from "./training-checkpoint";
import { createAdamWState } from "./training";
import { trainBersaSequenceStep } from "./train-step";
import { resumeBersaTraining } from "./resume";

const config: BersaModelConfig = {
  name: "tiny-resume-training", architecture: "decoder-only-transformer",
  vocabularySize: 8, hiddenSize: 4, layerCount: 1, attentionHeadCount: 2,
  feedForwardSize: 8, maximumSequenceLength: 8, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};

const example: BersaTrainingExample = {
  recordId: "train", language: "fr", inputTokenIds: [0, 1, 2, 3], targetTokenIds: [1, 2, 3, 4],
};

describe("BERSA training resume", () => {
  it("continues optimizer steps and emits an updated checkpoint", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 7 });
    const optimizerState = createAdamWState();
    const optimizerConfig = {
      learningRate: 0.001, beta1: 0.9, beta2: 0.999, epsilon: 1e-8,
      weightDecay: 0, maxGradientNorm: 1,
    };
    trainBersaSequenceStep(
      example.inputTokenIds, example.targetTokenIds, config,
      initialized.weights, optimizerState, optimizerConfig,
    );
    const checkpoint = encodeBersaTrainingCheckpoint(config, initialized.weights, optimizerState, optimizerConfig);
    const resumed = resumeBersaTraining(checkpoint, [example], [], config, { epochs: 1 });
    expect(resumed.optimizerStep).toBe(2);
    expect(resumed.history).toHaveLength(1);
    expect(resumed.checkpointBytes.length).toBeGreaterThan(checkpoint.length - 100);
  });
});
