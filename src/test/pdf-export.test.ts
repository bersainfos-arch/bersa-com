import { describe, expect, it } from "vitest";
import { flattenWriterPageNodes } from "@/lib/pdf-export";

describe("préparation PDF des pages Writer", () => {
  it("aplatit les conteneurs de pages sans perdre l'ordre ni les sauts manuels", () => {
    const source = document.createElement("div");
    source.innerHTML = [
      '<section data-writer-page="" data-page-id="page-1"><h1>Première feuille</h1><p>Texte un</p></section>',
      '<section data-writer-page="" data-page-id="page-2"><p>Texte deux</p><div class="page-break"></div><p>Texte trois</p></section>',
    ].join("");
    const nodes = flattenWriterPageNodes(source);
    expect(nodes.map(node => (node as HTMLElement).textContent?.trim())).toEqual([
      "Première feuille", "Texte un", "", "Texte deux", "", "Texte trois",
    ]);
    expect((nodes[2] as HTMLElement).dataset["writerPageBoundary"]).toBe("true");
    expect((nodes[4] as HTMLElement).classList.contains("page-break")).toBe(true);
    expect(nodes.some(node => (node as HTMLElement).matches?.("section[data-writer-page]"))).toBe(false);
  });

  it("conserve les blocs historiques qui ne sont pas dans un conteneur Writer", () => {
    const source = document.createElement("div");
    source.innerHTML = "<p>Ancien document</p>";
    const nodes = flattenWriterPageNodes(source);
    expect(nodes).toHaveLength(1);
    expect((nodes[0] as HTMLElement).textContent).toBe("Ancien document");
  });
});
