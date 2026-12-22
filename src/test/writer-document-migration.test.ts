import { describe, expect, it } from "vitest";
import { normalizeWriterDocumentJson } from "@/lib/writer-document-migration";

describe("migration JSON vers les pages Writer", () => {
  it("enveloppe les blocs historiques dans une page sans perdre leur structure", () => {
    const legacy = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Titre" }] },
        { type: "paragraph", attrs: { textAlign: "center" }, content: [
          { type: "text", text: "Été — déjà ", marks: [{ type: "bold" }] },
          { type: "text", text: "préservé" },
        ] },
        { type: "image", attrs: { src: "https://example.test/image.png", alt: "Image" } },
      ],
    };

    const migrated = normalizeWriterDocumentJson(legacy);
    expect(migrated).toEqual({
      type: "doc",
      content: [{
        type: "writerPage",
        attrs: { pageId: "legacy-page-1" },
        content: legacy.content,
      }],
    });
    expect(migrated.content?.[0]?.content).toBe(legacy.content);
  });

  it("ne réécrit pas un document déjà paginé", () => {
    const paginated = {
      type: "doc",
      content: [
        { type: "writerPage", attrs: { pageId: "page-a" }, content: [{ type: "paragraph" }] },
        { type: "writerPage", attrs: { pageId: "page-b" }, content: [{ type: "paragraph" }] },
      ],
    };
    expect(normalizeWriterDocumentJson(paginated)).toBe(paginated);
  });

  it("crée une feuille vide pour un document historique vide", () => {
    expect(normalizeWriterDocumentJson({ type: "doc", content: [] })).toEqual({
      type: "doc",
      content: [{ type: "writerPage", attrs: { pageId: "legacy-page-1" }, content: [] }],
    });
  });

  it("refuse un document à racine mixte au lieu de produire une structure invalide", () => {
    expect(() => normalizeWriterDocumentJson({
      type: "doc",
      content: [
        { type: "writerPage", content: [] },
        { type: "paragraph", content: [{ type: "text", text: "legacy" }] },
      ],
    })).toThrow("writer-document-mixed-root");
  });

  it("refuse les racines qui ne sont pas des documents Tiptap", () => {
    expect(() => normalizeWriterDocumentJson({ type: "paragraph", content: [] })).toThrow("writer-document-root-invalid");
    expect(() => normalizeWriterDocumentJson(null)).toThrow("writer-document-root-invalid");
  });

  it("refuse un enfant de racine mal formé avant la conversion", () => {
    expect(() => normalizeWriterDocumentJson({ type: "doc", content: [null] }))
      .toThrow("writer-document-node-invalid");
  });

  it("refuse un contenu imbriqué qui n'est pas un tableau", () => {
    expect(() => normalizeWriterDocumentJson({
      type: "doc",
      content: [{ type: "paragraph", content: "not-an-array" }],
    })).toThrow("writer-document-node-invalid");
  });

  it("refuse un nœud enfant mal formé dans une structure imbriquée", () => {
    expect(() => normalizeWriterDocumentJson({
      type: "doc",
      content: [{ type: "paragraph", content: [null] }],
    })).toThrow("writer-document-node-invalid");
  });

  it("refuse le contenu de page mal formé", () => {
    expect(() => normalizeWriterDocumentJson({
      type: "doc",
      content: [{ type: "writerPage", content: "not-an-array" }],
    })).toThrow("writer-document-page-content-invalid");
  });
});
