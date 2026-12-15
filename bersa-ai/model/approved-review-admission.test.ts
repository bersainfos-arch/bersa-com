import { describe, expect, it } from "vitest";
import { approvedBersaReviewToCorpusInput } from "./approved-review-admission";
import type { BersaSourceReviewRecord } from "./source-review-store";

const approved: BersaSourceReviewRecord = {
  format: "BERSA-SOURCE-REVIEW", version: 1, reviewId: "review-001",
  dossierId: "science", sourceUrl: "https://example.org/paper",
  title: "Étude scientifique", authors: ["A. Chercheur"],
  declaredRights: "cc-by", rightsEvidence: "Licence annoncée",
  extractedText: "Texte scientifique vérifié. ".repeat(12),
  extractedCharacters: "Texte scientifique vérifié. ".repeat(12).length,
  extractionFormat: "html", extractionStatus: "extracted",
  discoveredAt: "2026-01-01T00:00:00.000Z",
  decision: { status: "approved", reviewerId: "reviewer-1",
    reviewedAt: "2026-01-02T00:00:00.000Z", authorization: "cc-by",
    evidenceUrl: "https://example.org/license", evidenceDescription: "Licence CC BY vérifiée",
    commercialUseConfirmed: true, derivativeUseConfirmed: true },
  trainingEligible: false,
};

describe("approved BERSA review admission", () => {
  it("converts an approved item while preserving provenance and dossier", () => {
    const record = approvedBersaReviewToCorpusInput(approved, {
      language: "fr", includeInTraining: true,
    });
    expect(record.authorization).toBe("cc-by");
    expect(record.dossierId).toBe("science");
    expect(record.sourceUrl).toBe(approved.sourceUrl);
    expect(record.rightsReview).toEqual({
      reviewId: approved.reviewId,
      reviewerId: approved.decision.reviewerId,
      reviewedAt: approved.decision.reviewedAt,
      authorization: approved.decision.authorization,
      evidenceUrl: approved.decision.evidenceUrl,
      evidenceDescription: approved.decision.evidenceDescription,
      commercialUseConfirmed: true,
      derivativeUseConfirmed: true,
    });
    expect(record.includeInTraining).toBe(true);
  });

  it("rejects pending or rejected items", () => {
    const pending = { ...approved, decision: { status: "pending" as const } };
    expect(() => approvedBersaReviewToCorpusInput(pending, {
      language: "fr", includeInTraining: true,
    })).toThrow("explicitly approved");
  });

  it("requires an explicit language code", () => {
    expect(() => approvedBersaReviewToCorpusInput(approved, {
      language: "French", includeInTraining: true,
    })).toThrow("valid explicit language");
  });

  it("preserves explicit permission as its own authorization class", () => {
    const permitted = { ...approved, decision: { ...approved.decision,
      authorization: "explicit-permission" as const } };
    expect(approvedBersaReviewToCorpusInput(permitted, {
      language: "fr", includeInTraining: true,
    }).authorization).toBe("explicit-permission");
  });
});
