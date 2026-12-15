/**
 * BERSA native training primitives.
 * Includes stable token cross-entropy and AdamW parameter updates.
 * Full Transformer backpropagation and dataset batching are separate future stages.
 */

export interface TrainableParameter {
  readonly name: string;
  readonly values: Float32Array;
  readonly gradients: Float32Array;
}

export interface AdamWConfig {
  readonly learningRate: number;
  readonly beta1: number;
  readonly beta2: number;
  readonly epsilon: number;
  readonly weightDecay: number;
  readonly maxGradientNorm: number;
}

export const BERSA_ADAMW_DEFAULTS: AdamWConfig = Object.freeze({
  learningRate: 3e-4,
  beta1: 0.9,
  beta2: 0.999,
  epsilon: 1e-8,
  weightDecay: 0.01,
  maxGradientNorm: 1,
});

export interface AdamWState {
  readonly firstMoments: Map<string, Float32Array>;
  readonly secondMoments: Map<string, Float32Array>;
  step: number;
}

export function createAdamWState(): AdamWState {
  return { firstMoments: new Map(), secondMoments: new Map(), step: 0 };
}

export function validateAdamWConfig(config: AdamWConfig): void {
  if (![config.learningRate, config.beta1, config.beta2, config.epsilon,
    config.weightDecay, config.maxGradientNorm].every(Number.isFinite)) {
    throw new Error("AdamW settings must all be finite numbers.");
  }
  if (!(config.learningRate > 0) || !(config.epsilon > 0) || !(config.maxGradientNorm > 0)) {
    throw new Error("AdamW learning rate, epsilon and gradient norm limit must be positive.");
  }
  if (!(config.beta1 >= 0 && config.beta1 < 1) || !(config.beta2 >= 0 && config.beta2 < 1)) {
    throw new Error("AdamW beta values must be in [0, 1).");
  }
  if (!(config.weightDecay >= 0)) throw new Error("AdamW weight decay cannot be negative.");
}

/** Computes mean next-token cross entropy and d(loss)/d(logits). */
export function tokenCrossEntropy(
  logits: Float32Array,
  sequenceLength: number,
  vocabularySize: number,
  targets: readonly number[],
): { loss: number; gradient: Float32Array } {
  if (!Number.isSafeInteger(sequenceLength) || sequenceLength <= 0
    || !Number.isSafeInteger(vocabularySize) || vocabularySize <= 1
    || logits.length !== sequenceLength * vocabularySize
    || targets.length !== sequenceLength) {
    throw new Error("Logits and target shapes do not match.");
  }
  const gradient = new Float32Array(logits.length);
  let totalLoss = 0;

  for (let position = 0; position < sequenceLength; position += 1) {
    const target = targets[position]!;
    if (!Number.isSafeInteger(target) || target < 0 || target >= vocabularySize) {
      throw new Error(`Target token at position ${position} is outside the vocabulary.`);
    }
    const offset = position * vocabularySize;
    let maximum = Number.NEGATIVE_INFINITY;
    for (let token = 0; token < vocabularySize; token += 1) {
      const value = logits[offset + token]!;
      if (!Number.isFinite(value)) throw new Error("Logits must be finite.");
      maximum = Math.max(maximum, value);
    }
    let denominator = 0;
    for (let token = 0; token < vocabularySize; token += 1) {
      denominator += Math.exp(logits[offset + token]! - maximum);
    }
    const logNormalizer = maximum + Math.log(denominator);
    totalLoss += logNormalizer - logits[offset + target]!;
    for (let token = 0; token < vocabularySize; token += 1) {
      const probability = Math.exp(logits[offset + token]! - logNormalizer);
      gradient[offset + token] = probability / sequenceLength - (token === target ? 1 / sequenceLength : 0);
    }
  }
  return { loss: totalLoss / sequenceLength, gradient };
}

