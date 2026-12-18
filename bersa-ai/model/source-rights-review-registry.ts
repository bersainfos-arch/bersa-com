/**
 * Server-facing client for the append-only BERSA source rights-review ledger.
 * This records human decisions; it never grants training eligibility.
 */
import type { CorpusInputRecord } from "../src/corpus-preparation";

export interface BersaRightsReviewRpcClient {
  rpc(name: string, args: Readonly<Record<string, unknown>>):
    PromiseLike<{ data: unknown; error: { message: string } | null }>;
}
export type BersaRightsDecision = "approved" | "rejected" | "revoked";
export interface BersaRightsReviewInput {
  readonly dossierId: string;
  readonly candidateId: string;
  readonly decision: BersaRightsDecision;
  readonly authorization: "public-domain" | "cc0" | "cc-by" | "cc-by-sa" | "explicit-permission";
  /** Controlled operator reference, supplied by a trusted server-side workflow. */
  readonly reviewerId: string;
  readonly evidenceUrl: string;
  readonly evidenceDescription: string;
  readonly humanAttestationConfirmed: boolean;
  readonly commercialUseConfirmed: boolean;
  readonly derivativeUseConfirmed: boolean;
  readonly supersedesReviewId?: string;
}
export interface BersaRightsReviewRecord {
  readonly reviewId: string;
  readonly dossierId: string;
  readonly candidateId: string;
  readonly decision: BersaRightsDecision;
  readonly authorization: BersaRightsReviewInput["authorization"];
  readonly reviewerId: string;
  readonly reviewedAt: string;
  readonly evidenceUrl: string;
  readonly evidenceDescription: string;
  readonly commercialUseConfirmed: boolean;
  readonly derivativeUseConfirmed: boolean;
  readonly trainingEligible: false;
  readonly humanReviewed: boolean;
}
const DOSSIERS = new Set([
  "general", "education", "science", "mathematics", "law-governance",
  "history-culture", "technology", "economy-development", "health", "environment",
]);
const AUTHORIZATIONS = new Set(["public-domain", "cc0", "cc-by", "cc-by-sa", "explicit-permission"]);
function isAutomatedRightsAssessment(description: string): boolean {
  const normalized = description.normalize("NFKD").replace(/[\u0300-\u036f]/gu, "").toLowerCase();
  return [
    "analyse automatique",
    "detection automatique",
    "resultat indicatif a controler",
    "ne constitue pas une decision juridique",
    "approbation technique automatique",
    "rapport automatique bersa-lm",
    "analyse documentaire et des droits",
    "ce rapport decrit les detections",
    "ne vaut ni autorisation juridique",
    "aucune approbation humaine n'a ete enregistree",
    "bersa-lm-auto-rights-policy",
  ].some((marker) => normalized.includes(marker));
}
function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("BERSA rights-review RPC returned an invalid record.");
  }
  return value as Record<string, unknown>;
}
function parseRecord(value: unknown, dossierId: string, candidateId: string): BersaRightsReviewRecord {
  const item = asObject(value);
  const reviewedAt = item["reviewedAt"];
  if (item["dossierId"] !== dossierId || item["candidateId"] !== candidateId
    || typeof item["reviewId"] !== "string" || !/^[0-9a-f-]{36}$/i.test(item["reviewId"])
    || !["approved", "rejected", "revoked"].includes(String(item["decision"]))
    || !AUTHORIZATIONS.has(String(item["authorization"]))
    || typeof item["reviewerId"] !== "string" || !item["reviewerId"].trim()
    || typeof reviewedAt !== "string" || !Number.isFinite(Date.parse(reviewedAt))
    || typeof item["evidenceUrl"] !== "string"
    || typeof item["evidenceDescription"] !== "string" || !item["evidenceDescription"].trim()
    || typeof item["commercialUseConfirmed"] !== "boolean"
    || typeof item["derivativeUseConfirmed"] !== "boolean"
    || item["trainingEligible"] !== false) {
    throw new Error("BERSA rights-review RPC returned inconsistent or incomplete evidence.");
  }
  const date = new Date(reviewedAt);
  if (!Number.isFinite(date.getTime())) throw new Error("BERSA rights-review timestamp is invalid.");
  const evidence = new URL(item["evidenceUrl"]);
  if (!["http:", "https:"].includes(evidence.protocol) || evidence.username || evidence.password) {
    throw new Error("BERSA rights-review evidence URL is invalid.");
  }
  if (item["decision"] === "approved"
    && (item["commercialUseConfirmed"] !== true || item["derivativeUseConfirmed"] !== true)) {
    throw new Error("BERSA rights approval does not confirm required usage rights.");
  }
  // L’attestation humaine est contrôlée à l’entrée HTTP ; les décisions automatiques
  // restent identifiées par leur compte technique réservé.
  const humanReviewed = !String(item["reviewerId"]).startsWith("BERSA-LM-AUTO-RIGHTS-POLICY-");
  return { ...item, reviewedAt: date.toISOString(), humanReviewed } as unknown as BersaRightsReviewRecord;
}
export function createBersaSourceRightsReviewRegistry(client: BersaRightsReviewRpcClient) {
  return {
    async record(input: BersaRightsReviewInput): Promise<BersaRightsReviewRecord> {
      if (!DOSSIERS.has(input.dossierId) || !/^[a-f0-9]{64}$/.test(input.candidateId)
        || !["approved", "rejected", "revoked"].includes(input.decision)
        || !AUTHORIZATIONS.has(input.authorization)
        || !input.reviewerId.trim() || input.reviewerId.length > 120
        || !input.evidenceDescription.trim() || input.evidenceDescription.length > 2000
        || input.humanAttestationConfirmed !== true
        || !Number.isSafeInteger(input.evidenceDescription.length)
        || typeof input.commercialUseConfirmed !== "boolean"
        || typeof input.derivativeUseConfirmed !== "boolean"
        || (input.decision === "approved"
          && (!input.commercialUseConfirmed || !input.derivativeUseConfirmed))) {
        throw new Error("Invalid BERSA human rights-review input.");
      }
      const evidence = new URL(input.evidenceUrl);
      if (!["http:", "https:"].includes(evidence.protocol) || evidence.username || evidence.password
        || input.evidenceUrl.length > 2048) throw new Error("Invalid BERSA rights evidence URL.");
      const { data, error } = await client.rpc("bersa_record_source_rights_review", {
        p_dossier_id: input.dossierId,
        p_candidate_id: input.candidateId,
        p_decision: input.decision,
        p_authorization: input.authorization,
        p_reviewer_id: input.reviewerId,
        p_evidence_url: input.evidenceUrl,
        p_evidence_description: input.evidenceDescription,
        p_commercial_use_confirmed: input.commercialUseConfirmed,
        p_derivative_use_confirmed: input.derivativeUseConfirmed,
        p_supersedes_review_id: input.supersedesReviewId ?? null,
      });
      if (error) throw new Error("BERSA rights-review ledger failed: " + error.message);
      return parseRecord(data, input.dossierId, input.candidateId);
    },
    async getLatest(dossierId: string, candidateId: string): Promise<BersaRightsReviewRecord | null> {
      if (!DOSSIERS.has(dossierId) || !/^[a-f0-9]{64}$/.test(candidateId)) {
        throw new Error("Invalid BERSA rights-review lookup.");
      }
      const { data, error } = await client.rpc("bersa_get_source_rights_review", {
        p_dossier_id: dossierId, p_candidate_id: candidateId,
      });
      if (error) throw new Error("BERSA rights-review lookup failed: " + error.message);
      if (data === null) return null;
      return parseRecord(data, dossierId, candidateId);
    },
    async getApprovedCorpusEvidence(
      dossierId: string, candidateId: string,
    ): Promise<NonNullable<CorpusInputRecord["rightsReview"]>> {
      const review = await this.getLatest(dossierId, candidateId);
      if (!review || review.decision !== "approved" || !review.humanReviewed) {
        throw new Error("BERSA corpus admission blocked: no current human-approved rights review.");
      }
      return {
        reviewId: review.reviewId,
        reviewerId: review.reviewerId,
        reviewedAt: review.reviewedAt,
        authorization: review.authorization,
        evidenceUrl: review.evidenceUrl,
        evidenceDescription: review.evidenceDescription,
        commercialUseConfirmed: true,
        derivativeUseConfirmed: true,
      };
    },
  };
}
