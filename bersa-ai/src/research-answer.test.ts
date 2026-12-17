import { describe, expect, it } from "vitest";
import { buildBersaResearchAnswer } from "./research-answer";

describe("BERSA Recherche answer builder", () => {
  it("responds to greetings without invoking a model", () => {
    expect(buildBersaResearchAnswer({ question: "Bonjour" })).toContain("BERSA Recherche");
  });

  it("uses relevant excerpts and preserves their reference numbering", () => {
    const answer = buildBersaResearchAnswer({
      question: "Quelle est la responsabilité pénale du supérieur hiérarchique ?",
      sources: [
        {
          title: "Responsabilité pénale du supérieur hiérarchique",
          url: "https://example.org/decision",
          excerpt: "La responsabilité du supérieur hiérarchique suppose la connaissance des crimes et le défaut de prévention ou de répression.",
          provider: "Source institutionnelle",
          publishedAt: "2026-01-10",
        },
        {
          title: "Catalogue de botanique",
          url: "https://example.net/plantes",
          excerpt: "Inventaire des espèces végétales.",
          provider: "Catalogue",
        },
      ],
    });
    expect(answer).toContain("[1] Responsabilité pénale du supérieur hiérarchique");
    expect(answer).toContain("connaissance des crimes");
    expect(answer).not.toContain("Catalogue de botanique");
    expect(answer).toContain("ne constitue pas encore une génération");
  });

  it("does not invent an answer when no evidence is available", () => {
    const answer = buildBersaResearchAnswer({ question: "Quelle est la règle applicable en droit congolais ?" });
    expect(answer).toContain("Aucun élément suffisamment pertinent");
    expect(answer).toContain("Je ne vais pas inventer");
  });

  it("uses the user's own knowledge when no public source is relevant", () => {
    const answer = buildBersaResearchAnswer({
      question: "Quel est le contenu de mon document ?",
      knowledgeContext: "Document importé : le texte traite de la procédure civile.",
    });
    expect(answer).toContain("votre espace BERSA");
    expect(answer).toContain("procédure civile");
    expect(answer).toContain("Limite de vérification");
  });

  it("selects question-relevant sentences instead of returning whole unrelated excerpts", () => {
    const answer = buildBersaResearchAnswer({
      question: "Quelles conditions engagent la responsabilité pénale du supérieur hiérarchique ?",
      sources: [{
        title: "Responsabilité du supérieur hiérarchique",
        url: "https://example.org/command",
        excerpt: "La responsabilité du supérieur hiérarchique suppose la connaissance des crimes et le défaut de prévention ou de répression. Le document présente aussi l'histoire générale de la juridiction et son organisation administrative.",
      }],
    });
    expect(answer).toContain("connaissance des crimes");
    expect(answer).not.toContain("histoire générale de la juridiction");
    expect(answer).toContain("[1]");
  });

  it("deduplicates identical evidence passages while retaining source references", () => {
    const passage = "La prévention des crimes constitue une obligation importante du supérieur hiérarchique.";
    const answer = buildBersaResearchAnswer({
      question: "Quelle obligation de prévention pèse sur le supérieur hiérarchique ?",
      sources: [
        { title: "Étude A", url: "https://example.org/a", excerpt: passage },
        { title: "Étude B", url: "https://example.org/b", excerpt: passage },
      ],
    });
    expect(answer.match(/La prévention des crimes constitue/g)).toHaveLength(1);
    expect(answer).toContain("[1] Étude A");
    expect(answer).toContain("[2] Étude B");
  });
});
