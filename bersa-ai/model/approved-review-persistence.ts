/**
 * Legacy file-backed admission is intentionally disabled.
 *
 * A JSON review object in artifact storage is mutable and is not an authoritative
 * rights decision. New corpus admission must use dossier-jsonl-ingestion.server.ts,
 * which obtains approval from the append-only PostgreSQL rights ledger.
 */
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaApprovedReviewAdmissionOptions } from "./approved-review-admission";
import type { BersaSourceReviewStoreOptions } from "./source-review-store";
import type { BersaCorpusStoreOptions } from "./corpus-batch-store";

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

/**
 * @deprecated File-backed review decisions are not trusted for corpus admission.
 * Use the server-only PostgreSQL-ledger ingestion composition instead.
 */
export async function persistApprovedBersaReview(
  _reviewId: string,
  _options: BersaApprovedReviewPersistOptions,
): Promise<BersaApprovedReviewPersistResult> {
  throw new Error(
    "Legacy BERSA file-backed rights admission is disabled. Use the server-only PostgreSQL rights-ledger ingestion path.",
  );
}
