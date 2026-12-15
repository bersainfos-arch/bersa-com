import { describe, expect, it } from "vitest";
import { buildBersaKnowledgeIndex } from "./knowledge-index";
import { convertBersaKnowledgeToTrainingRecords } from "./knowledge-training";

const index = buildBersaKnowledgeIndex({
  sources: [{
    id: "source-1", title: "Rapport scientifique public",
    uri: "https://example.org/report", license: "CC-BY",
  }],
  concepts: [{
    id: "concept-1", label: "Gouvernance publique",
    description: "Étude des institutions et des mécanismes de décision publique.",
    language: "fr", dossierId: "law-governance",
    aliases: ["administration publique"], tags: ["institutions"],
    sourceIds: ["source-1"],
  }],
  relations: [],
});

describe("BERSA knowledge-to-training conversion", () => {
  it("requires explicit approval and preserves source attribution", () => {
    const result = convertBersaKnowledgeToTrainingRecords(index, { approvals: {} });
    expect(result.records).toHaveLength(0);
    expect(result.issues[0]?.reason).toContain("non approuvée");
  });

  it("converts an explicitly approved record without guessing the licence", () => {
    const result = convertBersaKnowledgeToTrainingRecords(index, {
      approvals: {
        "source-1": { authorization: "cc-by", includeInTraining: true },
      },
    });
    expect(result.records).toHaveLength(1);
    expect(result.records[0]?.dossierId).toBe("law-governance");
    expect(result.records[0]?.sourceUrl).toBe("https://example.org/report");
    expect(result.records[0]?.includeInTraining).toBe(true);
  });

  it("rejects user-authorized content without explicit consent", () => {
    const result = convertBersaKnowledgeToTrainingRecords(index, {
      approvals: {
        "source-1": { authorization: "user-authorized", includeInTraining: true },
      },
    });
    expect(result.records).toHaveLength(0);
    expect(result.issues[0]?.reason).toContain("consentement");
  });

  it("can restrict conversion to selected dossiers", () => {
    const result = convertBersaKnowledgeToTrainingRecords(index, {
      approvals: {
        "source-1": { authorization: "cc-by", includeInTraining: true },
      },
      allowedDossiers: ["education"],
    });
    expect(result.records).toHaveLength(0);
    expect(result.issues[0]?.reason).toContain("Dossier non autorisé");
  });
});
