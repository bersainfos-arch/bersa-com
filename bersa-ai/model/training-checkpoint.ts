/**
 * Durable BERSA training checkpoints: model tensors + AdamW moments and settings.
 * A restored checkpoint can continue from the exact optimizer step.
 */
import type { BersaModelConfig } from "./architecture";
import { decodeBersaCheckpoint, encodeBersaCheckpoint } from "./checkpoint";
import { GradientTape } from "./autograd";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import {
  decodeDifferentiableBersaModelCheckpoint,
  encodeDifferentiableBersaModelCheckpoint,
} from "./model-checkpoint";
import { getBersaTrainableParameters } from "./train-step";
import {
  BERSA_ADAMW_DEFAULTS,
  createAdamWState,
  type AdamWConfig,
  type AdamWState,
  validateAdamWConfig,
} from "./training";

export interface RestoredBersaTrainingCheckpoint {
  readonly weights: DifferentiableBersaModelWeights;
  readonly optimizerState: AdamWState;
  readonly optimizerConfig: AdamWConfig;
  readonly createdAt: string;
  readonly completedEpoch: number;
}

const MOMENT_PREFIX = "optimizer.first.";
const SECOND_MOMENT_PREFIX = "optimizer.second.";

function optimizerMetadata(config: AdamWConfig): Record<string, number> {
  return {
    learningRate: config.learningRate,
    beta1: config.beta1,
    beta2: config.beta2,
    epsilon: config.epsilon,
    weightDecay: config.weightDecay,
    maxGradientNorm: config.maxGradientNorm,
  };
}

export function encodeBersaTrainingCheckpoint(
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
  optimizerState: AdamWState,
  optimizerConfig: AdamWConfig = BERSA_ADAMW_DEFAULTS,
  createdAt = new Date().toISOString(),
  completedEpoch = 0,
): Uint8Array {
  validateAdamWConfig(optimizerConfig);
  if (!Number.isSafeInteger(completedEpoch) || completedEpoch < 0) {
    throw new Error("Completed epoch must be a non-negative safe integer.");
  }
  if (!Number.isSafeInteger(optimizerState.step) || optimizerState.step < 0) {
    throw new Error("Optimizer step must be a non-negative safe integer.");
  }
  const model = decodeBersaCheckpoint(
    encodeDifferentiableBersaModelCheckpoint(config, weights, createdAt),
  );
  const parameters = getBersaTrainableParameters(weights);
  const parameterSizes = new Map(parameters.map((parameter) => [parameter.name, parameter.values.length]));
  if (!(optimizerState.firstMoments instanceof Map) || !(optimizerState.secondMoments instanceof Map)) {
    throw new Error("Training checkpoint optimizer moments are invalid.");
  }
  const momentNames = new Set([...optimizerState.firstMoments.keys(), ...optimizerState.secondMoments.keys()]);
  if (optimizerState.step === 0 && momentNames.size > 0) {
    throw new Error("Fresh optimizer state cannot contain AdamW moments.");
  }
  if (optimizerState.step > 0 && (
    momentNames.size !== parameters.length
    || parameters.some((parameter) => !optimizerState.firstMoments.has(parameter.name)
      || !optimizerState.secondMoments.has(parameter.name))
  )) {
    throw new Error("Training checkpoint requires complete AdamW moments for every parameter.");
  }
  const tensors = [...model.tensors];
  for (const [name, values] of optimizerState.firstMoments) {
    if (!parameterSizes.has(name) || parameterSizes.get(name) !== values.length) {
      throw new Error(`First moment shape mismatch: ${name}.`);
    }
    for (const value of values) if (!Number.isFinite(value)) {
      throw new Error(`First moment contains a non-finite value: ${name}.`);
    }
    tensors.push({ name: MOMENT_PREFIX + name, shape: [values.length], values: new Float32Array(values) });
  }
  for (const [name, values] of optimizerState.secondMoments) {
    if (!parameterSizes.has(name) || parameterSizes.get(name) !== values.length) {
      throw new Error(`Second moment shape mismatch: ${name}.`);
    }
    for (const value of values) if (!Number.isFinite(value) || value < 0) {
      throw new Error(`Second moment contains an invalid value: ${name}.`);
    }
    tensors.push({ name: SECOND_MOMENT_PREFIX + name, shape: [values.length], values: new Float32Array(values) });
  }
  return encodeBersaCheckpoint({
    ...model,
    metadata: {
      ...model.metadata,
      optimizerStep: optimizerState.step,
      completedEpoch,
      ...optimizerMetadata(optimizerConfig),
    },
    tensors,
  });
}

