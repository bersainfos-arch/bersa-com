import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const ribbon = readFileSync("src/components/EditorRibbon.tsx", "utf8");
const home = readFileSync("src/components/HomeEditor.tsx", "utf8");
const styles = readFileSync("src/styles.css", "utf8");
const pageNode = readFileSync("src/lib/writer-page-node.ts", "utf8");
const layout = readFileSync("src/lib/writer-layout.ts", "utf8");
const pdf = readFileSync("src/lib/pdf-export.ts", "utf8");

describe("BERSA Writer — colonnes du document", () => {
  it("permet de choisir de 1 à 12 colonnes dans le panneau dédié", () => {
    expect(ribbon).toContain('aria-label="Nombre de colonnes"');
    expect(ribbon).toContain('min={1} max={12}');
    expect(ribbon).toContain('value>=1&&value<=12');
    expect(ribbon).toContain("Number.isInteger(value)&&value>=1&&value<=12");
    expect(ribbon).toContain("Number.isFinite(gap)&&gap>=8&&gap<=72");
  });

  it("applique immédiatement l'espacement et le séparateur", () => {
    expect(ribbon).toContain('aria-label="Espacement entre les colonnes"');
    expect(ribbon).toContain('aria-label="Afficher un séparateur entre les colonnes"');
    expect(ribbon).toContain('columnSeparator:event.target.checked');
    expect(home).toContain('"--writer-column-gap"');
    expect(home).toContain('"--writer-column-count"');
    expect(home).toContain('"--writer-column-rule"');
  });

  it("propose des réglages directs et adaptés au téléphone dans Accueil", () => {
    const start = ribbon.indexOf('{group("Colonne"');
    const end = ribbon.indexOf('          </div>)}', start);
    const homeColumns = ribbon.slice(start, end);
    expect(homeColumns).toContain('aria-label="Nombre de colonnes du papier"');
    expect(homeColumns).toContain('aria-label="Espacement entre colonnes du papier"');
    expect(homeColumns).toContain('type="number" min="1" max="12"');
    expect(homeColumns).not.toContain("window.prompt");
    expect(styles).toContain(".writer-home-select input[type=number]");
  });

  it("rend le nombre de colonnes choisi sur les pages du document", () => {
    expect(styles).toContain('> .writer-page-node-content {');
    expect(styles).toContain('column-count: var(--writer-column-count, 2) !important');
    expect(styles).toContain('column-gap: var(--writer-column-gap, 24px) !important');
    expect(styles).toContain('column-rule: var(--writer-column-rule, none) !important');
    expect(styles).toContain('column-count: var(--writer-column-count, 1) !important');
  });

  it("synchronise seulement les réglages modifiés sans aplatir les sections", () => {
    expect(home).toContain("getWriterPageLayoutChangedKeys(previous, settings)");
    expect(home).toContain("persistWriterPageSettings(editor, settings, activeStructuralPageIndex, changedKeys)");
    expect(home).toContain("setActiveStructuralPageIndex(resolvedIndex)");
    expect(home).toContain('data-writer-page-surface="${visiblePage}"');
    expect(home).toContain("syncingVisiblePageSettings.current = true");
    expect(pageNode).toContain("getWriterPageLayoutChangedKeys");
    expect(home).toContain("}, [editor, settings, activeStructuralPageIndex]);");
  });

  it("conserve la configuration des colonnes dans les données de mise en page", () => {
    expect(home).toContain('columns: settings.columns');
    expect(home).toContain('columnGap: settings.columnGap');
    expect(home).toContain('columnSeparator: settings.columnSeparator');
    expect(pageNode).toContain('"columnGap", "columnSeparator"');
    expect(layout).toContain("columnGap?: number | undefined; columnSeparator?: boolean | undefined;");
    expect(pdf).toContain("Math.min(12, Math.floor(Number(columns) || 1))");
    expect(pdf).toContain("columnSeparator?: boolean | undefined;");
  });
});
