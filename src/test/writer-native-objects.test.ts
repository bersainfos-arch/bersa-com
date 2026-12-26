import { afterEach, describe, expect, it } from "vitest";
import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { WriterPageNode } from "@/lib/writer-page-node";
import { WriterShape } from "@/lib/writer-shape";
import { WriterTextBox } from "@/lib/writer-text-box";
import { buildDocxBytes } from "@/lib/docx-export";
import { Footnote, collectFootnotes, renumberFootnotes } from "@/lib/footnotes";

const WriterDocument = Node.create({ name: "doc", topNode: true, content: "writerPage+" });

describe("notes de bas de page importées", () => {
  let editor: Editor | null = null;
  afterEach(() => { editor?.destroy(); editor = null; });

  it("renumérote les identifiants Word non contigus avant le placement des notes", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, Footnote],
      content: { type: "doc", content: [{ type: "writerPage", content: [{ type: "paragraph", content: [
        { type: "text", text: "Texte " },
        { type: "footnote", attrs: { number: 4, note: "Première note conservée" } },
        { type: "text", text: " puis " },
        { type: "footnote", attrs: { number: 9, note: "Deuxième note conservée" } },
      ] }] }] },
    });

    renumberFootnotes(editor);
    expect(collectFootnotes(editor)).toEqual([
      expect.objectContaining({ number: 1, note: "Première note conservée" }),
      expect.objectContaining({ number: 2, note: "Deuxième note conservée" }),
    ]);
    expect(Array.from(editor.view.dom.querySelectorAll<HTMLElement>("[data-fn-num]"))
      .map(node => node.getAttribute("data-fn-num"))).toEqual(["1", "2"]);
  });
});

