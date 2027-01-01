import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DEFAULT_WRITER_PAGE_SETTINGS } from "@/lib/writer-defaults";

describe("BERSA Writer — réglages par défaut des nouveaux documents", () => {
  it("reprend les réglages de base Word sans ajouter de numéros de page automatiquement", () => {
    expect(DEFAULT_WRITER_PAGE_SETTINGS).toMatchObject({
      margin: "Normales", orientation: "Portrait", format: "A4", zoom: "100%",
      viewMode: "page", fontFamily: "Aptos", fontSize: "11pt", lineSpacing: "1.15",
      pageNumbers: false, headerText: "", footerText: "",
      spellcheck: true, spellcheckLanguage: "fr-FR",
    });
  });

  
  it("applique réellement la police et la taille choisies au papier, et non une valeur CSS forcée", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const homeEditor = readFileSync("src/components/HomeEditor.tsx", "utf8");
    expect(homeEditor).toContain('"--writer-font-family" as string]: settings.fontFamily || "Aptos"');
    expect(homeEditor).toContain('"--writer-font-size" as string]: settings.fontSize || "11pt"');
    expect(styles).toContain('font-family: var(--writer-font-family, "Aptos") !important;');
    expect(styles).toContain('font-size: var(--writer-font-size, 11pt) !important;');
  });

  
  it("ne neutralise jamais le retrait de première ligne des paragraphes importés", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const baseStart = styles.indexOf("/* Paragraphes : ne jamais neutraliser");
    const baseEnd = styles.indexOf(":is(.writer-page-node, .a4-page) p:empty", baseStart);
    const baseParagraphs = styles.slice(baseStart, baseEnd);
    expect(baseParagraphs).not.toContain("text-indent: 0");
    const homeStart = styles.indexOf("/* Les paragraphes conservent leur retrait");
    const homeEnd = styles.indexOf(".home-editor :is(.writer-page-node, .a4-page) li p", homeStart);
    const homeParagraphs = styles.slice(homeStart, homeEnd);
    expect(homeParagraphs).not.toContain("text-indent: 0");
    expect(homeParagraphs).not.toContain("text-align:");
  });

  it("reprend l’alignement gauche par défaut de WPS et les valeurs typographiques du document", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const start = styles.indexOf("/* Valeurs par défaut Writer proches de WPS");
    const end = styles.indexOf("/* Repères de marges", start);
    const pageDefaults = styles.slice(start, end);
    expect(pageDefaults).toContain('font-family: var(--writer-font-family, "Aptos"), Arial, sans-serif !important;');
    expect(pageDefaults).toContain("font-size: var(--writer-font-size, 11pt) !important;");
    expect(pageDefaults).not.toContain("text-align: left !important;");
    expect(pageDefaults).toContain("text-justify: inter-word;");
    const paragraphStart = styles.indexOf("/* Paragraphes : conserver l'alignement porté");
    const paragraphEnd = styles.indexOf(":is(.writer-page-node, .a4-page) p:empty", paragraphStart);
    const paragraphDefaults = styles.slice(paragraphStart, paragraphEnd);
    expect(paragraphDefaults).not.toContain("text-align:");
    expect(paragraphDefaults).toContain("margin-bottom: 0.65em");
  });

});