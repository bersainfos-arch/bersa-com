/**
 * End-to-end, bounded-batch JSONL ingestion into durable BERSA corpus storage.
 *
 * This is an admission/import step only: it does not download sources,
 * classify licences, or start model training. Each accepted record must be
 * traceable, attributable and explicitly included in the imported corpus.
 */
import type { PreparedCorpusRecord } from "../src/corpus-preparation";
import {
  prepareBersaCorpusImport,
  type BersaCorpusImportInput,
} from "./reviewed-corpus-preparation";
import type { BersaArtifactStore } from "./artifact-store";
import {
  appendBersaPreparedCorpusBatch,
  appendBersaCorpusRejectionDiagnostics,
  filterBersaCorpusDuplicates,
  readBersaCorpusStoreManifest,
  type BersaCorpusStoreManifest,
  type BersaCorpusStoreOptions,
} from "./corpus-batch-store";
import {
  streamBersaDossierJsonlChunks,
  type BersaStreamingJsonlOptions,
} from "./dossier-jsonl-stream";
import type { BersaJsonlCorpusInput } from "./dossier-jsonl";\nimport { BERSA_MAX_DOCUMENT_CHARACTERS } from "./document-limits";

export interface BersaJsonlStoreIngestionOptions extends BersaStreamingJsonlOptions {
  readonly store: BersaArtifactStore;
  readonly storage: BersaCorpusStoreOptions;
  /** Require a traceable source URL before a record can be persisted. Default true. */
  readonly requireSourceUrl?: boolean;
  readonly maximumCharactersPerRecord?: number;
  /** Append new non-duplicate records with fresh batch numbers; safe for repeated document additions. */
  readonly appendOnly?: boolean;
}

export interface BersaJsonlStoreIngestionReport {
  readonly manifest: BersaCorpusStoreManifest;
  readonly importedBatches: number;
  readonly newlyAcceptedRecords: number;
  readonly newlyRejectedRecords: number;
  readonly preparationDuplicates: number;
  readonly rejectionReasons: readonly { reason: string; count: number }[];
  /** Source record IDs that passed technical admission or were already present as duplicates. */
  readonly processedRecordIds: readonly string[];
}

/**
 * Streams one JSONL dossier through parsing, provenance/content validation
 * and durable batch persistence. Only the current parser batch is prepared at a
 * time; no whole source file is assembled in memory.
 */