describe("objets vectoriels et zones de texte natifs ProseMirror", () => {
  let editor: Editor | null = null;
  afterEach(() => { editor?.destroy(); editor = null; });

  it("insère une forme depuis une commande d’édition et l’affiche immédiatement dans la feuille", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterShape],
      content: { type: "doc", content: [{ type: "writerPage", content: [
        { type: "paragraph", content: [{ type: "text", text: "Texte avant la forme" }] },
      ] }] },
    });

    const inserted = editor.commands.insertContent({
      type: "writerShape",
      attrs: { shape: "Triangle", width: 240, height: 150, fill: "none", stroke: "#1e3a8a", strokeWidth: 4 },
    });

    expect(inserted).toBe(true);
    const shape = editor.view.dom.querySelector('svg[data-bersa-vector-shape][data-bersa-shape="Triangle"]');
    expect(shape).not.toBeNull();
    expect(shape?.querySelector("path")?.getAttribute("d")).toBeTruthy();
    expect(editor.getJSON().content?.[0]?.content?.some(node => node.type === "writerShape")).toBe(true);
  });

  it("conserve une forme vectorielle comme nœud SVG natif et ses attributs", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterShape],
      content: { type: "doc", content: [{ type: "writerPage", content: [
        { type: "writerShape", attrs: { shape: "Étoile", width: 320, height: 180, fill: "#ffcc00", stroke: "#123456", strokeWidth: 5 } },
        { type: "paragraph", content: [{ type: "text", text: "Après la forme" }] },
      ] }] },
    });
    const shape = editor.view.dom.querySelector("svg[data-bersa-vector-shape]");
    expect(shape).not.toBeNull();
    expect(shape?.getAttribute("data-bersa-shape")).toBe("Étoile");
    expect(shape?.getAttribute("width")).toBe("320");
    expect(shape?.querySelector("path")).not.toBeNull();
    expect(editor.getJSON().content?.[0]?.content?.[0]).toMatchObject({
      type: "writerShape",
      attrs: { shape: "Étoile", width: 320, height: 180, fill: "#ffcc00", stroke: "#123456", strokeWidth: 5 },
    });
    const html = editor.getHTML();
    expect(html).toContain("data-bersa-vector-shape");
    expect(html).toContain("m80 4");
    const reopened = new Editor({
      element: document.createElement("div"),
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterShape],
      content: html,
    });
    expect(reopened.getJSON().content?.[0]?.content?.[0]).toMatchObject({
      type: "writerShape",
      attrs: { shape: "Étoile", width: 320, height: 180, fill: "#ffcc00", stroke: "#123456", strokeWidth: 5 },
    });
    reopened.destroy();
  });

  it("fait pivoter ensemble le contour, l’image et le texte d’une forme", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterShape],
      content: { type: "doc", content: [{ type: "writerPage", content: [
        { type: "writerShape", attrs: {
          shape: "Rectangle arrondi", width: 300, height: 180, rotation: 35,
          shapeId: "test-shape-rotation", text: "Schéma", imageSrc: "data:image/png;base64,aGVsbG8=",
        } },
      ] }] },
    });

    const shape = editor.view.dom.querySelector("svg[data-bersa-vector-shape]");
    const group = shape?.querySelector(":scope > g");
    const clip = shape?.querySelector("clipPath");
    expect(group?.getAttribute("transform")).toBe("rotate(35 80 50)");
    expect(clip?.getAttribute("transform")).toBe("rotate(35 80 50)");
    expect(clip?.getAttribute("clipPathUnits")).toBe("userSpaceOnUse");
    expect(group?.querySelector("image")?.getAttribute("clip-path")).toMatch(/^url\(#bersa-shape-clip-\d+-test-shape-rotation\)$/);
    expect(group?.querySelector("text")?.textContent).toBe("Schéma");
    const reopened = new Editor({
      element: document.createElement("div"),
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterShape],
      content: editor.getHTML(),
    });
    expect(reopened.getJSON().content?.[0]?.content?.[0]).toMatchObject({
      type: "writerShape",
      attrs: { rotation: 35, text: "Schéma", imageSrc: "data:image/png;base64,aGVsbG8=", shapeId: "test-shape-rotation" },
    });
    reopened.destroy();
  });

  it("exporte le texte d’une forme dans le corps Word éditable", () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "writerPage", content: [{
        type: "writerShape",
        attrs: { shape: "Rectangle", width: 240, height: 150, text: "Objectif & résultat" },
      }] }],
    });
    const xml = new TextDecoder().decode(bytes);
    expect(xml).toContain("<wps:txBody>");
    expect(xml).toContain("Objectif &amp; résultat");
    expect(xml).toContain("<a:t xml:space=\"preserve\">");
  });

  it("embarque l’image d’une forme dans le remplissage vectoriel Word", () => {
    const imageSrc = "data:image/png;base64,aGVsbG8=";
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "writerPage", content: [{
        type: "writerShape",
        attrs: { shape: "Rectangle arrondi", width: 240, height: 150, imageSrc },
      }] }],
    }, {}, [{ id: "rIdImg1", name: imageSrc, data: new Uint8Array([1, 2, 3]), ext: "png", w: 10, h: 10 }]);
    const archive = new TextDecoder().decode(bytes);
    expect(archive).toContain('<a:blip r:embed="rIdImg1"/>');
    expect(archive).toContain('Target="media/rIdImg1.png"');
    expect(archive).toContain("word/media/rIdImg1.png");
  });
  it("exporte les formes natives comme objets vectoriels Word éditables", () => {
    const attrs = { shape: "Triangle", width: 320, height: 180, fill: "#ffcc00", stroke: "#123456", strokeWidth: 5 };
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "writerPage", content: [{ type: "writerShape", attrs }] }],
    });
    const xml = new TextDecoder().decode(bytes);
    expect(xml).toContain("<wps:wsp");
    expect(xml).toContain('prstGeom prst="triangle"');
    expect(xml).toContain('val="FFCC00"');
    expect(xml).toContain('val="123456"');
    expect(xml).not.toContain("rIdImg1");
  });

  it("exporte une zone de texte native comme cellule Word encadrée", () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "writerPage", content: [{
        type: "writerTextBox",
        attrs: { width: "80%", borderColor: "#123456", background: "#fff0cc" },
        content: [{ type: "paragraph", content: [{ type: "text", text: "Texte modifiable" }] }],
      }] }],
    });
    const xml = new TextDecoder().decode(bytes);
    expect(xml).toContain("<w:tblBorders>");
    expect(xml).toContain('w:color="123456"');
    expect(xml).toContain('w:fill="fff0cc"');
    expect(xml).toContain("Texte modifiable");
  });

  it("conserve une zone de texte comme conteneur éditable dans l'arbre ProseMirror", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterTextBox],
      content: { type: "doc", content: [{ type: "writerPage", content: [
        { type: "writerTextBox", attrs: { width: "80%", borderColor: "#123456", background: "#fff0cc" }, content: [
          { type: "paragraph", content: [{ type: "text", text: "Texte modifiable" }] },
        ] },
      ] }] },
    });
    const box = editor.view.dom.querySelector("[data-bersa-text-box]");
    expect(box?.getAttribute("data-box-width")).toBe("80%");
    expect(box?.textContent).toContain("Texte modifiable");
    expect(editor.getJSON().content?.[0]?.content?.[0]).toMatchObject({
      type: "writerTextBox",
      attrs: { width: "80%", borderColor: "#123456", background: "#fff0cc" },
    });
    const reopened = new Editor({
      element: document.createElement("div"),
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterTextBox],
      content: editor.getHTML(),
    });
    expect(reopened.getJSON().content?.[0]?.content?.[0]).toMatchObject({
      type: "writerTextBox",
      attrs: { width: "80%", borderColor: "#123456", background: "#fff0cc" },
      content: [{ type: "paragraph", content: [{ type: "text", text: "Texte modifiable" }] }],
    });
    reopened.destroy();
  });
});