/** Applies global-norm clipping followed by bias-corrected AdamW updates. */
export function adamWStep(
  parameters: readonly TrainableParameter[],
  state: AdamWState,
  config: AdamWConfig = BERSA_ADAMW_DEFAULTS,
): { gradientNorm: number; appliedGradientNorm: number; step: number } {
  validateAdamWConfig(config);
  if (parameters.length === 0) throw new Error("AdamW requires at least one parameter tensor.");

  if (!Number.isSafeInteger(state.step) || state.step < 0
    || !(state.firstMoments instanceof Map) || !(state.secondMoments instanceof Map)) {
    throw new Error("AdamW optimizer state is invalid.");
  }

  // Preflight every tensor before mutating weights or optimizer state. This
  // prevents a malformed later tensor from leaving a partially applied step.
  let squaredNorm = 0;
  const names = new Set<string>();
  for (const parameter of parameters) {
    if (!parameter.name || names.has(parameter.name)
      || parameter.values.length === 0
      || parameter.values.length !== parameter.gradients.length) {
      throw new Error("Parameter names must be unique and tensor/gradient shapes valid.");
    }
    names.add(parameter.name);
    const first = state.firstMoments.get(parameter.name);
    const second = state.secondMoments.get(parameter.name);
    if ((first && first.length !== parameter.values.length)
      || (second && second.length !== parameter.values.length)) {
      throw new Error(`Optimizer state shape mismatch for ${parameter.name}.`);
    }
    for (let index = 0; index < parameter.values.length; index += 1) {
      const gradient = parameter.gradients[index]!;
      const value = parameter.values[index]!;
      if (!Number.isFinite(gradient)) throw new Error("Gradients must be finite.");
      if (!Number.isFinite(value)) throw new Error("Parameter values must be finite.");
      if (first && !Number.isFinite(first[index]!)) throw new Error("AdamW first moments must be finite.");
      if (second && (!Number.isFinite(second[index]!) || second[index]! < 0)) {
        throw new Error("AdamW second moments must be finite and non-negative.");
      }
      squaredNorm += gradient * gradient;
    }
  }
  if (!Number.isFinite(squaredNorm)) throw new Error("Gradient norm overflowed.");
  const gradientNorm = Math.sqrt(squaredNorm);
  const clipScale = gradientNorm > config.maxGradientNorm
    ? config.maxGradientNorm / (gradientNorm + 1e-12) : 1;
  const nextStep = state.step + 1;
  if (!Number.isSafeInteger(nextStep)) throw new Error("AdamW optimizer step overflowed.");
  const correction1 = 1 - Math.pow(config.beta1, nextStep);
  const correction2 = 1 - Math.pow(config.beta2, nextStep);

  // Allocate missing moment tensors only after all input tensors pass preflight.
  for (const parameter of parameters) {
    if (!state.firstMoments.has(parameter.name)) {
      state.firstMoments.set(parameter.name, new Float32Array(parameter.values.length));
    }
    if (!state.secondMoments.has(parameter.name)) {
      state.secondMoments.set(parameter.name, new Float32Array(parameter.values.length));
    }
  }
  state.step = nextStep;

  for (const parameter of parameters) {
    const first = state.firstMoments.get(parameter.name)!;
    const second = state.secondMoments.get(parameter.name)!;
    for (let index = 0; index < parameter.values.length; index += 1) {
      const gradient = parameter.gradients[index]! * clipScale;
      first[index] = config.beta1 * first[index]! + (1 - config.beta1) * gradient;
      second[index] = config.beta2 * second[index]! + (1 - config.beta2) * gradient * gradient;
      const correctedFirst = first[index]! / correction1;
      const correctedSecond = second[index]! / correction2;
      const update = correctedFirst / (Math.sqrt(correctedSecond) + config.epsilon);
      const decayed = parameter.values[index]! * (1 - config.learningRate * config.weightDecay);
      parameter.values[index] = decayed - config.learningRate * update;
    }
  }

  return {
    gradientNorm,
    appliedGradientNorm: Math.min(gradientNorm, config.maxGradientNorm),
    step: state.step,
  };
}
