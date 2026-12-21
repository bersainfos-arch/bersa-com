import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { WriterPageNode } from "@/lib/writer-page-node";

describe("prototype isolé des feuilles Writer", () => {
  let editor: Editor | null = null;

  afterEach(() => {
    editor?.destroy();
    editor = null;
  });

  it("monte chaque feuille dans un NodeView avec son propre contentDOM", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit, WriterPageNode],
      content: {
        type: "doc",
        content: [
          {
            type: "writerPage",
            attrs: { pageId: "page-1" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Première feuille" }] }],
          },
          {
            type: "writerPage",
            attrs: { pageId: "page-2" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Deuxième feuille" }] }],
          },
        ],
      },
    });

    const pages = Array.from(editor.view.dom.querySelectorAll<HTMLElement>(".writer-page-node"));
    expect(pages).toHaveLength(2);
    expect(pages.every(page => page.querySelector(":scope > .writer-page-node-content"))).toBe(true);
    expect(pages.map(page => page.querySelector(".writer-page-node-content")?.textContent)).toEqual([
      "Première feuille",
      "Deuxième feuille",
    ]);
    const documentText = editor.state.doc.textBetween(0, editor.state.doc.content.size, "");
    expect(documentText).toBe("Première feuilleDeuxième feuille");
  });

  it("préserve la structure des pages dans le round-trip HTML", () => {
    const element = document.createElement("div");
    editor = new Editor({
      element,
      extensions: [StarterKit, WriterPageNode],
      content: '<section data-writer-page="" data-page-id="page-x"><p>Texte conservé</p></section>',
    });

    const html = editor.getHTML();
    expect(html).toContain('data-writer-page=""');
    expect(html).toContain('data-page-id="page-x"');
    expect(html).toContain("<p>Texte conservé</p>");
    expect(editor.getJSON().content?.[0]).toMatchObject({
      type: "writerPage",
      attrs: { pageId: "page-x" },
    });
  });
});
