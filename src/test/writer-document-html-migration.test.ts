import { describe, expect, it } from "vitest";
import { normalizeWriterDocumentHtml } from "@/lib/writer-document-html-migration";

describe("migration HTML vers les pages Writer", () => {
  it("enveloppe le HTML historique sans perdre texte, styles, tableaux ou images", () => {
    const legacy = '<h2 style="text-align:center">Été &amp; savoir</h2>' +
      '<p data-source="archive" style="line-height:1.5">Texte <strong>préservé</strong>.</p>' +
      '<table><tbody><tr><td>Cellule</td></tr></tbody></table>' +
      '<img src="https://example.test/photo.png" alt="Photo">';

    const migrated = new DOMParser().parseFromString(
      normalizeWriterDocumentHtml(legacy),
      "text/html",
    );
    const page = migrated.body.firstElementChild;
    expect(page?.matches("section[data-writer-page]")).toBe(true);
    expect(page?.getAttribute("data-page-id")).toBe("legacy-page-1");
    expect(page?.querySelector("h2")?.textContent).toBe("Été & savoir");
    expect(page?.querySelector("p")?.getAttribute("data-source")).toBe("archive");
    expect(page?.querySelector("strong")?.textContent).toBe("préservé");
    expect(page?.querySelector("table td")?.textContent).toBe("Cellule");
    expect(page?.querySelector("img")?.getAttribute("src")).toBe("https://example.test/photo.png");
  });

  it("préserve sans réécriture les pages HTML déjà structurées", () => {
    const html = '<section data-writer-page data-page-id="p1"><p>Un</p></section>' +
      '<section data-writer-page data-page-id="p2"><p>Deux</p></section>';
    const normalized = normalizeWriterDocumentHtml(html);
    expect(normalizeWriterDocumentHtml(normalized)).toBe(normalized);
  });

  it("accepte les espaces entre des pages déjà structurées", () => {
    const html = '<section data-writer-page data-page-id="p1"><p>Un</p></section>\n  ' +
      '<section data-writer-page data-page-id="p2"><p>Deux</p></section>';
    const normalized = normalizeWriterDocumentHtml(html);
    const parsed = new DOMParser().parseFromString(normalized, "text/html");
    expect(parsed.querySelectorAll("section[data-writer-page]")).toHaveLength(2);
    expect(parsed.body.querySelectorAll("section[data-writer-page] p")).toHaveLength(2);
  });

  it("crée une page structurelle pour un document vide", () => {
    expect(normalizeWriterDocumentHtml("")).toBe(
      '<section data-writer-page="" data-page-id="legacy-page-1"></section>',
    );
  });


  it("convertit les marqueurs de saut en feuilles Writer indépendantes", () => {
    const html = '<div class="page-break" data-imported-page-break="true"></div>' +
      '<p>Première feuille</p><div class="page-break"></div><p>Deuxième feuille</p>';
    const normalized = normalizeWriterDocumentHtml(html);
    const parsed = new DOMParser().parseFromString(normalized, "text/html");
    const pages = Array.from(parsed.body.querySelectorAll("section[data-writer-page]"));
    expect(pages).toHaveLength(2);
    expect(pages[0]?.textContent).toContain("Première feuille");
    expect(pages[1]?.textContent).toContain("Deuxième feuille");
    expect(parsed.body.querySelectorAll(".page-break")).toHaveLength(0);
  });

  it("récupère les blocs isolés autour des pages natives sans bloquer l'édition", () => {
    const html = '<section data-writer-page data-page-id="p1"><p>Page native</p></section>' +
      '<p>Bloc isolé avant</p><div class="page-break"></div><table><tbody><tr><td>Tableau isolé</td></tr></tbody></table>' +
      '<section data-writer-page data-page-id="p2"><p>Seconde page native</p></section>';
    const parsed = new DOMParser().parseFromString(normalizeWriterDocumentHtml(html), "text/html");
    const pages = Array.from(parsed.body.querySelectorAll("section[data-writer-page]"));
    expect(pages).toHaveLength(4);
    expect(pages[0]?.getAttribute("data-page-id")).toBe("p1");
    expect(pages[1]?.textContent).toContain("Bloc isolé avant");
    expect(pages[2]?.querySelector("table td")?.textContent).toBe("Tableau isolé");
    expect(pages[3]?.getAttribute("data-page-id")).toBe("p2");
    expect(parsed.body.textContent).toContain("Page native");
    expect(parsed.body.textContent).toContain("Seconde page native");
  });

  it("conserve les nœuds texte et espaces autour des blocs", () => {
    const html = "  <p>Premier</p>\n  <p>Second</p>  ";
    const parsed = new DOMParser().parseFromString(normalizeWriterDocumentHtml(html), "text/html");
    expect(parsed.body.firstElementChild?.textContent).toContain("Premier");
    expect(parsed.body.firstElementChild?.textContent).toContain("Second");
    expect(parsed.body.children).toHaveLength(1);
  });
});
