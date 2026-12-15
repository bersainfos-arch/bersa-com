import { describe, expect, it } from "vitest";
import { retrieveAndExtractBersaDocument } from "./retrieve-extract-pipeline";
import type { BersaTrustedEgress } from "./controlled-document-retrieval";

function transport(body: string, mediaType = "text/html"): BersaTrustedEgress {
  const bytes = new TextEncoder().encode(body);
  return { async request(url) {
    return { status: 200, finalUrl: url.toString(), contentType: mediaType,
      body: new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes); controller.close(); } }) };
  } };
}

describe("BERSA retrieve-extract pipeline", () => {
  it("retrieves and extracts HTML but keeps it quarantined", async () => {
    const html = "<html><head><title>Étude scientifique</title></head><body><main>"
      + "Analyse scientifique et méthodologique. ".repeat(12)
      + "</main></body></html>";
    const result = await retrieveAndExtractBersaDocument("https://papers.example.org/a",
      transport(html), { allowedHosts: ["papers.example.org"] });
    expect(result.extraction.extractionStatus).toBe("extracted");
    expect(result.extraction.title).toBe("Étude scientifique");
    expect(result.trainingEligible).toBe(false);
    expect(result.extraction.trainingEligible).toBe(false);
  });

  it("uses the PDF extractor for PDF content", async () => {
    const pdfBytes = new TextEncoder().encode("%PDF-1.7 fake");
    const parser = { async load() {
      return { numPages: 1, async getPage() {
        return { async getTextContent() {
          return { items: [{ str: "Contenu scientifique suffisamment long. ".repeat(8), hasEOL: true }] };
        } };
      } };
    } };
    const bytes = new Uint8Array(pdfBytes);
    const result = await retrieveAndExtractBersaDocument("https://papers.example.org/a",
      transport("%PDF-1.7 fake", "application/pdf"), {
        allowedHosts: ["papers.example.org"], pdf: { parser },
      });
    expect(result.extraction.extractionStatus).toBe("extracted");
    expect(result.extraction.trainingEligible).toBe(false);
  });

  it("rejects invalid UTF-8 rather than silently corrupting source text", async () => {
    const bytes = new Uint8Array([0xff, 0xfe, 0xfd]);
    const badTransport: BersaTrustedEgress = { async request(url) {
      return { status: 200, finalUrl: url.toString(), contentType: "text/plain",
        body: new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes); controller.close(); } }) };
    } };
    await expect(retrieveAndExtractBersaDocument("https://papers.example.org/a", badTransport, {
      allowedHosts: ["papers.example.org"],
    })).rejects.toThrow("valid UTF-8");
  });
});
