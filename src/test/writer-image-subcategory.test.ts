import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("sous-fenêtres Image de BERSA Writer", () => {
  const source = readFileSync("src/components/EditorRibbon.tsx", "utf8");

  it("relie les commandes de chaque famille à sa sous-rubrique", () => {
    for (const label of ["Images", "Appareil photo", "Images en ligne", "Icônes", "SmartArt", "Graphiques", "Capture d’écran", "Rogner", "Ajuster l’image"]) {
      expect(source).toContain(`"${label}"`);
    }
    expect(source).toContain("imageSubcategoryByCommand");
    expect(source).toContain('imageControl("Ajuster l’image"');
  });
});
