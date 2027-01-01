import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TextStyleKit } from "@tiptap/extension-text-style";
import TextAlign from "@tiptap/extension-text-align";
import Highlight from "@tiptap/extension-highlight";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { OrderedListStyle, ParagraphIndent } from "./writer-commands";
import { WriterLayout, setParagraphLayout } from "./writer-layout";

const homeSource = readFileSync("src/components/HomeEditor.tsx", "utf8");
const paperStyles = readFileSync("src/styles.css", "utf8");
const pdfStyles = readFileSync("src/lib/pdf-export.ts", "utf8");
const ribbonSource = readFileSync("src/components/EditorRibbon.tsx", "utf8");

function makeEditor() {
  return new Editor({
    extensions: [
      StarterKit.configure({ orderedList: false }),
      TextStyleKit,
      TextAlign.configure({ types: ["heading", "paragraph", "tableCell", "tableHeader"] }),
      Highlight.configure({ multicolor: true }),
      Subscript,
      Superscript,
      OrderedListStyle,
      ParagraphIndent,
      WriterLayout,
    ],
    content: "<p>Texte à formater</p>",
  });
}

describe("BERSA Writer — commandes Accueil et rendu du texte papier", () => {
  it("relie les commandes Accueil aux extensions et à la typographie du vrai papier", () => {
    expect(homeSource).toContain("TextStyleKit");
    expect(homeSource).toContain("TextAlign.configure");
    expect(homeSource).toContain("Highlight.configure");
    expect(homeSource).toContain("Subscript");
    expect(homeSource).toContain("Superscript");
    expect(homeSource).toContain("WriterLayout");
    expect(homeSource).toContain("ParagraphIndent");
    expect(paperStyles).toContain("font-family: var(--writer-font-family, Aptos)");
    expect(paperStyles).toContain("font-size: var(--writer-font-size, 11pt)");
    expect(paperStyles).toContain("line-height: var(--writer-line, 1.15)");
    const pageDefaultsStart = paperStyles.indexOf("/* Valeurs par défaut Writer proches de WPS");
    const pageDefaultsEnd = paperStyles.indexOf("/* Repères de marges", pageDefaultsStart);
    const pageDefaults = paperStyles.slice(pageDefaultsStart, pageDefaultsEnd);
    expect(pageDefaults).not.toContain("text-align: left !important");
    const paragraphStart = paperStyles.indexOf("/* Paragraphes : conserver l'alignement porté");
    const paragraphEnd = paperStyles.indexOf(":is(.writer-page-node, .a4-page) p:empty", paragraphStart);
    const paragraphDefaults = paperStyles.slice(paragraphStart, paragraphEnd);
    expect(paragraphDefaults).not.toContain("text-align:");
    expect(paragraphDefaults).toContain("margin-bottom: 0.65em");
    expect(paperStyles).toContain(":is(.writer-page-node, .a4-page) h4");
    expect(paperStyles).toContain(":is(.writer-page-node, .a4-page) h5");
    expect(paperStyles).toContain(":is(.writer-page-node, .a4-page) h6");
    expect(pdfStyles).toContain(".bersa-pdf-export h4");
    expect(pdfStyles).toContain(".bersa-pdf-export h5");
    expect(pdfStyles).toContain(".bersa-pdf-export h6");
    expect(ribbonSource).toContain('group("Format de police"');
    expect(ribbonSource).toContain('group("Surlignage"');
    expect(ribbonSource).toContain('group("Paragraphe"');
    expect(ribbonSource).toContain('group("Numérotation"');
    expect(ribbonSource).toContain('group("Colonne"');
    expect(ribbonSource).toContain("styleEditorOpen &&");
    expect(ribbonSource).toContain("updateWriterCharacterFormat(editor");
    expect(ribbonSource).toContain("smallCaps");
    expect(ribbonSource).toContain("doubleStrike");
    expect(ribbonSource).toContain("letterSpacing");
  });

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

  it("restaure exactement la plage de texte après la perte de focus d’un contrôle", () => {
    const editor = makeEditor();
    try {
      editor.commands.setTextSelection({ from: 1, to: 6 });
      const bookmark = editor.state.selection.getBookmark();
      editor.commands.setTextSelection(12);
      const restored = bookmark.resolve(editor.state.doc);
      editor.view.dispatch(editor.state.tr.setSelection(restored));
      expect(editor.state.selection.from).toBe(1);
      expect(editor.state.selection.to).toBe(6);
      expect(editor.chain().focus().setFontSize("18pt").run()).toBe(true);
      const html = editor.getHTML();
      expect(html).toContain("font-size: 18pt");
      expect(html).toContain("Texte");
      expect(html).toContain("à formater");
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
      for (const alignment of ["left", "center", "right", "justify"] as const) {
        expect(editor.chain().focus().setTextAlign(alignment).run()).toBe(true);
        expect(editor.getHTML()).toContain("text-align: " + alignment);
      }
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

  it("protège la sélection contre la perte de focus sur écran tactile", () => {
    expect(ribbonSource).toContain("onPointerDown={e => e.preventDefault()}");
    expect(ribbonSource).toContain('className="writer-home-tile" onPointerDown={e => { captureFormatSelection(); e.preventDefault(); }}');
    expect(ribbonSource).toContain('className="writer-tool-row" onPointerDown={e => { captureFormatSelection(); e.preventDefault(); }}');
    expect(ribbonSource).toContain("setTextAlign(\"justify\")");
    expect(ribbonSource).toContain("setFontFamily(styleDraft.fontFamily)");
    expect(ribbonSource).toContain("formatSelectionBookmark.current = editor.state.selection.getBookmark()");
    expect(ribbonSource).toContain("formatSelectionBookmark.current.resolve(editor.state.doc)");
    expect(ribbonSource).toContain("openStyleEditor = () => {\n    captureFormatSelection();");
    expect(ribbonSource).toContain("applyStyleDraft = () => {\n    restoreFormatSelection();");
    expect(ribbonSource).toContain("applyFontSizeDraft = () => {\n    restoreFormatSelection();");
    expect(ribbonSource).toContain("onPointerDown={captureFormatSelection} onChange={e=>{restoreFormatSelection();setSettings(v=>({...v,fontFamily:e.target.value}));");
    expect(ribbonSource).toContain("restoreFormatSelection();\n  const ok = editor.chain().focus().setTextAlign(String(align)).run();");
    expect(ribbonSource).toContain("const runWithFormatSelection = (action: () => void) => {");
    expect(ribbonSource).toContain("onClick={() => runWithFormatSelection(onClick)}");
    expect(ribbonSource).toContain("onPointerDownCapture={captureFormatSelection} className={`writer-tool-panel");

    expect(ribbonSource).toContain("applyWriterParagraphLayout({paragraphLine:e.target.value})");
  });
});
