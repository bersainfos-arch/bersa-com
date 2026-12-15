/**
 * Sequential discovery-to-registry orchestration for BERSA-LM.
 *
 * Persists bibliographic leads dossier by dossier. It never retrieves full text,
 * grants rights, or marks a candidate eligible for training. Re-running is safe:
 * the registry merges by canonical URL and preserves human review status.
 */
import type { BersaArtifactStore } from "./artifact-store";
import {
  BERSA_DOSSIER_SEARCH_PROFILES,
  discoverBersaDossierSources,
  type BersaSourceCandidate,
} from "./dossier-source-discovery";
import {
  registerBersaDiscoveredCandidates,
  type BersaCandidateRegistryImportResult,
  type BersaCandidateRegistryOptions,
} from "./source-candidate-registry";

export interface BersaDossierRegistrySyncOptions {
  readonly signal?: AbortSignal;
  readonly dossierIds?: readonly string[];
  readonly maximumCandidatesPerDossier?: number;
  /** Injection point for deterministic tests and controlled discovery. */
  readonly discover?: (
    dossierId: string,
    options?: { readonly signal?: AbortSignal; readonly maximumCandidates?: number },
  ) => Promise<{
    dossierId: string;
    candidates: readonly BersaSourceCandidate[];
    warnings: readonly string[];
  }>;
}

export interface BersaDossierRegistrySyncResult {
  readonly dossierId: string;
  readonly discovered: number;
  readonly registry: BersaCandidateRegistryImportResult | null;
  readonly warnings: readonly string[];
  readonly error?: string;
}

/**
 * Synchronize one or more dossiers in strict sequence. A failed dossier does
 * not erase earlier writes; call again to retry because each merge is idempotent.
 * The caller must ensure there is no concurrent writer for the same dossier.
 */
export async function syncBersaDossierSourcesToRegistry(
  store: BersaArtifactStore,
  registryOptions: BersaCandidateRegistryOptions,
  options: BersaDossierRegistrySyncOptions = {},
): Promise<readonly BersaDossierRegistrySyncResult[]> {
  const known = new Set(BERSA_DOSSIER_SEARCH_PROFILES.map((profile) => profile.dossierId));
  const dossierIds = options.dossierIds ?? BERSA_DOSSIER_SEARCH_PROFILES.map((profile) => profile.dossierId);
  if (new Set(dossierIds).size !== dossierIds.length || dossierIds.some((id) => !known.has(id))) {
    throw new Error("Unknown or duplicate BERSA dossier in registry synchronization request.");
  }

  const discover = options.discover ?? discoverBersaDossierSources;
  const results: BersaDossierRegistrySyncResult[] = [];
  for (const dossierId of dossierIds) {
    if (options.signal?.aborted) throw new DOMException("Synchronisation annulée.", "AbortError");
    try {
      const batch = await discover(dossierId, {
        ...(options.signal ? { signal: options.signal } : {}),
        ...(options.maximumCandidatesPerDossier !== undefined
          ? { maximumCandidates: options.maximumCandidatesPerDossier } : {}),
      });
      if (batch.dossierId !== dossierId) {
        throw new Error("Discovery returned a mismatched BERSA dossier.");
      }
      if (options.signal?.aborted) throw new DOMException("Synchronisation annulée.", "AbortError");
      const registry = await registerBersaDiscoveredCandidates(
        store, registryOptions, dossierId, batch.candidates,
      );
      results.push({
        dossierId,
        discovered: batch.candidates.length,
        registry,
        warnings: batch.warnings,
      });
    } catch (error) {
      if (options.signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        throw error;
      }
      results.push({
        dossierId,
        discovered: 0,
        registry: null,
        warnings: [],
        error: error instanceof Error ? error.message : "Échec de synchronisation du dossier.",
      });
    }
  }
  return results;
}
