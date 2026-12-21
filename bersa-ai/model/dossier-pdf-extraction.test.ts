import { describe, expect, it, vi } from "vitest";
import { extractBersaPdfText, type BersaPdfParser } from "./dossier-pdf-extraction";

function fakeParser(pages: readonly string[]): BersaPdfParser {
  return {
    async load() {
      return {
        numPages: pages.length,
        async getMetadata() { return { info: { Title: "Rapport scientifique", Author: "A. Chercheur", CreationDate: "D:20240101" } }; },
        async getPage(pageNumber) {
          const text = pages[pageNumber - 1] ?? "";
          return {
            async getTextContent() {
              return { items: [{ str: text, hasEOL: true }, { str: "Deuxième phrase." }] };
            },
            cleanup: vi.fn(),
          };
        },
        destroy: vi.fn(),
      };
    },
  };
}

function pdfBytes(): Uint8Array {
  const bytes = new Uint8Array(32);
  bytes.set(new TextEncoder().encode("%PDF-1.7"));
  return bytes;
}

describe("BERSA PDF text extraction", () => {
  it("extracts text page by page and keeps the result outside training", async () => {
    const result = await extractBersaPdfText(pdfBytes(), {
      parser: fakeParser([
        "Cette première page contient une analyse scientifique suffisamment longue pour les tests.",
        "Cette deuxième page complète les résultats et la discussion méthodologique.",
      ]), minimumTextCharacters: 40,
    });
    expect(result.extractionStatus).toBe("extracted");
    expect(result.text).toContain("première page");
    expect(result.text).toContain("deuxième page");
    expect(result.title).toBe("Rapport scientifique");
    expect(result.authors).toContain("A. Chercheur");
    expect(result.pageCount).toBe(2);
    expect(result.trainingEligible).toBe(false);
  });

  it("preserves accented, scientific and non-Latin characters from PDF text layers", async () => {
    const source = "ÉTUDE — République démocratique du Congo — responsabilité pénale — art. 28 — § 2 — αβγ — العربية — 中文.";
    const result = await extractBersaPdfText(pdfBytes(), {
      parser: fakeParser([source]),
      minimumTextCharacters: 1,
    });
    expect(result.extractionStatus).toBe("extracted");
    for (const fragment of ["ÉTUDE", "République démocratique", "pénale", "§ 2", "αβγ", "العربية", "中文"]) {
      expect(result.text).toContain(fragment);
    }
    expect(result.characterCount).toBe(result.text.length);
  });

  it("accepts a genuinely short text PDF for quarantine instead of imposing a 200-character floor", async () => {
    const result = await extractBersaPdfText(pdfBytes(), {
      parser: fakeParser(["Court texte."]), minimumTextCharacters: 1,
    });
    expect(result.extractionStatus).toBe("extracted");
    expect(result.characterCount).toBeGreaterThan(0);
    expect(result.trainingEligible).toBe(false);
  });

  it("flags sparse pages for OCR even when other pages contain enough native text", async () => {
    const result = await extractBersaPdfText(pdfBytes(), {
      parser: fakeParser([
        "Cette page contient un texte natif suffisamment long pour constituer une couche textuelle complète sur cette page. ".repeat(3),
        "",
      ]),
      minimumTextCharacters: 1,
    });
    expect(result.extractionStatus).toBe("extracted");
    expect(result.warnings.join(" ")).toMatch(/OCR requis/);
  });

  it("accepts a valid PDF header preceded by a short scanner prefix", async () => {
    const input = new Uint8Array(64);
    input.set(new TextEncoder().encode("SCANNER-MARKER"));
    input.set(new TextEncoder().encode("%PDF-1.7"), 14);
    let received: Uint8Array | undefined;
    const parser: BersaPdfParser = {
      async load(data) {
        received = data;
        return {
          numPages: 1,
          async getPage() {
            return { async getTextContent() { return { items: [{ str: "Texte PDF récupéré après normalisation." }] }; } };
          },
        };
      },
    };
    const result = await extractBersaPdfText(input, { parser, minimumTextCharacters: 1 });
    expect(result.extractionStatus).toBe("extracted");
    expect(received?.[0]).toBe("S".charCodeAt(0));
    expect(received?.[14]).toBe("%".charCodeAt(0));
  });

  it("rejects a non-PDF signature before invoking the parser", async () => {
    const parser = fakeParser(["Texte"]);
    const load = vi.spyOn(parser, "load");
    const result = await extractBersaPdfText(new TextEncoder().encode("NOT A PDF"), { parser });
    expect(result.extractionStatus).toBe("unsupported");
    expect(load).not.toHaveBeenCalled();
  });

  it("rejects oversized input without partial extraction", async () => {
    const oversized = new Uint8Array(1200);
    oversized.set(new TextEncoder().encode("%PDF-1.7"));
    const result = await extractBersaPdfText(oversized, {
      parser: fakeParser(["Texte scientifique ".repeat(30)]), maximumBytes: 1024,
    });
    expect(result.extractionStatus).toBe("unsupported");
    expect(result.text).toBe("");
  });

  it("supports large reference works up to 30,000 PDF pages within the configured 10,000,000-character cap", async () => {
    const parser: BersaPdfParser = {
      async load() {
        return {
          numPages: 30_000,
          async getPage(pageNumber) {
            return {
              async getTextContent() { return { items: [{ str: "P" + pageNumber, hasEOL: true }] }; },
            };
          },
        };
      },
    };
    const result = await extractBersaPdfText(pdfBytes(), {
      parser, maximumPages: 30_000,
      maximumOutputCharacters: 10_000_000, minimumTextCharacters: 1,
    });
    expect(result.extractionStatus).toBe("extracted");
    expect(result.pageCount).toBe(30_000);
    expect(result.text).toContain("P30000");
    expect(result.characterCount).toBeLessThanOrEqual(10_000_000);
  });

  it("accepts a configured text ceiling up to 10,000,000 characters", async () => {
    const result = await extractBersaPdfText(pdfBytes(), {
      parser: fakeParser(["Texte scientifique suffisamment long pour le contrôle."]),
      maximumOutputCharacters: 10_000_000, minimumTextCharacters: 1,
    });
    expect(result.extractionStatus).toBe("extracted");
  });

  it("rejects a configured text ceiling above 10,000,000 characters", async () => {
    await expect(extractBersaPdfText(pdfBytes(), {
      parser: fakeParser(["Texte scientifique suffisamment long pour le contrôle."]),
      maximumOutputCharacters: 10_000_001,
    })).rejects.toThrow("Invalid BERSA PDF extraction limits.");
  });

  it("stops at the configured page ceiling", async () => {
    const parser: BersaPdfParser = {
      async load() {
        return { numPages: 3, async getPage() { throw new Error("should not read"); } };
      },
    };
    const result = await extractBersaPdfText(pdfBytes(), { parser, maximumPages: 2 });
    expect(result.extractionStatus).toBe("unsupported");
    expect(result.warnings.join(" ")).toContain("page count");
  });

  it("marks image-only PDFs as insufficient rather than inventing text", async () => {
    const result = await extractBersaPdfText(pdfBytes(), {
      parser: fakeParser(["", ""]), minimumTextCharacters: 200,
    });
    expect(result.extractionStatus).toBe("insufficient_text");
    expect(result.warnings.join(" ")).toContain("OCR");
  });
});
