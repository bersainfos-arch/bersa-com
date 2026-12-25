import { describe, expect, it } from "vitest";
import { writerActionDirective } from "@/lib/writer-action-directives";
import { assistantActions } from "@/lib/assistant-actions";

describe("actions de rédaction BERSA Writer", () => {
  it("donne une consigne distincte aux actions de correction, de résumé et de développement", () => {
    const correct = writerActionDirective("correct");
    const summarize = writerActionDirective("summarize");
    const expand = writerActionDirective("expand");
    expect(correct).toContain("Corrige uniquement");
    expect(summarize).toContain("Résume fidèlement");
    expect(expand).toContain("Développe le texte");
    expect(new Set([correct, summarize, expand]).size).toBe(3);
  });

  it("définit une directive spécifique pour chaque nouvelle amélioration", () => {
    expect(writerActionDirective("clarify")).toContain("Clarifie");
    expect(writerActionDirective("develop_ideas")).toContain("Développe les idées");
    expect(writerActionDirective("shorten")).toContain("Raccourcis");
    expect(writerActionDirective("tone")).toContain("ton expressément demandé");
    expect(writerActionDirective("punctuation")).toContain("uniquement la ponctuation");
    expect(writerActionDirective("structure")).toContain("organisation du texte");
  });

  it("expose exactement les quinze actions retenues dans Améliorer", () => {
    expect(assistantActions.map(([, label]) => label)).toEqual([
      "Corriger", "Reformuler", "Résumer", "Développer", "Humaniser",
      "Traduire", "Clarifier", "Développer les idées", "Améliorer le style",
      "Raccourcir", "Changer le ton", "Corriger la ponctuation",
      "Améliorer la structure", "Créer un plan", "Continuer le texte",
    ]);
  });

  it("empêche la fabrication de références et de données de CV", () => {
    expect(writerActionDirective("references")).toContain("N'invente ni auteur");
    expect(writerActionDirective("cv")).toContain("N'invente aucune expérience");
  });

  it("utilise une directive sûre par défaut pour une action inconnue", () => {
    expect(writerActionDirective("unknown")).toBe(writerActionDirective("generate"));
  });
});
