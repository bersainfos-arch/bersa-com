import {
  evaluateBersaImageCorpusCandidate,
  type BersaImageAdmissionDecision,
  type BersaImageCorpusCandidate,
} from "./corpus-admission";

export type BersaImageReviewStatus = "pending" | "approved" | "rejected";

export interface BersaImageCorpusRegistryEntry {
  readonly candidate: BersaImageCorpusCandidate;
  readonly eligibility: BersaImageAdmissionDecision;
  readonly reviewStatus: BersaImageReviewStatus;
  readonly reviewerId?: string;
  readonly reviewNote?: string;
  readonly reviewedAt?: string;
}

export interface BersaImageReviewAction {
  readonly reviewerId: string;
  readonly note: string;
  readonly reviewedAt: string;
}

/**
 * Creates a pending review record. Eligibility checks never grant final
 * permission: a named reviewer must explicitly approve the candidate.
 */
export function registerBersaImageCandidate(
  candidate: BersaImageCorpusCandidate,
): BersaImageCorpusRegistryEntry {
  return Object.freeze({
    candidate: Object.freeze({ ...candidate }),
    eligibility: evaluateBersaImageCorpusCandidate(candidate),
    reviewStatus: "pending",
  });
}

export function reviewBersaImageCandidate(
  entry: BersaImageCorpusRegistryEntry,
  decision: "approved" | "rejected",
  action: BersaImageReviewAction,
): BersaImageCorpusRegistryEntry {
  if (entry.reviewStatus !== "pending") {
    throw new Error("BERSA Image candidate has already been reviewed.");
  }
  if (!entry.eligibility.admitted && decision === "approved") {
    throw new Error("Ineligible BERSA Image candidate cannot be approved.");
  }
  if (!action.reviewerId.trim() || !action.note.trim()) {
    throw new Error("Reviewer identity and review note are required.");
  }
  const reviewedAt = new Date(action.reviewedAt);
  if (!Number.isFinite(reviewedAt.getTime())) {
    throw new Error("A valid review timestamp is required.");
  }
  return Object.freeze({
    ...entry,
    reviewStatus: decision,
    reviewerId: action.reviewerId.trim(),
    reviewNote: action.note.trim(),
    reviewedAt: reviewedAt.toISOString(),
  });
}

/** Only explicitly approved entries may be selected for a training manifest. */
export function selectApprovedBersaImageCandidates(
  entries: readonly BersaImageCorpusRegistryEntry[],
): readonly BersaImageCorpusRegistryEntry[] {
  const selected = entries.filter(
    (entry) => entry.eligibility.admitted && entry.reviewStatus === "approved",
  );
  const digests = new Set<string>();
  for (const entry of selected) {
    const recalculated = evaluateBersaImageCorpusCandidate(entry.candidate);
    if (!recalculated.admitted
      || recalculated.candidateId !== entry.eligibility.candidateId
      || recalculated.assetSha256 !== entry.eligibility.assetSha256) {
      throw new Error("Approved BERSA Image candidate metadata no longer matches its admission decision.");
    }
    if (!entry.reviewerId?.trim() || !entry.reviewNote?.trim()
      || !entry.reviewedAt || !Number.isFinite(new Date(entry.reviewedAt).getTime())) {
      throw new Error("Approved BERSA Image candidate is missing valid review evidence.");
    }
    const digest = recalculated.assetSha256;
    if (digests.has(digest)) {
      throw new Error(`Duplicate approved BERSA Image asset: ${digest}`);
    }
    digests.add(digest);
  }
  return Object.freeze(selected);
}
