/**
 * Persistent human-review queue for BERSA-LM source documents.
 *
 * This layer never grants training permission automatically. Discovery,
 * metadata inspection and text extraction are evidence only. A separate,
 * explicit reviewer decision is required before corpus admission.
 */
import type { BersaSourceCandidate } from "./dossier-source-discovery";
import type { BersaCandidateVerification } from "./source-candidate-verification";
import type { BersaExtractedDocument } from "./dossier-document-extraction";
import type { BersaArtifactStore } from "./artifact-store";

export type BersaHumanRightsDecision =
  | { readonly status: "pending" }
  | {
      readonly status: "rejected";
      readonly reviewerId: string;
      readonly reviewedAt: string;
      readonly reason: string;
    }
  | {
      readonly status: "approved";
      readonly reviewerId: string;
      readonly reviewedAt: string;
      readonly authorization: "public-domain-verified" | "cc0" | "cc-by" | "cc-by-sa" | "explicit-permission";
      readonly evidenceUrl: string;
      readonly evidenceDescription: string;
      readonly jurisdiction?: string;
      readonly commercialUseConfirmed: true;
      readonly derivativeUseConfirmed: true;
    };

export interface BersaSourceReviewRecord {
  readonly format: "BERSA-SOURCE-REVIEW";
  readonly version: 1;
  readonly reviewId: string;
  readonly dossierId: string;
  readonly sourceUrl: string;
  readonly title: string;
  readonly authors: readonly string[];
  readonly publicationDate?: string;
  readonly doi?: string;
  readonly declaredLicenseUrl?: string;
  readonly declaredRights: BersaCandidateVerification["declaredRights"];
  readonly rightsEvidence: string;
  readonly extractedText: string;
  readonly extractedCharacters: number;
  readonly extractionFormat: BersaExtractedDocument["format"];
  readonly extractionStatus: BersaExtractedDocument["extractionStatus"];
  readonly discoveredAt: string;
  readonly decision: BersaHumanRightsDecision;
  readonly trainingEligible: false;
}

export interface BersaSourceReviewInput {
  readonly candidate: BersaSourceCandidate;
  readonly verification: BersaCandidateVerification;
  readonly extraction: BersaExtractedDocument;
  readonly reviewId: string;
}

export interface BersaSourceReviewStoreOptions {
  readonly prefix: string;
  readonly queueId: string;
}

function safeId(value: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(value) || value.includes("..")) {
    throw new Error("Invalid BERSA source-review identifier.");
  }
  return value;
}

function safeHttpUrl(value: string): string {
  const url = new URL(value);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Source-review evidence must use a public HTTP(S) URL.");
  }
  return url.toString();
}

/** Save a candidate and extracted text as pending review, never as training data. */
export async function enqueueBersaSourceForHumanReview(
  store: BersaArtifactStore,
  options: BersaSourceReviewStoreOptions,
  input: BersaSourceReviewInput,
): Promise<BersaSourceReviewRecord> {
  const prefix = safeId(options.prefix);
  const queueId = safeId(options.queueId);
  const reviewId = safeId(input.reviewId);
  const { candidate, verification, extraction } = input;
  if (candidate.trainingEligible !== false || verification.trainingEligible !== false
    || extraction.trainingEligible !== false) {
    throw new Error("BERSA review queue accepts only quarantined source material.");
  }
  if (candidate.dossierId !== verification.dossierId
    || candidate.url !== verification.requestedUrl
    || extraction.extractionStatus !== "extracted"
    || extraction.characterCount !== extraction.text.length
    || extraction.text.length < 200) {
    throw new Error("Candidate, verification and extracted document are inconsistent or incomplete.");
  }
  if (!["html", "jats-xml", "tei-xml", "plain-text"].includes(extraction.format)) {
    throw new Error("Unsupported extracted document format.");
  }
  const sourceUrl = safeHttpUrl(candidate.url);
  if (verification.finalUrl) safeHttpUrl(verification.finalUrl);
  const key = `${prefix}/source-review/${queueId}/${reviewId}.json`;
  if (await store.get(key)) throw new Error("BERSA source-review record already exists.");
  const record: BersaSourceReviewRecord = {
    format: "BERSA-SOURCE-REVIEW",
    version: 1,
    reviewId,
    dossierId: candidate.dossierId,
    sourceUrl,
    title: extraction.title ?? verification.pageTitle ?? candidate.title,
    authors: extraction.authors.length ? [...extraction.authors]
      : verification.author ? [verification.author] : [],
    ...(extraction.publicationDate ?? verification.publicationDate
      ? { publicationDate: extraction.publicationDate ?? verification.publicationDate } : {}),
    ...(extraction.doi ? { doi: extraction.doi } : {}),
    ...(verification.declaredLicenseUrl ? { declaredLicenseUrl: verification.declaredLicenseUrl } : {}),
    declaredRights: verification.declaredRights,
    rightsEvidence: verification.rightsEvidence,
    extractedText: extraction.text,
    extractedCharacters: extraction.characterCount,
    extractionFormat: extraction.format,
    extractionStatus: extraction.extractionStatus,
    discoveredAt: new Date().toISOString(),
    decision: { status: "pending" },
    trainingEligible: false,
  };
  await store.put(key, new TextEncoder().encode(JSON.stringify(record)), {
    "content-type": "application/json",
    "bersa-format": "source-review-pending-v1",
  });
  return record;
}

