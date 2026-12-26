import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const ribbon = readFileSync("src/components/EditorRibbon.tsx", "utf8");

function panelBetween(start: string, end: string): string {
  const from = ribbon.indexOf(start);
  const to = ribbon.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Panneau introuvable : ${start}`);
  return ribbon.slice(from, to);
}

describe("rubriques autonomes En-tête et Pied de page", () => {
  const header = panelBetween('{activeMenu === "En-tête" && (', '{activeMenu === "Pied de page" && (');
  const footer = panelBetween('{activeMenu === "Pied de page" && (', '{activeMenu === "Références" && (');

  it("réserve les commandes de pied de page à leur propre rubrique", () => {
    expect(header).toContain("Texte de l’en-tête");
    expect(header).toContain("En-tête des pages paires");
    expect(header).not.toContain("Pied de page des pages paires");
    expect(header).not.toContain("Modèle · Copyright");
    expect(header).not.toContain("Supprimer le pied de page");
    expect(footer).toContain("Texte du pied de page");
    expect(footer).toContain("Pied de page des pages paires");
    expect(footer).toContain("Modèle · Copyright");
    expect(footer).toContain("Supprimer le pied de page");
  });

  it("ne duplique pas le réglage des pages paires et impaires dans un même panneau", () => {
    const toggle = "Pages paires et impaires différentes";
    expect(header.split(toggle)).toHaveLength(2);
    expect(footer.split(toggle)).toHaveLength(2);
  });
});
