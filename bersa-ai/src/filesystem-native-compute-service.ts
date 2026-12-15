/**
 * Local-disk deployment entry point for the BERSA native compute host.
 *
 * Import this module only from the private Node.js/Bun server process. It is
 * intentionally separate from the public Worker and browser bundles.
 */
import type { BersaActiveRuntimeLoadOptions } from "../model/active-model-loader";
import { createBersaFilesystemArtifactStore } from "../model/filesystem-artifact-store";
import type { BersaNativeComputeService } from "./native-compute-service";
import { createBersaNativeComputeService } from "./native-compute-service";

export interface BersaFilesystemNativeComputeServiceOptions {
  readonly rootDirectory: string;
  readonly model: BersaActiveRuntimeLoadOptions;
  readonly maximumRequestBytes?: number;
  readonly maximumMessages?: number;
  readonly maximumMessageCharacters?: number;
  readonly maximumTokens?: number;
}

/** Creates the native service using BERSA-owned persistent local disk. */
export function createBersaFilesystemNativeComputeService(
  options: BersaFilesystemNativeComputeServiceOptions,
): BersaNativeComputeService {
  const store = createBersaFilesystemArtifactStore({ rootDirectory: options.rootDirectory });
  return createBersaNativeComputeService({
    store,
    model: options.model,
    ...(options.maximumRequestBytes !== undefined ? { maximumRequestBytes: options.maximumRequestBytes } : {}),
    ...(options.maximumMessages !== undefined ? { maximumMessages: options.maximumMessages } : {}),
    ...(options.maximumMessageCharacters !== undefined ? { maximumMessageCharacters: options.maximumMessageCharacters } : {}),
    ...(options.maximumTokens !== undefined ? { maximumTokens: options.maximumTokens } : {}),
  });
}
