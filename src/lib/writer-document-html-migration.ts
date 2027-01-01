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
  if (pages.length > 0) {
    // Un document peut contenir des feuilles Writer natives et des blocs
    // importés hors feuille (par exemple un tableau ou un paragraphe ajouté
    // par un convertisseur tiers). Ne pas rejeter tout le document : conserver
    // les feuilles natives et regrouper chaque séquence de blocs isolés dans
    // une nouvelle feuille éditable, en respectant l'ordre source.
    const normalized: Node[] = [];
    let looseContent: Node[] = [];
    let fragmentIndex = 0;
    const flushLooseContent = () => {
      if (!looseContent.some(node =>
        node.nodeType === Node.ELEMENT_NODE ||
        (node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim())),
      )) {
        looseContent = [];
        return;
      }
      const page = parsed.createElement("section");
      page.setAttribute("data-writer-page", "");
      page.setAttribute("data-page-id", "imported-fragment-" + (++fragmentIndex));
      looseContent.forEach(node => page.appendChild(node));
      normalized.push(page);
      looseContent = [];
    };
    for (const child of meaningfulChildren) {
      if (child.nodeType === Node.ELEMENT_NODE && (child as Element).matches("section[data-writer-page]")) {
        flushLooseContent();
        normalized.push(child);
      } else if (child.nodeType === Node.ELEMENT_NODE && (child as Element).matches(".page-break")) {
        flushLooseContent();
      } else {
        looseContent.push(child);
      }
    }
    flushLooseContent();
    parsed.body.replaceChildren(...normalized);
    return parsed.body.innerHTML;
  }

  // Les formats non-Word (PDF, RTF, ODT et HTML) signalent parfois leurs
  // frontières de feuilles par des blocs .page-break. Le schéma ProseMirror
  // n'accepte que writerPage à la racine : convertir ces marqueurs ici évite
  // qu'ils soient avalés comme de simples blocs HTML et que toutes les pages
  // importées se retrouvent fusionnées dans la première feuille.
  const hasExplicitBreaks = meaningfulChildren.some(node =>
    node.nodeType === Node.ELEMENT_NODE && (node as Element).matches(".page-break"),
  );
  if (hasExplicitBreaks) {
    const pageContents: Node[][] = [[]];
    let hasSeenContent = false;
    for (const child of children) {
      if (child.nodeType === Node.ELEMENT_NODE && (child as Element).matches(".page-break")) {
        child.parentNode?.removeChild(child);
        // Un marqueur initial ne doit pas créer une première feuille vide.
        if (!hasSeenContent) continue;
        pageContents.push([]);
        continue;
      }
      pageContents[pageContents.length - 1]!.push(child);
      if (child.nodeType === Node.ELEMENT_NODE ||
          (child.nodeType === Node.TEXT_NODE && Boolean(child.textContent?.trim()))) {
        hasSeenContent = true;
      }
    }
    pageContents.forEach((content, index) => {
      const page = parsed.createElement("section");
      page.setAttribute("data-writer-page", "");
      page.setAttribute("data-page-id", "imported-page-" + (index + 1));
      content.forEach(child => page.appendChild(child));
      parsed.body.appendChild(page);
    });
    return parsed.body.innerHTML;
  }

  const page = parsed.createElement("section");
  page.setAttribute("data-writer-page", "");
  page.setAttribute("data-page-id", "legacy-page-1");
  for (const child of children) page.appendChild(child);
  parsed.body.appendChild(page);

  return parsed.body.innerHTML;
}
