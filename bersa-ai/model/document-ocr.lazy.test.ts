import { beforeEach, describe, expect, it, vi } from "vitest";

const { createWorker, getDocument } = vi.hoisted(() => ({
  createWorker: vi.fn(),
  getDocument: vi.fn(),
}));

vi.mock("tesseract.js", () => ({ createWorker }));
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  GlobalWorkerOptions: {},
  getDocument,
}));
vi.mock("pdfjs-dist/legacy/build/pdf.worker.mjs?url", () => ({
  default: "pdf.worker.js",
}));

import { runBersaDocumentOcr } from "./document-ocr";

describe("BERSA document OCR startup", () => {
  beforeEach(() => {
    createWorker.mockReset();
    getDocument.mockReset();
  });

  it("does not initialize Tesseract for a PDF that already contains native text", async () => {
    const nativeText = "Ce document contient une couche textuelle PDF suffisamment longue pour être extraite sans reconnaissance optique. ".repeat(3);
    const page = {
      getTextContent: vi.fn().mockResolvedValue({ items: [{ str: nativeText }] }),
      cleanup: vi.fn(),
    };
    const pdf = {
      numPages: 1,
      getPage: vi.fn().mockResolvedValue(page),
    };
    getDocument.mockReturnValue({
      promise: Promise.resolve(pdf),
      destroy: vi.fn().mockResolvedValue(undefined),
    });

    const file = new File(["%PDF-test"], "document-natif.pdf", { type: "application/pdf" });
    const result = await runBersaDocumentOcr(file);

    expect(result.text).toContain(nativeText.trim());
    expect(result.pagesScanned).toBe(1);
    expect(createWorker).not.toHaveBeenCalled();
    expect(page.cleanup).toHaveBeenCalledOnce();
  });

  it("runs OCR when selectable PDF fragments still total less than 200 characters", async () => {
    const nativeText = "Notice courte de publication scientifique avec quelques métadonnées et un résumé trop bref.";
    const ocrText = "Texte reconnu sur la page numérisée. ".repeat(8);
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockReturnValue({}),
    };
    const page = {
      getTextContent: vi.fn().mockResolvedValue({ items: [{ str: nativeText }] }),
      getViewport: vi.fn().mockReturnValue({ width: 100, height: 140 }),
      render: vi.fn().mockReturnValue({ promise: Promise.resolve() }),
      cleanup: vi.fn(),
    };
    const pdf = { numPages: 1, getPage: vi.fn().mockResolvedValue(page) };
    const worker = {
      recognize: vi.fn().mockResolvedValue({ data: { text: ocrText, confidence: 96 } }),
    };
    createWorker.mockResolvedValue(worker);
    getDocument.mockReturnValue({
      promise: Promise.resolve(pdf),
      destroy: vi.fn().mockResolvedValue(undefined),
    });
    vi.stubGlobal("document", { createElement: vi.fn().mockReturnValue(canvas) });

    try {
      const file = new File(["%PDF-test"], "document-texte-court.pdf", { type: "application/pdf" });
      const result = await runBersaDocumentOcr(file);

      expect(result.text).toContain(nativeText);
      expect(result.text).toContain(ocrText.trim());
      expect(createWorker).toHaveBeenCalledOnce();
      expect(page.render).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
