import { describe, expect, it } from "vitest";
import { prepareTrainingCorpus, type CorpusInputRecord } from "../src/corpus-preparation";
import { assessBersaCorpusAdmission, assertBersaCorpusAdmitted } from "./corpus-admission";

const input = (id: string, text: string, overrides: Partial<CorpusInputRecord> = {}): CorpusInputRecord => ({
  id, title: `Document ${id}`, text, language: "fr", dossierId: "general",
  authorization: "cc-by", includeInTraining: true,
  sourceUrl: `https://example.org/${id}`, attribution: "Source CC-BY",
  rightsReview: {
    reviewId: "review-" + id, reviewerId: "test-reviewer",
    reviewedAt: "2026-12-15T12:00:00.000Z", authorization: "cc-by",
    evidenceUrl: "https://creativecommons.org/licenses/by/4.0/",
    evidenceDescription: "Licence vérifiée pour le document de test.",
    commercialUseConfirmed: true, derivativeUseConfirmed: true,
  },
  ...overrides,
});
const policy = {
  minimumRecords: 1, minimumTrainingRecords: 0,
  minimumValidationRecords: 0, minimumTestRecords: 0,
  requiredDossiers: ["general"], requiredLanguages: ["fr"],
  requireAttribution: true, requireSourceUrl: true,
  maximumCharactersPerRecord: 10_000,
};

describe("BERSA corpus admission", () => {
  it("admits an authorized, traceable prepared corpus", () => {
    const prepared = prepareTrainingCorpus([
      input("one", "Un contenu scientifique assez long pour constituer un document exploitable."),
    ]).records;
    const report = assessBersaCorpusAdmission(prepared, policy);
    expect(report.passed).toBe(true);
    expect(report.recordCount).toBe(1);
  });

  it("rejects missing source URLs before corpus admission", () => {
    const prepared = prepareTrainingCorpus([
      input("one", "Un contenu scientifique assez long pour constituer un document exploitable.", {
        sourceUrl: "",
      }),
    ]).records;
    expect(prepared).toHaveLength(0);
    const preparation = prepareTrainingCorpus([
      input("one", "Un contenu scientifique assez long pour constituer un document exploitable.", {
        sourceUrl: "",
      }),
    ]);
    expect(preparation.rejected[0]?.reason).toContain("URL de provenance absente");
    const report = assessBersaCorpusAdmission(prepared, policy);
    expect(report.passed).toBe(false);
    expect(report.failures).toContain("Nombre total de documents inférieur au minimum.");
    expect(() => assertBersaCorpusAdmitted(prepared, policy)).toThrow("admission rejected");
  });

  it("fails when a required language or dossier is absent", () => {
    const prepared = prepareTrainingCorpus([
      input("one", "Un contenu scientifique assez long pour constituer un document exploitable."),
    ]).records;
    const report = assessBersaCorpusAdmission(prepared, {
      ...policy, requiredLanguages: ["sw"], requiredDossiers: ["education"],
    });
    expect(report.failures).toContain("Langue obligatoire absente : sw.");
    expect(report.failures).toContain("Dossier obligatoire absent : education.");
  });

  it("reports missing split coverage without silently passing", () => {
    const prepared = prepareTrainingCorpus([
      input("one", "Un contenu scientifique assez long pour constituer un document exploitable."),
    ]).records;
    const report = assessBersaCorpusAdmission(prepared, {
      ...policy, minimumValidationRecords: 1,
    });
    expect(report.passed).toBe(false);
    expect(report.failures).toContain("Partition de validation insuffisante.");
  });
});
