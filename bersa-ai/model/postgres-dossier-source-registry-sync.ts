/**
 * Sequential discovery-to-PostgreSQL orchestration for BERSA-LM.
 *
 * This is an explicit server-invoked workflow, not a public route or cron.
 * It stores bibliographic metadata only; discovery never grants training rights.
 */
import {
  BERSA_DOSSIER_SEARCH_PROFILES,
  discoverBersaDossierSources,
  type BersaSourceCandidate,
} from "./dossier-source-discovery";
import type {
  BersaPostgresCandidateSyncResult,
} from "./postgres-source-candidate-registry";

export interface BersaPostgresCandidateRegistry {
  sync(dossierId: string, candidates: readonly BersaSourceCandidate[]): Promise<BersaPostgresCandidateSyncResult>;
}

export interface BersaPostgresDossierSyncOptions {
  readonly signal?: AbortSignal;
  readonly dossierIds?: readonly string[];
  readonly maximumCandidatesPerDossier?: number;
  readonly discover?: (
    dossierId: string,
    options?: { readonly signal?: AbortSignal; readonly maximumCandidates?: number },
  ) => Promise<{
    dossierId: string;
    candidates: readonly BersaSourceCandidate[];
    warnings: readonly string[];
  }>;
}

export interface BersaPostgresDossierSyncResult {
  readonly dossierId: string;
  readonly discovered: number;
  readonly registry: BersaPostgresCandidateSyncResult | null;
  readonly warnings: readonly string[];
  readonly error?: string;
}

export async function syncBersaDossierSourcesToPostgres(
  registry: BersaPostgresCandidateRegistry,
  options: BersaPostgresDossierSyncOptions = {},
): Promise<readonly BersaPostgresDossierSyncResult[]> {
  const known = new Set(BERSA_DOSSIER_SEARCH_PROFILES.map((profile) => profile.dossierId));
  const dossierIds = options.dossierIds ?? BERSA_DOSSIER_SEARCH_PROFILES.map((profile) => profile.dossierId);
  if (new Set(dossierIds).size !== dossierIds.length || dossierIds.some((id) => !known.has(id))) {
    throw new Error("Unknown or duplicate BERSA dossier in PostgreSQL synchronization request.");
  }
  const maximum = options.maximumCandidatesPerDossier ?? 30;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > 100) {
    throw new Error("maximumCandidatesPerDossier must be between 1 and 100.");
  }
  const discover = options.discover ?? discoverBersaDossierSources;
  const results: BersaPostgresDossierSyncResult[] = [];
  for (const dossierId of dossierIds) {
    if (options.signal?.aborted) throw new DOMException("Synchronisation annulée.", "AbortError");
    let discovered = 0;
    let warnings: readonly string[] = [];
    try {
      const batch = await discover(dossierId, {
        ...(options.signal ? { signal: options.signal } : {}),
        maximumCandidates: maximum,
      });
      if (batch.dossierId !== dossierId) {
        throw new Error("Discovery returned a mismatched BERSA dossier.");
      }
      discovered = batch.candidates.length;
      warnings = batch.warnings;
      if (options.signal?.aborted) throw new DOMException("Synchronisation annulée.", "AbortError");
      const result = await registry.sync(dossierId, batch.candidates);
      if (result.dossierId !== dossierId || result.trainingEligible !== false
        || result.processed !== batch.candidates.length) {
        throw new Error("PostgreSQL returned an inconsistent BERSA registry synchronization result.");
      }
      results.push({
        dossierId,
        discovered: batch.candidates.length,
        registry: result,
        warnings: batch.warnings,
      });
    } catch (error) {
      if (options.signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        throw error;
      }
      results.push({
        dossierId,
        discovered,
        registry: null,
        warnings,
        error: error instanceof Error ? error.message : "Échec de synchronisation du dossier.",
      });
    }
  }
  return results;
}
