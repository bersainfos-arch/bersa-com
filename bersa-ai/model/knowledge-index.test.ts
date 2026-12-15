import { describe, expect, it } from "vitest";
import {
  buildBersaKnowledgeIndex,
  searchBersaKnowledge,
  type BersaKnowledgeIndexInput,
} from "./knowledge-index";

const input: BersaKnowledgeIndexInput = {
  sources: [
    { id: "src-law", title: "OHADA official source", uri: "https://www.ohada.org/" },
    { id: "src-edu", title: "Education research source" },
  ],
  concepts: [
    {
      id: "concept-ohada", label: "Droit OHADA", language: "fr",
      dossierId: "law-governance", aliases: ["droit des affaires"],
      description: "Règles communes du droit des affaires", sourceIds: ["src-law"],
    },
    {
      id: "concept-school", label: "Éducation", language: "fr",
      dossierId: "education", tags: ["apprentissage"],
      sourceIds: ["src-edu"],
    },
  ],
  relations: [{
    id: "relation-1", fromConceptId: "concept-ohada", toConceptId: "concept-school",
    type: "related_to", sourceIds: ["src-law"],
  }],
};

describe("BERSA knowledge index", () => {
  it("builds a provenance-backed concept graph", () => {
    const index = buildBersaKnowledgeIndex(input, "2026-12-15T10:00:00.000Z");
    expect(index.format).toBe("BERSA-KNOWLEDGE-INDEX");
    expect(index.concepts).toHaveLength(2);
    expect(index.relations[0]?.fromConceptId).toBe("concept-ohada");
  });

  it("retrieves concepts lexically with language and dossier filters", () => {
    const index = buildBersaKnowledgeIndex(input);
    expect(searchBersaKnowledge(index, "droit des affaires")[0]?.concept.id).toBe("concept-ohada");
    expect(searchBersaKnowledge(index, "éducation", { dossierId: "education" })[0]?.concept.id)
      .toBe("concept-school");
    expect(searchBersaKnowledge(index, "éducation", { language: "ln" })).toHaveLength(0);
  });

  it("rejects missing provenance sources and broken graph links", () => {
    const missingSource = {
      ...input,
      concepts: [{ ...input.concepts[0]!, sourceIds: ["not-real"] }],
      relations: [],
    };
    expect(() => buildBersaKnowledgeIndex(missingSource)).toThrow("Unknown BERSA knowledge source");
    const brokenRelation = {
      ...input,
      relations: [{ ...input.relations[0]!, toConceptId: "missing" }],
    };
    expect(() => buildBersaKnowledgeIndex(brokenRelation)).toThrow("unknown concept");
  });

  it("rejects unbounded search limits", () => {
    const index = buildBersaKnowledgeIndex(input);
    expect(() => searchBersaKnowledge(index, "science", { limit: 101 })).toThrow("between 1 and 100");
  });
});
