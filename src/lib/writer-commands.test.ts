import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { describe, expect, it } from "vitest";
import { OrderedListStyle, ParagraphIndent, changeIndent, cycleMultilevelListStyle, toggleNumberedList, findTextMatches, replaceAllText } from "./writer-commands";
import { WriterLayout, setParagraphLayout } from "./writer-layout";

describe("commandes de paragraphe BERSA Writer", () => {
  it("importe les retraits CSS DOCX en centimètres sans confondre points et centimètres", () => {
    const editor = new Editor({
      extensions: [StarterKit, ParagraphIndent],
      content: '<p style="margin-left:36pt;text-indent:18pt;margin-right:9pt">Paragraphe importé</p>',
    });
    try {
      const attrs = editor.getJSON().content?.[0]?.attrs;
      expect(Number(attrs?.["indent"])).toBeCloseTo(1.016, 3);
      expect(attrs?.["firstLineIndent"]).toBeCloseTo(0.635, 3);
      expect(attrs?.["rightIndent"]).toBeCloseTo(0.3175, 4);
      const html = editor.getHTML();
      expect(html).toContain("margin-left: 1.27cm");
      expect(html).toContain("text-indent: 0.635cm");
      expect(html).toContain("margin-right: 0.3175cm");
    } finally { editor.destroy(); }
  });

  it("préserve les retraits structurés existants lors de la réimportation HTML", () => {
    const editor = new Editor({
      extensions: [StarterKit, ParagraphIndent],
      content: '<p data-indent="2" style="margin-left:2.5cm;text-indent:0.5cm;margin-right:0.75cm">Texte</p>',
    });
    try {
      const attrs = editor.getJSON().content?.[0]?.attrs;
      expect(attrs?.["indent"]).toBe(2);
      expect(attrs?.["firstLineIndent"]).toBe(0.5);
      expect(attrs?.["rightIndent"]).toBe(0.75);
    } finally { editor.destroy(); }
  });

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

  it("rend les réglages du panneau visibles dans le HTML du papier", () => {
    const editor = new Editor({ extensions: [StarterKit, WriterLayout, ParagraphIndent], content: "<p>Texte du papier</p>" });
    try {
      editor.commands.setTextSelection(2);
      expect(setParagraphLayout(editor, {
        paragraphLine: "1.5",
        paragraphSpacing: "8pt",
        paragraphBefore: "4pt",
        indent: 1,
        firstLineIndent: 0.5,
        rightIndent: 0.75,
        paragraphBorder: true,
        paragraphBorderColor: "#2457C5",
        paragraphBorderWidth: "2pt",
        paragraphBorderStyle: "dashed",
        paragraphBackground: "#FFF2CC",
        paragraphDirection: "rtl",
      })).toBe(true);
      const html = editor.getHTML();
      expect(html).toMatch(/line-height:\s*1\.5/);
      expect(html).toMatch(/margin:\s*4pt 0\.75cm 8pt 1\.25cm/);
      expect(html).toMatch(/text-indent:\s*0\.5cm/);
      expect(html).toMatch(/border:\s*2pt dashed #2457C5/i);
      expect(html).toMatch(/background-color:\s*rgb\(255,\s*242,\s*204\)/i);
      expect(html).toContain('dir="rtl"');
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
  it("applique le retrait à tous les paragraphes sélectionnés", () => {
    const editor = new Editor({ extensions: [StarterKit, ParagraphIndent], content: "<p>Premier</p><p>Deuxième</p>" });
    try {
      editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
      expect(changeIndent(editor, 1)).toBe(true);
      expect(editor.getJSON().content?.map(node => node.attrs?.["indent"])).toEqual([1, 1]);
    } finally { editor.destroy(); }
  });

  it("respecte les limites de retrait et signale une action sans changement", () => {
    const editor = new Editor({ extensions: [StarterKit, ParagraphIndent], content: "<p>Texte</p>" });
    try {
      editor.commands.updateAttributes("paragraph", { indent: 8 });
      editor.commands.setTextSelection(2);
      expect(changeIndent(editor, 1)).toBe(false);
      expect(editor.getJSON().content?.[0]?.attrs?.["indent"]).toBe(8);
      expect(changeIndent(editor, -1)).toBe(true);
      expect(editor.getJSON().content?.[0]?.attrs?.["indent"]).toBe(7);
    } finally { editor.destroy(); }
  });

  it("crée et fait alterner les styles de numérotation multiniveau", () => {
    const editor = new Editor({ extensions: [StarterKit.configure({ orderedList: false }), OrderedListStyle], content: "<p>Élément principal</p>" });
    try {
      editor.commands.setTextSelection(2);
      expect(cycleMultilevelListStyle(editor)).toBe(true);
      expect(editor.getHTML()).toContain('<ol type="a">');
      expect(cycleMultilevelListStyle(editor)).toBe(true);
      expect(editor.getHTML()).toContain('<ol type="i">');
      expect(cycleMultilevelListStyle(editor)).toBe(true);
      expect(editor.getHTML()).toContain("<ol>");
    } finally { editor.destroy(); }
  });

  it("reconvertit une liste multiniveau en numérotation décimale sans la supprimer", () => {
    const editor = new Editor({ extensions: [StarterKit.configure({ orderedList: false }), OrderedListStyle], content: "<ol type=\"a\"><li><p>Élément</p></li></ol>" });
    try {
      editor.commands.setTextSelection(3);
      expect(toggleNumberedList(editor)).toBe(true);
      expect(editor.getHTML()).toContain("<ol>");
      expect(editor.getHTML()).toContain("Élément");
    } finally { editor.destroy(); }
  });

  it("imbrique puis remonte réellement un élément de liste", () => {
    const editor = new Editor({ extensions: [StarterKit], content: "<ol><li><p>Premier</p></li><li><p>Deuxième</p></li></ol>" });
    try {
      editor.commands.setTextSelection(17);
      expect(changeIndent(editor, 1)).toBe(true);
      const parentItem = editor.getJSON().content?.[0]?.content?.[0] as { content?: Array<{ type?: string }> } | undefined;
      expect(parentItem?.content?.some(node => node.type === "orderedList")).toBe(true);
      expect(changeIndent(editor, -1)).toBe(true);
    } finally { editor.destroy(); }
  });

  it("repère les occurrences et leurs positions à travers les marques", () => {
    const editor = new Editor({ extensions: [StarterKit], content: "<p>mot <strong>important</strong> mot</p>" });
    try {
      const matches = findTextMatches(editor, "mot");
      expect(matches).toHaveLength(2);
      expect(editor.state.doc.textBetween(matches[0]!.from, matches[0]!.to)).toBe("mot");
      expect(editor.state.doc.textBetween(matches[1]!.from, matches[1]!.to)).toBe("mot");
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
  it("ne recherche pas à travers un saut de ligne ou une limite de paragraphe", () => {
    const editor = new Editor({ extensions: [StarterKit], content: "<p>avant<br/>après</p><p>suite</p>" });
    try {
      expect(findTextMatches(editor, "avantaprès")).toHaveLength(0);
      expect(findTextMatches(editor, "aprèssuite")).toHaveLength(0);
      expect(findTextMatches(editor, "suite")).toHaveLength(1);
    } finally { editor.destroy(); }
  });

  it("gère une recherche vide sans modifier le document", () => {
    const editor = new Editor({ extensions: [StarterKit], content: "<p>Texte intact</p>" });
    try {
      const before = editor.getJSON();
      expect(findTextMatches(editor, "")).toEqual([]);
      expect(replaceAllText(editor, "", "remplacement")).toBe(0);
      expect(editor.getJSON()).toEqual(before);
    } finally { editor.destroy(); }
  });

  it("trouve toutes les occurrences non chevauchantes dans un même paragraphe", () => {
    const editor = new Editor({ extensions: [StarterKit], content: "<p>aaaaa</p>" });
    try {
      const matches = findTextMatches(editor, "aa");
      expect(matches).toHaveLength(2);
      expect(matches.map(match => editor.state.doc.textBetween(match.from, match.to))).toEqual(["aa", "aa"]);
    } finally { editor.destroy(); }
  });


});
