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

});