/** Read one pending/decided review record with basic integrity checks. */
export async function readBersaSourceReviewRecord(
  store: BersaArtifactStore,
  options: BersaSourceReviewStoreOptions,
  reviewIdValue: string,
): Promise<BersaSourceReviewRecord | null> {
  const key = `${safeId(options.prefix)}/source-review/${safeId(options.queueId)}/${safeId(reviewIdValue)}.json`;
  const bytes = await store.get(key);
  if (!bytes) return null;
  let value: unknown;
  try { value = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new Error("BERSA source-review record is not valid JSON."); }
  if (!value || typeof value !== "object") throw new Error("Invalid BERSA source-review record.");
  const record = value as BersaSourceReviewRecord;
  if (record.format !== "BERSA-SOURCE-REVIEW" || record.version !== 1
    || record.reviewId !== reviewIdValue || record.trainingEligible !== false
    || typeof record.extractedText !== "string"
    || record.extractedCharacters !== record.extractedText.length
    || !record.decision || !["pending", "approved", "rejected"].includes(record.decision.status)) {
    throw new Error("BERSA source-review record failed integrity checks.");
  }
  return record;
}

/**
 * Record an explicit human decision. Approval is deliberately restricted to
 * verified permissive rights or explicit permission covering commercial and
 * derivative use. This does not itself insert the document into training.
 */
export async function decideBersaSourceRights(
  store: BersaArtifactStore,
  options: BersaSourceReviewStoreOptions,
  reviewId: string,
  decision: Exclude<BersaHumanRightsDecision, { status: "pending" }>,
): Promise<BersaSourceReviewRecord> {
  const current = await readBersaSourceReviewRecord(store, options, reviewId);
  if (!current) throw new Error("BERSA source-review record not found.");
  if (current.decision.status !== "pending") throw new Error("BERSA source-review decision is immutable.");
  if (!decision.reviewerId.trim() || !Number.isFinite(Date.parse(decision.reviewedAt))) {
    throw new Error("A valid reviewer identity and review timestamp are required.");
  }
  if (decision.status === "rejected" && !decision.reason.trim()) {
    throw new Error("A rejection reason is required.");
  }
  if (decision.status === "approved") {
    safeHttpUrl(decision.evidenceUrl);
    if (!decision.evidenceDescription.trim()
      || decision.commercialUseConfirmed !== true || decision.derivativeUseConfirmed !== true) {
      throw new Error("Approval requires explicit evidence of commercial and derivative-use permission.");
    }
    if (decision.authorization === "public-domain-verified" && !decision.jurisdiction?.trim()) {
      throw new Error("Public-domain approval requires a jurisdiction.");
    }
  }
  const next: BersaSourceReviewRecord = { ...current, decision };
  const key = `${safeId(options.prefix)}/source-review/${safeId(options.queueId)}/${safeId(reviewId)}.json`;
  await store.put(key, new TextEncoder().encode(JSON.stringify(next)), {
    "content-type": "application/json",
    "bersa-format": "source-review-decision-v1",
  });
  return next;
}
