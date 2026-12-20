import { describe, expect, it } from "vitest";
import { resolveBersaDocumentMediaType } from "./document-media-type";

describe("BERSA document media type detection", () => {
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
  it.each([
    [".html", "text/html"], [".htm", "text/html"], [".xhtml", "application/xhtml+xml"],
    [".txt", "text/plain"], [".md", "text/markdown"], [".markdown", "text/markdown"],
    [".csv", "text/csv"], [".xml", "application/xml"],
  ])("detects %s pages and text files served as octet-stream", (extension, expected) => {
    expect(resolveBersaDocumentMediaType("application/octet-stream", "https://example.org/file" + extension, "", new TextEncoder().encode("plain text"))).toBe(expected);
  });
  it("detects PDF, PNG and JPEG from their file signatures", () => {
    expect(resolveBersaDocumentMediaType("application/octet-stream", "https://example.org/download", "", new Uint8Array([0x25,0x50,0x44,0x46,0x2d]))).toBe("application/pdf");
    expect(resolveBersaDocumentMediaType("application/octet-stream", "https://example.org/download", "", new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))).toBe("image/png");
    expect(resolveBersaDocumentMediaType("application/octet-stream", "https://example.org/download", "", new Uint8Array([0xff,0xd8,0xff]))).toBe("image/jpeg");
  });
  it("recognizes DOCX only when the ZIP signature is present", () => {
    expect(resolveBersaDocumentMediaType("application/octet-stream", "https://example.org/file.docx", "", zip)).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(resolveBersaDocumentMediaType("application/octet-stream", "https://example.org/file.docx", "", new Uint8Array([1,2,3]))).toBe("application/octet-stream");
  });
  it("infers Office archive types when servers return generic ZIP MIME types", () => {
    expect(resolveBersaDocumentMediaType("application/zip", "https://example.org/report.xlsx", "", zip))
      .toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(resolveBersaDocumentMediaType("application/x-zip-compressed", "https://example.org/book.odt", "", zip))
      .toBe("application/vnd.oasis.opendocument.text");
    expect(resolveBersaDocumentMediaType("application/zip", "https://example.org/slides.pptx", "", zip))
      .toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
  });
  it("uses the server-provided filename extension when the URL has none", () => {
    expect(resolveBersaDocumentMediaType("application/octet-stream", "https://example.org/download", 'attachment; filename="article.csv"', new TextEncoder().encode("a,b"))).toBe("text/csv");
  });
  it("does not override a meaningful declared MIME type", () => {
    expect(resolveBersaDocumentMediaType("text/plain; charset=utf-8", "https://example.org/a.csv", "", new TextEncoder().encode("a,b"))).toBe("text/plain");
  });
});
