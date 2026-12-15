/**
 * Resume a BERSA training run from a durable model + AdamW checkpoint.
 */
import type { BersaModelConfig } from "./architecture";
import { GradientTape } from "./autograd";
import type { BersaTrainingExample } from "./dataset";
import { decodeBersaTrainingCheckpoint, encodeBersaTrainingCheckpoint } from "./training-checkpoint";
import type { BersaTrainingOptions } from "./trainer";
import { trainBersaModel } from "./trainer";

export interface BersaResumeResult {
  readonly checkpointBytes: Uint8Array;
  readonly history: ReturnType<typeof trainBersaModel>["history"];
  readonly optimizerStep: number;
  readonly createdAt: string;
}

export function resumeBersaTraining(
  checkpointBytes: Uint8Array,
  trainingExamples: readonly BersaTrainingExample[],
  validationExamples: readonly BersaTrainingExample[],
  config: BersaModelConfig,
  options: BersaTrainingOptions,
): BersaResumeResult {
  const restored = decodeBersaTrainingCheckpoint(checkpointBytes, config, new GradientTape());
  const trainingOptions: BersaTrainingOptions = {
    ...options,
    startingEpoch: options.startingEpoch ?? restored.completedEpoch,
    optimizerConfig: options.optimizerConfig ?? restored.optimizerConfig,
  };
  const result = trainBersaModel(
    trainingExamples,
    validationExamples,
    config,
    restored.weights,
    trainingOptions,
    restored.optimizerState,
  );
  const nextCheckpoint = encodeBersaTrainingCheckpoint(
    config,
    restored.weights,
    result.optimizerState,
    trainingOptions.optimizerConfig,
    undefined,
    result.history.at(-1)?.epoch ?? restored.completedEpoch,
  );
  return {
    checkpointBytes: nextCheckpoint,
    history: result.history,
    optimizerStep: result.optimizerState.step,
    createdAt: restored.createdAt,
  };
}
