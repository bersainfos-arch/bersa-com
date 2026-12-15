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

});
