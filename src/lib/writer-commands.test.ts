import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { describe, expect, it } from "vitest";
import { ParagraphIndent, changeIndent, replaceAllText } from "./writer-commands";
import { WriterLayout, setParagraphLayout } from "./writer-layout";

describe("commandes de paragraphe BERSA Writer", () => {
  it("applique l’interligne et l’espacement au paragraphe sous le curseur", () => {
    const editor = new Editor({ extensions: [StarterKit, WriterLayout, ParagraphIndent], content: "<p>Texte de test</p>" });
    try {
      editor.commands.setTextSelection(2);
      expect(setParagraphLayout(editor, { paragraphLine: "1.5", paragraphSpacing: "8pt", paragraphBefore: "4pt" })).toBe(true);
      expect(editor.getJSON().content?.[0]?.attrs?.["paragraphLine"]).toBe("1.5");
      expect(editor.getJSON().content?.[0]?.attrs?.["paragraphSpacing"]).toBe("8pt");
      expect(editor.getJSON().content?.[0]?.attrs?.["paragraphBefore"]).toBe("4pt");
    } finally { editor.destroy(); }
  });

  it("applique le retrait au paragraphe même sans sélectionner son texte", () => {
    const editor = new Editor({ extensions: [StarterKit, ParagraphIndent], content: "<p>Texte de test</p>" });
    try {
      editor.commands.setTextSelection(2);
      expect(changeIndent(editor, 1)).toBe(true);
      expect(editor.getJSON().content?.[0]?.attrs?.["indent"]).toBe(1);
    } finally { editor.destroy(); }
  });
  it("remplace une expression qui traverse une mise en forme", () => {
    const editor = new Editor({ extensions: [StarterKit], content: "<p>Un <strong>mot</strong> à trouver.</p>" });
    try {
      expect(replaceAllText(editor, "mot à", "terme")).toBe(1);
      expect(editor.state.doc.textContent).toBe("Un terme trouver.");
    } finally { editor.destroy(); }
  });

  it("remplace toutes les occurrences sans fusionner les paragraphes", () => {
    const editor = new Editor({ extensions: [StarterKit], content: "<p>mot mot</p><p>mot</p>" });
    try {
      expect(replaceAllText(editor, "mot", "texte")).toBe(3);
      expect(editor.getHTML()).toContain("<p>texte texte</p><p>texte</p>");
    } finally { editor.destroy(); }
  });

  it("supprime une expression traversant plusieurs marques", () => {
    const editor = new Editor({ extensions: [StarterKit], content: "<p>avant <em>ce</em> texte après</p>" });
    try {
      expect(replaceAllText(editor, "ce texte", "")).toBe(1);
      expect(editor.state.doc.textContent).toBe("avant  après");
    } finally { editor.destroy(); }
  });

});
