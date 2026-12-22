/**
 * Adaptateur HTML non destructif pour le schéma racine writerPage+.
 *
 * À appliquer après assainissement du HTML importé. Les documents historiques
 * sont enveloppés dans une feuille structurelle unique ; les documents déjà
 * paginés conservent leurs feuilles et leurs attributs sans réécriture.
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
