import { describe, expect, it } from "vitest";
import { classifyMemory, compareLocalDocuments, buildKnowledgeIndex as importBuildKnowledgeIndex, buildKnowledgeRelations, extractKnowledgeCards, rankKnowledge, retrieveDocumentEvidence, type KnowledgeItem, type StoredWebSource } from "./local-knowledge";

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

describe("BERSA AI document evidence retrieval", () => {
  it("finds relevant passages near the end of a long document", () => {
    const longDocument: KnowledgeItem = {
      ...items[0]!,
      id: "long",
      content: "Contexte général sans rapport avec la question. ".repeat(2400)
        + "\n\nLa responsabilité civile de l'employeur peut être engagée lorsque les conditions légales sont réunies.",
    };
    const evidence = retrieveDocumentEvidence([longDocument], "responsabilité civile employeur");
    expect(evidence).toHaveLength(1);
    expect(evidence[0]?.title).toBe("Code du travail congolais");
    expect(evidence[0]?.excerpts[0]).toContain("responsabilité civile");
  });

  it("keeps evidence attributed to its original document", () => {
    const evidence = retrieveDocumentEvidence(items, "contrat travail");
    expect(evidence[0]).toMatchObject({ title: "Code du travail congolais" });
    expect(evidence[0]?.excerpts.join(" ")).toContain("contrat de travail");
  });

  it("does not return irrelevant documents or empty-query matches", () => {
    expect(retrieveDocumentEvidence(items, "astronomie galactique")).toEqual([]);
    expect(retrieveDocumentEvidence(items, "   ")).toEqual([]);
  });

  it("bounds the number and length of returned excerpts", () => {
    const long = { ...items[0]!, content: Array.from({ length: 12 }, (_, i) => `Le contrat de travail numéro ${i} présente des obligations juridiques précises pour les parties.`).join("\n\n") };
    const evidence = retrieveDocumentEvidence([long], "contrat travail", { maxExcerptsPerDocument: 2, maxExcerptChars: 70 });
    expect(evidence[0]?.excerpts).toHaveLength(2);
    expect(evidence[0]?.excerpts.every((excerpt) => excerpt.length <= 70)).toBe(true);
  });
});

describe("BERSA AI cross-document comparison", () => {
  const sourceA: KnowledgeItem = {
    ...items[0]!,
    id: "source-a",
    title: "Rapport administratif",
    content: "Le délai de traitement des demandes administratives est de 30 jours. Les dossiers complets sont examinés par le service compétent.",
  };
  const sourceB: KnowledgeItem = {
    ...items[0]!,
    id: "source-b",
    title: "Circulaire administrative",
    content: "Le délai de traitement des demandes administratives est de 45 jours. Les dossiers incomplets sont retournés au demandeur.",
  };

  it("surfaces matching passages from distinct files and attributes both sources", () => {
    const comparisons = compareLocalDocuments([sourceA, sourceB], "délai traitement demandes administratives");
    expect(comparisons.length).toBeGreaterThan(0);
    expect(comparisons[0]?.left.title).not.toBe(comparisons[0]?.right.title);
    expect([comparisons[0]?.left.title, comparisons[0]?.right.title]).toContain("Rapport administratif");
    expect([comparisons[0]?.left.title, comparisons[0]?.right.title]).toContain("Circulaire administrative");
  });

  it("marks differing numerical values as a point to verify, not a proven contradiction", () => {
    const comparisons = compareLocalDocuments([sourceA, sourceB], "délai traitement demandes administratives");
    expect(comparisons.some((entry) => entry.signals.some((signal) => signal.includes("Valeurs chiffrées différentes")))).toBe(true);
  });

  it("flags opposite obligation wording as a review signal", () => {
    const mandatory: KnowledgeItem = {
      ...sourceA,
      id: "mandatory",
      content: "Autorisation administrative préalable obligatoire pour cette procédure.",
    };
    const optional: KnowledgeItem = {
      ...sourceB,
      id: "optional",
      content: "Autorisation administrative préalable facultative pour cette procédure.",
    };
    const comparisons = compareLocalDocuments([mandatory, optional], "autorisation administrative préalable");
    expect(comparisons.some((entry) => entry.signals.some((signal) => signal.includes("Formulations apparemment opposées")))).toBe(true);
  });
  it("does not compare a document with itself or unrelated topics", () => {
    expect(compareLocalDocuments([sourceA], "délai traitement")).toEqual([]);
    expect(compareLocalDocuments([sourceA, sourceB], "astronomie galactique")).toEqual([]);
  });

  it("bounds the number of comparisons", () => {
    expect(compareLocalDocuments([sourceA, sourceB], "délai traitement", 1)).toHaveLength(1);
  });
});


