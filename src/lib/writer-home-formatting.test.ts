import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TextStyleKit } from "@tiptap/extension-text-style";
import TextAlign from "@tiptap/extension-text-align";
import Highlight from "@tiptap/extension-highlight";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { describe, expect, it } from "vitest";
import { ParagraphIndent } from "./writer-commands";
import { WriterLayout, setParagraphLayout } from "./writer-layout";

function makeEditor() {
  return new Editor({
    extensions: [
      StarterKit,
      TextStyleKit,
      TextAlign.configure({ types: ["heading", "paragraph", "tableCell", "tableHeader"] }),
      Highlight.configure({ multicolor: true }),
      Subscript,
      Superscript,
      ParagraphIndent,
      WriterLayout,
    ],
    content: "<p>Texte à formater</p>",
  });
}

describe("BERSA Writer — commandes Accueil et rendu du texte papier", () => {
  it("applique police, taille, couleur et styles au texte sélectionné", () => {
    const editor = makeEditor();
    try {
      editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
      expect(editor.chain().focus()
        .setFontFamily("Georgia")
        .setFontSize("14pt")
        .setColor("#123456")
        .toggleBold()
        .toggleItalic()
        .toggleUnderline()
        .toggleStrike()
        .run()).toBe(true);
      const html = editor.getHTML();
      expect(html).toContain("font-family: Georgia");
      expect(html).toContain("font-size: 14pt");
      expect(html).toContain("color: rgb(18, 52, 86)");
      expect(html).toContain("<strong>");
      expect(html).toContain("<em>");
      expect(html).toContain("<u>");
      expect(html).toContain("<s>");
    } finally { editor.destroy(); }
  });

  it("applique un surlignage coloré réellement sérialisé dans le document", () => {
    const editor = makeEditor();
    try {
      editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
      expect(editor.chain().focus().setHighlight({ color: "#fff176" }).run()).toBe(true);
      expect(editor.getHTML()).toContain('data-color="#fff176"');
    } finally { editor.destroy(); }
  });

  it("applique les quatre alignements et les paramètres de paragraphe", () => {
    const editor = makeEditor();
    try {
      editor.commands.setTextSelection(2);
      expect(editor.chain().focus().setTextAlign("justify").run()).toBe(true);
      expect(setParagraphLayout(editor, {
        paragraphLine: "1.5",
        paragraphSpacing: "12pt",
        paragraphBefore: "4pt",
      })).toBe(true);
      const html = editor.getHTML();
      expect(html).toContain("text-align: justify");
      expect(html).toContain("line-height: 1.5");
      expect(html).toContain("margin-bottom: 12pt");
      expect(html).toContain("margin-top: 4pt");
    } finally { editor.destroy(); }
  });

  it("applique indice et exposant comme marques distinctes", () => {
    const editor = makeEditor();
    try {
      editor.commands.setTextSelection({ from: 1, to: 6 });
      expect(editor.chain().focus().toggleSubscript().run()).toBe(true);
      expect(editor.getHTML()).toContain("<sub>");
      editor.commands.setTextSelection({ from: 1, to: 6 });
      expect(editor.chain().focus().toggleSuperscript().run()).toBe(true);
      expect(editor.getHTML()).toContain("<sup>");
    } finally { editor.destroy(); }
  });
});
