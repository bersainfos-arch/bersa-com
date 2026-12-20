/**
 * Explicit server-only composition for trusted JSONL corpus ingestion.
 * This function is never scheduled or exposed as a public HTTP route.
 */
import { getBersaServerSupabaseArtifactStore } from "./supabase-artifact-store.server";
import { rebuildBersaCorpusDocumentIndexes } from "./corpus-batch-store";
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
  const report = await ingestBersaDossierJsonlToStore(dossierId, chunks, {
    ...options,
    store,
  });
  // Backfill and repair every document pointer from the committed manifest.
  // This also restores indexes for legacy records and interrupted prior imports.
  const documentIndex = await rebuildBersaCorpusDocumentIndexes(store, options.storage);
  return { ...report, documentIndex };
}
