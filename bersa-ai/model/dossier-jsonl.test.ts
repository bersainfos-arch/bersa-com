import { describe, expect, it } from "vitest";
import { importBersaDossierJsonl, importBersaDossierJsonlBatch, importBersaDossierJsonlLines } from "./dossier-jsonl";

const valid = {
  id: "science-001",
  title: "Texte scientifique autorisé",
  text: "Un texte de démonstration suffisamment long pour le corpus scientifique BERSA.",
  language: "fr",
  authorization: "cc-by",
  includeInTraining: true,
  sourceUrl: "https://example.org/source",
  attribution: "Auteur, titre et source",
};

describe("BERSA dossier JSONL importer", () => {
  it("imports valid JSONL and assigns the dossier from its folder", () => {
    const result = importBersaDossierJsonl("science", JSON.stringify(valid));
    expect(result.records).toHaveLength(1);
    expect(result.records[0]?.dossierId).toBe("science");
    expect(result.records[0]?.id).toBe("science-001");
    expect(result.issues).toHaveLength(0);
  });

  it("rejects malformed JSON while importing records without explicit rights fields", () => {
    const result = importBersaDossierJsonl("science", [
      "{not-json}",
      JSON.stringify({ ...valid, id: "missing-consent-flag", includeInTraining: undefined }),
      JSON.stringify(valid),
    ].join("\n"));
    expect(result.records).toHaveLength(2);
    expect(result.records[0]?.authorization).toBe("cc-by");
    expect(result.records[0]?.includeInTraining).toBe(true);
    expect(result.issues).toHaveLength(1);
  });

  it("accepts records with no authorization classification and defaults to unknown", () => {
    const { authorization: _authorization, ...withoutAuthorization } = valid;
    const result = importBersaDossierJsonl("science", JSON.stringify(withoutAuthorization));
    expect(result.records[0]?.authorization).toBe("unknown");
    expect(result.records[0]?.includeInTraining).toBe(true);
    expect(result.issues).toHaveLength(0);
  });

  it("accepts explicit permission as a reviewable authorization value", () => {
    const result = importBersaDossierJsonl("science", JSON.stringify({
      ...valid, authorization: "explicit-permission", id: "permission-001",
    }));
    expect(result.records[0]?.authorization).toBe("explicit-permission");
    expect(result.issues).toHaveLength(0);
  });

  it("keeps rights decisions for the downstream corpus gate", () => {
    const result = importBersaDossierJsonl("science", JSON.stringify({
      ...valid, authorization: "unknown", id: "unknown-rights",
    }));
    expect(result.records[0]?.authorization).toBe("unknown");
  });

  it("preserves valid quarantine document references and rejects malformed UUIDs", () => {
    const quarantineDocumentId = "123e4567-e89b-12d3-a456-426614174000";
    const accepted = importBersaDossierJsonl("science", JSON.stringify({
      ...valid, candidateId: "a".repeat(64), quarantineDocumentId,
    }));
    expect(accepted.records[0]?.quarantineDocumentId).toBe(quarantineDocumentId);
    const rejected = importBersaDossierJsonl("science", JSON.stringify({
      ...valid, quarantineDocumentId: "not-a-uuid",
    }));
    expect(rejected.records).toHaveLength(0);
    expect(rejected.issues[0]?.reason).toContain("quarantineDocumentId");
  });

  it("preserves structured quarantine metadata through JSONL import", () => {
    const sourceMetadata = {
      authors: ["Auteur scientifique"],
      doi: "10.1234/bersa",
      pageCount: 17,
      mediaType: "application/pdf",
      originalSha256: "b".repeat(64),
    };
    const result = importBersaDossierJsonl("science", JSON.stringify({
      ...valid, sourceMetadata,
    }));
    expect(result.records).toHaveLength(1);
    expect(result.records[0]?.sourceMetadata).toEqual(sourceMetadata);
  });

  it("rejects duplicate IDs within a dossier", () => {
    const line = JSON.stringify(valid);
    const result = importBersaDossierJsonl("science", line + "\n" + line);
    expect(result.records).toHaveLength(1);
    expect(result.issues[0]?.reason).toContain("dupliqué");
  });

  it("rejects oversized or control-character IDs and malformed language codes", () => {
    const longId = importBersaDossierJsonl("science", JSON.stringify({ ...valid, id: "x".repeat(201) }));
    expect(longId.records).toHaveLength(0);
    expect(longId.issues[0]?.reason).toContain("Identifiant invalide");
    const controlId = importBersaDossierJsonl("science", JSON.stringify({ ...valid, id: "science\n001" }));
    expect(controlId.records).toHaveLength(0);
    const badLanguage = importBersaDossierJsonl("science", JSON.stringify({ ...valid, language: "français" }));
    expect(badLanguage.records).toHaveLength(0);
    expect(badLanguage.issues[0]?.reason).toContain("Code de langue invalide");
  });

  it("accepts the BCP 47 undetermined-language tag", () => {
    const result = importBersaDossierJsonl("science", JSON.stringify({
      ...valid, id: "undetermined-language", language: "und",
    }));
    expect(result.records).toHaveLength(1);
    expect(result.records[0]?.language).toBe("und");
    expect(result.issues).toHaveLength(0);
  });

  it("rejects unsupported importer identifier limits", () => {
    expect(() => importBersaDossierJsonl("science", JSON.stringify(valid), { maxIdCharacters: 1_001 }))
      .toThrow("within supported bounds");
  });

  it("rejects invalid dossier IDs and excessive lines", () => {
    expect(() => importBersaDossierJsonl("unknown", JSON.stringify(valid)))
      .toThrow("Unknown BERSA training dossier");
    const result = importBersaDossierJsonl("science", JSON.stringify(valid) + "\n" + JSON.stringify({ ...valid, id: "second" }), { maxRecords: 1 });
    expect(result.records).toHaveLength(1);
    expect(result.issues.some((issue) => issue.reason.includes("Limite"))).toBe(true);
  });

  it("enforces unique IDs across all dossier folders", () => {
    expect(() => importBersaDossierJsonlBatch({
      science: JSON.stringify(valid),
      education: JSON.stringify({ ...valid, title: "Autre titre" }),
    })).toThrow("globally unique");
  });

  it("streams JSONL in bounded batches and detects IDs across batch boundaries", async () => {
    async function* lines() {
      yield JSON.stringify(valid);
      yield JSON.stringify({ ...valid, id: "science-002" });
      yield JSON.stringify({ ...valid, title: "Duplicate ID" });
    }
    const batches = [];
    for await (const batch of importBersaDossierJsonlLines("science", lines(), { batchSize: 1 })) {
      batches.push(batch);
    }
    expect(batches).toHaveLength(3);
    expect(batches[0]?.records[0]?.id).toBe("science-001");
    expect(batches[1]?.records[0]?.id).toBe("science-002");
    expect(batches[2]?.records).toHaveLength(0);
    expect(batches[2]?.issues[0]?.reason).toContain("dupliqué");
  });

  it("rejects an empty batch", () => {
    expect(() => importBersaDossierJsonlBatch({})).toThrow("At least one JSONL dossier");
  });
});
