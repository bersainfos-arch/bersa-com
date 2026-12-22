/**
 * Migration non destructive du JSON Tiptap historique vers le schéma à pages.
 *
 * Les nœuds et leurs attributs sont conservés tels quels. Un document déjà
 * entièrement paginé est retourné sans réécriture ; un document historique
 * dont la racine contient des blocs reçoit une feuille unique. Les documents
 * mixtes ou mal formés sont refusés avant d'atteindre le schéma ProseMirror.
 */
export type WriterJsonNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: WriterJsonNode[];
  [key: string]: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWriterJsonNode(value: unknown): value is WriterJsonNode {
  return isRecord(value) && typeof value["type"] === "string";
}

function hasValidNestedContent(node: WriterJsonNode): boolean {
  if (node.attrs !== undefined && !isRecord(node.attrs)) return false;
  if (node.type === "text" && typeof node["text"] !== "string") return false;
  const marks = node["marks"];
  if (marks !== undefined && (!Array.isArray(marks) || marks.some(mark =>
    !isRecord(mark) ||
    typeof mark["type"] !== "string" ||
    (mark["attrs"] !== undefined && !isRecord(mark["attrs"]))
  ))) return false;
  if (node.content === undefined) return true;
  return Array.isArray(node.content) &&
    node.content.every(child => isWriterJsonNode(child) && hasValidNestedContent(child));
}

export function normalizeWriterDocumentJson(document: unknown): WriterJsonNode {
  if (!isWriterJsonNode(document) || document.type !== "doc" || !Array.isArray(document.content)) {
    throw new Error("writer-document-root-invalid");
  }

  if (!document.content.every(isWriterJsonNode)) {
    throw new Error("writer-document-node-invalid");
  }

  const pages = document.content.filter(node => node.type === "writerPage");
  if (pages.length === document.content.length && pages.length > 0) {
    if (pages.some(page => page.content !== undefined && !Array.isArray(page.content))) {
      throw new Error("writer-document-page-content-invalid");
    }
    if (pages.some(page => !hasValidNestedContent(page))) {
      throw new Error("writer-document-node-invalid");
    }
    return document;
  }
  if (pages.length > 0) throw new Error("writer-document-mixed-root");
  if (document.content.some(node => !hasValidNestedContent(node))) {
    throw new Error("writer-document-node-invalid");
  }

  return {
    ...document,
    content: [{
      type: "writerPage",
      attrs: { pageId: "legacy-page-1" },
      content: document.content,
    }],
  };
}
