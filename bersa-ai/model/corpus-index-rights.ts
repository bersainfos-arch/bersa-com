/** Rights status for a searchable corpus index entry. Indexing never grants training rights. */
export interface BersaCorpusIndexRightsStatus {
  readonly trainingEligible: boolean;
  readonly trainingStatus: "human-approved" | "not-authorized-for-training";
}

export function buildBersaCorpusIndexRightsStatus(
  approvedRightsReview: { readonly reviewId: string } | null,
): BersaCorpusIndexRightsStatus {
  const approved = approvedRightsReview !== null
    && typeof approvedRightsReview.reviewId === "string"
    && approvedRightsReview.reviewId.trim().length > 0;
  return {
    trainingEligible: approved,
    trainingStatus: approved ? "human-approved" : "not-authorized-for-training",
  };
}
