import { describe, expect, it } from "vitest";
import { canonicalizeBersaCorpusSourceUrl, createBersaCorpusCandidateId, prepareBersaCorpusImport, type BersaCorpusImportInput } from "./reviewed-corpus-preparation";

async function candidateId(dossierId: string, url: string): Promise<string> {
  const bytes = new TextEncoder().encode(dossierId + "\n" + url);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function input(overrides: Partial<BersaCorpusImportInput> = {}): Promise<BersaCorpusImportInput> {
  const url = "https://example.org/paper";
  return {
    id: "doc-1", candidateId: await candidateId("science", url),
    dossierId: "science", title: "Article scientifique",
    text: "Ce contenu scientifique est suffisamment long pour être utilisé comme fixture de préparation du corpus BERSA.",
    language: "fr", authorization: "unknown", sourceUrl: url,
    attribution: "Source institutionnelle identifiée", includeInTraining: true,
    ...overrides,
  };
}
describe("BERSA corpus import preparation", () => {
  it("reconciles candidate fingerprints against the exact canonical source URL", async () => {
    const canonical = canonicalizeBersaCorpusSourceUrl("https://ARXIV.org/abs/2602.09373v2/?utm_source=bersa#abstract");
    expect(canonical).toBe("https://arxiv.org/abs/2602.09373v2");
    const first = await createBersaCorpusCandidateId("general", canonical);
    const second = await createBersaCorpusCandidateId("general", canonical);
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(second).toBe(first);
    expect(await createBersaCorpusCandidateId("science", canonical)).not.toBe(first);
  });

  it("accepts traceable material without licence proof or human legal review", async () => {
    const source = await input();
    const report = await prepareBersaCorpusImport([source]);
    expect(report.records).toHaveLength(1);
    expect(report.records[0]?.authorization).toBe("unknown");
    expect(report.records[0]?.rightsReview).toBeUndefined();
  });

  it("preserves server-verified rights evidence for the later training gate", async () => {
    const rightsReview = {
      reviewId: "d7b0e6b7-0c88-4b5a-9f1b-08c5d2c3b5a1",
      reviewerId: "operator-user",
      reviewedAt: "2026-12-19T12:00:00.000Z",
      authorization: "cc-by" as const,
      evidenceUrl: "https://creativecommons.org/licenses/by/4.0/",
      evidenceDescription: "Licence consultée et usages vérifiés.",
      commercialUseConfirmed: true as const,
      derivativeUseConfirmed: true as const,
    };
    const report = await prepareBersaCorpusImport([await input({
      authorization: "cc-by", rightsReview,
    })]);
    expect(report.records).toHaveLength(1);
    expect(report.records[0]?.rightsReview).toEqual(rightsReview);
  });

  it("rejects a source URL that does not hash to the registered candidate ID", async () => {
    const source = await input({ sourceUrl: "https://example.org/other" });
    const report = await prepareBersaCorpusImport([source]);
    expect(report.records).toHaveLength(0);
    expect(report.rejected[0]?.reason).toContain("ne correspond pas");
  });

  it("rejects an explicitly excluded record", async () => {
    const source = await input({ includeInTraining: false });
    const report = await prepareBersaCorpusImport([source]);
    expect(report.records).toHaveLength(0);
    expect(report.rejected[0]?.reason).toContain("non autorisée explicitement");
  });

  it("requires attribution and source provenance as technical corpus integrity fields", async () => {
    const source = await input({ attribution: "" });
    const report = await prepareBersaCorpusImport([source]);
    expect(report.records).toHaveLength(0);
    expect(report.rejected[0]?.reason).toContain("Provenance/attribution");
  });
});