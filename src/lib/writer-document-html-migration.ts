/**
 * Adaptateur HTML non destructif pour le futur schéma racine writerPage+.
 *
 * À appliquer uniquement après assainissement du HTML importé. Cette fonction
 * prépare une page structurelle unique pour les documents historiques ; elle
 * n'est volontairement pas branchée à HomeEditor tant que le schéma multipage
 * et le cycle import/export n'ont pas été intégrés ensemble.
 */
export function normalizeWriterDocumentHtml(html: string): string {
  if (typeof html !== "string") throw new Error("writer-html-invalid");

  const parsed = new DOMParser().parseFromString(html, "text/html");
  if (parsed.querySelector("parsererror")) throw new Error("writer-html-invalid");

  const children = Array.from(parsed.body.childNodes);
  const meaningfulChildren = children.filter(node =>
    node.nodeType !== Node.TEXT_NODE || Boolean(node.textContent?.trim()),
  );
  const pages = meaningfulChildren.filter(
    node => node.nodeType === Node.ELEMENT_NODE &&
      (node as Element).matches("section[data-writer-page]"),
  );

  if (pages.length === meaningfulChildren.length && pages.length > 0) {
    return parsed.body.innerHTML;
  }
  if (pages.length > 0) throw new Error("writer-html-mixed-root");

  const page = parsed.createElement("section");
  page.setAttribute("data-writer-page", "");
  page.setAttribute("data-page-id", "legacy-page-1");
  for (const child of children) page.appendChild(child);
  parsed.body.appendChild(page);

  return parsed.body.innerHTML;
}
