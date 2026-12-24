import { afterEach, describe, expect, it } from "vitest";
import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { WriterPageNode } from "@/lib/writer-page-node";
import { WriterShape } from "@/lib/writer-shape";
import { WriterTextBox } from "@/lib/writer-text-box";
import { buildDocxBytes } from "@/lib/docx-export";
import { writerShapeSvg } from "@/lib/writer-shape";

const WriterDocument = Node.create({ name: "doc", topNode: true, content: "writerPage+" });

describe("objets vectoriels et zones de texte natifs ProseMirror", () => {
  let editor: Editor | null = null;
  afterEach(() => { editor?.destroy(); editor = null; });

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
  });

  it("exporte les formes natives et leurs styles dans le DOCX", () => {
    const attrs = { shape: "Triangle", width: 320, height: 180, fill: "#ffcc00", stroke: "#123456", strokeWidth: 5 };
    const shape = writerShapeSvg(attrs);
    const source = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${shape.width}" height="${shape.height}" viewBox="0 0 160 100">${shape.markup}</svg>`)}`;
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "writerPage", content: [{ type: "writerShape", attrs }] }],
    }, {}, [{ id: "rIdImg1", name: source, data: new Uint8Array([1, 2, 3]), ext: "png", w: 320, h: 180 }]);
    const xml = new TextDecoder().decode(bytes);
    expect(xml).toContain("Forme vectorielle");
    expect(xml).toContain("rIdImg1");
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
  });
});
