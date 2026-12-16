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
    const existingBatchIndex = latest?.batches.findIndex((item) =>
      item.dossierId === dossierId && item.batchNumber === batch.batchNumber) ?? -1;
    let duplicateBaseline = latest;
    if (existingBatchIndex >= 0) {
      // Resume is deliberately limited to the last committed batch: replaying
      // the source from its beginning lets us verify its exact bytes and
      // counters without treating its own deduplication markers as prior data.
      if (existingBatchIndex !== latest!.batches.length - 1) {
        throw new Error("A committed non-final BERSA batch cannot be replayed; start a new corpus generation.");
      }
      const previousBatches = latest!.batches.slice(0, existingBatchIndex);
      duplicateBaseline = {
        ...latest!,
        batches: previousBatches,
        acceptedRecords: previousBatches.reduce((total, item) => total + item.recordCount, 0),
        rejectedRecords: previousBatches.reduce((total, item) => total + item.rejectedCount, 0),
      };
    }
    const duplicateCheck = await filterBersaCorpusDuplicates(
      options.store,
      options.storage,
      preparedForDossier,
      duplicateBaseline,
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
    if (existingBatchIndex < 0) {
      newlyAcceptedRecords += accepted.length;
      newlyRejectedRecords += rejectedCount;
      preparationDuplicates += prepared.duplicatesRemoved + persistentDuplicates;
    }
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
