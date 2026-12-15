/**
 * BERSA Image training-corpus admission gate.
 *
 * Metadata-only: this module never downloads, stores, or reads image bytes.
 * It blocks unreviewed/private material from entering a training corpus.
 */

export type BersaImageRightsBasis =
  | "public-domain"
  | "open-license"
  | "direct-permission";

export type BersaImageOrigin =
  | "public-corpus"
  | "creator-submission"
  | "user-upload";

export type BersaImagePrivacy = "public" | "personal" | "sensitive";

export interface BersaImageCorpusCandidate {
  readonly candidateId: string;
  readonly sourceUri: string;
  readonly origin: BersaImageOrigin;
  readonly assetSha256: string;
  readonly caption: string;
  readonly creator: string;
  readonly rightsHolder: string;
  readonly rightsBasis: BersaImageRightsBasis;
  readonly licenseOrPermissionId: string;
  readonly evidenceReference: string;
  readonly trainingScopeConfirmed: boolean;
  readonly privacy: BersaImagePrivacy;
  readonly explicitTrainingConsent: boolean;
  readonly attributionRequired: boolean;
  readonly attributionText?: string;
}

export interface BersaImageAdmissionDecision {
  readonly candidateId: string;
  readonly assetSha256: string;
  readonly admitted: boolean;
  readonly reasons: readonly string[];
  readonly requiredReview: "human-rights-review";
}

const SHA256_PATTERN = /^[a-f0-9]{64}$/i;

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * A candidate is only eligible for human review after its metadata passes
 * basic provenance, permission, privacy and integrity checks.
 * Passing this gate is not itself legal approval or corpus admission.
 */
export function evaluateBersaImageCorpusCandidate(
  candidate: BersaImageCorpusCandidate,
): BersaImageAdmissionDecision {
  const reasons: string[] = [];

  if (!candidate.candidateId.trim()) reasons.push("missing-candidate-id");
  if (!isHttpsUrl(candidate.sourceUri)) reasons.push("source-must-be-https");
  if (!SHA256_PATTERN.test(candidate.assetSha256)) reasons.push("invalid-sha256");
  if (!candidate.caption.trim()) reasons.push("missing-caption");
  if (!candidate.creator.trim()) reasons.push("missing-creator");
  if (!candidate.rightsHolder.trim()) reasons.push("missing-rights-holder");
  if (!candidate.licenseOrPermissionId.trim()) reasons.push("missing-license-or-permission-id");
  if (!candidate.evidenceReference.trim()) reasons.push("missing-rights-evidence");
  if (!candidate.trainingScopeConfirmed) reasons.push("model-training-scope-not-confirmed");

  if (candidate.privacy === "sensitive") {
    reasons.push("sensitive-content-prohibited");
  }
  if (candidate.privacy === "personal" && !candidate.explicitTrainingConsent) {
    reasons.push("personal-content-requires-explicit-training-consent");
  }
  if (candidate.origin === "user-upload" && !candidate.explicitTrainingConsent) {
    reasons.push("user-upload-excluded-without-separate-training-consent");
  }
  if (candidate.rightsBasis === "direct-permission" && !candidate.explicitTrainingConsent) {
    reasons.push("direct-permission-must-be-explicit");
  }
  if (candidate.rightsBasis === "open-license" && !candidate.licenseOrPermissionId.trim()) {
    reasons.push("open-license-identifier-required");
  }
  if (candidate.attributionRequired && !candidate.attributionText?.trim()) {
    reasons.push("required-attribution-missing");
  }

  return Object.freeze({
    candidateId: candidate.candidateId,
    assetSha256: candidate.assetSha256.toLowerCase(),
    admitted: reasons.length === 0,
    reasons: Object.freeze(reasons),
    requiredReview: "human-rights-review",
  });
}

/** Prevent the same content digest from being admitted twice in one batch. */
export function findBersaImageCorpusDuplicates(
  decisions: readonly BersaImageAdmissionDecision[],
): readonly string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const decision of decisions) {
    if (!decision.admitted) continue;
    const digest = decision.assetSha256.toLowerCase();
    if (seen.has(digest)) duplicates.add(digest);
    seen.add(digest);
  }
  return Object.freeze([...duplicates]);
}