describe("BERSA AI knowledge card extraction", () => {
  const source: StoredWebSource = {
    title: "Rapport sur le travail en RDC",
    url: "https://example.org/rapport-travail",
    excerpt: "Le contrat de travail en République démocratique du Congo doit respecter les dispositions légales applicables. Les employeurs doivent conserver les documents administratifs requis.",
    provider: "OpenAlex",
    publishedAt: "2025",
    collectedAt: 123456,
  };

  it("extracts query-relevant propositions with source provenance", () => {
    const cards = extractKnowledgeCards([source], "contrat travail");
    expect(cards.length).toBeGreaterThan(0);
    expect(cards[0]).toMatchObject({
      sourceTitle: source.title,
      sourceUrl: source.url,
      provider: "OpenAlex",
      publishedAt: "2025",
      collectedAt: 123456,
      status: "proposition_a_verifier",
    });
    expect(cards[0]?.proposition).toContain("contrat de travail");
  });

  it("does not produce knowledge cards for unrelated queries", () => {
    expect(extractKnowledgeCards([source], "astronomie galactique")).toEqual([]);
  });

  it("does not create cards from very short fragments or empty queries", () => {
    expect(extractKnowledgeCards([{ ...source, excerpt: "Texte court." }], "contrat travail")).toEqual([]);
    expect(extractKnowledgeCards([source], "   ")).toEqual([]);
  });

  it("deduplicates identical propositions from the same URL", () => {
    expect(extractKnowledgeCards([source, source], "contrat travail employeurs documents")).toHaveLength(2);
  });
});


describe("BERSA AI thematic knowledge index", () => {
  it("groups candidate propositions by topic and retains source provenance", () => {
    const cards = extractKnowledgeCards([
      { title: "Rapport A", url: "https://a.test/report", excerpt: "Le contrat de travail en RDC doit respecter les règles légales applicables.", provider: "OpenAlex" },
      { title: "Rapport B", url: "https://b.test/report", excerpt: "Le contrat de travail en RDC relève des dispositions légales nationales.", provider: "Crossref" },
    ], "contrat travail");
    const index = importBuildKnowledgeIndex(cards);
    expect(index.propositionCount).toBeGreaterThan(0);
    expect(index.sourceCount).toBe(2);
    expect(index.topics.some((entry) => entry.topic === "contrat" && entry.sourceUrls.length === 2)).toBe(true);
  });

  it("returns an empty index when no candidate propositions exist", () => {
    expect(importBuildKnowledgeIndex([])).toEqual({ topics: [], propositionCount: 0, sourceCount: 0 });
  });
});

describe("BERSA AI knowledge graph links", () => {
  const card = (proposition: string, sourceUrl: string, topics = ["contrat", "travail", "autorisation"]): import("./local-knowledge").KnowledgeCard => ({
    proposition,
    sourceTitle: sourceUrl.includes("a.test") ? "Source A" : "Source B",
    sourceUrl,
    provider: "OpenAlex",
    topics,
    status: "proposition_a_verifier",
  });

  it("links propositions that share at least two query topics", () => {
    const relations = buildKnowledgeRelations([
      card("Le contrat de travail exige une autorisation préalable obligatoire.", "https://a.test"),
      card("Le contrat de travail prévoit une autorisation préalable facultative.", "https://b.test"),
    ]);
    expect(relations).toHaveLength(1);
    expect(relations[0]?.sharedTopics).toEqual(["contrat", "travail", "autorisation"]);
    expect(relations[0]?.signals.some((signal) => signal.includes("opposées"))).toBe(true);
  });

  it("does not link unrelated cards or duplicate identical propositions from one URL", () => {
    expect(buildKnowledgeRelations([
      card("Le contrat de travail est encadré.", "https://a.test"),
      card("Le contrat de travail est encadré.", "https://a.test"),
      card("Les galaxies sont très éloignées.", "https://b.test", ["galaxies", "astronomie"]),
    ])).toEqual([]);
  });

  it("flags differing numerical values as review signals", () => {
    const relations = buildKnowledgeRelations([
      card("Le délai du contrat de travail est de 30 jours.", "https://a.test"),
      card("Le délai du contrat de travail est de 45 jours.", "https://b.test"),
    ]);
    expect(relations[0]?.signals.some((signal) => signal.includes("Valeurs chiffrées différentes"))).toBe(true);
  });
});
