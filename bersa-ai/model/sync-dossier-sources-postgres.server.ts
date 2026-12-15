/**
 * Explicit, server-only discovery → PostgreSQL synchronization for BERSA-LM.
 * Dossiers run sequentially to keep provider load bounded; PostgreSQL makes
 * each dossier batch atomic and safe against concurrent writers.
 */
import {
  BERSA_DOSSIER_SEARCH_PROFILES,
  discoverBersaDossierSources,
} from "./dossier-source-discovery";
import { getServerBersaPostgresSourceCandidateRegistry } from "./postgres-source-candidate-registry.server";

export interface BersaPostgresDiscoverySyncOptions {
  readonly dossierIds?: readonly string[];
  readonly maximumCandidatesPerDossier?: number;
  readonly signal?: AbortSignal;
}

export interface BersaPostgresDiscoverySyncResult {
  readonly dossierId: string;
  readonly discovered: number;
  readonly persisted: number;
  readonly total: number;
  readonly warnings: readonly string[];
  readonly error?: string;
  readonly trainingEligible: false;
}

export async function syncBersaSourcesToPostgres(
  options: BersaPostgresDiscoverySyncOptions = {},
): Promise<readonly BersaPostgresDiscoverySyncResult[]> {
  const known = new Set(BERSA_DOSSIER_SEARCH_PROFILES.map((profile) => profile.dossierId));
  const dossierIds = options.dossierIds ?? BERSA_DOSSIER_SEARCH_PROFILES.map((profile) => profile.dossierId);
  if (new Set(dossierIds).size !== dossierIds.length || dossierIds.some((id) => !known.has(id))) {
    throw new Error("Unknown or duplicate BERSA dossier in PostgreSQL synchronization request.");
  }
  const maximum = options.maximumCandidatesPerDossier ?? 30;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > 100) {
    throw new Error("BERSA discovery batch size must be between 1 and 100.");
  }

  // Resolve server-only database access before any external search begins.
  const registry = getServerBersaPostgresSourceCandidateRegistry();
  const results: BersaPostgresDiscoverySyncResult[] = [];
  for (const dossierId of dossierIds) {
    if (options.signal?.aborted) throw new DOMException("Synchronisation annulée.", "AbortError");
    let discovered = 0;
    let warnings: readonly string[] = [];
    try {
      const batch = await discoverBersaDossierSources(dossierId, {
        ...(options.signal ? { signal: options.signal } : {}),
        maximumCandidates: maximum,
      });
      discovered = batch.candidates.length;
      warnings = batch.warnings;
      if (options.signal?.aborted) throw new DOMException("Synchronisation annulée.", "AbortError");
      const persisted = await registry.sync(dossierId, batch.candidates);
      results.push({
        dossierId,
        discovered: batch.candidates.length,
        persisted: persisted.processed,
        total: persisted.total,
        warnings: batch.warnings,
        trainingEligible: false,
      });
    } catch (error) {
      if (options.signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        throw error;
      }
      results.push({
        dossierId,
        discovered,
        persisted: 0,
        total: 0,
        warnings,
        error: error instanceof Error ? error.message : "Échec de synchronisation PostgreSQL.",
        trainingEligible: false,
      });
    }
  }
  return results;
}
