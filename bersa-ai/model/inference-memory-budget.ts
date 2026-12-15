/**
 * Conservative single-request inference memory preflight for BERSA-LM.
 *
 * Counts the fixed Float32 KV cache and scratch arrays allocated by the current
 * batch-1 runtime. The caller must add a measured reserve for activations,
 * logits, JS/runtime overhead and host services. This is not an RSS measurement.
 */
import { validateBersaModelConfig, type BersaModelConfig } from "./architecture";

export interface BersaInferenceMemoryEstimate {
  readonly keyValueCacheBytes: number;
  readonly attentionScratchBytes: number;
  readonly logitsBytes: number;
  readonly estimatedKnownBuffersBytes: number;
  readonly runtimeReserveBytes: number;
  readonly estimatedPeakBytes: number;
  readonly sequenceLength: number;
  readonly batchSize: 1;
}

export function estimateBersaInferenceMemory(
  config: BersaModelConfig,
  options: {
    readonly sequenceLength: number;
    readonly runtimeReserveBytes: number;
  },
): BersaInferenceMemoryEstimate {
  validateBersaModelConfig(config);
  const { sequenceLength, runtimeReserveBytes } = options;
  if (!Number.isSafeInteger(sequenceLength) || sequenceLength <= 0
    || sequenceLength > config.maximumSequenceLength) {
    throw new Error("Inference sequence length must be within the configured BERSA context window.");
  }
  if (!Number.isSafeInteger(runtimeReserveBytes) || runtimeReserveBytes <= 0) {
    throw new Error("Inference runtime reserve must be a positive safe integer.");
  }

  // Each layer stores keys and values for every context position, in Float32.
  const keyValueCacheBytes = 2 * config.layerCount * config.maximumSequenceLength
    * config.hiddenSize * Float32Array.BYTES_PER_ELEMENT;
  // Each layer stores one score and one probability per context position.
  const attentionScratchBytes = 2 * config.layerCount * config.maximumSequenceLength
    * Float32Array.BYTES_PER_ELEMENT;
  // One final vocabulary-sized logits vector is retained between decode steps.
  const logitsBytes = config.vocabularySize * Float32Array.BYTES_PER_ELEMENT;
  const estimatedKnownBuffersBytes = keyValueCacheBytes + attentionScratchBytes + logitsBytes;
  const estimatedPeakBytes = estimatedKnownBuffersBytes + runtimeReserveBytes;

  if (![keyValueCacheBytes, attentionScratchBytes, logitsBytes, estimatedPeakBytes]
    .every(Number.isSafeInteger)) {
    throw new Error("BERSA inference memory estimate exceeds safe integer limits.");
  }

  return {
    keyValueCacheBytes,
    attentionScratchBytes,
    logitsBytes,
    estimatedKnownBuffersBytes,
    runtimeReserveBytes,
    estimatedPeakBytes,
    sequenceLength,
    batchSize: 1,
  };
}

export function assertBersaInferenceFitsMemoryBudget(
  estimate: BersaInferenceMemoryEstimate,
  availableMemoryBytes: number,
): void {
  if (!Number.isSafeInteger(availableMemoryBytes) || availableMemoryBytes <= 0) {
    throw new Error("Available inference memory budget must be a positive safe integer.");
  }
  if (estimate.estimatedPeakBytes > availableMemoryBytes) {
    throw new Error(
      `BERSA inference requires an estimated ${estimate.estimatedPeakBytes} bytes, exceeding the configured ${availableMemoryBytes}-byte memory budget.`,
    );
  }
}
