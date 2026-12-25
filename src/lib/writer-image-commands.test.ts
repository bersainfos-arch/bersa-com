import { afterEach, describe, expect, it } from "vitest";
import { Editor, Node } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { duplicateSelectedWriterImage, insertWriterImageCaption } from "./writer-image-commands";

const WriterDocument = Node.create({ name: "doc", topNode: true, content: "writerPage+" });
const WriterPage = Node.create({
  name: "writerPage",
  group: "block",
  content: "block+",
  parseHTML: () => [{ tag: "section[data-writer-page]" }],
  renderHTML: () => ["section", { "data-writer-page": "" }, 0],
});
const WriterImage = Image.extend({
  inline: true,
  group: "inline",
  addAttributes() {
    return { ...this.parent?.(), writerGroupId: { default: "" } };
  },
});

describe("commandes du panneau Image BERSA Writer", () => {
  let editor: Editor | null = null;
  afterEach(() => {
    editor?.destroy();
    editor = null;
  });

  const createEditor = () => {
    editor = new Editor({
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPage, WriterImage],
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          content: [{
            type: "paragraph",
            content: [
              { type: "text", text: "Avant " },
              { type: "image", attrs: { src: "/photo.png", alt: "Photo originale" } },
            ],
          }],
        }],
      },
    });
    let imagePosition = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "image") imagePosition = pos;
    });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, imagePosition)));
    return editor;
  };

  it("duplique la photo après l’originale sans la remplacer", () => {
    const instance = createEditor();
    expect(duplicateSelectedWriterImage(instance)).toBe(true);
    const images: Array<{ attrs: Record<string, unknown> }> = [];
    instance.state.doc.descendants(node => {
      if (node.type.name === "image") images.push(node as unknown as { attrs: Record<string, unknown> });
    });
    expect(images).toHaveLength(2);
    expect(images[0]?.attrs["src"]).toBe("/photo.png");
    expect(images[1]?.attrs["src"]).toBe("/photo.png");
    expect(images[1]?.attrs["writerGroupId"]).toBe("");
  });

  it("ajoute une légende sans supprimer la photo sélectionnée", () => {
    const instance = createEditor();
    expect(insertWriterImageCaption(instance, "Légende de la photo")).toBe(true);
    let imageCount = 0;
    let text = "";
    instance.state.doc.descendants(node => {
      if (node.type.name === "image") imageCount += 1;
      if (node.isText) text += node.text || "";
    });
    expect(imageCount).toBe(1);
    expect(text).toContain("Légende de la photo");
  });
});
