/**
 * Conservative preflight for loading native BERSA weights in constrained runtimes.
 * This is a planning guard, not a measurement of the host real free memory.
 * It accounts for resident Float32 weights, one quantized tensor plus its
 * fetched shard, tokenizer bytes and an explicit runtime-overhead reserve.
 */
import { countBersaParameters, validateBersaModelConfig, type BersaModelConfig } from "./architecture";
import { estimateBersaInferenceMemory } from "./inference-memory-budget";

export interface BersaLoadMemoryEstimate {
  readonly float32WeightsBytes: number;
  readonly maximumTensorBytes: number;
  readonly tokenizerBytes: number;
  readonly runtimeReserveBytes: number;
  readonly inferenceWorkspaceBytes: number;
  readonly estimatedLoadPeakBytes: number;
  readonly estimatedInferencePeakBytes: number;
  readonly estimatedPeakBytes: number;
}

export function estimateBersaModelLoadMemory(
  config: BersaModelConfig,
  options: { maximumTensorArtifactBytes: number; tokenizerBytes: number; runtimeReserveBytes?: number },
): BersaLoadMemoryEstimate {
  validateBersaModelConfig(config);
  const { maximumTensorArtifactBytes, tokenizerBytes } = options;
  const runtimeReserveBytes = options.runtimeReserveBytes ?? 64 * 1024 * 1024;
  for (const [name, value] of Object.entries({ maximumTensorArtifactBytes, tokenizerBytes, runtimeReserveBytes })) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${name} must be a non-negative safe integer.`);
  }
  if (maximumTensorArtifactBytes === 0 || runtimeReserveBytes === 0) {
    throw new Error("Tensor loading limit and runtime reserve must be positive.");
  }
  const float32WeightsBytes = countBersaParameters(config).approximateFloat32WeightBytes;
  // During loading, the fetched shard and assembled quantized tensor can coexist.
  const estimatedLoadPeakBytes = float32WeightsBytes
    + maximumTensorArtifactBytes * 2 + tokenizerBytes + runtimeReserveBytes;
  // After loading, weights and tokenizer remain resident while the full-context
  // KV cache, attention scratch and logits are allocated for inference.
  const inferenceWorkspaceBytes = estimateBersaInferenceMemory(config, {
    sequenceLength: config.maximumSequenceLength,
    runtimeReserveBytes,
  }).estimatedKnownBuffersBytes;
  const estimatedInferencePeakBytes = float32WeightsBytes
    + tokenizerBytes + inferenceWorkspaceBytes + runtimeReserveBytes;
  const estimatedPeakBytes = Math.max(estimatedLoadPeakBytes, estimatedInferencePeakBytes);
  if (![estimatedLoadPeakBytes, inferenceWorkspaceBytes, estimatedInferencePeakBytes, estimatedPeakBytes]
    .every(Number.isSafeInteger)) {
    throw new Error("Estimated BERSA load and inference memory exceeds safe integer limits.");
  }
  return {
    float32WeightsBytes,
    maximumTensorBytes: maximumTensorArtifactBytes,
    tokenizerBytes,
    runtimeReserveBytes,
    inferenceWorkspaceBytes,
    estimatedLoadPeakBytes,
    estimatedInferencePeakBytes,
    estimatedPeakBytes,
  };
}

/** Fail closed unless an explicitly supplied host budget covers the estimate. */
export function assertBersaModelLoadFitsMemoryBudget(estimate: BersaLoadMemoryEstimate, availableMemoryBytes: number): void {
  if (!Number.isSafeInteger(availableMemoryBytes) || availableMemoryBytes <= 0) {
    throw new Error("Available memory budget must be a positive safe integer.");
  }
  if (estimate.estimatedPeakBytes > availableMemoryBytes) {
    throw new Error(`BERSA model loading requires an estimated ${estimate.estimatedPeakBytes} bytes, exceeding the configured ${availableMemoryBytes}-byte memory budget.`);
  }
}