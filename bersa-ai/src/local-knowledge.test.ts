import { describe, expect, it } from "vitest";
import { classifyMemory, rankKnowledge, type KnowledgeItem } from "./local-knowledge";

const items: KnowledgeItem[] = [
  {
    id: "1", owner: "user-a", kind: "document", title: "Code du travail congolais",
    content: "Le contrat de travail organise les relations entre employeur et travailleur.",
    mimeType: "text/plain", createdAt: 1, updatedAt: 1,
  },
  {
    id: "2", owner: "user-a", kind: "memory", title: "Préférence de rédaction",
    content: "Toujours rédiger en français clair avec des références vérifiables.",
    mimeType: "text/plain", createdAt: 2, updatedAt: 2,
  },
  {
    id: "3", owner: "user-a", kind: "document", title: "Agriculture",
    content: "Les sols et les cultures vivrières en Afrique centrale.",
    mimeType: "text/plain", createdAt: 3, updatedAt: 3,
  },
];

describe("BERSA AI local knowledge retrieval", () => {
  it("ranks documents matching query terms and accents", () => {
    const results = rankKnowledge(items, "contrat de travail");
    expect(results[0]?.id).toBe("1");
  });

  it("prioritizes matching titles over incidental body matches", () => {
    const results = rankKnowledge(items, "rédaction");
    expect(results[0]?.id).toBe("2");
  });

  it("returns no results for unrelated queries", () => {
    expect(rankKnowledge(items, "astronomie galactique")).toEqual([]);
  });

  it("normalizes accents in document content", () => {
    const results = rankKnowledge(items, "references verifiables");
    expect(results[0]?.id).toBe("2");
  });

  it("limits the number of returned sources", () => {
    expect(rankKnowledge(items, "travail rédaction cultures", 2)).toHaveLength(2);
  });
});

describe("BERSA AI memory classification", () => {
  it("recognizes durable instructions", () => {
    expect(classifyMemory({ title: "Consigne", content: "Toujours répondre en français clair." })).toBe("instruction");
  });

  it("recognizes user preferences", () => {
    expect(classifyMemory({ title: "Style", content: "Je préfère un ton sobre et des références vérifiables." })).toBe("preference");
  });

  it("recognizes ongoing projects", () => {
    expect(classifyMemory({ title: "Projet BERSA", content: "Développement de la plateforme et du moteur indépendant." })).toBe("project");
  });

  it("recognizes temporary events separately from durable facts", () => {
    expect(classifyMemory({ title: "Rendez-vous", content: "Réunion demain matin." })).toBe("episodic");
    expect(classifyMemory({ title: "Parcours", content: "Je suis diplômé en droit." })).toBe("fact");
  });

  it("classifies older memories without requiring new database fields", () => {
    const legacy = { title: "Préférence de rédaction", content: "Toujours rédiger avec des références." };
    expect(classifyMemory(legacy)).toBe("instruction");
  });
});
