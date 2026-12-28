/** Détermine un nom stable pour l'enregistrement et l'export d'un document Writer. */
export function resolveWriterDocumentBaseName(requestedName: string, documentText: string): string {
  const requested = String(requestedName || "").trim().replace(/\.(?:docx?|pdf|txt)$/i, "");
  if (requested && requested !== "Mon_Document_BERSA") return requested.slice(0, 120);
  const firstLine = String(documentText || "").split(/\r?\n/)
    .map(line => line.replace(/^\s{0,3}#{1,6}\s*/, "").replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .find(Boolean);
  return (firstLine || "Document_BERSA").slice(0, 120);
}
