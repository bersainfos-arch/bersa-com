/**
 * BERSA native optimization primitives.
 * Provides stable next-token cross-entropy and AdamW parameter updates.
 * The complete differentiable Transformer forward/backward step is implemented
 * in autograd-model.ts and train-step.ts; corpus streaming and epoch orchestration
 * are implemented by the dedicated streaming training modules.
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
  if ([...state.firstMoments.keys(), ...state.secondMoments.keys()].some((name) => !names.has(name))) {
    throw new Error("AdamW state contains moments for an unknown parameter.");
  }
  if (state.step === 0 && (state.firstMoments.size > 0 || state.secondMoments.size > 0)) {
    throw new Error("Fresh AdamW state cannot contain optimizer moments.");
  }
  if (state.step > 0 && (
    state.firstMoments.size !== names.size
    || state.secondMoments.size !== names.size
    || [...names].some((name) => !state.firstMoments.has(name) || !state.secondMoments.has(name))
  )) {
    throw new Error("AdamW state must contain both moments for every parameter after training starts.");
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


/**
 * Memory-efficient factored second-moment optimizer.
 * Matrix parameters keep row/column statistics; vectors keep one statistic
 * per value. No full-size first- or second-moment tensors are allocated.
 */
export interface AdafactorParameter extends TrainableParameter {
  readonly rows: number;
  readonly columns: number;
}

export interface AdafactorConfig {
  readonly learningRate: number;
  readonly beta2: number;
  readonly epsilon: number;
  readonly weightDecay: number;
  readonly maxGradientNorm: number;
}

export const BERSA_ADAFACTOR_DEFAULTS: AdafactorConfig = Object.freeze({
  learningRate: 1e-3,
  beta2: 0.999,
  epsilon: 1e-30,
  weightDecay: 0.01,
  maxGradientNorm: 1,
});

export interface AdafactorState {
  readonly rowMoments: Map<string, Float32Array>;
  readonly columnMoments: Map<string, Float32Array>;
  readonly vectorMoments: Map<string, Float32Array>;
  step: number;
}

export function createAdafactorState(): AdafactorState {
  return { rowMoments: new Map(), columnMoments: new Map(), vectorMoments: new Map(), step: 0 };
}

