/**
 * Admission-gated, bounded reader for a durable BERSA training corpus.
 * Revalidates the published manifest before each pass so tokenizer and
 * dataset passes cannot silently switch to a different corpus snapshot.
 */
import { detectBersaDocumentLanguage, type PreparedCorpusRecord } from "../src/corpus-preparation";
import { prepareBersaAsyncDatasetStream, type BersaAsyncDatasetStream } from "./dataset";
import type { BersaTokenizerCheckpointAdapter } from "./tokenizer";
import type { BersaArtifactStore } from "./artifact-store";
import { fingerprintBersaCorpusManifest, readBersaCorpusStoreManifest, readBersaPreparedCorpusBatch, type BersaCorpusStoreOptions } from "./corpus-batch-store";
import { assertBersaStoredCorpusAdmitted, type BersaStoredCorpusAdmissionOptions, type BersaStoredCorpusAdmissionReport } from "./stored-corpus-admission";

export interface BersaAdmittedCorpusSource {
  readonly admission: BersaStoredCorpusAdmissionReport;
  readonly manifestFingerprint: string;
  readRecords(): AsyncGenerator<PreparedCorpusRecord, void, undefined>;
}

/**
 * The admission audit is mandatory. Each call to readRecords rechecks that
 * the manifest has not changed and then yields one persisted batch at a time.
 */
export async function openBersaAdmittedCorpusSource(
  store: BersaArtifactStore,
  storage: BersaCorpusStoreOptions,
  admissionOptions: BersaStoredCorpusAdmissionOptions = {},
): Promise<BersaAdmittedCorpusSource> {
  const admission = await assertBersaStoredCorpusAdmitted(store, storage, admissionOptions);
  const manifest = await readBersaCorpusStoreManifest(store, storage);
  if (!manifest) throw new Error("BERSA admitted corpus manifest disappeared.");
  const manifestFingerprint = fingerprintBersaCorpusManifest(manifest);
  const admittedBatches = manifest.batches;
  const removedRecordIds = new Set(manifest.removedRecordIds ?? []);

  async function* readRecords(): AsyncGenerator<PreparedCorpusRecord, void, undefined> {
    const current = await readBersaCorpusStoreManifest(store, storage);
    if (!current || fingerprintBersaCorpusManifest(current) !== manifestFingerprint) {
      throw new Error("BERSA corpus manifest changed after admission; dataset read refused.");
    }
    for (const batch of admittedBatches) {
      const expectedKey = `${storage.prefix}/${storage.corpusId}/batches/${batch.dossierId}/${String(batch.batchNumber).padStart(8, "0")}.json`;
      if (batch.contentKey !== expectedKey) {
        throw new Error("BERSA corpus batch escaped its admitted storage namespace.");
      }
      if (!batch.payloadSha256) throw new Error("BERSA corpus batch has no published SHA-256 integrity fingerprint.");
      const records = await readBersaPreparedCorpusBatch(store, batch.contentKey, batch.payloadSha256);
      if (records.length !== batch.recordCount) {
        throw new Error("BERSA admitted batch count changed; dataset read refused.");
      }
      for (const record of records) {
        if (removedRecordIds.has(record.id)) continue;
        // Keep dataset diagnostics consistent with admission: legacy records
        // tagged "und" are reclassified from their own text without mutating
        // the persisted source batch or its integrity fingerprint.
        const language = record.language === "und"
          ? detectBersaDocumentLanguage(record.text)
          : record.language;
        yield language === record.language ? record : { ...record, language };
      }
    }
  }

  return { admission, manifestFingerprint, readRecords };
}

export interface BersaStoredDatasetOptions extends BersaStoredCorpusAdmissionOptions {
  readonly vocabularySize?: number;
  readonly sequenceLength?: number;
  readonly stride?: number;
  readonly maximumPairCandidates?: number;
  readonly maximumUniqueSegments?: number;
  readonly tokenizerCheckpoint?: BersaTokenizerCheckpointAdapter;
  readonly singleDocumentPilot?: boolean;
  readonly repairMissingEvaluationSplits?: boolean;
  readonly minimumValidationSourceGroups?: number;
  readonly minimumTestSourceGroups?: number;
  readonly minimumTrainingSourceGroups?: number;
}

/** Complete admission-to-tokenized-stream bridge for the durable corpus. */
export async function prepareBersaStoredCorpusDataset(
  store: BersaArtifactStore,
  storage: BersaCorpusStoreOptions,
  options: BersaStoredDatasetOptions = {},
): Promise<BersaAdmittedCorpusSource & BersaAsyncDatasetStream> {
  const source = await openBersaAdmittedCorpusSource(store, storage, options);
  const dataset = await prepareBersaAsyncDatasetStream(source.readRecords, {
    ...(options.vocabularySize !== undefined ? { vocabularySize: options.vocabularySize } : {}),
    ...(options.sequenceLength !== undefined ? { sequenceLength: options.sequenceLength } : {}),
    ...(options.stride !== undefined ? { stride: options.stride } : {}),
    ...(options.maximumPairCandidates !== undefined ? { maximumPairCandidates: options.maximumPairCandidates } : {}),
    ...(options.maximumUniqueSegments !== undefined ? { maximumUniqueSegments: options.maximumUniqueSegments } : {}),
    ...(options.tokenizerCheckpoint ? { tokenizerCheckpoint: options.tokenizerCheckpoint } : {}),
    corpusFingerprint: source.manifestFingerprint,
    ...(options.singleDocumentPilot ? { singleDocumentPilot: true } : {}),
    ...(options.repairMissingEvaluationSplits ? { repairMissingEvaluationSplits: true } : {}),
    ...(options.minimumValidationSourceGroups !== undefined ? { minimumValidationSourceGroups: options.minimumValidationSourceGroups } : {}),
    ...(options.minimumTestSourceGroups !== undefined ? { minimumTestSourceGroups: options.minimumTestSourceGroups } : {}),
    ...(options.minimumTrainingSourceGroups !== undefined ? { minimumTrainingSourceGroups: options.minimumTrainingSourceGroups } : {}),
  });
  return { ...source, ...dataset };
}
