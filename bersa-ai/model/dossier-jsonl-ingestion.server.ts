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

export async function ingestBersaDossierJsonlToDedicatedStore(
  dossierId: string,
  chunks: AsyncIterable<string>,
  options: BersaServerJsonlIngestionOptions,
  bucketName?: string,
) {
  const store = getBersaServerSupabaseArtifactStore(bucketName);
  // Per-document ID, fingerprint and document pointers are committed by
  // appendBersaPreparedCorpusBatch. Do not scan and rewrite the entire corpus
  // inside this Worker invocation: that makes subrequests grow with corpus size.
  return ingestBersaDossierJsonlToStore(dossierId, chunks, {
    ...options,
    store,
  });
}