export function adafactorStep(
  parameters: readonly AdafactorParameter[],
  state: AdafactorState,
  config: AdafactorConfig = BERSA_ADAFACTOR_DEFAULTS,
): { gradientNorm: number; appliedGradientNorm: number; step: number; optimizerStateBytes: number } {
  if (![config.learningRate, config.beta2, config.epsilon, config.weightDecay,
    config.maxGradientNorm].every(Number.isFinite)
    || !(config.learningRate > 0) || !(config.beta2 >= 0 && config.beta2 < 1)
    || !(config.epsilon > 0) || !(config.weightDecay >= 0) || !(config.maxGradientNorm > 0)) {
    throw new Error("Adafactor settings are invalid.");
  }
  if (!Number.isSafeInteger(state.step) || state.step < 0
    || !(state.rowMoments instanceof Map) || !(state.columnMoments instanceof Map)
    || !(state.vectorMoments instanceof Map)) {
    throw new Error("Adafactor optimizer state is invalid.");
  }

  let squaredNorm = 0;
  const names = new Set<string>();
  for (const parameter of parameters) {
    if (!parameter.name || names.has(parameter.name) || !Number.isSafeInteger(parameter.rows)
      || !Number.isSafeInteger(parameter.columns) || parameter.rows <= 0 || parameter.columns <= 0
      || parameter.rows * parameter.columns !== parameter.values.length
      || parameter.values.length !== parameter.gradients.length) {
      throw new Error("Adafactor parameter names and matrix shapes must be valid.");
    }
    names.add(parameter.name);
    const matrixParameter = parameter.rows > 1 && parameter.columns > 1;
    const row = state.rowMoments.get(parameter.name);
    const column = state.columnMoments.get(parameter.name);
    const vector = state.vectorMoments.get(parameter.name);
    if (matrixParameter) {
      if (vector || (row && row.length !== parameter.rows)
        || (column && column.length !== parameter.columns)) {
        throw new Error(`Adafactor factored state shape mismatch for ${parameter.name}.`);
      }
    } else if (row || column || (vector && vector.length !== parameter.values.length)) {
      throw new Error(`Adafactor vector state shape mismatch for ${parameter.name}.`);
    }
    for (let i = 0; i < parameter.values.length; i += 1) {
      const gradient = parameter.gradients[i]!;
      if (!Number.isFinite(gradient) || !Number.isFinite(parameter.values[i]!)) {
        throw new Error("Adafactor parameters and gradients must be finite.");
      }
      squaredNorm += gradient * gradient;
    }
  }
  if (!Number.isFinite(squaredNorm)) throw new Error("Adafactor gradient norm overflowed.");
  const gradientNorm = Math.sqrt(squaredNorm);
  const clipScale = gradientNorm > config.maxGradientNorm
    ? config.maxGradientNorm / (gradientNorm + 1e-12) : 1;
  const nextStep = state.step + 1;
  if (!Number.isSafeInteger(nextStep)) throw new Error("Adafactor optimizer step overflowed.");

  for (const parameter of parameters) {
    const matrixParameter = parameter.rows > 1 && parameter.columns > 1;
    if (matrixParameter) {
      if (!state.rowMoments.has(parameter.name)) state.rowMoments.set(parameter.name, new Float32Array(parameter.rows));
      if (!state.columnMoments.has(parameter.name)) state.columnMoments.set(parameter.name, new Float32Array(parameter.columns));
    } else if (!state.vectorMoments.has(parameter.name)) {
      state.vectorMoments.set(parameter.name, new Float32Array(parameter.values.length));
    }
  }
  state.step = nextStep;

  let optimizerStateBytes = 0;
  for (const parameter of parameters) {
    const { rows, columns, values, gradients, name } = parameter;
    if (rows > 1 && columns > 1) {
      const row = state.rowMoments.get(name)!;
      const column = state.columnMoments.get(name)!;
      const rowSums = new Float64Array(rows);
      const columnSums = new Float64Array(columns);
      for (let r = 0; r < rows; r += 1) {
        for (let col = 0; col < columns; col += 1) {
          const g = gradients[r * columns + col]! * clipScale;
          const square = g * g;
          rowSums[r] = rowSums[r]! + square / columns;
          columnSums[col] = columnSums[col]! + square / rows;
        }
      }
      for (let r = 0; r < rows; r += 1) row[r] = config.beta2 * row[r]! + (1 - config.beta2) * rowSums[r]!;
      for (let col = 0; col < columns; col += 1) column[col] = config.beta2 * column[col]! + (1 - config.beta2) * columnSums[col]!;
      let rowMean = 0;
      for (const value of row) rowMean += value;
      rowMean = Math.max(rowMean / rows, config.epsilon);
      for (let r = 0; r < rows; r += 1) {
        for (let col = 0; col < columns; col += 1) {
          const index = r * columns + col;
          const estimate = Math.max(row[r]! * column[col]! / rowMean, config.epsilon);
          const update = gradients[index]! * clipScale / Math.sqrt(estimate);
          values[index] = values[index]! * (1 - config.learningRate * config.weightDecay)
            - config.learningRate * update;
        }
      }
      optimizerStateBytes += (row.length + column.length) * Float32Array.BYTES_PER_ELEMENT;
    } else {
      const moment = state.vectorMoments.get(name)!;
      for (let index = 0; index < values.length; index += 1) {
        const gradient = gradients[index]! * clipScale;
        moment[index] = config.beta2 * moment[index]! + (1 - config.beta2) * gradient * gradient;
        const update = gradient / Math.sqrt(Math.max(moment[index]!, config.epsilon));
        values[index] = values[index]! * (1 - config.learningRate * config.weightDecay)
          - config.learningRate * update;
      }
      optimizerStateBytes += moment.length * Float32Array.BYTES_PER_ELEMENT;
    }
  }
  return {
    gradientNorm,
    appliedGradientNorm: Math.min(gradientNorm, config.maxGradientNorm),
    step: state.step,
    optimizerStateBytes,
  };
}
