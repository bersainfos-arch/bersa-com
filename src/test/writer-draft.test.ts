import { describe, expect, it } from "vitest";
import { parseWriterDraft, serializeWriterDraft } from "@/lib/writer-draft";

const document = { type: "doc", content: [{ type: "writerPage", attrs: { pageId: "page-1" }, content: [{ type: "paragraph" }] }] };

describe("brouillons locaux BERSA Writer", () => {
  it("restaure le document et les réglages de page", () => {
    const settings = { format: "A4", orientation: "Paysage", margin: "Larges", pageNumbers: true, spellcheckLanguage: "fr-FR" };
    expect(parseWriterDraft(serializeWriterDraft(document, settings))).toEqual({ document, settings });
  });
  it("reste compatible avec les anciens brouillons JSON", () => {
    expect(parseWriterDraft(JSON.stringify(document))).toEqual({ document, settings: null });
  });
});
