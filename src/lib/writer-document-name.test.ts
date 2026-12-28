import { describe, expect, it } from "vitest";
import { resolveWriterDocumentBaseName } from "./writer-document-name";

describe("nom automatique des documents Writer", () => {
  it("utilise la première ligne non vide si le nom est encore celui par défaut", () => {
    expect(resolveWriterDocumentBaseName("Mon_Document_BERSA", "\n  Titre du mémoire\nTexte")).toBe("Titre du mémoire");
  });

  it("ignore les marqueurs de titre et de liste en début de ligne", () => {
    expect(resolveWriterDocumentBaseName("", "  ## Chapitre premier\nSuite")).toBe("Chapitre premier");
    expect(resolveWriterDocumentBaseName("", "\n- Objet du rapport\nSuite")).toBe("Objet du rapport");
  });

  it("conserve un nom explicitement choisi", () => {
    expect(resolveWriterDocumentBaseName("Rapport final.docx", "Un autre titre")).toBe("Rapport final");
  });

  it("utilise un nom de secours pour une feuille vide", () => {
    expect(resolveWriterDocumentBaseName("", "\n  \n")).toBe("Document_BERSA");
  });
});
