import { describe, expect, it } from "vitest";
import { writerActionDirective } from "@/lib/writer-action-directives";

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

  it("empêche la fabrication de références et de données de CV", () => {
    expect(writerActionDirective("references")).toContain("N'invente ni auteur");
    expect(writerActionDirective("cv")).toContain("N'invente aucune expérience");
  });

  it("utilise une directive sûre par défaut pour une action inconnue", () => {
    expect(writerActionDirective("unknown")).toBe(writerActionDirective("generate"));
  });
});
