/**
 * Evidence-based preflight for a BERSA-owned compute host.
 *
 * Resource values must come from the host operator's actual measurements.
 * This module estimates requirements; it never claims to measure hardware,
 * provisions a server, or enables an inference endpoint.
 */
import type { BersaModelConfig } from "./architecture";
import { estimateBersaTrainingMemory } from "./initialize";
import { estimateBersaModelLoadMemory } from "./load-memory-budget";

export interface BersaComputeHostMeasurements {
  /** Measured memory available to the BERSA process, not total installed RAM. */
  readonly availableMemoryBytes: number;
  /** Measured free disk space on the model/checkpoint volume. */
  readonly freeDiskBytes: number;
  /** Logical CPU cores available to the process. */
  readonly logicalCpuCores: number;
  /** Required free disk for corpus, checkpoints, artifacts and operational reserve. */
  readonly requiredDiskBytes: number;
}

export interface BersaComputeHostPreflightOptions {
  readonly config: BersaModelConfig;
  readonly measurements: BersaComputeHostMeasurements;
  /** Candidate artifact bounds, required to estimate inference loading. */
  readonly maximumTensorArtifactBytes: number;
  readonly tokenizerBytes: number;
  readonly runtimeReserveBytes?: number;
}

export interface BersaComputeHostPreflight {
  readonly trainingMemoryRequiredBytes: number;
  readonly inferenceMemoryRequiredBytes: number;
  readonly availableMemoryBytes: number;
  readonly freeDiskBytes: number;
  readonly requiredDiskBytes: number;
  readonly logicalCpuCores: number;
  readonly trainingMemoryFits: boolean;
  readonly inferenceMemoryFits: boolean;
  readonly storageFits: boolean;
  readonly canTrain: boolean;
  readonly canLoadModel: boolean;
  /** True until a measured throughput benchmark exists for this exact host/runtime. */
  readonly trainingPerformanceVerified: false;
  readonly inferencePerformanceVerified: false;
  readonly warnings: readonly string[];
  readonly blockers: readonly string[];
}

/**
 * Evaluates measured resources against conservative BERSA training and
 * inference estimates. CPU-only hosts remain eligible; performance is not
 * inferred from core count and must be benchmarked separately.
 */
export function assessBersaComputeHost(
  options: BersaComputeHostPreflightOptions,
): BersaComputeHostPreflight {
  const { measurements } = options;
  for (const [name, value] of Object.entries({
    availableMemoryBytes: measurements.availableMemoryBytes,
    freeDiskBytes: measurements.freeDiskBytes,
    requiredDiskBytes: measurements.requiredDiskBytes,
    logicalCpuCores: measurements.logicalCpuCores,
    maximumTensorArtifactBytes: options.maximumTensorArtifactBytes,
    tokenizerBytes: options.tokenizerBytes,
    runtimeReserveBytes: options.runtimeReserveBytes ?? 64 * 1024 * 1024,
  })) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(`${name} must be a non-negative safe integer from host measurements or artifact metadata.`);
    }
  }
  if (measurements.availableMemoryBytes === 0 || measurements.logicalCpuCores === 0
    || measurements.requiredDiskBytes === 0 || options.maximumTensorArtifactBytes === 0
    || options.tokenizerBytes === 0) {
    throw new Error("Available memory, CPU cores, required disk and tensor artifact limit must be positive.");
  }

  const runtimeReserveBytes = options.runtimeReserveBytes ?? 64 * 1024 * 1024;
  // Tokenizer construction and runtime allocations coexist with the model
  // trainer; include both in the host gate, not only in inference loading.
  const trainingMemoryRequiredBytes = estimateBersaTrainingMemory(options.config).totalBytes
    + options.tokenizerBytes + runtimeReserveBytes;
  const inferenceMemoryRequiredBytes = estimateBersaModelLoadMemory(options.config, {
    maximumTensorArtifactBytes: options.maximumTensorArtifactBytes,
    tokenizerBytes: options.tokenizerBytes,
    runtimeReserveBytes,
  }).estimatedPeakBytes;
  if (!Number.isSafeInteger(trainingMemoryRequiredBytes)) {
    throw new Error("Estimated BERSA training memory exceeds safe integer limits.");
  }
  const trainingMemoryFits = trainingMemoryRequiredBytes <= measurements.availableMemoryBytes;
  const inferenceMemoryFits = inferenceMemoryRequiredBytes <= measurements.availableMemoryBytes;
  const storageFits = measurements.freeDiskBytes >= measurements.requiredDiskBytes;
  const blockers: string[] = [];
  const warnings: string[] = [
    "CPU/GPU throughput has not been benchmarked on this host; memory and disk fit do not establish practical training duration.",
    "Inference latency and sustained-load capacity have not been benchmarked on this host.",
  ];
  if (!trainingMemoryFits) blockers.push("Insufficient measured memory for the configured training workload.");
  if (!inferenceMemoryFits) blockers.push("Insufficient measured memory to load the candidate model for inference.");
  if (!storageFits) blockers.push("Insufficient measured disk space for corpus, checkpoints, artifacts and reserve.");

  return {
    trainingMemoryRequiredBytes,
    inferenceMemoryRequiredBytes,
    availableMemoryBytes: measurements.availableMemoryBytes,
    freeDiskBytes: measurements.freeDiskBytes,
    requiredDiskBytes: measurements.requiredDiskBytes,
    logicalCpuCores: measurements.logicalCpuCores,
    trainingMemoryFits,
    inferenceMemoryFits,
    storageFits,
    canTrain: trainingMemoryFits && storageFits,
    canLoadModel: inferenceMemoryFits && storageFits,
    trainingPerformanceVerified: false,
    inferencePerformanceVerified: false,
    warnings,
    blockers,
  };
}
