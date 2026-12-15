/**
 * Explicit server-only composition for trusted JSONL corpus ingestion.
 * This function is never scheduled or exposed as a public HTTP route.
 */
import { getBersaServerSupabaseArtifactStore } from "./supabase-artifact-store.server";
import { getServerBersaSourceRightsReviewRegistry } from "./source-rights-review-registry.server";
import {
  ingestBersaDossierJsonlToStore,
  type BersaJsonlStoreIngestionOptions,
} from "./dossier-jsonl-ingestion";

export type BersaServerJsonlIngestionOptions = Omit<
  BersaJsonlStoreIngestionOptions,
  "store" | "rightsEvidenceProvider"
>;

export function ingestBersaDossierJsonlToDedicatedStore(
  dossierId: string,
  chunks: AsyncIterable<string>,
  options: BersaServerJsonlIngestionOptions,
) {
  return ingestBersaDossierJsonlToStore(dossierId, chunks, {
    ...options,
    store: getBersaServerSupabaseArtifactStore(),
    rightsEvidenceProvider: getServerBersaSourceRightsReviewRegistry(),
  });
}