export async function ingestBersaDossierJsonlToStore(
  dossierId: string,
  chunks: AsyncIterable<string>,
  options: BersaJsonlStoreIngestionOptions,
): Promise<BersaJsonlStoreIngestionReport> {
  const requireSourceUrl = options.requireSourceUrl ?? true;
  const maximumCharacters = options.maximumCharactersPerRecord ?? BERSA_MAX_DOCUMENT_CHARACTERS;
  if (!Number.isSafeInteger(maximumCharacters) || maximumCharacters < 40) {
    throw new Error("maximumCharactersPerRecord must be an integer of at least 40.");
  }

  let importedBatches = 0;
  let newlyAcceptedRecords = 0;
  let newlyRejectedRecords = 0;
  let preparationDuplicates = 0;
  const rejectionReasonCounts = new Map<string, number>();
  const processedRecordIds = new Set<string>();
  const addRejectionReason = (reason: string, count = 1) => {
    const normalized = reason.trim().slice(0, 240) || "Rejet technique non détaillé.";
    rejectionReasonCounts.set(normalized, (rejectionReasonCounts.get(normalized) ?? 0) + count);
  };
  let latest = await readBersaCorpusStoreManifest(options.store, options.storage);
  let nextAppendBatchNumber = (latest?.batches
    .filter((item) => item.dossierId === dossierId)
    .reduce((maximum, item) => Math.max(maximum, item.batchNumber), 0) ?? 0) + 1;

  for await (const batch of streamBersaDossierJsonlChunks(dossierId, chunks, options)) {
    const batchReasonCounts = new Map<string, number>();
    const recordBatchReason = (reason: string, count = 1) => {
      addRejectionReason(reason, count);
      const normalized = reason.trim().slice(0, 240) || "Rejet technique non détaillé.";
      batchReasonCounts.set(normalized, (batchReasonCounts.get(normalized) ?? 0) + count);
    };
    const eligible: BersaCorpusImportInput[] = [];
    let sourceUrlRejected = 0;
    let candidateIdRejected = 0;
    let rejectedSourceRecords = 0;
    const rejectedRecordIds = new Set<string>();
    for (const record of batch.records as readonly BersaJsonlCorpusInput[]) {
      const missingUrl = requireSourceUrl && !record.sourceUrl?.trim();
      const missingCandidate = !record.candidateId;
      if (missingUrl || missingCandidate) {
        rejectedSourceRecords += 1;
        if (typeof record.id === "string" && record.id.trim()) rejectedRecordIds.add(record.id.trim());
        if (missingUrl) sourceUrlRejected += 1;
        if (missingCandidate) candidateIdRejected += 1;
        continue;
      }
      eligible.push(record as BersaCorpusImportInput);
    }

    for (const issue of batch.issues) recordBatchReason(issue.reason);
    if (sourceUrlRejected > 0) recordBatchReason("URL de provenance absente : une source traçable est obligatoire.", sourceUrlRejected);
    if (candidateIdRejected > 0) recordBatchReason("Identifiant de candidat absent : la source ne peut pas être reliée au registre.", candidateIdRejected);
    const prepared = await prepareBersaCorpusImport(eligible, maximumCharacters);
    for (const rejection of prepared.rejected) {
      recordBatchReason(rejection.reason);
      if (rejection.id && rejection.id !== "(sans identifiant)") rejectedRecordIds.add(rejection.id);
    }
    // Track admission per source record, not per dossier: one bad document
    // must not keep every valid neighbour trapped in quarantine.
    for (const record of batch.records as readonly BersaJsonlCorpusInput[]) {
      const id = typeof record.id === "string" ? record.id.trim() : "";
      if (id && !rejectedRecordIds.has(id)) processedRecordIds.add(id);
    }
    if (prepared.duplicatesRemoved > 0) recordBatchReason("Contenu identique à un autre document de ce lot.", prepared.duplicatesRemoved);
    const preparedForDossier: PreparedCorpusRecord[] = prepared.records.map((record) => ({
      ...record,
      dossierId,
    }));
    let batchNumber = options.appendOnly ? nextAppendBatchNumber : batch.batchNumber;
    const existingBatchIndex = options.appendOnly ? -1 : latest?.batches.findIndex((item) =>
      item.dossierId === dossierId && item.batchNumber === batchNumber) ?? -1;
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
    if (persistentDuplicates > 0) recordBatchReason("Document déjà présent dans le corpus durable.", persistentDuplicates);
    const rejectedCount = batch.issues.length + rejectedSourceRecords + prepared.rejected.length
      + prepared.duplicatesRemoved + (options.appendOnly ? 0 : persistentDuplicates);
    if (options.appendOnly && accepted.length === 0 && rejectedCount === 0) {
      // Idempotent replay of an already committed document: no empty batch,
      // rejection counter or duplicate warning is published.
      continue;
    }
    if (accepted.length === 0) {
      // Rejections are diagnostics, never empty training examples. Do not write
      // a JSON [] batch: it looks like a persisted dataset although it contains
      // no document text. Preserve counters in the response and keep any prior
      // committed corpus untouched.
      if (existingBatchIndex < 0) {
        newlyRejectedRecords += rejectedCount;
        preparationDuplicates += prepared.duplicatesRemoved + persistentDuplicates;
      }
      if (rejectedCount > 0 && batchReasonCounts.size > 0) {
        latest = await appendBersaCorpusRejectionDiagnostics(options.store, options.storage, {
          dossierId,
          rejectedCount,
          reasons: [...batchReasonCounts.entries()].map(([reason, count]) => ({ reason, count })),
        });
      }
      continue;
    }

    if (options.appendOnly) {
      // A previous interrupted import can leave an immutable batch object
      // that was uploaded before its manifest entry was committed. Never
      // overwrite that orphan: reserve the next unused batch key and keep
      // every existing object intact.
      const batchPrefix = `${options.storage.prefix}/${options.storage.corpusId}/batches/${dossierId}/`;
      while (await options.store.get(batchPrefix + String(batchNumber).padStart(8, "0") + ".json")) {
        batchNumber += 1;
        if (!Number.isSafeInteger(batchNumber)) throw new Error("BERSA corpus batch sequence exhausted.");
      }
      nextAppendBatchNumber = batchNumber;
    }
    latest = await appendBersaPreparedCorpusBatch(options.store, options.storage, {
      dossierId,
      batchNumber,
      firstLine: batch.firstLine,
      lastLine: batch.lastLine,
      records: accepted,
      rejectedCount,
    });
    importedBatches += 1;
    if (rejectedCount > 0 && batchReasonCounts.size > 0) {
      latest = await appendBersaCorpusRejectionDiagnostics(options.store, options.storage, {
        dossierId,
        rejectedCount,
        reasons: [...batchReasonCounts.entries()].map(([reason, count]) => ({ reason, count })),
      });
    }
    if (options.appendOnly) nextAppendBatchNumber = batchNumber + 1;
    if (existingBatchIndex < 0) {
      newlyAcceptedRecords += accepted.length;
      newlyRejectedRecords += rejectedCount;
      preparationDuplicates += prepared.duplicatesRemoved + persistentDuplicates;
    }
  }

  // A source with no non-empty lines creates no batch. Return the existing
  // manifest when present, otherwise fail rather than inventing an empty run.
  if (!latest) {
    const details = [...rejectionReasonCounts.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, 8)
      .map(([reason, count]) => reason + " (" + count + ")")
      .join(" ; ");
    throw new Error(details
      ? "Aucun document complet n'a été admis : aucun lot d'entraînement vide n'a été créé. Motifs : " + details
      : "Aucun lot JSONL exploitable n'a été fourni.");
  }
  return {
    manifest: latest,
    importedBatches,
    newlyAcceptedRecords,
    newlyRejectedRecords,
    preparationDuplicates,
    rejectionReasons: [...rejectionReasonCounts.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, 12)
      .map(([reason, count]) => ({ reason, count })),
    processedRecordIds: [...processedRecordIds],
  };
}
