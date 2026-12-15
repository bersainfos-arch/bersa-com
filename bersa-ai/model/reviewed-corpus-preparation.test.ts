import { describe, expect, it, vi } from "vitest";
import { prepareBersaReviewedCorpus, type BersaApprovedRightsEvidenceProvider, type BersaReviewedCorpusInput } from "./reviewed-corpus-preparation";

async function candidateId(dossierId: string, url: string): Promise<string> {
  const bytes = new TextEncoder().encode(dossierId + "\n" + url);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
const evidence = {
  reviewId: "123e4567-e89b-12d3-a456-426614174000",
  reviewerId: "human-reviewer",
  reviewedAt: "2026-12-15T12:00:00.000Z",
  authorization: "cc-by",
  evidenceUrl: "https://creativecommons.org/licenses/by/4.0/",
  evidenceDescription: "Licence et conditions vérifiées par un opérateur humain.",
  commercialUseConfirmed: true as const,
  derivativeUseConfirmed: true as const,
};
async function input(overrides: Partial<BersaReviewedCorpusInput> = {}): Promise<BersaReviewedCorpusInput> {
  const url = "https://example.org/paper";
  return {
    id: "doc-1", candidateId: await candidateId("science", url),
    dossierId: "science", title: "Article scientifique",
    text: "Ce contenu scientifique est suffisamment long pour être utilisé comme fixture de préparation du corpus BERSA.",
    language: "fr", authorization: "cc-by", sourceUrl: url,
    attribution: "Auteur, licence CC BY", includeInTraining: true,
    ...overrides,
  };
}
describe("BERSA reviewed corpus preparation", () => {
  it("loads rights evidence from the trusted provider instead of accepting caller evidence", async () => {
    const source = await input();
    const provider: BersaApprovedRightsEvidenceProvider = {
      getApprovedCorpusEvidence: vi.fn(async () => evidence),
    };
    const report = await prepareBersaReviewedCorpus([source], provider);
    expect(report.records).toHaveLength(1);
    expect(report.records[0]?.rightsReview).toEqual(evidence);
    expect(provider.getApprovedCorpusEvidence).toHaveBeenCalledWith("science", source.candidateId);
  });

  it("rejects a source URL that does not hash to the registered candidate ID", async () => {
    const source = await input({ sourceUrl: "https://example.org/other" });
    const provider = { getApprovedCorpusEvidence: vi.fn(async () => evidence) };
    const report = await prepareBersaReviewedCorpus([source], provider);
    expect(report.records).toHaveLength(0);
    expect(report.rejected[0]?.reason).toContain("ne correspond pas");
    expect(provider.getApprovedCorpusEvidence).not.toHaveBeenCalled();
  });

  it("rejects a rights decision whose authorization differs from the document", async () => {
    const source = await input();
    const provider = { getApprovedCorpusEvidence: vi.fn(async () => ({ ...evidence, authorization: "cc0" })) };
    const report = await prepareBersaReviewedCorpus([source], provider);
    expect(report.records).toHaveLength(0);
    expect(report.rejected[0]?.reason).toContain("ne correspond pas à la décision");
  });

  it("blocks missing or revoked human approval", async () => {
    const source = await input();
    const provider = { getApprovedCorpusEvidence: vi.fn(async () => { throw new Error("no current approved human rights review"); }) };
    const report = await prepareBersaReviewedCorpus([source], provider);
    expect(report.records).toHaveLength(0);
    expect(report.rejected[0]?.reason).toContain("no current approved");
  });

  it("still requires explicit training inclusion after legal approval", async () => {
    const source = await input({ includeInTraining: false });
    const report = await prepareBersaReviewedCorpus([source], {
      getApprovedCorpusEvidence: vi.fn(async () => evidence),
    });
    expect(report.records).toHaveLength(0);
    expect(report.rejected[0]?.reason).toContain("non autorisée explicitement");
  });
});
