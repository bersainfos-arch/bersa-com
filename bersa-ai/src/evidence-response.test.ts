import { describe, expect, it } from "vitest";
import { buildEvidenceBasedReply } from "./evidence-response";
import type { ResearchSource } from "./public-web-research";

const sources: ResearchSource[] = [
  {
    title: "Intelligence artificielle en Afrique",
    url: "https://example.org/ia-afrique",
    excerpt: "Les technologies évoluent rapidement. En Afrique, l'intelligence artificielle peut soutenir l'agriculture et l'éducation. Les infrastructures et la formation restent des défis majeurs.",
    provider: "OpenAlex",
  },
  {
    title: "Cuisine traditionnelle",
    url: "https://example.org/cuisine",
    excerpt: "La cuisine traditionnelle utilise des produits locaux.",
    provider: "DuckDuckGo",
  },
];

describe("buildEvidenceBasedReply", () => {
  it("prioritizes sources matching the question and keeps their links", () => {
    const answer = buildEvidenceBasedReply("intelligence artificielle Afrique éducation", sources);
    expect(answer).toContain("Intelligence artificielle en Afrique");
    expect(answer).toContain("https://example.org/ia-afrique");
    expect(answer).not.toContain("https://example.org/cuisine");
  });

  it("reports the number of distinct references and domains without claiming reliability", () => {
    const answer = buildEvidenceBasedReply("intelligence artificielle Afrique", [
      { title: "Étude IA", url: "https://research.example.org/ia", excerpt: "L’intelligence artificielle transforme certains secteurs en Afrique.", provider: "OpenAlex" },
      { title: "Rapport IA", url: "https://policy.example.net/ia", excerpt: "Les politiques d’intelligence artificielle progressent en Afrique.", provider: "Bing" },
    ]);
    expect(answer).toContain("2 référence(s) distincte(s)");
    expect(answer).toContain("2 domaine(s)");
    expect(answer).toContain("pas leur fiabilité");
  });
  it("does not invent an answer when no relevant passage exists", () => {
    const answer = buildEvidenceBasedReply("géologie lunaire", sources);
    expect(answer).toContain("Je n’ai pas trouvé de passage suffisamment pertinent");
    expect(answer).not.toContain("https://example.org/ia-afrique");
  });

  it("states that the deterministic response is not a trained BERSA model", () => {
    const answer = buildEvidenceBasedReply("intelligence artificielle Afrique", sources);
    expect(answer).toContain("moteur linguistique propre à BERSA reste à développer");
  });
  it("labels academic and institutional provenance without claiming verification", () => {
    const academic = buildEvidenceBasedReply("intelligence artificielle", [{
      title: "Étude scientifique sur l'IA",
      url: "https://doi.org/10.1234/example",
      excerpt: "Cette étude examine les usages de l'intelligence artificielle.",
      provider: "Crossref",
    }]);
    expect(academic).toContain("catégorie : académique");

    const institutional = buildEvidenceBasedReply("droit public", [{
      title: "Texte institutionnel",
      url: "https://www.example.gouv.fr/texte",
      excerpt: "Le texte présente les règles de droit public.",
      provider: "Bing",
    }]);
    expect(institutional).toContain("catégorie : institutionnelle à vérifier");
  });

  it("flags differing figures across relevant public sources without deciding which is correct", () => {
    const answer = buildEvidenceBasedReply("délai administratif demandes", [
      { title: "Délai administratif", url: "https://example.org/a", excerpt: "Le délai administratif de traitement des demandes est de 30 jours.", provider: "Bing" },
      { title: "Délai administratif", url: "https://example.org/b", excerpt: "Le délai administratif de traitement des demandes est de 45 jours.", provider: "DuckDuckGo" },
    ]);
    expect(answer).toContain("Valeurs chiffrées différentes");
    expect(answer).toContain("ne constituent pas une preuve de contradiction");
  });

  it("flags apparently opposite wording across relevant public sources", () => {
    const answer = buildEvidenceBasedReply("autorisation administrative préalable", [
      { title: "Autorisation administrative", url: "https://example.org/a", excerpt: "L’autorisation administrative préalable est obligatoire.", provider: "Bing" },
      { title: "Autorisation administrative", url: "https://example.org/b", excerpt: "L’autorisation administrative préalable est facultative.", provider: "DuckDuckGo" },
    ]);
    expect(answer).toContain("Formulations apparemment opposées");
  });
  it("shows when a reused source was stored locally", () => {
    const collectedAt = new Date("2026-12-01T00:00:00.000Z").getTime();
    const answer = buildEvidenceBasedReply("intelligence artificielle", [{
      title: "Document mémorisé",
      url: "https://example.org/ia",
      excerpt: "Ce document traite de l'intelligence artificielle et de ses applications.",
      provider: "OpenAlex",
      collectedAt,
    }]);
    expect(answer).toContain("mémorisée localement : 01/12/2026");
  });

});
