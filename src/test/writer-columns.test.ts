import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const ribbon = readFileSync("src/components/EditorRibbon.tsx", "utf8");
const home = readFileSync("src/components/HomeEditor.tsx", "utf8");
const styles = readFileSync("src/styles.css", "utf8");

describe("BERSA Writer — colonnes du document", () => {
  it("permet de choisir de 1 à 12 colonnes dans le panneau dédié", () => {
    expect(ribbon).toContain('aria-label="Nombre de colonnes"');
    expect(ribbon).toContain('min={1} max={12}');
    expect(ribbon).toContain('value>=1&&value<=12');
  });

  it("applique immédiatement l'espacement et le séparateur", () => {
    expect(ribbon).toContain('aria-label="Espacement entre les colonnes"');
    expect(ribbon).toContain('aria-label="Afficher un séparateur entre les colonnes"');
    expect(ribbon).toContain('columnSeparator:event.target.checked');
    expect(home).toContain('"--writer-column-gap"');
    expect(home).toContain('"--writer-column-count"');
    expect(home).toContain('"--writer-column-rule"');
  });

  it("rend le nombre de colonnes choisi sur les pages du document", () => {
    expect(styles).toContain('column-count: var(--writer-column-count, 1) !important');
    expect(styles).toContain('column-gap: var(--writer-column-gap, 24px) !important');
    expect(styles).toContain('column-rule: var(--writer-column-rule, none) !important');
  });

  it("conserve la configuration des colonnes dans les données de mise en page", () => {
    expect(home).toContain('columns: settings.columns');
    expect(home).toContain('columnGap: settings.columnGap');
    expect(home).toContain('columnSeparator: settings.columnSeparator');
  });
});
