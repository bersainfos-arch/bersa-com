import { describe, expect, it } from "vitest";
import { prepareBersaDossierCorpusJsonl } from "./dossier-training-entrypoint";

const row = (id: string, authorization = "cc-by") => JSON.stringify({
  id,
  title: "Document autorisé",
  text: "Ce contenu documentaire est assez long pour franchir le contrôle de préparation des corpus BERSA.",
  language: "fr",
  authorization,
  includeInTraining: true,
  sourceUrl: "https://example.org/source",
  attribution: "Source de test",
});

describe("BERSA dossier JSONL preparation gate", () => {
  it("imports traceable JSONL documents without requiring human rights proofs", () => {
    const result = prepareBersaDossierCorpusJsonl({
      general: row("general-1"),
      science: row("science-1").replace("Ce contenu documentaire", "Cette analyse scientifique"),
    }, 1);
    expect(result.acceptedRecords).toBe(2);
    expect(result.rejectedRecords).toBe(0);
    expect(result.coverage.dossiers.find((item) => item.dossierId === "general")?.acceptedRecords).toBe(1);
    expect(result.coverage.dossiers.find((item) => item.dossierId === "education")?.missingRecords).toBe(1);
    expect(result.readyForFullTraining).toBe(false);
  });

  it("keeps the full-training gate closed when JSONL contains malformed lines", () => {
    const result = prepareBersaDossierCorpusJsonl({ general: "{invalid-json" }, 1);
    expect(result.importIssues).toHaveLength(1);
    expect(result.readyForFullTraining).toBe(false);
  });

  it("does not require a licence classification to import a training record", () => {
    const result = prepareBersaDossierCorpusJsonl({
      general: row("unknown-1", "unknown"),
    }, 1);
    expect(result.acceptedRecords).toBe(1);
    expect(result.rejectedRecords).toBe(0);
    expect(result.readyForFullTraining).toBe(false);
  });

  it("rejects duplicate identifiers across dossier files", () => {
    expect(() => prepareBersaDossierCorpusJsonl({
      general: row("same-id"),
      science: row("same-id"),
    }, 1)).toThrow("globally unique");
  });
});