export function decodeBersaTrainingCheckpoint(
  bytes: Uint8Array,
  config: BersaModelConfig,
  tape: GradientTape = new GradientTape(),
): RestoredBersaTrainingCheckpoint {
  const checkpoint = decodeBersaCheckpoint(bytes);
  const step = checkpoint.metadata["optimizerStep"];
  const completedEpoch = checkpoint.metadata["completedEpoch"] ?? 0;
  if (typeof completedEpoch !== "number" || !Number.isSafeInteger(completedEpoch) || completedEpoch < 0) {
    throw new Error("Training checkpoint has an invalid completed epoch.");
  }
  if (typeof step !== "number" || !Number.isSafeInteger(step) || step < 0) {
    throw new Error("Training checkpoint has an invalid optimizer step.");
  }
  const configValue = (key: keyof AdamWConfig): number => {
    const value = checkpoint.metadata[String(key)];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(`Training checkpoint is missing optimizer setting: ${String(key)}.`);
    }
    return value;
  };
  const optimizerConfig: AdamWConfig = {
    learningRate: configValue("learningRate"),
    beta1: configValue("beta1"),
    beta2: configValue("beta2"),
    epsilon: configValue("epsilon"),
    weightDecay: configValue("weightDecay"),
    maxGradientNorm: configValue("maxGradientNorm"),
  };
  validateAdamWConfig(optimizerConfig);

  const modelTensors = checkpoint.tensors.filter(
    (tensor) => !tensor.name.startsWith(MOMENT_PREFIX) && !tensor.name.startsWith(SECOND_MOMENT_PREFIX),
  );
  const modelBytes = encodeBersaCheckpoint({
    ...checkpoint,
    tensors: modelTensors,
  });
  const weights = decodeDifferentiableBersaModelCheckpoint(modelBytes, config, tape);
  const parameters = getBersaTrainableParameters(weights);
  const parameterSizes = new Map(parameters.map((parameter) => [parameter.name, parameter.values.length]));
  const optimizerState = createAdamWState();
  optimizerState.step = step;

  for (const tensor of checkpoint.tensors) {
    const isFirst = tensor.name.startsWith(MOMENT_PREFIX);
    const isSecond = tensor.name.startsWith(SECOND_MOMENT_PREFIX);
    if (!isFirst && !isSecond) continue;
    const prefix = isFirst ? MOMENT_PREFIX : SECOND_MOMENT_PREFIX;
    const name = tensor.name.slice(prefix.length);
    if (parameterSizes.get(name) !== tensor.values.length
      || tensor.shape.length !== 1 || tensor.shape[0] !== tensor.values.length) {
      throw new Error(`Training checkpoint optimizer tensor shape mismatch: ${name}.`);
    }
    const destination = isFirst ? optimizerState.firstMoments : optimizerState.secondMoments;
    if (destination.has(name)) throw new Error(`Duplicate optimizer moment tensor: ${name}.`);
    for (const value of tensor.values) {
      if (!Number.isFinite(value) || (isSecond && value < 0)) {
        throw new Error(`Training checkpoint contains an invalid optimizer moment: ${name}.`);
      }
    }
    destination.set(name, new Float32Array(tensor.values));
  }

  const restoredMomentNames = new Set([
    ...optimizerState.firstMoments.keys(), ...optimizerState.secondMoments.keys(),
  ]);
  if ((step === 0 && restoredMomentNames.size > 0)
    || (step > 0 && (restoredMomentNames.size !== parameters.length || parameters.some((parameter) =>
      !optimizerState.firstMoments.has(parameter.name) || !optimizerState.secondMoments.has(parameter.name))))) {
    throw new Error("Training checkpoint has incomplete or unexpected AdamW moments.");
  }
  return { weights, optimizerState, optimizerConfig, createdAt: checkpoint.createdAt, completedEpoch };
}
