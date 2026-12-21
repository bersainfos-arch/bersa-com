import { describe, expect, it } from "vitest";
import { getDocumentStructurePrompt, sectionDirectives } from "@/lib/redaction-center/academic-prompts";
import { parseGeneratedPlan } from "../../bersa-ai/src/writing/workflow";

describe("prompt doctoral BERSA", () => {
  it("prépare une architecture doctorale adaptable et centrée sur une contribution originale", () => {
    const prompt = getDocumentStructurePrompt("these_doctorat", "Sujet de recherche");
    expect(prompt).toContain("contribution scientifique identifiable");
    expect(prompt).toContain("Lacunes scientifiques et originalité de la recherche");
    expect(prompt).toContain("Pour une thèse juridique ou doctrinale");
    expect(prompt).toContain("Pour une thèse empirique");
    expect(prompt).toContain("Pour une thèse expérimentale");
    expect(prompt).not.toContain("deux ou trois GRANDES PARTIES");
  });

  it("détermine automatiquement la norme de citation sans imposer APA", () => {
    const prompt = sectionDirectives("body", "Chapitre", [], 1200, "AUTO");
    expect(prompt).toContain("DÉTERMINATION AUTOMATIQUE CONTRÔLÉE");
    expect(prompt).toContain("N'impose pas APA par défaut");
    expect(prompt).toContain("[NORME À CONFIRMER]");
  });

  it("n'impose pas une citation artificielle dans chaque paragraphe", () => {
    const prompt = sectionDirectives("body", "Chapitre", [], 1400, "APA");
    expect(prompt).toContain("CITATIONS ET TRAÇABILITÉ");
    expect(prompt).toContain("la densité des références dépend du type de document");
    expect(prompt).not.toContain("Dans CHAQUE paragraphe substantiel");
    expect(prompt).toContain("Ne fabrique ni auteur");
  });
});

describe("hiérarchie du plan généré", () => {
  it("reconstruit les liens parent-enfant à partir des niveaux", () => {
    const plan = parseGeneratedPlan(JSON.stringify({
      sections: [
        { title: "Partie I", level: 1 },
        { title: "Chapitre I", level: 2 },
        { title: "Section 1", level: 3 },
        { title: "Chapitre II", level: 2 },
        { title: "Partie II", level: 1 },
      ],
    }));
    expect(plan.map(section => section.parentId)).toEqual([
      null,
      plan[0]!.id,
      plan[1]!.id,
      plan[0]!.id,
      null,
    ]);
    expect(plan.map(section => section.order)).toEqual([0, 1, 2, 3, 4]);
  });
});
