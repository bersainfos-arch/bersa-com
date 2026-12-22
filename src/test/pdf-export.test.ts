import { describe, expect, it } from "vitest";
import { distanceToPixels, fitImageToPage, flattenWriterPageNodes, pageContentReserves, splitListAtItem, splitParagraphAtOffset, splitTableAtRow } from "@/lib/pdf-export";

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

describe("géométrie et texte des pages PDF Writer", () => {
  it("convertit les distances d'en-tête et de pied en pixels physiques", () => {
    expect(distanceToPixels("1.25cm")).toBeCloseTo(47.24, 1);
    expect(distanceToPixels("12.5mm")).toBeCloseTo(47.24, 1);
    expect(distanceToPixels("0.5in")).toBe(48);
  });

  it("réserve les zones d'en-tête et de pied sans réduire les marges normales", () => {
    expect(pageContentReserves(94, "1.25cm", "1.25cm")).toEqual({ top: 94, bottom: 94 });
    expect(pageContentReserves(48, "1.25cm", "1.5cm")).toEqual({ top: 77.24409448818898, bottom: 86.69291338582677 });
    expect(pageContentReserves(48, "1.25cm", "1.25cm", 44, 44).top).toBeCloseTo(91.24, 1);
  });

  it("réserve une hauteur supplémentaire quand les en-têtes et pieds comportent plusieurs lignes", () => {
    const reserves = pageContentReserves(48, "1.25cm", "1.25cm", 72, 86);
    expect(reserves.top).toBeCloseTo(119.24, 1);
    expect(reserves.bottom).toBeCloseTo(133.24, 1);
  });

  it("redimensionne les images sans déformation ni agrandissement", () => {
    expect(fitImageToPage(1600, 900, 800, 600)).toEqual({ width: 800, height: 450 });
    expect(fitImageToPage(400, 200, 800, 600)).toEqual({ width: 400, height: 200 });
    expect(fitImageToPage(0, -10, 300, 300)).toEqual({ width: 1, height: 1 });
  });

  it("découpe un paragraphe en conservant le texte et les marques inline", () => {
    const paragraph = document.createElement("p");
    paragraph.innerHTML = 'Avant <strong>texte important</strong> et fin.';
    const parts = splitParagraphAtOffset(paragraph, 13);
    expect(parts).not.toBeNull();
    expect(parts?.[0].textContent).toBe("Avant texte i");
    expect(parts?.[1].textContent).toBe("mportant et fin.");
    expect(parts?.[0].querySelector("strong")?.textContent).toBe("texte i");
    expect(parts?.[1].querySelector("strong")?.textContent).toBe("mportant");
  });

  it("découpe une liste longue sans perdre les éléments ni les attributs", () => {
    const list = document.createElement("ol");
    list.setAttribute("start", "4");
    list.innerHTML = "<li>Premier</li><li>Deuxième</li><li>Troisième</li>";
    const parts = splitListAtItem(list, 2);
    expect(parts?.[0].textContent).toBe("PremierDeuxième");
    expect(parts?.[1].textContent).toBe("Troisième");
    expect(parts?.[0].getAttribute("start")).toBe("4");
    expect(parts?.[0].children).toHaveLength(2);
    expect(parts?.[1].children).toHaveLength(1);
    expect(list.children).toHaveLength(3);
  });

  it("découpe un tableau par rangées en conservant le conteneur et l'en-tête", () => {
    const wrapper = document.createElement("div");
    wrapper.className = "tableWrapper";
    wrapper.innerHTML = "<table><thead><tr><th>Colonne</th></tr></thead><tbody><tr><td>A</td></tr><tr><td>B</td></tr><tr><td>C</td></tr></tbody></table>";
    const parts = splitTableAtRow(wrapper, 2);
    expect(parts?.[0].className).toBe("tableWrapper");
    expect(parts?.[0].querySelectorAll("thead th")).toHaveLength(1);
    expect(Array.from(parts?.[0].querySelectorAll("tbody td") || []).map(cell => cell.textContent)).toEqual(["A", "B"]);
    expect(Array.from(parts?.[1].querySelectorAll("tbody td") || []).map(cell => cell.textContent)).toEqual(["C"]);
    expect(wrapper.querySelectorAll("tbody tr")).toHaveLength(3);
  });

});
