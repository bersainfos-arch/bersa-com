/**
 * End-to-end, bounded-batch JSONL ingestion into durable BERSA corpus storage.
 *
 * This is an admission/import step only: it does not download sources, grant
 * licences, or start model training. Every accepted record must explicitly
 * opt in, carry an allowed authorization, attribution and (by default) a URL.
 */
import type { PreparedCorpusRecord } from "../src/corpus-preparation";
import {
  prepareBersaReviewedCorpus,
  type BersaApprovedRightsEvidenceProvider,
  type BersaReviewedCorpusInput,
} from "./reviewed-corpus-preparation";
import type { BersaArtifactStore } from "./artifact-store";
import {
  appendBersaPreparedCorpusBatch,
  filterBersaCorpusDuplicates,
  readBersaCorpusStoreManifest,
  type BersaCorpusStoreManifest,
  type BersaCorpusStoreOptions,
} from "./corpus-batch-store";
import {
  streamBersaDossierJsonlChunks,
  type BersaStreamingJsonlOptions,
} from "./dossier-jsonl-stream";
import type { BersaJsonlCorpusInput } from "./dossier-jsonl";

export interface BersaJsonlStoreIngestionOptions extends BersaStreamingJsonlOptions {
  readonly store: BersaArtifactStore;
  readonly storage: BersaCorpusStoreOptions;
  /** Require a traceable source URL before a record can be persisted. Default true. */
  readonly requireSourceUrl?: boolean;
  readonly maximumCharactersPerRecord?: number;
  /** Trusted server-side lookup into the PostgreSQL human-rights ledger. */
  readonly rightsEvidenceProvider: BersaApprovedRightsEvidenceProvider;
}

export interface BersaJsonlStoreIngestionReport {
  readonly manifest: BersaCorpusStoreManifest;
  readonly importedBatches: number;
  readonly newlyAcceptedRecords: number;
  readonly newlyRejectedRecords: number;
  readonly preparationDuplicates: number;
}

/**
 * Streams one JSONL dossier through parsing, rights/provenance screening and
 * durable batch persistence. Only the current parser batch is prepared at a
 * time; no whole source file is assembled in memory.
 */
export async function ingestBersaDossierJsonlToStore(
  dossierId: string,
  chunks: AsyncIterable<string>,
  options: BersaJsonlStoreIngestionOptions,
): Promise<BersaJsonlStoreIngestionReport> {
  const requireSourceUrl = options.requireSourceUrl ?? true;
  const maximumCharacters = options.maximumCharactersPerRecord ?? 100_000;
  if (!Number.isSafeInteger(maximumCharacters) || maximumCharacters < 40) {
    throw new Error("maximumCharactersPerRecord must be an integer of at least 40.");
  }

  let importedBatches = 0;
  let newlyAcceptedRecords = 0;
  let newlyRejectedRecords = 0;
  let preparationDuplicates = 0;
  let latest = await readBersaCorpusStoreManifest(options.store, options.storage);

  for await (const batch of streamBersaDossierJsonlChunks(dossierId, chunks, options)) {
    // A resumed import must never silently skip or overwrite a previously
    // persisted batch. The caller starts a fresh corpusId for a new source run.
    if (latest?.batches.some((item) =>
      item.dossierId === dossierId && item.batchNumber === batch.batchNumber)) {
      throw new Error(`BERSA batch ${batch.batchNumber} already exists in this corpus run; use a new corpusId.`);
    }

    const eligible: BersaReviewedCorpusInput[] = [];
    let sourceUrlRejected = 0;
    for (const record of batch.records as readonly BersaJsonlCorpusInput[]) {
      if ((requireSourceUrl && !record.sourceUrl?.trim()) || !record.candidateId) {
        sourceUrlRejected += 1;
        continue;
      }
      eligible.push(record as BersaReviewedCorpusInput);
    }

    const prepared = await prepareBersaReviewedCorpus(
      eligible, options.rightsEvidenceProvider, maximumCharacters,
    );
    const preparedForDossier: PreparedCorpusRecord[] = prepared.records.map((record) => ({
      ...record,
      dossierId,
    }));
    const duplicateCheck = await filterBersaCorpusDuplicates(
      options.store,
      options.storage,
      preparedForDossier,
      latest,
    );
    const accepted = duplicateCheck.records;
    const persistentDuplicates = duplicateCheck.duplicates.length;
    const rejectedCount = batch.issues.length + sourceUrlRejected + prepared.rejected.length
      + prepared.duplicatesRemoved + persistentDuplicates;

    latest = await appendBersaPreparedCorpusBatch(options.store, options.storage, {
      dossierId,
      batchNumber: batch.batchNumber,
      firstLine: batch.firstLine,
      lastLine: batch.lastLine,
      records: accepted,
      rejectedCount,
    });
    importedBatches += 1;
    newlyAcceptedRecords += accepted.length;
    newlyRejectedRecords += rejectedCount;
    preparationDuplicates += prepared.duplicatesRemoved + persistentDuplicates;
  }

  // A source with no non-empty lines creates no batch. Return the existing
  // manifest when present, otherwise fail rather than inventing an empty run.
  if (!latest) throw new Error("Aucun lot JSONL exploitable n'a été fourni.");
  return {
    manifest: latest,
    importedBatches,
    newlyAcceptedRecords,
    newlyRejectedRecords,
    preparationDuplicates,
  };
}
