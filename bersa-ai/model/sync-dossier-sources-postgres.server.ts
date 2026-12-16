/**
 * Backward-compatible server entry point for BERSA PostgreSQL source sync.
 *
 * The orchestration logic lives in postgres-dossier-source-registry-sync.ts.
 * Keep this adapter for existing callers while enforcing one validation,
 * cancellation, sequencing, and failure-reporting implementation.
 */
import { discoverBersaDossierSources } from "./dossier-source-discovery";
import { getServerBersaPostgresSourceCandidateRegistry } from "./postgres-source-candidate-registry.server";
import {
  syncBersaDossierSourcesToPostgres,
  type BersaPostgresDossierSyncOptions,
} from "./postgres-dossier-source-registry-sync";

export interface BersaPostgresDiscoverySyncOptions extends BersaPostgresDossierSyncOptions {}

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
  const registry = getServerBersaPostgresSourceCandidateRegistry();
  const results = await syncBersaDossierSourcesToPostgres(registry, {
    ...options,
    discover: options.discover ?? discoverBersaDossierSources,
  });
  return results.map((result) => ({
    dossierId: result.dossierId,
    discovered: result.discovered,
    persisted: result.registry?.processed ?? 0,
    total: result.registry?.total ?? 0,
    warnings: result.warnings,
    ...(result.error ? { error: result.error } : {}),
    trainingEligible: false,
  }));
}
