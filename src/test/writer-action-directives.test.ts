import { describe, expect, it } from "vitest";
import { writerActionDirective } from "@/lib/writer-action-directives";
import { contextualAssistantActions, writerImprovePanelActions } from "@/lib/assistant-actions";

describe("actions de rédaction BERSA Writer", () => {
  it("donne une consigne distincte aux actions de correction, de résumé et de développement", () => {
    const correct = writerActionDirective("correct");
    const summarize = writerActionDirective("summarize");
    const expand = writerActionDirective("expand");
    expect(correct).toContain("Corrige uniquement");
    expect(summarize).toContain("Résume fidèlement");
    expect(expand).toContain("Développe le texte");
    expect(writerActionDirective("humanize")).toContain("Rends le texte naturel");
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

  it("conserve les 14 commandes du panneau Améliorer dans deux rangées de sept", () => {
    expect(writerImprovePanelActions).toHaveLength(14);
    expect(writerImprovePanelActions.slice(0, 7).map(([, label]) => label)).toEqual([
      "Corriger", "Reformuler", "Résumer", "Développer", "Humaniser", "Traduire", "Clarifier",
    ]);
    expect(writerImprovePanelActions.slice(7, 14).map(([, label]) => label)).toEqual([
      "Développer les idées", "Améliorer le style", "Raccourcir", "Changer le ton",
      "Corriger la ponctuation", "Améliorer la structure", "Créer un plan",
    ]);
    for (const [id] of writerImprovePanelActions) {
      expect(writerActionDirective(id)).not.toBe(writerActionDirective("generate"));
    }
  });

  it("propose six actions adaptées à une sélection de texte", () => {
    expect(contextualAssistantActions(true).map(([, label]) => label)).toEqual([
      "Corriger", "Reformuler", "Résumer", "Développer", "Humaniser", "Traduire",
    ]);
  });

  it("propose six actions adaptées au document entier", () => {
    expect(contextualAssistantActions(false).map(([, label]) => label)).toEqual([
      "Corriger", "Améliorer le style", "Résumer", "Créer un plan", "Continuer", "Humaniser",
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
