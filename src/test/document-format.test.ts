import { describe, expect, it } from "vitest";
import { getDocumentFormat, getStoredDocumentFormat } from "../lib/document-format";

describe("document format recognition for file-card icons", () => {
  it.each([
    ["rapport.pdf", "pdf"],
    ["lettre.docx", "word"],
    ["modele.docm", "word"],
    ["modele.dotx", "word"],
    ["modele.dotm", "word"],
    ["document.odt", "word"],
    ["texte.md", "text"],
    ["photo.webp", "image"],
    ["tableau.xlsx", "spreadsheet"],
    ["presentation.pptx", "presentation"],
    ["photo.jpeg", "image"],
    ["notes.txt", "text"],
    ["page.html", "code"],
    ["archive.zip", "archive"],
  ] as const)("recognizes %s as %s", (title, expected) => {
    expect(getDocumentFormat(title)).toBe(expected);
  });

  it("recognizes MIME types when a filename has no extension", () => {
    expect(getDocumentFormat("document sans extension", null, "application/pdf")).toBe("pdf");
    expect(getDocumentFormat("document sans extension", null, "image/png")).toBe("image");
  });


  it("does not substitute a category icon for an unknown file format", () => {
    expect(getDocumentFormat("mon document", "cv")).toBe("text");
    expect(getDocumentFormat("rapport.pdf", "cv")).toBe("pdf");
  });

  it("recognizes extensionless BERSA rich-text editor documents as Word", () => {
    expect(getStoredDocumentFormat("Mon rapport", "<p>Contenu rédigé dans l'éditeur BERSA</p>")).toBe("word");
    expect(getStoredDocumentFormat("Mon rapport", "<div><h1>Titre</h1><p>Texte</p></div>")).toBe("word");
  });

  it("keeps explicit file extensions ahead of the editor storage representation", () => {
    expect(getStoredDocumentFormat("page.html", "<p>Page</p>")).toBe("code");
    expect(getStoredDocumentFormat("lettre.docx", "<p>Document</p>")).toBe("word");
    expect(getStoredDocumentFormat("notes.txt", "<p>Document</p>")).toBe("text");
  });

  it("keeps plain extensionless text as text", () => {
    expect(getStoredDocumentFormat("Notes", "Quelques mots sans balises")).toBe("text");
  });
});
