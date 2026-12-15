/**
 * Server-side BERSA native compute composition backed by Supabase Storage.
 * Supply a server-authorized bucket client; never pass a service-role key to
 * browser code. Supabase stores artifacts, while this handler performs compute.
 */
import type { BersaActiveRuntimeLoadOptions } from "../model/active-model-loader";
import { createBersaSupabaseArtifactStore, type BersaSupabaseStorageBucket } from "../model/supabase-artifact-store";
import type { BersaNativeComputeService } from "./native-compute-service";
import { createBersaNativeComputeService } from "./native-compute-service";
import { getServerBersaModelRegistry } from "../model/supabase-model-registry.server";

export interface BersaSupabaseNativeComputeServiceOptions {
  readonly bucket: BersaSupabaseStorageBucket;
  readonly prefix?: string;
  readonly model: BersaActiveRuntimeLoadOptions;
  readonly maximumRequestBytes?: number;
  readonly maximumMessages?: number;
  readonly maximumMessageCharacters?: number;
  readonly maximumTokens?: number;
}

export function createBersaSupabaseNativeComputeService(
  options: BersaSupabaseNativeComputeServiceOptions,
): BersaNativeComputeService {
  const store = createBersaSupabaseArtifactStore({
    bucket: options.bucket,
    ...(options.prefix !== undefined ? { prefix: options.prefix } : {}),
  });
  return createBersaNativeComputeService({
    store,
    model: {
      ...options.model,
      // PostgreSQL is the authoritative active-version source for this
      // trusted server composition. Never fall back to the Storage pointer.
      registryControlPlane: options.model.registryControlPlane ?? getServerBersaModelRegistry(),
    },
    ...(options.maximumRequestBytes !== undefined ? { maximumRequestBytes: options.maximumRequestBytes } : {}),
    ...(options.maximumMessages !== undefined ? { maximumMessages: options.maximumMessages } : {}),
    ...(options.maximumMessageCharacters !== undefined ? { maximumMessageCharacters: options.maximumMessageCharacters } : {}),
    ...(options.maximumTokens !== undefined ? { maximumTokens: options.maximumTokens } : {}),
  });
}
