/**
 * Deterministic from-scratch BERSA parameter initialization.
 * No pretrained weights or external random/model service is used.
 */
import { countBersaParameters, validateBersaModelConfig, type BersaModelConfig } from "./architecture";
import { GradientTape, type ADTensor } from "./autograd";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { DifferentiableTransformerBlockWeights } from "./autograd-transformer-block";
import { matrix } from "./tensor";

export interface BersaTrainingMemoryEstimate {
  readonly weightBytes: number;
  readonly gradientBytes: number;
  readonly optimizerMomentBytes: number;
  readonly safetyReserveBytes: number;
  readonly retainedBlockActivationBytes: number;
  readonly peakBlockActivationBytes: number;
  readonly attentionProbabilityBytes: number;
  readonly logitsAndLossGradientBytes: number;
  readonly totalBytes: number;
}

function safeByteCount(label: string, value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`BERSA memory estimate overflowed while calculating ${label}.`);
  }
  return value;
}

/**
 * Conservative upper-bound estimate for the current full-sequence Float32
 * trainer. Includes weights, gradients, AdamW moments, an extra safety copy,
 * retained block outputs, recomputed block scratch, causal-attention scores,
 * and both vocabulary logits and cross-entropy gradients.
 */
export function estimateBersaTrainingMemory(config: BersaModelConfig): BersaTrainingMemoryEstimate {
  validateBersaModelConfig(config);
  const bytesPerFloat = Float32Array.BYTES_PER_ELEMENT;
  const sequence = config.maximumSequenceLength;
  const hidden = config.hiddenSize;
  const layers = config.layerCount;
  const heads = config.attentionHeadCount;
  const vocabulary = config.vocabularySize;
  const weightBytes = countBersaParameters(config).approximateFloat32WeightBytes;
  const gradientBytes = weightBytes;
  const optimizerMomentBytes = weightBytes * 2;
  const safetyReserveBytes = weightBytes;
  const retainedBlockActivationBytes = (layers + 1) * sequence * hidden * bytesPerFloat;
  // Conservative scratch allowance for normalized states, Q/K/V, projections,
  // MLP intermediates, residuals and reverse-mode gradient buffers of one block.
  const peakBlockActivationBytes = 20 * sequence * hidden * bytesPerFloat;
  const attentionProbabilityBytes = heads * sequence * (sequence + 1) / 2 * bytesPerFloat;
  const logitsAndLossGradientBytes = 2 * sequence * vocabulary * bytesPerFloat;
  const components = [
    weightBytes, gradientBytes, optimizerMomentBytes, safetyReserveBytes,
    retainedBlockActivationBytes, peakBlockActivationBytes,
    attentionProbabilityBytes, logitsAndLossGradientBytes,
  ];
  const totalBytes = safeByteCount("total training memory", components.reduce((sum, value) => sum + value, 0));
  return {
    weightBytes: safeByteCount("weights", weightBytes),
    gradientBytes: safeByteCount("gradients", gradientBytes),
    optimizerMomentBytes: safeByteCount("AdamW moments", optimizerMomentBytes),
    safetyReserveBytes: safeByteCount("safety reserve", safetyReserveBytes),
    retainedBlockActivationBytes: safeByteCount("retained activations", retainedBlockActivationBytes),
    peakBlockActivationBytes: safeByteCount("peak block activations", peakBlockActivationBytes),
    attentionProbabilityBytes: safeByteCount("attention probabilities", attentionProbabilityBytes),
    logitsAndLossGradientBytes: safeByteCount("logits and loss gradient", logitsAndLossGradientBytes),
    totalBytes,
  };
}

export interface BersaInitializationOptions {
  readonly seed?: number;
  /** Safety ceiling for estimated weights + gradients + Adam moments + activations. */
  readonly maxEstimatedTrainingBytes?: number;
  readonly weightStandardDeviation?: number;
}

export interface BersaInitializationResult {
  readonly weights: DifferentiableBersaModelWeights;
  readonly parameterCount: number;
  readonly weightBytes: number;
  readonly estimatedTrainingBytes: number;
  readonly seed: number;
}

