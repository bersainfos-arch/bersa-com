/**
 * Audited, repeatable async access to the persisted BERSA corpus.
 *
 * This is the storage-to-dataset boundary: it yields one persisted batch at a
 * time and never assembles all prepared documents into a corpus-sized array.
 * Tokenization is deliberately a separate next stage.
 */
import type { BersaArtifactStore } from "./artifact-store";
import {
  readBersaCorpusStoreManifest,
  readBersaPreparedCorpusBatch,
  fingerprintBersaCorpusManifest,
  type BersaCorpusStoreOptions,
} from "./corpus-batch-store";
import {
  assertBersaStoredCorpusAdmitted,
  type BersaStoredCorpusAdmissionOptions,
} from "./stored-corpus-admission";
import type { PreparedCorpusRecord, CorpusSplit } from "../src/corpus-preparation";

export interface BersaStoredCorpusStreamOptions extends BersaStoredCorpusAdmissionOptions {
  readonly store: BersaArtifactStore;
  readonly storage: BersaCorpusStoreOptions;
  /** Re-run the expensive full admission audit for every newly opened stream. */
  readonly auditBeforeEachPass?: boolean;
  /** Optional immutable manifest generation expected by the caller. */
  readonly expectedManifestFingerprint?: string;
}

function expectedBatchKey(storage: BersaCorpusStoreOptions, dossierId: string, batchNumber: number): string {
  return `${storage.prefix}/${storage.corpusId}/batches/${dossierId}/${String(batchNumber).padStart(8, "0")}.json`;
}

/**
 * Opens a repeatable source. Each invocation reads the manifest, then fetches
 * and releases one JSON batch at a time. The persisted split is never changed.
 */
export async function* streamBersaStoredCorpusRecords(
  options: BersaStoredCorpusStreamOptions,
  split?: CorpusSplit,
): AsyncGenerator<PreparedCorpusRecord, void, void> {
  if (split !== undefined && !["train", "validation", "test"].includes(split)) {
    throw new Error("Invalid BERSA corpus split.");
  }
  if (options.auditBeforeEachPass !== false) {
    await assertBersaStoredCorpusAdmitted(options.store, options.storage, options);
  }
  const manifest = await readBersaCorpusStoreManifest(options.store, options.storage);
  if (!manifest) throw new Error("BERSA persisted corpus manifest is missing.");
  if (options.expectedManifestFingerprint
    && fingerprintBersaCorpusManifest(manifest) !== options.expectedManifestFingerprint) {
    throw new Error("BERSA corpus generation changed during tokenizer/training; restart from a fresh audit.");
  }

  let yielded = 0;
  const removedRecordIds = new Set(manifest.removedRecordIds ?? []);
  for (const batch of manifest.batches) {
    const expectedKey = expectedBatchKey(options.storage, batch.dossierId, batch.batchNumber);
    if (batch.contentKey !== expectedKey) {
      throw new Error("BERSA corpus manifest contains a batch key outside its expected dossier path.");
    }
    if (!batch.payloadSha256) throw new Error("BERSA corpus batch has no published SHA-256 integrity fingerprint.");
    const records = await readBersaPreparedCorpusBatch(options.store, batch.contentKey, batch.payloadSha256);
    if (records.length !== batch.recordCount) {
      throw new Error("BERSA corpus batch count changed after admission.");
    }
    for (const record of records) {
      if (removedRecordIds.has(record.id)) continue;
      if (record.dossierId !== batch.dossierId || !record.text?.trim()
        || !record.id?.trim() || !record.attribution?.trim() || !record.sourceUrl?.trim()
        || !["public-domain", "cc0", "cc-by", "cc-by-sa", "explicit-permission"].includes(record.authorization)) {
        throw new Error(`BERSA corpus record failed stream-time provenance checks: ${record.id || "(empty)"}.`);
      }
      if (split === undefined || record.split === split) {
        yielded += 1;
        yield record;
      }
    }
  }
  if (split !== undefined && yielded === 0) {
    throw new Error(`BERSA corpus has no records in the ${split} split.`);
  }
}

/** Convenience factory for repeatable streams consumed by BPE/dataset passes. */
export function createBersaStoredCorpusRecordReader(
  options: BersaStoredCorpusStreamOptions,
  split?: CorpusSplit,
): () => AsyncIterable<PreparedCorpusRecord> {
  return () => streamBersaStoredCorpusRecords(options, split);
}
