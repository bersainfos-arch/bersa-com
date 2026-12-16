/**
 * Production composition for a BERSA-controlled Node/Bun inference host.
 *
 * Uses private local disk, the authoritative PostgreSQL model registry and
 * live host-memory measurement. No Cloudflare inference binding or external
 * model API is selected. The caller must bind the returned handler only to
 * a private listener/network and provision the required environment.
 */
import type { BersaActiveRuntimeLoadOptions } from "../model/active-model-loader";
import { getServerBersaModelRegistry } from "../model/supabase-model-registry.server";
import { measureBersaNodeAvailableMemoryBytes } from "./node-memory-budget.server";
import {
  createBersaFilesystemNativeComputeService,
  type BersaFilesystemNativeComputeServiceOptions,
} from "./filesystem-native-compute-service.server";
import type { BersaNativeComputeService } from "./native-compute-service";

export type BersaLMPrivateHostOptions = Omit<
  BersaFilesystemNativeComputeServiceOptions,
  "rootDirectory" | "internalToken" | "measureAvailableMemoryBytes" | "model"
> & {
  readonly model: Omit<BersaActiveRuntimeLoadOptions, "availableMemoryBytes" | "registryControlPlane">;
};

/**
 * Creates, but does not listen on a network port or deploy, the private BERSA-LM
 * service. Requires BERSA_MODEL_ARTIFACTS_DIR and a >=32-character internal
 * bearer secret in BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN.
 */
export function createBersaLMPrivateHostService(
  options: BersaLMPrivateHostOptions,
): BersaNativeComputeService {
  const rootDirectory = process.env["BERSA_MODEL_ARTIFACTS_DIR"]?.trim();
  if (!rootDirectory || !rootDirectory.startsWith("/")) {
    throw new Error("BERSA_MODEL_ARTIFACTS_DIR must be an absolute private-host path.");
  }
  const internalToken = process.env["BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN"]?.trim();
  if (!internalToken || internalToken.length < 32) {
    throw new Error("BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN must contain at least 32 characters.");
  }
  if (options.model.modelName !== options.model.config.name) {
    throw new Error("BERSA private host model name must match its architecture configuration.");
  }

  const serviceOptions: BersaFilesystemNativeComputeServiceOptions = {
    ...options,
    rootDirectory,
    internalToken,
    measureAvailableMemoryBytes: measureBersaNodeAvailableMemoryBytes,
    model: {
      ...options.model,
      registryControlPlane: getServerBersaModelRegistry(),
    },
  };
  return createBersaFilesystemNativeComputeService(serviceOptions);
}
