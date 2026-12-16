import { describe, expect, it } from "vitest";
import { BERSA_TRAINING_DOSSIERS, BERSA_MIN_RECORDS_PER_DOSSIER, assessBersaCorpusCoverage, assertBersaCorpusReady, validateBersaDossierInputs } from "./training-dossiers";
import type { PreparedCorpusRecord } from "../src/corpus-preparation";

const record = {
  id: "doc-1",
  title: "Document scientifique autorisé",
  text: "Ce document contient un texte suffisamment long pour les tests du système de préparation des corpus BERSA.",
  language: "fr",
  authorization: "cc-by" as const,
  sourceUrl: "https://example.org/document",
  attribution: "Auteur et source",
  includeInTraining: true,
};

describe("BERSA multi-dossier training registry", () => {
  it("defines the ten stable scientific dossier IDs and unique folder names", () => {
    expect(BERSA_TRAINING_DOSSIERS).toHaveLength(10);
    expect(BERSA_TRAINING_DOSSIERS.map((item) => item.id)).toEqual([
      "general", "education", "science", "mathematics", "law-governance",
      "history-culture", "technology", "economy-development", "health", "environment",
    ]);
    expect(BERSA_TRAINING_DOSSIERS.map((item) => item.folder)).toEqual([
      "01-general", "02-education", "03-sciences", "04-mathematiques",
      "05-droit-gouvernance", "06-histoire-cultures", "07-technologies-numerique",
      "08-economie-developpement", "09-sante", "10-environnement",
    ]);
    expect(new Set(BERSA_TRAINING_DOSSIERS.map((item) => item.id)).size)
      .toBe(BERSA_TRAINING_DOSSIERS.length);
    expect(new Set(BERSA_TRAINING_DOSSIERS.map((item) => item.folder)).size)
      .toBe(BERSA_TRAINING_DOSSIERS.length);
  });

  it("attaches dossier identity to each input record", () => {
    const result = validateBersaDossierInputs({
      science: [record],
      "law-governance": [{ ...record, id: "doc-2" }],
    });
    expect(result.map((item) => item.dossierId))
      .toEqual(["science", "law-governance"]);
  });

  it("rejects unknown dossier names before corpus preparation", () => {
    expect(() => validateBersaDossierInputs({ unknown: [record] }))
      .toThrow("Unknown BERSA training dossier");
  });

  it("rejects duplicate record IDs across dossier folders", () => {
    expect(() => validateBersaDossierInputs({
      science: [record],
      education: [record],
    })).toThrow("globally unique");
  });

  it("rejects an empty multi-dossier submission", () => {
    expect(() => validateBersaDossierInputs({})).toThrow("At least one dossier");
  });
});


describe("BERSA corpus volume readiness", () => {
  const prepared = (id: string, dossierId: string, language = "fr") => ({
    id,
    title: "Corpus autorisé",
    text: "Texte réel préparé pour l'entraînement BERSA et suffisamment long.",
    language,
    authorization: "cc-by" as const,
    dossierId,
    contentFingerprint: id,
    split: "train" as const,
    characterCount: 70,
  }) satisfies PreparedCorpusRecord;

  it("requires dossier representation without confusing documents with generated training examples", () => {
    expect(BERSA_MIN_RECORDS_PER_DOSSIER).toBe(1);
  });

  it("reports exact per-dossier shortages without inventing corpus records", () => {
    const report = assessBersaCorpusCoverage([
      prepared("g-1", "general"),
      prepared("g-2", "general", "ln"),
    ]);
    expect(report.requiredTotal).toBe(10);
    expect(report.acceptedTotal).toBe(2);
    expect(report.dossiers).toHaveLength(10);
    expect(report.dossiers.find((item) => item.dossierId === "general")?.missingRecords)
      .toBe(0);
    expect(report.ready).toBe(false);
  });

  it("blocks full training until every dossier meets the minimum", () => {
    expect(() => assertBersaCorpusReady([])).toThrow("full training blocked");
  });

  it("allows a reduced target for controlled tests when every dossier meets it", () => {
    const records = BERSA_TRAINING_DOSSIERS.flatMap((dossier) => [
      prepared(dossier.id + "-1", dossier.id),
      prepared(dossier.id + "-2", dossier.id),
    ]);
    expect(assertBersaCorpusReady(records, 2).ready).toBe(true);
  });
});
