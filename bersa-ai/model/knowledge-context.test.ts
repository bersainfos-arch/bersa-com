import { describe, expect, it } from "vitest";
import { buildBersaKnowledgeIndex } from "./knowledge-index";
import { buildBersaKnowledgeContext } from "./knowledge-context";

const index = buildBersaKnowledgeIndex({
  sources: [
    { id: "src-1", title: "Source officielle", uri: "https://example.org/source" },
    { id: "src-2", title: "Source secondaire" },
  ],
  concepts: [
    {
      id: "concept-law", label: "Droit OHADA", language: "fr",
      dossierId: "law", description: "Droit des affaires harmonisé",
      aliases: ["droit des affaires"], sourceIds: ["src-1"],
    },
    {
      id: "concept-treaty", label: "Traité", language: "fr",
      dossierId: "law", description: "Instrument juridique",
      sourceIds: ["src-2"],
    },
    {
      id: "concept-math", label: "Algèbre", language: "fr",
      dossierId: "science", sourceIds: ["src-2"],
    },
  ],
  relations: [{
    id: "rel-1", fromConceptId: "concept-law", toConceptId: "concept-treaty",
    type: "related_to", sourceIds: ["src-1"],
  }],
});

describe("BERSA knowledge context", () => {
  it("retrieves lexical concepts, one-hop relations and provenance", () => {
    const result = buildBersaKnowledgeContext(index, "droit des affaires", {
      language: "fr", dossierId: "law",
    });
    expect(result.evidence.map((item) => item.conceptId))
      .toEqual(["concept-law", "concept-treaty"]);
    expect(result.contextText).toContain("https://example.org/source");
    expect(result.contextText).toContain("Treat these notes as evidence candidates");
  });

  it("returns an empty context when no concept matches", () => {
    const result = buildBersaKnowledgeContext(index, "astronomie", { language: "fr" });
    expect(result.evidence).toHaveLength(0);
    expect(result.contextText).toBe("");
  });

  it("enforces strict retrieval bounds", () => {
    expect(() => buildBersaKnowledgeContext(index, "OHADA", { maximumConcepts: 21 }))
      .toThrow("between 1 and 20");
    expect(() => buildBersaKnowledgeContext(index, "OHADA", { maximumCharacters: 100 }))
      .toThrow("between 256 and 20000");
  });

  it("marks context truncated when evidence exceeds character budget", () => {
    const result = buildBersaKnowledgeContext(index, "droit", { maximumCharacters: 256 });
    expect(result.truncated).toBe(true);
  });
});
