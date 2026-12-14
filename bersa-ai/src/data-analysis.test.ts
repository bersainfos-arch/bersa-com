import { describe, expect, it } from "vitest";
import { buildLocalDataAnalysisContext, summarizeTabularDocument } from "./data-analysis";
import type { KnowledgeItem } from "./local-knowledge";

const csv: KnowledgeItem = {
  id: "csv-1", owner: "user-1", kind: "document", title: "ventes.csv", mimeType: "text/csv",
  content: "Produit;Quantité;Prix\nLivre;2;10\nCahier;3;5\nStylo;;2", createdAt: 1, updatedAt: 1,
};

const json: KnowledgeItem = {
  id: "json-1", owner: "user-1", kind: "document", title: "budget.json", mimeType: "application/json",
  content: '[{"poste":"Transport","montant":100},{"poste":"Fournitures","montant":50}]', createdAt: 1, updatedAt: 1,
};

describe("BERSA AI deterministic local data analysis", () => {
  it("calculates row counts and numeric statistics from semicolon CSV", () => {
    const result = summarizeTabularDocument(csv);
    expect(result).toContain("Nombre de lignes de données : 3");
    expect(result).toContain('Colonne "Quantité" : 2 valeurs numériques, 1 valeurs absentes/non numériques, somme 5');
    expect(result).toContain("moyenne 2.500");
  });

  it("summarizes numeric fields in JSON arrays", () => {
    const result = summarizeTabularDocument(json);
    expect(result).toContain('Colonne "montant"');
    expect(result).toContain("somme 150");
    expect(result).toContain("maximum 100");
  });

  it("adds analysis only when a tabular document matches the query", () => {
    const context = buildLocalDataAnalysisContext([csv, json], "budget ventes");
    expect(context).toContain("ANALYSE LOCALE DU FICHIER");
    expect(context).toContain("ventes.csv");
  });

  it("handles malformed JSON without throwing", () => {
    const invalid = { ...json, content: "{" };
    expect(summarizeTabularDocument(invalid)).toContain("format tabulaire invalide");
  });
});