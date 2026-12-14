import { describe, expect, it } from "vitest";
import { rankKnowledge, type KnowledgeItem } from "./local-knowledge";

const entry = (id: string, title: string, content: string, updatedAt: number): KnowledgeItem => ({
  id, owner: "account-1", kind: "document", title, content,
  mimeType: "text/plain", createdAt: updatedAt, updatedAt,
});

describe("local BERSA AI library relevance", () => {
  it("uses title relevance and recency to order results", () => {
    const records = [
      entry("older", "Droit administratif", "Organisation des services publics.", 10),
      entry("newer", "Droit administratif congolais", "Administration publique.", 20),
      entry("other", "Botanique", "Les plantes.", 30),
    ];
    expect(rankKnowledge(records, "droit administratif").map((item) => item.id)).toEqual(["newer", "older"]);
  });

  it("does not expose content from unrelated records in retrieval results", () => {
    const records = [
      entry("matching", "Mémoire sur la justice", "Responsabilité pénale et juridictions.", 1),
      entry("unrelated", "Cuisine", "Recettes de cuisine.", 2),
    ];
    expect(rankKnowledge(records, "responsabilité pénale").map((item) => item.id)).toEqual(["matching"]);
  });
});
