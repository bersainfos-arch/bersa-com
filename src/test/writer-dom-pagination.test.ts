import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor as CoreEditor, Node as TiptapNode, type Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { WriterPageNode } from "@/lib/writer-page-node";
import { measureEditorPaginationFragments } from "@/lib/writer-dom-pagination";
import { createEditorPaginationSnapshot } from "@/lib/writer-pagination-runtime";
import { writerPageGeometry } from "@/lib/writer-viewport";

const geometry = writerPageGeometry("A4", "Portrait");
const fakeEditor = (root: HTMLElement) => ({
  getText: () => "",
  view: {
    state: { doc: { textBetween: () => "" } },
    dom: root,
    posAtDOM: (node: globalThis.Node, offset: number) => {
      if (node === root) {
        const child = root.childNodes[offset] as HTMLElement | undefined;
        if (offset === root.childNodes.length) {
          const previous = root.childNodes[offset - 1] as HTMLElement | undefined;
          return previous ? Number(previous.dataset["to"]) : 0;
        }
        return child ? Number(child.dataset["from"]) : -1;
      }
      const element = node instanceof HTMLElement ? node : node.parentElement;
      if (!element) return -1;
      return Number(offset === 0 ? element.dataset["from"] : element.dataset["to"]);
    },
    posAtCoords: () => null,
  },
}) as unknown as Editor;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("mesure DOM expérimentale de BERSA Writer", () => {
  it("ignore un saut manuel et l'applique au prochain bloc éditable", () => {
    const root = document.createElement("div");
    root.innerHTML = '<p data-from="1" data-to="5">Avant</p><div class="page-break"></div><p data-from="7" data-to="11">Après</p>';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    vi.spyOn(document, "createRange").mockReturnValue({
      selectNodeContents: vi.fn(),
      getClientRects: () => [],
    } as unknown as Range);
    root.querySelectorAll("p").forEach(p => vi.spyOn(p, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 20, width: 100, height: 20, toJSON: () => ({}),
    }));

    const measured = measureEditorPaginationFragments(fakeEditor(root), geometry);
    expect(measured.fragments).toHaveLength(2);
    expect(measured.fragments[0]?.breakBefore).toBeUndefined();
    expect(measured.fragments[1]?.breakBefore).toBe(true);
    expect(measured.unmappedElements).toBe(0);
  });

  it("mesure une image atomique de bloc sans lui inventer de texte", () => {
    const root = document.createElement("div");
    root.innerHTML = '<img data-from="1" data-to="2" src="image-test.png" alt="Illustration">';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    const image = root.querySelector("img")!;
    vi.spyOn(image, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 240, bottom: 160, width: 240, height: 160, toJSON: () => ({}),
    });
    const measured = measureEditorPaginationFragments(fakeEditor(root), geometry);
    expect(measured.fragments).toHaveLength(1);
    expect(measured.fragments[0]).toMatchObject({ from: 1, to: 2, height: 160, kind: "block" });
    expect(measured.unmappedElements).toBe(0);
    expect(measured.textCoverage).toBe(true);
  });

  it("normalise la hauteur d'une image atomique lorsque le papier est zoomé", () => {
    const root = document.createElement("div");
    root.innerHTML = '<img data-from="1" data-to="2" src="image-test.png" alt="Illustration">';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    const image = root.querySelector("img")!;
    Object.defineProperty(image, "offsetWidth", { value: 120 });
    vi.spyOn(image, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 240, bottom: 160, width: 240, height: 160, toJSON: () => ({}),
    });
    const measured = measureEditorPaginationFragments(fakeEditor(root), geometry);
    expect(measured.fragments[0]).toMatchObject({ height: 80, kind: "block" });
    expect(measured.unmappedElements).toBe(0);
  });

  it("refuse une image atomique dont la position ProseMirror est introuvable", () => {
    const root = document.createElement("div");
    root.innerHTML = '<img src="image-test.png" alt="Illustration">';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    const image = root.querySelector("img")!;
    vi.spyOn(image, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 240, bottom: 160, width: 240, height: 160, toJSON: () => ({}),
    });
    const measured = measureEditorPaginationFragments(fakeEditor(root), geometry);
    expect(measured.unmappedElements).toBe(1);
    expect(measured.warnings).toContain("measurement-incomplete-no-safe-pagination");
  });

  it("bloque l'aperçu si une image dépasse la hauteur utile de la feuille", () => {
    const root = document.createElement("div");
    root.innerHTML = '<img data-from="1" data-to="2" src="image-test.png" alt="Illustration">';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    const image = root.querySelector("img")!;
    vi.spyOn(image, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 240, bottom: 2000, width: 240, height: 2000, toJSON: () => ({}),
    });
    const snapshot = createEditorPaginationSnapshot(fakeEditor(root), geometry);
    expect(snapshot.plan?.pages[0]?.overflow).toBe(true);
    expect(snapshot.safeForExperimentalPreview).toBe(false);
  });

  it("mesure les rangées d'un tableau enveloppé et ignore les rangées séparatrices", () => {
    const root = document.createElement("div");
    root.innerHTML = '<div class="tableWrapper"><table><tbody><tr data-from="1" data-to="8"><td>A</td></tr><tr class="auto-table-page-gap"><td></td></tr><tr data-from="8" data-to="15"><td>B</td></tr></tbody></table></div>';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    root.querySelectorAll("tr:not(.auto-table-page-gap)").forEach(row => vi.spyOn(row, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 300, bottom: 24, width: 300, height: 24, toJSON: () => ({}),
    }));

    const measured = measureEditorPaginationFragments(fakeEditor(root), geometry);
    expect(measured.fragments.map(fragment => [fragment.from, fragment.to])).toEqual([[1, 8], [8, 15]]);
    expect(measured.fragments.every(fragment => fragment.kind === "table-row")).toBe(true);
    expect(measured.unmappedElements).toBe(0);
  });

  it("normalise la hauteur des rangées de tableau sous zoom", () => {
    const root = document.createElement("div");
    root.innerHTML = '<div class="tableWrapper"><table><tbody><tr><td>A</td></tr></tbody></table></div>';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    const row = root.querySelector("tr")!;
    Object.defineProperty(row, "offsetWidth", { value: 150 });
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 300, bottom: 24, width: 300, height: 24, toJSON: () => ({}),
    });
    const editor = fakeEditor(root);
    (editor.view as unknown as { posAtDOM: (node: globalThis.Node, offset: number) => number }).posAtDOM =
      (node, offset) => node === row ? (offset === 0 ? 1 : 8) : 1;
    const measured = measureEditorPaginationFragments(editor, geometry);
    expect(measured.fragments[0]).toMatchObject({ height: 12, kind: "table-row" });
  });

  it("bloque l'aperçu si une rangée de tableau dépasse la hauteur utile d'une page", () => {
    const root = document.createElement("div");
    root.innerHTML = '<div class="tableWrapper"><table><tbody><tr><td>Rangée très haute</td></tr></tbody></table></div>';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    const row = root.querySelector("tr")!;
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 300, bottom: 2000, width: 300, height: 2000, toJSON: () => ({}),
    });
    const editor = fakeEditor(root);
    (editor.view as unknown as { posAtDOM: (node: globalThis.Node, offset: number) => number }).posAtDOM =
      (node, offset) => node === row ? (offset === 0 ? 1 : 8) : 1;
    const snapshot = createEditorPaginationSnapshot(editor, geometry);
    expect(snapshot.plan?.pages[0]?.overflow).toBe(true);
    expect(snapshot.safeForExperimentalPreview).toBe(false);
  });

  it("ne déclare l'aperçu expérimental sûr que si le plan est cohérent", () => {
    const root = document.createElement("div");
    root.innerHTML = '<p data-from="1" data-to="5">Texte mesuré</p>';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    vi.spyOn(document, "createRange").mockReturnValue({
      selectNodeContents: vi.fn(),
      getClientRects: () => [],
    } as unknown as Range);
    vi.spyOn(root.querySelector("p")!, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 20, width: 100, height: 20, toJSON: () => ({}),
    });

    const snapshot = createEditorPaginationSnapshot(fakeEditor(root), geometry);
    expect(snapshot.validation.valid).toBe(true);
    expect(snapshot.plan?.pages).toHaveLength(1);
    expect(snapshot.safeForExperimentalPreview).toBe(true);
  });

  it("bloque l'aperçu si une partie du texte source n'est pas mesurée", () => {
    const root = document.createElement("div");
    root.innerHTML = '<p data-from="1" data-to="5">Texte absent</p>';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    vi.spyOn(document, "createRange").mockReturnValue({
      selectNodeContents: vi.fn(),
      getClientRects: () => [],
    } as unknown as Range);
    vi.spyOn(root.querySelector("p")!, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 20, width: 100, height: 20, toJSON: () => ({}),
    });
    const editor = fakeEditor(root);
    (editor as unknown as { getText: () => string }).getText = () => "texte manquant";
    const snapshot = createEditorPaginationSnapshot(editor, geometry);
    expect(snapshot.measurement.textCoverage).toBe(false);
    expect(snapshot.safeForExperimentalPreview).toBe(false);
    expect(snapshot.plan).toBeNull();
  });

  it("conserve un paragraphe vide sans le confondre avec une perte de contenu", () => {
    const root = document.createElement("div");
    root.innerHTML = '<p data-from="5" data-to="5"></p>';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    vi.spyOn(document, "createRange").mockReturnValue({
      selectNodeContents: vi.fn(),
      getClientRects: () => [],
    } as unknown as Range);
    const paragraph = root.querySelector("p")!;
    vi.spyOn(paragraph, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 0, width: 100, height: 0, toJSON: () => ({}),
    });
    const measured = measureEditorPaginationFragments(fakeEditor(root), geometry);
    expect(measured.fragments).toHaveLength(1);
    expect(measured.fragments[0]).toMatchObject({ from: 4, to: 6, kind: "paragraph-line" });
    expect(measured.unmappedElements).toBe(0);
    expect(measured.textCoverage).toBe(true);
  });

  it("signale une mesure incomplète au lieu d'autoriser une pagination hasardeuse", () => {
    const root = document.createElement("div");
    root.innerHTML = '<p>Contenu sans positions</p>';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    vi.spyOn(document, "createRange").mockReturnValue({
      selectNodeContents: vi.fn(),
      getClientRects: () => [],
    } as unknown as Range);
    vi.spyOn(root.querySelector("p")!, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 20, width: 100, height: 20, toJSON: () => ({}),
    });

    const measured = measureEditorPaginationFragments(fakeEditor(root), geometry);
    expect(measured.unmappedElements).toBe(1);
    expect(measured.warnings).toContain("measurement-incomplete-no-safe-pagination");
  });
  it("détecte la perte d'un espace entre deux mots", () => {
    const root = document.createElement("div");
    root.innerHTML = '<p data-from="1" data-to="9">Deux mots</p>';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    vi.spyOn(document, "createRange").mockReturnValue({
      selectNodeContents: vi.fn(),
      getClientRects: () => [],
    } as unknown as Range);
    vi.spyOn(root.querySelector("p")!, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 20, width: 100, height: 20, toJSON: () => ({}),
    });
    const editor = fakeEditor(root);
    (editor as unknown as { getText: () => string }).getText = () => "Deux mots";
    (editor.view.state.doc as unknown as { textBetween: () => string }).textBetween = () => "Deuxmots";

    const measured = measureEditorPaginationFragments(editor, geometry);
    expect(measured.textCoverage).toBe(false);
    expect(measured.warnings).toContain("source-text-coverage-mismatch");
  });


  it("bloque l'aperçu lorsqu'un bloc dépasse la surface utile d'une page", () => {
    const root = document.createElement("div");
    root.innerHTML = '<p data-from="1" data-to="2"></p>';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    vi.spyOn(document, "createRange").mockReturnValue({
      selectNodeContents: vi.fn(),
      getClientRects: () => [],
    } as unknown as Range);
    vi.spyOn(root.querySelector("p")!, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 2000, width: 100, height: 2000, toJSON: () => ({}),
    });
    const snapshot = createEditorPaginationSnapshot(fakeEditor(root), geometry);
    expect(snapshot.plan?.pages[0]?.overflow).toBe(true);
    expect(snapshot.safeForExperimentalPreview).toBe(false);
  });

  it("bloque l'aperçu si la largeur mesurée diffère du format papier demandé", () => {
    const root = document.createElement("div");
    root.innerHTML = '<p data-from="1" data-to="2"></p>';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width - 20 });
    vi.spyOn(document, "createRange").mockReturnValue({
      selectNodeContents: vi.fn(),
      getClientRects: () => [],
    } as unknown as Range);
    vi.spyOn(root.querySelector("p")!, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 20, width: 100, height: 20, toJSON: () => ({}),
    });
    const snapshot = createEditorPaginationSnapshot(fakeEditor(root), geometry);
    expect(snapshot.measurement.warnings).toContain("editor-width-does-not-match-page-geometry");
    expect(snapshot.safeForExperimentalPreview).toBe(false);
  });

  it("fusionne les fragments de texte marqués qui appartiennent à la même ligne visuelle", () => {
    const root = document.createElement("div");
    root.innerHTML = '<p data-from="1" data-to="9"><strong>Texte</strong><em> lié</em></p>';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    vi.spyOn(document, "createRange").mockReturnValue({
      selectNodeContents: vi.fn(),
      getClientRects: () => [
        { x: 0, y: 0, top: 0, left: 0, right: 42, bottom: 20, width: 42, height: 20 },
        { x: 42, y: 0, top: 0, left: 42, right: 100, bottom: 20, width: 58, height: 20 },
      ],
    } as unknown as Range);
    const editor = fakeEditor(root);
    (editor.view as unknown as { posAtCoords: (coords: { left: number; top: number }) => { pos: number } }).posAtCoords =
      ({ left }) => ({ pos: left < 50 ? 1 : 9 });

    const measured = measureEditorPaginationFragments(editor, geometry);
    expect(measured.fragments).toHaveLength(1);
    expect(measured.fragments[0]).toMatchObject({
      blockId: "text-0",
      from: 1,
      to: 9,
      kind: "paragraph-line",
    });
  });

  it("mesure efficacement un paragraphe de 10 000 lignes", () => {
    const root = document.createElement("div");
    root.innerHTML = "<p>Document très long</p>";
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    const rectangles = Array.from({ length: 10_000 }, (_, index) => ({
      x: 0, y: index * 22, top: index * 22, left: 0, right: 100,
      bottom: index * 22 + 20, width: 100, height: 20,
    }));
    vi.spyOn(document, "createRange").mockReturnValue({
      selectNodeContents: vi.fn(),
      getClientRects: () => rectangles,
    } as unknown as Range);
    const editor = fakeEditor(root);
    (editor.view as unknown as {
      posAtCoords: (coords: { left: number; top: number }) => { pos: number };
    }).posAtCoords = ({ left, top }) => ({
      pos: Math.floor(top / 22) * 2 + (left < 50 ? 1 : 2),
    });

    const measured = measureEditorPaginationFragments(editor, geometry);
    expect(measured.fragments).toHaveLength(10_000);
    expect(measured.fragments[0]).toMatchObject({ from: 1, to: 2 });
    expect(measured.fragments[9_999]).toMatchObject({ from: 19_999, to: 20_000 });
    expect(measured.unmappedElements).toBe(0);
  });

  it("regroupe les lignes d'un même paragraphe sous un identifiant source commun", () => {
    const root = document.createElement("div");
    root.innerHTML = '<p data-from="1" data-to="9">Deux lignes</p>';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    vi.spyOn(document, "createRange").mockReturnValue({
      selectNodeContents: vi.fn(),
      getClientRects: () => [
        { x: 0, y: 0, top: 0, left: 0, right: 50, bottom: 20, width: 50, height: 20 },
        { x: 0, y: 22, top: 22, left: 0, right: 50, bottom: 42, width: 50, height: 20 },
      ],
    } as unknown as Range);
    const editor = fakeEditor(root);
    (editor.view as unknown as { posAtCoords: (coords: {left:number;top:number}) => {pos:number} }).posAtCoords =
      ({ left }) => ({ pos: left < 10 ? 1 : 5 });
    const measured = measureEditorPaginationFragments(editor, geometry);
    expect(measured.fragments).toHaveLength(2);
    expect(measured.fragments[0]?.blockId).toBe(measured.fragments[1]?.blockId);
  });

  it("regroupe les rangées d'un même tableau sous un identifiant source commun", () => {
    const root = document.createElement("div");
    root.innerHTML = '<div class="tableWrapper"><table><tbody><tr data-from="1" data-to="8"><td>A</td></tr><tr data-from="8" data-to="15"><td>B</td></tr></tbody></table></div>';
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    root.querySelectorAll("tr").forEach(row => vi.spyOn(row, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: 300, bottom: 24, width: 300, height: 24, toJSON: () => ({}),
    }));
    const measured = measureEditorPaginationFragments(fakeEditor(root), geometry);
    expect(measured.fragments).toHaveLength(2);
    expect(measured.fragments[0]?.blockId).toBe(measured.fragments[1]?.blockId);
  });


  it("mesure le DOM créé par le NodeView writerPage réel", () => {
    const mount = document.createElement("div");
    document.body.append(mount);
    const WriterDocument = TiptapNode.create({
      name: "doc",
      topNode: true,
      content: "writerPage+",
    });
    const editor = new CoreEditor({
      element: mount,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode],
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Texte natif" }] }],
        }],
      },
    });
    Object.defineProperty(editor.view.dom, "offsetWidth", { value: geometry.width });
    vi.spyOn(document, "createRange").mockReturnValue({
      selectNodeContents: vi.fn(),
      getClientRects: () => [
        { x: 0, y: 0, top: 0, left: 0, right: 80, bottom: 20, width: 80, height: 20 },
      ],
    } as unknown as Range);
    vi.spyOn(editor.view, "posAtCoords").mockImplementation(({ left }) => ({
      pos: left < 40 ? 2 : 13,
      inside: 1,
      affinity: 1,
    }));

    const page = editor.view.dom.querySelector(".writer-page-node");
    expect(page?.querySelector(".writer-page-node-content p")?.textContent).toBe("Texte natif");
    const measured = measureEditorPaginationFragments(editor, geometry);
    expect(measured.fragments).toHaveLength(1);
    expect(measured.fragments[0]).toMatchObject({ blockId: "text-0", from: 2, to: 13, kind: "paragraph-line" });
    expect(measured.textCoverage).toBe(true);
    expect(measured.unmappedElements).toBe(0);
    editor.destroy();
    mount.remove();
  });;


  it("refuse l'aperçu global lorsque deux feuilles ont des géométries différentes", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <section class="writer-page-node" data-writer-page data-page-settings='{"format":"A4","orientation":"Portrait","pageInsets":{"top":96,"right":72,"bottom":96,"left":72}}'></section>
      <section class="writer-page-node" data-writer-page data-page-settings='{"format":"Letter","orientation":"Portrait","pageInsets":{"top":96,"right":72,"bottom":96,"left":72}}'></section>
    `;
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });

    const snapshot = createEditorPaginationSnapshot(fakeEditor(root), geometry);
    expect(snapshot.plan).toBeNull();
    expect(snapshot.validation.errors).toContain("mixed-page-geometry-requires-per-page-layout");
    expect(snapshot.measurement.warnings).toContain("mixed-page-geometry-requires-per-page-layout");
    expect(snapshot.safeForExperimentalPreview).toBe(false);
  });

  it("ne bloque pas les feuilles structurelles partageant la même géométrie", () => {
    const root = document.createElement("div");
    const settings = '{"format":"A4","orientation":"Portrait","pageInsets":{"top":96,"right":72,"bottom":96,"left":72}}';
    const reorderedSettings = '{"pageInsets":{"left":72,"bottom":96,"right":72,"top":96},"orientation":"Portrait","format":"A4"}';
    root.innerHTML = `
      <section class="writer-page-node" data-writer-page data-page-settings='${settings}'></section>
      <section class="writer-page-node" data-writer-page data-page-settings='${reorderedSettings}'></section>
    `;
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });
    vi.spyOn(document, "createRange").mockReturnValue({
      selectNodeContents: vi.fn(),
      getClientRects: () => [],
    } as unknown as Range);

    const snapshot = createEditorPaginationSnapshot(fakeEditor(root), geometry);
    expect(snapshot.validation.errors).not.toContain("mixed-page-geometry-requires-per-page-layout");
  });

  it("refuse l'aperçu global si une feuille hérite de réglages non vérifiables", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <section class="writer-page-node" data-writer-page></section>
      <section class="writer-page-node" data-writer-page data-page-settings='{"format":"A4","orientation":"Portrait"}'></section>
    `;
    Object.defineProperty(root, "offsetWidth", { value: geometry.width });

    const snapshot = createEditorPaginationSnapshot(fakeEditor(root), geometry);
    expect(snapshot.plan).toBeNull();
    expect(snapshot.validation.errors).toContain("mixed-page-geometry-requires-per-page-layout");
    expect(snapshot.safeForExperimentalPreview).toBe(false);
  });

});
