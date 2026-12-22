/**
 * Migration non destructive du JSON Tiptap historique vers le schéma à pages.
 *
 * Les nœuds et leurs attributs sont conservés tels quels. Un document déjà
 * entièrement paginé est retourné sans réécriture ; un document historique
 * dont la racine contient des blocs reçoit une feuille unique. Les documents
 * mixtes sont refusés pour éviter d'imbriquer une page dans une autre.
 */
export type WriterJsonNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: WriterJsonNode[];
  [key: string]: unknown;
};

export function normalizeWriterDocumentJson(document: WriterJsonNode): WriterJsonNode {
  if (document.type !== "doc" || !Array.isArray(document.content)) {
    throw new Error("writer-document-root-invalid");
  }

  const pages = document.content.filter(node => node.type === "writerPage").length;
  if (pages === document.content.length && pages > 0) return document;
  if (pages > 0) throw new Error("writer-document-mixed-root");

  return {
    ...document,
    content: [{
      type: "writerPage",
      attrs: { pageId: "legacy-page-1" },
      content: document.content,
    }],
  };
}
