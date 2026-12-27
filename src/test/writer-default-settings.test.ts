import { describe, expect, it } from "vitest";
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
});
