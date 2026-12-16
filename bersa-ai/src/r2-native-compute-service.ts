/**
 * Composes the private native compute service from BERSA-owned R2 artifacts.
 *
 * This factory is intended for a dedicated compute deployment with an explicit
 * memory budget. It is not imported by the public application Worker by default.
 */
import type { BersaActiveRuntimeLoadOptions } from "../model/active-model-loader";
import type { BersaR2Bucket } from "../model/cloudflare-r2-store";
import { BersaNativeEngineManager } from "./native-engine-manager";
import { createBersaNativeComputeHandler } from "./native-compute-handler";

export interface BersaR2NativeComputeServiceOptions {
  readonly bucket: BersaR2Bucket;
  readonly model: BersaActiveRuntimeLoadOptions;
  readonly maximumRequestBytes?: number;
  readonly maximumMessages?: number;
  readonly maximumMessageCharacters?: number;
  readonly maximumTokens?: number;
  /** Required by remote deployments that expose the HTTPS OpenAI-compatible routes. */
  readonly internalToken?: string;
  readonly modelId?: string;
}

export interface BersaR2NativeComputeService {
  readonly fetch: (request: Request) => Promise<Response>;
  readonly manager: BersaNativeEngineManager;
}

/**
 * Lazily loads only a registered, validated active model from the supplied R2
 * bucket. The model's configured host-memory preflight must be explicit.
 */
export function createBersaR2NativeComputeService(
  options: BersaR2NativeComputeServiceOptions,
): BersaR2NativeComputeService {
  if (!options.model.registryControlPlane) {
    throw new Error("A PostgreSQL BERSA model registry control plane is required for R2 inference.");
  }
  if (!Number.isSafeInteger(options.model.availableMemoryBytes)
    || options.model.availableMemoryBytes <= 0) {
    throw new Error("An explicit positive compute-host memory budget is required for native BERSA model loading.");
  }
  const manager = new BersaNativeEngineManager();
  const ensureReady = async (): Promise<void> => {
    await manager.loadFromR2(options.bucket, options.model);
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
