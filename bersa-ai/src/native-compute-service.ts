/**
 * Storage-neutral composition for a BERSA-owned native inference service.
 *
 * The compute host supplies its own artifact store (local disk, R2, or another
 * BERSA-controlled store). This factory never selects or downloads a model.
 */
import type { BersaActiveRuntimeLoadOptions } from "../model/active-model-loader";
import type { BersaArtifactStore } from "../model/artifact-store";
import { BersaNativeEngineManager } from "./native-engine-manager";
import { createBersaNativeComputeHandler } from "./native-compute-handler";

export interface BersaNativeComputeServiceOptions {
  readonly store: BersaArtifactStore;
  readonly model: Omit<BersaActiveRuntimeLoadOptions, "availableMemoryBytes"> & {
    readonly availableMemoryBytes?: number;
  };
  readonly maximumRequestBytes?: number;
  readonly maximumMessages?: number;
  readonly maximumMessageCharacters?: number;
  readonly maximumTokens?: number;
  /** Required by remote deployments that expose the HTTPS OpenAI-compatible routes. */
  readonly internalToken?: string;
  readonly modelId?: string;
  /** Re-measured immediately before lazy model loading on a real compute host. */
  readonly measureAvailableMemoryBytes?: () => Promise<number>;
}

export interface BersaNativeComputeService {
  readonly fetch: (request: Request) => Promise<Response>;
  readonly manager: BersaNativeEngineManager;
}

/**
 * Builds a lazy compute service. A validated active artifact is loaded only
 * when health or chat is requested, after the host memory budget is checked.
 */
export function createBersaNativeComputeService(
  options: BersaNativeComputeServiceOptions,
): BersaNativeComputeService {
  if (!options.model.registryControlPlane) {
    throw new Error("A PostgreSQL BERSA model registry control plane is required for native inference.");
  }
  if (!options.measureAvailableMemoryBytes
    && (!Number.isSafeInteger(options.model.availableMemoryBytes)
      || options.model.availableMemoryBytes! <= 0)) {
    throw new Error("An explicit compute-host memory budget is required for native BERSA model loading unless a live memory sampler is configured.");
  }
  const manager = new BersaNativeEngineManager();
  const ensureReady = async (): Promise<void> => {
    // Once the validated model is resident, do not let later host-memory
    // fluctuations make an already loaded runtime appear unavailable.
    if (manager.status().state === "ready") return;
    const availableMemoryBytes = options.measureAvailableMemoryBytes
      ? await options.measureAvailableMemoryBytes()
      : options.model.availableMemoryBytes;
    if (typeof availableMemoryBytes !== "number"
      || !Number.isSafeInteger(availableMemoryBytes) || availableMemoryBytes <= 0) {
      throw new Error("A positive compute-host memory measurement is required before BERSA model loading.");
    }
    await manager.loadFromStore(options.store, {
      ...options.model,
      availableMemoryBytes,
    });
  };
  const fetch = createBersaNativeComputeHandler({
    manager,
    ensureReady,
    ...(options.maximumRequestBytes !== undefined ? { maximumRequestBytes: options.maximumRequestBytes } : {}),
    ...(options.maximumMessages !== undefined ? { maximumMessages: options.maximumMessages } : {}),
    ...(options.maximumMessageCharacters !== undefined ? { maximumMessageCharacters: options.maximumMessageCharacters } : {}),
    ...(options.maximumTokens !== undefined ? { maximumTokens: options.maximumTokens } : {}),
    ...(options.internalToken !== undefined ? { internalToken: options.internalToken } : {}),
    ...(options.modelId !== undefined ? { modelId: options.modelId } : {}),
  });
  return { fetch, manager };
}
