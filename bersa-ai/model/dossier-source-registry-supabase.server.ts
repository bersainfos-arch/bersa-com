/**
 * Trusted server entry point for persisting BERSA-LM source discovery metadata.
 *
 * This module is intentionally not an HTTP route. A protected administrative
 * caller must explicitly invoke it after configuring the dedicated private
 * BERSA_AI_STORAGE_BUCKET. Discovery remains metadata-only and all candidates
 * stay ineligible for training pending human rights review.
 */
import { getBersaServerSupabaseArtifactStore } from "./supabase-artifact-store.server";
import {
  syncBersaDossierSourcesToRegistry,
  type BersaDossierRegistrySyncOptions,
  type BersaDossierRegistrySyncResult,
} from "./dossier-source-registry-sync";
import type { BersaCandidateRegistryOptions } from "./source-candidate-registry";

export async function syncBersaDossierSourcesToSupabaseRegistry(
  registryOptions: BersaCandidateRegistryOptions,
  options: BersaDossierRegistrySyncOptions = {},
): Promise<readonly BersaDossierRegistrySyncResult[]> {
  // Resolve the dedicated store before any discovery/network activity. Missing
  // configuration therefore fails closed without contacting source providers.
  const store = getBersaServerSupabaseArtifactStore();
  return syncBersaDossierSourcesToRegistry(store, registryOptions, options);
}
