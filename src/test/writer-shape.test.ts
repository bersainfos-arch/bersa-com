import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { WRITER_SHAPE_NAMES, WriterShape, writerShapeSvg, moveWriterShape } from "@/lib/writer-shape";

let editor: Editor | undefined;
afterEach(() => editor?.destroy());

describe("galerie vectorielle Writer", () => {
  it("propose au moins cent formes distinctes inspirées des formes Office", () => {
    expect(WRITER_SHAPE_NAMES.length).toBeGreaterThanOrEqual(100);
    expect(new Set(WRITER_SHAPE_NAMES).size).toBe(WRITER_SHAPE_NAMES.length);
    const paths = WRITER_SHAPE_NAMES.map(name => writerShapeSvg({ shape: name }).path);
    expect(new Set(paths).size).toBe(WRITER_SHAPE_NAMES.length);
  });

  it("produit un tracé vectoriel exploitable pour chaque forme", () => {
    for (const name of WRITER_SHAPE_NAMES) {
      const shape = writerShapeSvg({ shape: name, width: 320, height: 180, fill: "#fff2cc" });
      expect(shape.name).toBe(name);
      expect(shape.path).toMatch(/^[mM]/);
      expect(shape.markup).toContain('stroke="#1e3a8a"');
      expect(shape.width).toBe(320);
      expect(shape.height).toBe(180);
    }
  });

  it("protège les noms inconnus et les dimensions hors limites", () => {
    const shape = writerShapeSvg({ shape: "forme inconnue", width: 5000, height: 1 });
    expect(shape.name).toBe("Rectangle");
    expect(shape.width).toBe(1200);
    expect(shape.height).toBe(24);
  });
  it("conserve rotation et alignement dans le tracé vectoriel", () => {
    const shape = writerShapeSvg({ shape: "Flèche", rotation: 45, align: "right" });
    expect(shape.markup).toContain('rotate(45 80 50)');
    expect(shape.rotation).toBe(45);
    expect(shape.align).toBe("right");
  });

  it("réorganise une forme sélectionnée vers le haut et le bas du document", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterShape],
      content: {
        type: "doc",
        content: [
          { type: "writerShape", attrs: { shape: "Rectangle" } },
          { type: "paragraph", content: [{ type: "text", text: "Bloc intermédiaire" }] },
          { type: "writerShape", attrs: { shape: "Cercle" } },
        ],
      },
    });
    let circlePosition = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "writerShape" && node.attrs["shape"] === "Cercle") circlePosition = pos;
    });
    const blockOrder = () => editor!.state.doc.content.content.map(node => node.type.name);
    // Tiptap conserve un paragraphe final éditable après un objet bloc.
    expect(blockOrder()).toEqual(["writerShape", "paragraph", "writerShape", "paragraph"]);
    editor.commands.setNodeSelection(circlePosition);
    expect(moveWriterShape(editor, "up")).toBe(true);
    expect(blockOrder()).toEqual(["writerShape", "writerShape", "paragraph", "paragraph"]);
    expect(moveWriterShape(editor, "down")).toBe(true);
    expect(blockOrder()).toEqual(["writerShape", "paragraph", "writerShape", "paragraph"]);
  });

});
