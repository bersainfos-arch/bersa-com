/** Server-only entry point for an explicitly invoked BERSA source discovery sync. */
import { getServerBersaPostgresSourceCandidateRegistry } from "./postgres-source-candidate-registry.server";
import { syncBersaDossierSourcesToPostgres, type BersaPostgresDossierSyncOptions } from "./postgres-dossier-source-registry-sync";

export function runServerBersaPostgresDossierSourceSync(
  options: BersaPostgresDossierSyncOptions = {},
) {
  const registry = getServerBersaPostgresSourceCandidateRegistry();
  return syncBersaDossierSourcesToPostgres(registry, options);
}
