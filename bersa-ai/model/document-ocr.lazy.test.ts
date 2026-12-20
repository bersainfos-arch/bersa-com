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
    const nativeText = "Ce document contient une couche textuelle PDF suffisamment longue pour être extraite sans reconnaissance optique.";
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

    expect(result.text).toContain(nativeText);
    expect(result.pagesScanned).toBe(1);
    expect(createWorker).not.toHaveBeenCalled();
    expect(page.cleanup).toHaveBeenCalledOnce();
  });
});
