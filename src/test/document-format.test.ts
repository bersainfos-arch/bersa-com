import { describe, expect, it } from "vitest";
import { getDocumentFormat, getStoredDocumentFormat } from "../lib/document-format";

describe("document format recognition for file-card icons", () => {
  it.each([
    ["rapport.pdf", "pdf"],
    ["lettre.docx", "word"],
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

  it("uses the text-file icon for BERSA editor documents without an extension", () => {
    expect(getDocumentFormat("document sans extension")).toBe("text");
  });
});
