/**
 * Browser bootstrap for the BERSA-owned language model.
 *
 * Public GitHub artifacts are read-only; no GitHub token, external inference
 * API, R2 bucket, Supabase storage, or separate model server is required.
 * A real, validated active model version must exist in the repository before
 * this loader can return a provider.
 */
import { BERSA_110M_CONFIG } from "../model/architecture";
import type { BersaActiveRuntimeLoadOptions } from "../model/active-model-loader";
import { BersaNativeEngineManager } from "./native-engine-manager";
import {
  createBersaGitHubArtifactStore,
  type BersaGitHubArtifactStoreOptions,
} from "./github-artifact-store";
import type { BersaProvider } from "./types";

const MIB = 1024 * 1024;

export interface BersaBrowserEngineOptions {
  readonly repository: BersaGitHubArtifactStoreOptions;
  /** Explicit conservative budget supplied by the host after device checks. */
  readonly availableMemoryBytes: number;
  readonly maximumArtifactBytes?: number;
  readonly maximumTensorArtifactBytes?: number;
  readonly maximumFloat32WeightBytes?: number;
  readonly maximumWeightBytes?: number;
  readonly maximumNewTokens?: number;
  readonly runtimeReserveBytes?: number;
}

export interface BersaBrowserEngine {
  load(): Promise<{ versionId: string; provider: BersaProvider }>;
  provider(): BersaProvider;
  status(): ReturnType<BersaNativeEngineManager["status"]>;
  unload(): Promise<void>;
}

/**
 * Creates a lazy browser engine. No network request is made until load() is
 * explicitly called by the user-facing application.
 */
export function createBersaBrowserEngine(
  options: BersaBrowserEngineOptions,
): BersaBrowserEngine {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("BERSA-LM browser inference must be initialized in a browser.");
  }
  if (!Number.isSafeInteger(options.availableMemoryBytes) || options.availableMemoryBytes <= 0) {
    throw new Error("A positive, explicit browser memory budget is required before loading BERSA-LM.");
  }

  const maximumArtifactBytes = options.maximumArtifactBytes ?? 160 * MIB;
  const maximumTensorArtifactBytes = options.maximumTensorArtifactBytes ?? 32 * MIB;
  const maximumFloat32WeightBytes = options.maximumFloat32WeightBytes ?? 512 * MIB;
  const maximumWeightBytes = options.maximumWeightBytes ?? 512 * MIB;
  const maximumNewTokens = options.maximumNewTokens ?? 512;
  const runtimeReserveBytes = options.runtimeReserveBytes ?? 128 * MIB;

  for (const [name, value] of Object.entries({
    maximumArtifactBytes,
    maximumTensorArtifactBytes,
    maximumFloat32WeightBytes,
    maximumWeightBytes,
    maximumNewTokens,
    runtimeReserveBytes,
  })) {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new Error(`${name} must be a positive safe integer.`);
    }
  }
  if (maximumTensorArtifactBytes > 64 * MIB) {
    throw new Error("A BERSA tensor artifact limit cannot exceed the GitHub reader's 64 MiB ceiling.");
  }
  if (maximumArtifactBytes < maximumTensorArtifactBytes) {
    throw new Error("The total artifact budget cannot be smaller than the tensor artifact budget.");
  }
  if (maximumFloat32WeightBytes > maximumWeightBytes) {
    throw new Error("The Float32 artifact budget cannot exceed the runtime weight budget.");
  }

  const store = createBersaGitHubArtifactStore({
    ...options.repository,
    maximumObjectBytes: Math.min(maximumTensorArtifactBytes, 64 * MIB),
  });
  const manager = new BersaNativeEngineManager();

  const loadOptions: BersaActiveRuntimeLoadOptions = {
    modelName: BERSA_110M_CONFIG.name,
    config: BERSA_110M_CONFIG,
    availableMemoryBytes: options.availableMemoryBytes,
    runtimeReserveBytes,
    maximumTokenizerBytes: 16 * MIB,
    artifacts: {
      prefix: "resolved-from-active-version",
      maximumArtifactBytes,
      maximumTensorArtifactBytes,
      maximumFloat32WeightBytes,
    },
    runtime: {
      maximumWeightBytes,
      maximumNewTokens,
      maximumConcurrentRequests: 1,
    },
  };

  return {
    async load() {
      const loaded = await manager.loadFromStore(store, loadOptions);
      return { versionId: loaded.versionId, provider: loaded.provider };
    },
    provider: () => manager.provider(),
    status: () => manager.status(),
    unload: () => manager.unload(),
  };
}
