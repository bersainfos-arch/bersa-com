import { describe, expect, it } from "vitest";
import { BERSA_TRAINING_DOSSIERS, validateBersaDossierInputs } from "./training-dossiers";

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
  it("defines several independent corpus folders", () => {
    expect(BERSA_TRAINING_DOSSIERS.length).toBeGreaterThanOrEqual(8);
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
