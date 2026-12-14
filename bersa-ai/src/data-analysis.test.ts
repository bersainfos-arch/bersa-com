import { describe, expect, it } from "vitest";
import { analyzeTabularDocument, buildLocalDataAnalysisContext, summarizeTabularDocument } from "./data-analysis";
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

  it("handles quoted CSV cells, embedded delimiters and French numeric formats", () => {
    const item = { ...csv, content: 'Ville;Montant\n"Kinshasa; centre";"1.234,50"\nGoma;"2.000,50"' };
    const analysis = analyzeTabularDocument(item);
    expect(analysis?.rowCount).toBe(2);
    expect(analysis?.previewRows[0]?.["Ville"]).toBe("Kinshasa; centre");
    expect(analysis?.columns.find((column) => column.name === "Montant")?.sum).toBe(3235);
    expect(analysis?.columns.find((column) => column.name === "Ville")?.distinctCount).toBe(2);
  });

  it("counts distinct categories and missing numeric values", () => {
    const analysis = analyzeTabularDocument(csv);
    expect(analysis?.columns.find((column) => column.name === "Produit")?.distinctCount).toBe(3);
    expect(analysis?.columns.find((column) => column.name === "Quantité")?.missing).toBe(1);
  });

  it("analyses each worksheet in an imported XLSX workbook", () => {
    const workbook: KnowledgeItem = {
      ...json,
      id: "excel-1",
      title: "rapport.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      content: JSON.stringify({
        __bersaExcelWorkbook: 1,
        sheets: [
          { name: "Ventes", headers: ["Produit", "Montant"], rows: [{ Produit: "Livre", Montant: "100" }, { Produit: "Stylo", Montant: "50" }] },
          { name: "Dépenses", headers: ["Poste", "Montant"], rows: [{ Poste: "Transport", Montant: "20" }] },
        ],
      }),
    };
    const sales = analyzeTabularDocument(workbook, "Ventes");
    const expenses = analyzeTabularDocument(workbook, "Dépenses");
    expect(sales?.sheetNames).toEqual(["Ventes", "Dépenses"]);
    expect(sales?.rowCount).toBe(2);
    expect(sales?.columns.find((column) => column.name === "Montant")?.sum).toBe(150);
    expect(expenses?.rowCount).toBe(1);
    expect(summarizeTabularDocument(workbook)).toContain("feuille Dépenses");
  });

  it("rejects an invalid XLSX internal representation safely", () => {
    const invalid = { ...json, title: "broken.xlsx", content: "{}" };
    expect(analyzeTabularDocument(invalid)).toBeNull();
    expect(summarizeTabularDocument(invalid)).toContain("format tabulaire invalide");
  });

  it("handles malformed JSON without throwing", () => {
    const invalid = { ...json, content: "{" };
    expect(summarizeTabularDocument(invalid)).toContain("format tabulaire invalide");
  });
});