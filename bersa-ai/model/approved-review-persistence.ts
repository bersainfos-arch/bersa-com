/**
 * One-at-a-time bridge from the human review queue to durable corpus batches.
 * A successful write is still corpus preparation, never a model-training run.
 */
import { prepareTrainingCorpus } from "../src/corpus-preparation";
import type { BersaArtifactStore } from "./artifact-store";
import {
  appendBersaPreparedCorpusBatch,
  filterBersaCorpusDuplicates,
  readBersaCorpusStoreManifest,
  type BersaCorpusStoreOptions,
} from "./corpus-batch-store";
import { readBersaSourceReviewRecord, type BersaSourceReviewStoreOptions } from "./source-review-store";
import { BERSA_TRAINING_DOSSIERS } from "./training-dossiers";
import { approvedBersaReviewToCorpusInput, type BersaApprovedReviewAdmissionOptions } from "./approved-review-admission";

export interface BersaApprovedReviewPersistOptions extends BersaApprovedReviewAdmissionOptions {
  readonly store: BersaArtifactStore;
  readonly reviewQueue: BersaSourceReviewStoreOptions;
  readonly corpus: BersaCorpusStoreOptions;
}

export interface BersaApprovedReviewPersistResult {
  readonly reviewId: string;
  readonly dossierId: string;
  readonly accepted: boolean;
  readonly duplicate: boolean;
  readonly batchNumber?: number;
  readonly acceptedRecords: number;
  readonly rejectedRecords: number;
  readonly contentKey?: string;
}

/** Admit exactly one reviewed source, refusing unknown dossiers and duplicate IDs/content. */
export async function persistApprovedBersaReview(
  reviewId: string,
  options: BersaApprovedReviewPersistOptions,
): Promise<BersaApprovedReviewPersistResult> {
  const review = await readBersaSourceReviewRecord(options.store, options.reviewQueue, reviewId);
  if (!review) throw new Error("BERSA source-review record not found.");
  if (!BERSA_TRAINING_DOSSIERS.some((dossier) => dossier.id === review.dossierId)) {
    throw new Error("The reviewed document references an unknown BERSA training dossier.");
  }
  const input = approvedBersaReviewToCorpusInput(review, options);
  const prepared = prepareTrainingCorpus([input]);
  if (prepared.records.length !== 1) {
    const reason = prepared.rejected[0]?.reason ?? "Document rejected by corpus preparation.";
    throw new Error(reason);
  }
  const manifest = await readBersaCorpusStoreManifest(options.store, options.corpus);
  const duplicates = await filterBersaCorpusDuplicates(
    options.store, options.corpus, prepared.records, manifest,
  );
  if (duplicates.duplicates.length) {
    return {
      reviewId, dossierId: review.dossierId, accepted: false, duplicate: true,
      acceptedRecords: manifest?.acceptedRecords ?? 0,
      rejectedRecords: manifest?.rejectedRecords ?? 0,
    };
  }
  const batchNumber = Math.max(0, ...(manifest?.batches
    .filter((batch) => batch.dossierId === review.dossierId)
    .map((batch) => batch.batchNumber) ?? [])) + 1;
  const next = await appendBersaPreparedCorpusBatch(options.store, options.corpus, {
    dossierId: review.dossierId,
    batchNumber,
    firstLine: batchNumber,
    lastLine: batchNumber,
    records: duplicates.records,
    rejectedCount: 0,
  });
  const savedBatch = next.batches.find((batch) =>
    batch.dossierId === review.dossierId && batch.batchNumber === batchNumber);
  return {
    reviewId, dossierId: review.dossierId, accepted: true, duplicate: false,
    batchNumber, acceptedRecords: next.acceptedRecords,
    rejectedRecords: next.rejectedRecords,
    ...(savedBatch ? { contentKey: savedBatch.contentKey } : {}),
  };
}
