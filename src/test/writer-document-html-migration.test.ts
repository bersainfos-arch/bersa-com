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
    const html = '<section data-writer-page data-page-id="p1"><p>Un</p></section>\\n  ' +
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

  it("refuse une racine mélangeant pages et blocs", () => {
    expect(() => normalizeWriterDocumentHtml(
      '<section data-writer-page><p>Page</p></section><p>Bloc isolé</p>',
    )).toThrow("writer-html-mixed-root");
  });

  it("conserve les nœuds texte et espaces autour des blocs", () => {
    const html = "  <p>Premier</p>\n  <p>Second</p>  ";
    const parsed = new DOMParser().parseFromString(normalizeWriterDocumentHtml(html), "text/html");
    expect(parsed.body.firstElementChild?.textContent).toContain("Premier");
    expect(parsed.body.firstElementChild?.textContent).toContain("Second");
    expect(parsed.body.children).toHaveLength(1);
  });
});
