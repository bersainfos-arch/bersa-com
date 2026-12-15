/**
 * Conservative planning estimate for one-example BERSA-LM Adafactor training.
 * This is a preflight model, not a measurement of the JavaScript runtime heap.
 */
import { countBersaParameters, type BersaModelConfig } from "./architecture";

export const BERSA_TRAINING_MEMORY_LIMIT_BYTES = 1_073_741_824;
const MIB = 1024 * 1024;
const RUNTIME_RESERVE_BYTES = 64 * MIB;

export interface BersaTrainingMemoryPlan {
  readonly budgetBytes: number;
  readonly sequenceLength: number;
  readonly weightsBytes: number;
  readonly gradientsBytes: number;
  readonly optimizerBytes: number;
  readonly logitsBytes: number;
  readonly logitsGradientBytes: number;
  readonly attentionWorkspaceBytes: number;
  readonly checkpointedActivationBytes: number;
  readonly checkpointBytes: number;
  readonly checkpointPeakBytes: number;
  readonly runtimeReserveBytes: number;
  readonly estimatedPeakBytes: number;
  readonly fits: boolean;
}

/** Estimates factored Adafactor state from the model's matrix/vector shapes. */
function estimateAdafactorBytes(config: BersaModelConfig): number {
  const d = config.hiddenSize;
  const f = config.feedForwardSize;
  const matrixRowsAndColumns = config.vocabularySize + d
    + config.maximumSequenceLength + d
    + config.layerCount * (4 * (d + d) + (d + f) + (f + d));
  const vectorParameters = config.layerCount * (5 * d + f + 4 * d) + 2 * d;
  return (matrixRowsAndColumns + vectorParameters) * Float32Array.BYTES_PER_ELEMENT;
}

export function estimateBersaAdafactorTrainingMemory(
  config: BersaModelConfig,
  sequenceLength: number,
  budgetBytes = BERSA_TRAINING_MEMORY_LIMIT_BYTES,
): BersaTrainingMemoryPlan {
  if (!Number.isSafeInteger(sequenceLength) || sequenceLength < 1
    || sequenceLength > config.maximumSequenceLength) {
    throw new Error("Training sequence length is outside the model context.");
  }
  if (!Number.isSafeInteger(budgetBytes) || budgetBytes <= 0) {
    throw new Error("Training memory budget must be a positive safe integer.");
  }
  const weightsBytes = countBersaParameters(config).approximateFloat32WeightBytes;
  const gradientsBytes = weightsBytes;
  const optimizerBytes = estimateAdafactorBytes(config);
  const logitsBytes = sequenceLength * config.vocabularySize * Float32Array.BYTES_PER_ELEMENT;
  const logitsGradientBytes = logitsBytes;
  const attentionWorkspaceBytes = config.layerCount * config.attentionHeadCount
    * sequenceLength * sequenceLength * Float32Array.BYTES_PER_ELEMENT;
  // Allow eight hidden-width activation planes per layer for recomputation/backward workspaces.
  const checkpointedActivationBytes = config.layerCount * sequenceLength
    * config.hiddenSize * Float32Array.BYTES_PER_ELEMENT * 8;
  const trainingPeakBytes = weightsBytes + gradientsBytes + optimizerBytes
    + logitsBytes + logitsGradientBytes + attentionWorkspaceBytes
    + checkpointedActivationBytes + RUNTIME_RESERVE_BYTES;
  // A checkpoint contains model weights and Adafactor statistics. Add 1 MiB
  // for tensor descriptors and metadata; the session store must not clone it.
  const checkpointBytes = weightsBytes + optimizerBytes + MIB;
  const checkpointPeakBytes = weightsBytes + optimizerBytes + checkpointBytes + RUNTIME_RESERVE_BYTES;
  const estimatedPeakBytes = Math.max(trainingPeakBytes, checkpointPeakBytes);
  return {
    budgetBytes, sequenceLength, weightsBytes, gradientsBytes, optimizerBytes,
    logitsBytes, logitsGradientBytes, attentionWorkspaceBytes,
    checkpointedActivationBytes, checkpointBytes, checkpointPeakBytes,
    runtimeReserveBytes: RUNTIME_RESERVE_BYTES,
    estimatedPeakBytes, fits: estimatedPeakBytes <= budgetBytes,
  };
}

/** Finds the largest context that passes the configured preflight budget. */
export function planBersaAdafactorSequenceLength(
  config: BersaModelConfig,
  budgetBytes = BERSA_TRAINING_MEMORY_LIMIT_BYTES,
): BersaTrainingMemoryPlan {
  for (let length = config.maximumSequenceLength; length >= 1; length -= 1) {
    const plan = estimateBersaAdafactorTrainingMemory(config, length, budgetBytes);
    if (plan.fits) return plan;
  }
  return estimateBersaAdafactorTrainingMemory(config, 1, budgetBytes);
}
