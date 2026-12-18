import { describe, expect, it, vi } from "vitest";
import { createBersaSourceRightsReviewRegistry, type BersaRightsReviewInput } from "./source-rights-review-registry";

const input: BersaRightsReviewInput = {
  dossierId: "science",
  candidateId: "a".repeat(64),
  decision: "approved",
  authorization: "cc-by",
  reviewerId: "rights-reviewer",
  evidenceUrl: "https://creativecommons.org/licenses/by/4.0/",
  evidenceDescription: "Licence et périmètre des droits consultés par un vérificateur humain.",
  humanAttestationConfirmed: true,
  commercialUseConfirmed: true,
  derivativeUseConfirmed: true,
};
const row = {
  reviewId: "123e4567-e89b-12d3-a456-426614174000",
  dossierId: "science",
  candidateId: "a".repeat(64),
  decision: "approved",
  authorization: "cc-by",
  reviewerId: "rights-reviewer",
  reviewedAt: "2026-12-15T12:00:00.000Z",
  evidenceUrl: "https://creativecommons.org/licenses/by/4.0/",
  evidenceDescription: "Licence et périmètre des droits consultés par un vérificateur humain.",
  commercialUseConfirmed: true,
  derivativeUseConfirmed: true,
  trainingEligible: false,
};

describe("BERSA source rights-review registry", () => {
  it("records an approved human decision through the privileged RPC", async () => {
    const rpc = vi.fn(async () => ({ data: row, error: null }));
    const registry = createBersaSourceRightsReviewRegistry({ rpc });
    expect(await registry.record(input)).toMatchObject({ ...row, humanReviewed: true });
    expect(rpc).toHaveBeenCalledWith("bersa_record_source_rights_review", expect.objectContaining({
      p_dossier_id: "science",
      p_candidate_id: "a".repeat(64),
      p_decision: "approved",
    }));
  });

  it("accepts a reviewed justification containing automatic-analysis wording only after explicit human attestation", async () => {
    const rpc = vi.fn();
    const registry = createBersaSourceRightsReviewRegistry({ rpc });
    await expect(registry.record({
      ...input,
      humanAttestationConfirmed: false,
      evidenceDescription: "Analyse automatique de la page. Résultat indicatif à contrôler.",
    })).rejects.toThrow("Invalid BERSA human rights-review input");
    expect(rpc).not.toHaveBeenCalled();

    const invalidStoredReview = createBersaSourceRightsReviewRegistry({
      rpc: vi.fn(async () => ({
        data: { ...row, evidenceDescription: "Détection automatique. Ne constitue pas une décision juridique." },
        error: null,
      })),
    });
    await expect(invalidStoredReview.getLatest("science", "a".repeat(64)))
      .resolves.toMatchObject({ decision: "approved", humanReviewed: true });
    await expect(invalidStoredReview.getApprovedCorpusEvidence("science", "a".repeat(64)))
      .resolves.toMatchObject({ reviewId: row.reviewId });
  });

  it("rejects automated policy approvals as human rights evidence", async () => {
    const rpc = vi.fn();
    const registry = createBersaSourceRightsReviewRegistry({ rpc });
    await expect(registry.record({
      ...input,
      humanAttestationConfirmed: false,
      evidenceDescription: "Approbation technique automatique BERSA-LM · politique v1.",
    })).rejects.toThrow("Invalid BERSA human rights-review input");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("does not treat an automated policy identity as a human reviewer", async () => {
    const automatedIdentity = createBersaSourceRightsReviewRegistry({
      rpc: vi.fn(async () => ({
        data: {
          ...row,
          reviewerId: "BERSA-LM-AUTO-RIGHTS-POLICY-v1",
          evidenceDescription: "Licence examinée et conditions répertoriées.",
        },
        error: null,
      })),
    });
    await expect(automatedIdentity.getLatest("science", "a".repeat(64)))
      .resolves.toMatchObject({ decision: "approved", humanReviewed: false });
    await expect(automatedIdentity.getApprovedCorpusEvidence("science", "a".repeat(64)))
      .rejects.toThrow("no current human-approved rights review");
  });

  it("rejects the automatically generated inspection report as human evidence", async () => {
    const rpc = vi.fn();
    const registry = createBersaSourceRightsReviewRegistry({ rpc });
    await expect(registry.record({
      ...input,
      humanAttestationConfirmed: false,
      evidenceDescription: "Rapport automatique BERSA-LM — analyse documentaire et des droits. Conclusion : ce rapport décrit les détections et leurs limites ; il ne vaut ni autorisation juridique ni admission au corpus.",
    })).rejects.toThrow("Invalid BERSA human rights-review input");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses approval without commercial and derivative-use confirmation", async () => {
    const rpc = vi.fn();
    const registry = createBersaSourceRightsReviewRegistry({ rpc });
    await expect(registry.record({ ...input, derivativeUseConfirmed: false }))
      .rejects.toThrow("Invalid BERSA human rights-review input");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses invalid dossier, candidate, and unsafe evidence URLs", async () => {
    const rpc = vi.fn();
    const registry = createBersaSourceRightsReviewRegistry({ rpc });
    await expect(registry.record({ ...input, dossierId: "other" })).rejects.toThrow("Invalid");
    await expect(registry.record({ ...input, evidenceUrl: "javascript:alert(1)" })).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns only a current approved decision as corpus evidence", async () => {
    const rpc = vi.fn(async () => ({ data: row, error: null }));
    const registry = createBersaSourceRightsReviewRegistry({ rpc });
    await expect(registry.getApprovedCorpusEvidence("science", "a".repeat(64)))
      .resolves.toMatchObject({ reviewId: row.reviewId, authorization: "cc-by" });
    const rejected = createBersaSourceRightsReviewRegistry({
      rpc: vi.fn(async () => ({ data: { ...row, decision: "revoked" }, error: null })),
    });
    await expect(rejected.getApprovedCorpusEvidence("science", "a".repeat(64)))
      .rejects.toThrow("no current human-approved rights review");
  });

  it("treats an empty review lookup as unapproved", async () => {
    const registry = createBersaSourceRightsReviewRegistry({
      rpc: vi.fn(async () => ({ data: null, error: null })),
    });
    await expect(registry.getApprovedCorpusEvidence("science", "a".repeat(64)))
      .rejects.toThrow("no current human-approved rights review");
  });

  it("fails closed on inconsistent RPC output and database errors", async () => {
    const invalid = createBersaSourceRightsReviewRegistry({
      rpc: vi.fn(async () => ({ data: { ...row, trainingEligible: true }, error: null })),
    });
    await expect(invalid.record(input)).rejects.toThrow("inconsistent");
    const failed = createBersaSourceRightsReviewRegistry({
      rpc: vi.fn(async () => ({ data: null, error: { message: "migration not applied" } })),
    });
    await expect(failed.record(input)).rejects.toThrow("migration not applied");
  });
});
