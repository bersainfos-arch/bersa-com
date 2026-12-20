/**
 * BERSA model runtime factory.
 * Connects the versioned INT8 artifact store to the bounded native runtime.
 */
import type { BersaModelConfig } from "./architecture.ts";
import type { BersaArtifactStore } from "./artifact-store.ts";
import { loadBersaModelWeightsFromArtifacts } from "./artifact-model-loader.ts";
import {
  BersaModelRuntime,
  type BersaRuntimeOptions,
} from "./runtime.ts";

export interface BersaRuntimeArtifactOptions {
  readonly prefix: string;
  readonly maximumArtifactBytes: number;
  readonly maximumTensorArtifactBytes: number;
  readonly maximumFloat32WeightBytes: number;
  /** Exact authenticated manifest bytes supplied by the active-version loader. */
  readonly manifestBytes?: Uint8Array;
  readonly maximumConcurrentTensors?: number;
}

/**
 * Loads a BERSA-owned model artifact under explicit memory limits, then
 * creates the bounded inference runtime. No external AI API is contacted.
 */
export async function loadBersaRuntimeFromArtifacts(
  store: BersaArtifactStore,
  config: BersaModelConfig,
  artifactOptions: BersaRuntimeArtifactOptions,
  runtimeOptions: BersaRuntimeOptions,
): Promise<BersaModelRuntime> {
  if (artifactOptions.maximumFloat32WeightBytes > runtimeOptions.maximumWeightBytes) {
    throw new Error("Artifact Float32 limit cannot exceed the runtime weight memory budget.");
  }
  const weights = await loadBersaModelWeightsFromArtifacts(store, config, {
    prefix: artifactOptions.prefix,
    maximumTotalBytes: artifactOptions.maximumArtifactBytes,
    maximumTensorBytes: artifactOptions.maximumTensorArtifactBytes,
    maximumFloat32WeightBytes: artifactOptions.maximumFloat32WeightBytes,
    ...(artifactOptions.manifestBytes ? { manifestBytes: artifactOptions.manifestBytes } : {}),
    ...(artifactOptions.maximumConcurrentTensors !== undefined
      ? { maximumConcurrentTensors: artifactOptions.maximumConcurrentTensors } : {}),
  });
  return new BersaModelRuntime(config, weights, runtimeOptions);
}
