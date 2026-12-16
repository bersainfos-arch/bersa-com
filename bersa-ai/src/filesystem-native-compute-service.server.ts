/**
 * BERSA-controlled Node/Bun compute-host composition using private local disk.
 *
 * Supply the authoritative model registry control plane in model options.
 * No Cloudflare binding or third-party inference provider is used.
 */
import { createBersaFilesystemArtifactStore } from "../model/filesystem-artifact-store.server";
import type { BersaNativeComputeServiceOptions, BersaNativeComputeService } from "./native-compute-service";
import { createBersaNativeComputeService } from "./native-compute-service";

export interface BersaFilesystemNativeComputeServiceOptions
  extends Omit<BersaNativeComputeServiceOptions, "store"> {
  readonly rootDirectory: string;
}

export function createBersaFilesystemNativeComputeService(
  options: BersaFilesystemNativeComputeServiceOptions,
): BersaNativeComputeService {
  const store = createBersaFilesystemArtifactStore({ rootDirectory: options.rootDirectory });
  const { rootDirectory: _rootDirectory, ...serviceOptions } = options;
  return createBersaNativeComputeService({ ...serviceOptions, store });
}
