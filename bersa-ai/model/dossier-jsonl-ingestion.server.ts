/**
 * Explicit server-only composition for trusted JSONL corpus ingestion.
 * This function is never scheduled or exposed as a public HTTP route.
 */
import { getBersaServerSupabaseArtifactStore } from "./supabase-artifact-store.server";
import {
  ingestBersaDossierJsonlToStore,
  type BersaJsonlStoreIngestionOptions,
} from "./dossier-jsonl-ingestion";

export type BersaServerJsonlIngestionOptions = Omit<
  BersaJsonlStoreIngestionOptions,
  "store"
>;

export function ingestBersaDossierJsonlToDedicatedStore(
  dossierId: string,
  chunks: AsyncIterable<string>,
  options: BersaServerJsonlIngestionOptions,
  bucketName?: string,
) {
  return ingestBersaDossierJsonlToStore(dossierId, chunks, {
    ...options,
    store: getBersaServerSupabaseArtifactStore(bucketName),
  });
}
