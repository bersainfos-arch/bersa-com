/**
 * Converts a human-approved source-review item into a corpus input record.
 * Language is supplied explicitly because extraction must not guess it.
 */
import type { CorpusInputRecord, CorpusAuthorization } from "../src/corpus-preparation";
import type { BersaSourceReviewRecord } from "./source-review-store";

export interface BersaApprovedReviewAdmissionOptions {
  readonly language: string;
  readonly includeInTraining: true;
}

const AUTHORIZATION_MAP: Readonly<Record<
  "public-domain-verified" | "cc0" | "cc-by" | "cc-by-sa" | "explicit-permission",
  CorpusAuthorization
>> = {
  "public-domain-verified": "public-domain",
  "cc0": "cc0",
  "cc-by": "cc-by",
  "cc-by-sa": "cc-by-sa",
  "explicit-permission": "explicit-permission",
};

/** Fail closed: pending/rejected records can never become corpus inputs. */
export function approvedBersaReviewToCorpusInput(
  review: BersaSourceReviewRecord,
  options: BersaApprovedReviewAdmissionOptions,
): CorpusInputRecord {
  if (review.format !== "BERSA-SOURCE-REVIEW" || review.version !== 1
    || review.trainingEligible !== false || review.extractionStatus !== "extracted"
    || review.extractedCharacters !== review.extractedText.length
    || review.extractedText.length < 200) {
    throw new Error("BERSA review item failed integrity or extraction checks.");
  }
  if (review.decision.status !== "approved") {
    throw new Error("Only an explicitly approved BERSA source may enter corpus preparation.");
  }
  if (!review.decision.reviewerId.trim()
    || !Number.isFinite(Date.parse(review.decision.reviewedAt))
    || !review.decision.evidenceDescription.trim()
    || !review.decision.evidenceUrl.trim()
    || review.decision.commercialUseConfirmed !== true
    || review.decision.derivativeUseConfirmed !== true) {
    throw new Error("Human rights approval is incomplete.");
  }
  const language = options.language.trim();
  if (!/^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(language)) {
    throw new Error("A valid explicit language code is required (for example fr, en or sw).");
  }
  const authorization = AUTHORIZATION_MAP[review.decision.authorization];
  return {
    id: review.reviewId,
    title: review.title,
    text: review.extractedText,
    language,
    authorization,
    sourceUrl: review.sourceUrl,
    attribution: review.authors.length
      ? review.authors.join(", ") + " — " + review.title
      : review.title + " — source: " + review.sourceUrl,
    dossierId: review.dossierId,
    rightsReview: {
      reviewId: review.reviewId,
      reviewerId: review.decision.reviewerId,
      reviewedAt: review.decision.reviewedAt,
      authorization: review.decision.authorization,
      evidenceUrl: review.decision.evidenceUrl,
      evidenceDescription: review.decision.evidenceDescription,
      ...(review.decision.jurisdiction ? { jurisdiction: review.decision.jurisdiction } : {}),
      commercialUseConfirmed: true,
      derivativeUseConfirmed: true,
    },
    includeInTraining: options.includeInTraining,
  };
}
