import { afterEach, describe, expect, it } from "vitest";
import { Editor, Node } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { WriterPageNode } from "@/lib/writer-page-node";
import { createWriterImageNodeView } from "@/lib/writer-image-node-view";

const WriterDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "writerPage+",
});

const WriterImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      writerRotation: { default: 0 },
      writerCrop: { default: "0,0,0,0" },
    };
  },
  addNodeView() {
    return ({ node, editor, getPos }) => createWriterImageNodeView(node, editor.view, getPos);
  },
});

describe("rognage attaché au vrai contenu de la feuille", () => {
  let editor: Editor | null = null;

  afterEach(() => {
    editor?.destroy();
    editor = null;
  });

  it("monte le cadre de rognage dans le nœud image du contenu de page", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          attrs: { pageId: "paper-1" },
          content: [{
            type: "paragraph",
            content: [{ type: "image", attrs: { src: "/photo.png", alt: "Photo de test", writerCrop: "0,0,0,0", writerRotation: 0 } }],
          }],
        }],
      },
    });

    const imagePosition = (() => {
      let found = -1;
      editor!.state.doc.descendants((node, position) => {
        if (node.type.name === "image") found = position;
      });
      return found;
    })();
    expect(imagePosition).toBeGreaterThan(-1);
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, imagePosition)));

    const imageNode = editor.view.dom.querySelector(".writer-page-node-content .writer-image-node");
    expect(imageNode).not.toBeNull();
    expect(imageNode?.parentElement?.closest(".writer-page-node")).not.toBeNull();
    expect(imageNode?.querySelector(".writer-image-node-crop-region")).not.toBeNull();
    expect(imageNode?.querySelector(".writer-image-node-controls")?.hasAttribute("hidden")).toBe(false);
    expect(imageNode?.querySelectorAll(".writer-image-node-handle")).toHaveLength(8);
    expect(editor.view.dom.querySelector(".writer-paper-image-handles")).toBeNull();
  });

  it("reflète les attributs persistants après une transaction", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode, WriterImage],
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: "/photo.png", writerRotation: 0, writerCrop: "0,0,0,0" } }] }],
        }],
      },
    });
    let imagePosition = -1;
    editor.state.doc.descendants((node, position) => {
      if (node.type.name === "image") imagePosition = position;
    });
    const image = editor.state.doc.nodeAt(imagePosition);
    expect(image).not.toBeNull();
    editor.view.dispatch(editor.state.tr.setNodeMarkup(imagePosition, undefined, {
      ...image!.attrs,
      writerRotation: 90,
      writerCrop: "5,10,15,20",
    }));
    const renderedImage = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node-image");
    expect(renderedImage?.style.transform).toBe("rotate(90deg)");
    expect(renderedImage?.style.clipPath).toContain("5%");
    expect(editor.state.doc.nodeAt(imagePosition)?.attrs["writerRotation"]).toBe(90);
    expect(editor.state.doc.nodeAt(imagePosition)?.attrs["writerCrop"]).toBe("5,10,15,20");
  });

});
