import { describe, expect, it } from "vitest";
import { createBersaWebPageDocx } from "./bersa-web-page-docx";

async function readDocx(blob: Blob): Promise<string> {
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => reader.result instanceof ArrayBuffer ? resolve(reader.result) : reject(new Error("Lecture DOCX impossible."));
    reader.onerror = () => reject(reader.error || new Error("Lecture DOCX impossible."));
    reader.readAsArrayBuffer(blob);
  });
  const mammoth = await import("mammoth");
  const result = await mammoth.extractRawText({ buffer: new Uint8Array(bytes) as never });
  return result.value;
}

describe("capture des pages Web BERSA-LM en DOCX", () => {
  it("conserve le texte, les métadonnées, les liens et les descriptions d'images", async () => {
    const html = [
      "<!doctype html><html><head><title>Publication scientifique</title>",
      '<meta name="author" content="Équipe de recherche">',
      '<meta name="description" content="Étude et résultats">',
      '<script type="application/ld+json">{"@type":"ScholarlyArticle","headline":"Titre structuré","articleBody":"' + "Corps de publication structuré. ".repeat(8) + '"}</script>',
      "</head><body><nav>Navigation du site</nav>",
      "<main><h1>Résultats de recherche</h1>",
      "<p>" + "Contenu scientifique complet et vérifiable. ".repeat(12) + "</p>",
      '<a href="/references">Bibliographie</a>',
      '<img src="/figure.png" alt="Graphique des résultats">',
      "</main><script>secretScript()</script><footer>Pied de page</footer></body></html>",
    ].join("");
    const docx = await createBersaWebPageDocx(
      html, "Publication scientifique", "https://example.org/article", "text/html",
    );
    const text = await readDocx(docx);
    expect(text).toContain("Publication scientifique");
    expect(text).toContain("Résultats de recherche");
    expect(text).toContain("Contenu scientifique complet");
    expect(text).toContain("Source originale : https://example.org/article");
    expect(text).toContain("author : Équipe de recherche");
    expect(text).toContain("DONNÉES STRUCTURÉES DE LA PUBLICATION");
    expect(text).toContain("headline : Titre structuré");
    expect(text).toContain("articleBody : Corps de publication structuré.");
    expect(text).toContain("Bibliographie — https://example.org/references");
    expect(text).toContain("Illustration : Graphique des résultats");
    expect(text).not.toContain("secretScript");
  });

  it("convertit également les contenus texte qui ne sont pas au format HTML", async () => {
    const plainText = "Publication en texte brut. ".repeat(12);
    const docx = await createBersaWebPageDocx(
      plainText, "Publication texte", "https://example.org/publication.txt", "text/plain",
    );
    const text = await readDocx(docx);
    expect(text).toContain("Publication texte");
    expect(text).toContain(plainText.slice(0, 80));
  });

  it("refuse les pages trop courtes au lieu de fabriquer un document vide", async () => {
    await expect(createBersaWebPageDocx(
      "<html><body>Page trop courte</body></html>",
      "Page courte", "https://example.org/short", "text/html",
    )).rejects.toThrow("200 caractères");
  });

  it("inclut les liens annexes dans le plafond de 10 000 000 caractères", async () => {
    const longQuery = "x".repeat(2_000);
    const links = Array.from({ length: 500 }, (_, index) =>
      '<a href="/document-' + index + '?q=' + longQuery + '">Lien documentaire ' + index + "</a>"
    ).join("");
    const html = "<html><body><main><p>" + "Contenu vérifiable. ".repeat(500_000) + "</p>" + links + "</main></body></html>";
    await expect(createBersaWebPageDocx(
      html, "Page avec trop de liens", "https://example.org/large-links", "text/html",
    )).rejects.toThrow("10 000 000 caractères");
  });

  it("refuse les pages dépassant le plafond plutôt que de tronquer le contenu", async () => {
    await expect(createBersaWebPageDocx(
      "A".repeat(10_000_001), "Page volumineuse", "https://example.org/large", "text/plain",
    )).rejects.toThrow("10 000 000 caractères");
  });
});
