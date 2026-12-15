import { describe, expect, it } from "vitest";
import { buildBersaKnowledgeIndex } from "./knowledge-index";
import { buildBersaUnifiedContext, reviewBersaLongTermMemoryEntry } from "./memory-management";
import type { BersaLongTermMemorySnapshot } from "./long-term-memory";

const snapshot: BersaLongTermMemorySnapshot = {
  format: "BERSA-LONG-TERM-MEMORY", version: 1, ownerId: "owner-01", revision: 1,
  updatedAt: "2026-12-15T10:00:00.000Z",
  entries: [{
    id: "fact-1", category: "project", content: "Le projet BERSA développe une IA indépendante",
    keywords: ["BERSA", "IA", "indépendante"], sourceDescription: "Déclaration explicite",
    createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-15T10:00:00.000Z",
  }],
};

describe("BERSA memory management", () => {
  it("flags exact duplicates without overwriting facts", () => {
    const review = reviewBersaLongTermMemoryEntry(snapshot, {
      id: "fact-2", category: "project",
      content: "Le projet BERSA développe une IA indépendante",
      keywords: ["BERSA", "IA"],
    });
    expect(review.exactDuplicate).toBe(true);
    expect(review.recommendedAction).toBe("do_not_duplicate");
  });

  it("flags possible conflicts for human review", () => {
    const review = reviewBersaLongTermMemoryEntry(snapshot, {
      id: "fact-2", category: "project",
      content: "Le projet BERSA ne développe pas une IA indépendante",
      keywords: ["BERSA", "IA", "indépendante"],
    });
    expect(review.candidates.some((item) => item.possibleContradiction)).toBe(true);
    expect(review.recommendedAction).toBe("review");
  });

  it("assembles separately labelled context sources", () => {
    const knowledge = buildBersaKnowledgeIndex({
      sources: [{ id: "s-1", title: "Documentation BERSA" }],
      concepts: [{
        id: "c-1", label: "Intelligence artificielle", language: "fr",
        dossierId: "technology", description: "Systèmes intelligents",
        sourceIds: ["s-1"],
      }],
      relations: [],
    });
    const result = buildBersaUnifiedContext({
      query: "intelligence artificielle BERSA",
      longTermMemory: snapshot,
      knowledgeIndex: knowledge,
    }, { maximumCharacters: 12_000 });
    expect(result.text).toContain("Mémoire durable");
    expect(result.text).toContain("Connaissances documentaires");
    expect(result.sections.longTermMemory).toBe(true);
    expect(result.sections.knowledge).toBe(true);
  });

  it("respects the total context budget", () => {
    const result = buildBersaUnifiedContext({
      query: "BERSA",
      longTermMemory: snapshot,
    }, { maximumCharacters: 256, longTermCharacters: 200 });
    expect(result.text.length).toBeLessThanOrEqual(256);
  });
});