function createNormalGenerator(seed: number): () => number {
  let state = seed >>> 0 || 1;
  let spare: number | null = null;
  const uniform = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) + 0.5) / 4_294_967_296;
  };
  return () => {
    if (spare !== null) {
      const value = spare;
      spare = null;
      return value;
    }
    const radius = Math.sqrt(-2 * Math.log(uniform()));
    const angle = 2 * Math.PI * uniform();
    spare = radius * Math.sin(angle);
    return radius * Math.cos(angle);
  };
}

function createVariable(
  tape: GradientTape,
  rows: number,
  columns: number,
  fill: "zero" | "one" | "normal",
  random: () => number,
  standardDeviation: number,
): ADTensor {
  const values = new Float32Array(rows * columns);
  if (fill === "one") values.fill(1);
  else if (fill === "normal") {
    for (let index = 0; index < values.length; index += 1) {
      values[index] = random() * standardDeviation;
    }
  }
  return tape.variable(matrix(rows, columns, values));
}

function initializeBlock(
  tape: GradientTape,
  hidden: number,
  feedForward: number,
  random: () => number,
  standardDeviation: number,
): DifferentiableTransformerBlockWeights {
  const zero = (rows: number, columns: number) => createVariable(tape, rows, columns, "zero", random, standardDeviation);
  const normal = (rows: number, columns: number) => createVariable(tape, rows, columns, "normal", random, standardDeviation);
  const one = (rows: number, columns: number) => createVariable(tape, rows, columns, "one", random, standardDeviation);
  return {
    attentionNormScale: one(1, hidden),
    attentionNormBias: zero(1, hidden),
    queryWeights: normal(hidden, hidden),
    queryBias: zero(1, hidden),
    keyWeights: normal(hidden, hidden),
    keyBias: zero(1, hidden),
    valueWeights: normal(hidden, hidden),
    valueBias: zero(1, hidden),
    attentionOutputWeights: normal(hidden, hidden),
    attentionOutputBias: zero(1, hidden),
    feedForwardNormScale: one(1, hidden),
    feedForwardNormBias: zero(1, hidden),
    feedForwardUpWeights: normal(hidden, feedForward),
    feedForwardUpBias: zero(1, feedForward),
    feedForwardDownWeights: normal(feedForward, hidden),
    feedForwardDownBias: zero(1, hidden),
  };
}

export function initializeBersaModelWeights(
  config: BersaModelConfig,
  options: BersaInitializationOptions = {},
): BersaInitializationResult {
  validateBersaModelConfig(config);
  const seed = options.seed ?? 20261215;
  if (!Number.isSafeInteger(seed)) throw new Error("Initialization seed must be a safe integer.");
  const standardDeviation = options.weightStandardDeviation ?? 0.02;
  if (!(standardDeviation > 0) || !Number.isFinite(standardDeviation)) {
    throw new Error("Weight standard deviation must be a finite positive number.");
  }

  const breakdown = countBersaParameters(config);
  const memoryEstimate = estimateBersaTrainingMemory(config);
  const estimatedTrainingBytes = memoryEstimate.totalBytes;
  const maximum = options.maxEstimatedTrainingBytes ?? 1_073_741_824;
  if (!Number.isSafeInteger(maximum) || maximum <= 0) {
    throw new Error("Training memory ceiling must be a positive safe integer.");
  }
  if (estimatedTrainingBytes > maximum) {
    throw new Error(
      `Estimated training memory (${estimatedTrainingBytes} bytes) exceeds the configured safety ceiling (${maximum} bytes).`,
    );
  }

  const random = createNormalGenerator(seed);
  const tape = new GradientTape();
  const tokenEmbeddings = createVariable(
    tape, config.vocabularySize, config.hiddenSize, "normal", random, standardDeviation,
  );
  const positionEmbeddings = createVariable(
    tape, config.maximumSequenceLength, config.hiddenSize, "normal", random, standardDeviation,
  );
  const blocks = Array.from(
    { length: config.layerCount },
    () => initializeBlock(tape, config.hiddenSize, config.feedForwardSize, random, standardDeviation),
  );
  const finalNormScale = createVariable(tape, 1, config.hiddenSize, "one", random, standardDeviation);
  const finalNormBias = createVariable(tape, 1, config.hiddenSize, "zero", random, standardDeviation);

  return {
    weights: { tokenEmbeddings, positionEmbeddings, blocks, finalNormScale, finalNormBias },
    parameterCount: breakdown.total,
    weightBytes: breakdown.approximateFloat32WeightBytes,
    estimatedTrainingBytes,
    seed,
  };
}
