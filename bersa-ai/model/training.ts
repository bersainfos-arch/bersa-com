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

export export function validateAdamWConfig(config: AdamWConfig): void {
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

  let squaredNorm = 0;
  for (const parameter of parameters) {
    if (!parameter.name || parameter.values.length !== parameter.gradients.length) {
      throw new Error("Parameter names and gradient shapes must be valid.");
    }
    for (let index = 0; index < parameter.gradients.length; index += 1) {
      const gradient = parameter.gradients[index]!;
      if (!Number.isFinite(gradient)) throw new Error("Gradients must be finite.");
      if (!Number.isFinite(parameter.values[index]!)) throw new Error("Parameter values must be finite.");
      squaredNorm += gradient * gradient;
    }
  }
  const gradientNorm = Math.sqrt(squaredNorm);
  const clipScale = gradientNorm > config.maxGradientNorm
    ? config.maxGradientNorm / (gradientNorm + 1e-12) : 1;
  state.step += 1;
  const correction1 = 1 - Math.pow(config.beta1, state.step);
  const correction2 = 1 - Math.pow(config.beta2, state.step);

  for (const parameter of parameters) {
    let first = state.firstMoments.get(parameter.name);
    let second = state.secondMoments.get(parameter.name);
    if (!first) {
      first = new Float32Array(parameter.values.length);
      state.firstMoments.set(parameter.name, first);
    }
    if (!second) {
      second = new Float32Array(parameter.values.length);
      state.secondMoments.set(parameter.name, second);
    }
    if (first.length !== parameter.values.length || second.length !== parameter.values.length) {
      throw new Error(`Optimizer state shape mismatch for ${parameter.name}.`);
    }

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
