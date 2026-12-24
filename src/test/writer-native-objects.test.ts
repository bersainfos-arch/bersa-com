import { afterEach, describe, expect, it } from "vitest";
import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { WriterPageNode } from "@/lib/writer-page-node";
import { WriterShape } from "@/lib/writer-shape";
import { WriterTextBox } from "@/lib/writer-text-box";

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
