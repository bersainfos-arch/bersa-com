import { describe, expect, it } from "vitest";
import { prepareBersaCorpusImport, type BersaCorpusImportInput } from "./reviewed-corpus-preparation";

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
  it("accepts traceable material without licence proof or human legal review", async () => {
    const source = await input();
    const report = await prepareBersaCorpusImport([source]);
    expect(report.records).toHaveLength(1);
    expect(report.records[0]?.authorization).toBe("unknown");
    expect(report.records[0]?.rightsReview).toBeUndefined();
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