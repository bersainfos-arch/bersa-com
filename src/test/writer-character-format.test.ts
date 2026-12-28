import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { WriterCharacterFormat, updateWriterCharacterFormat } from "@/lib/writer-character-format";
import { buildDocxBytes } from "@/lib/docx-export";
import JSZip from "jszip";
import { OrderedListStyle } from "@/lib/writer-commands";

let editor: Editor | undefined;
afterEach(() => editor?.destroy());

describe("numérotation de listes Word dans le modèle Writer", () => {
  it("importe et conserve le type et le départ personnalisé d'une liste ordonnée", async () => {
    editor = new Editor({
      extensions: [StarterKit.configure({ orderedList: false }), OrderedListStyle],
      content: '<ol type="I" start="4"><li><p>Quatrième élément</p></li></ol>',
    });
    const list = editor.getJSON().content?.[0];
    expect(list?.type).toBe("orderedList");
    expect(list?.attrs).toMatchObject({ type: "I", start: 4 });
    expect(editor.getHTML()).toContain('type="I"');
    expect(editor.getHTML()).toContain('start="4"');
    const archive = await JSZip.loadAsync(buildDocxBytes(editor.getJSON()));
    const documentXml = await archive.file("word/document.xml")!.async("string");
    const numberingXml = await archive.file("word/numbering.xml")!.async("string");
    expect(documentXml).toContain('<w:numId w:val="7"/>');
    expect(numberingXml).toContain('<w:startOverride w:val="4"/>');
  });
});

describe("mise en forme avancée des caractères", () => {
  it("importe les petites capitales, le double barré et l’espacement depuis le HTML", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterCharacterFormat],
      content: '<p><span style="font-variant:small-caps; text-decoration-line:underline line-through; text-decoration-style:double; letter-spacing:1px">École BERSA</span></p>',
    });
    const marks = editor.getJSON().content?.[0]?.content?.[0]?.marks || [];
    const format = marks.find(mark => mark.type === "writerCharacterFormat");
    expect(format?.attrs).toMatchObject({ smallCaps: true, underline: true, doubleStrike: true, letterSpacing: "1px" });
  });

  it("rend les propriétés dans le papier HTML et les conserve dans le JSON", () => {
    editor = new Editor({ extensions: [StarterKit, WriterCharacterFormat], content: "<p>Texte avancé</p>" });
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
    editor.chain().setMark("writerCharacterFormat", { smallCaps: true, underline: true, doubleStrike: true, letterSpacing: "0.5px" }).run();
    const html = editor.getHTML();
    expect(html).toContain("font-variant: small-caps");
    expect(html).toContain("text-decoration-line: underline line-through");
    expect(html).toContain("text-decoration-style: double");
    expect(html).toContain("letter-spacing: 0.5px");
    expect(editor.getJSON().content?.[0]?.content?.[0]?.marks).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "writerCharacterFormat", attrs: expect.objectContaining({ smallCaps: true, underline: true, doubleStrike: true, letterSpacing: "0.5px" }) }),
    ]));
  });
  it("permet de reproduire les attributs avancés sur une autre sélection", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterCharacterFormat],
      content: '<p><span style="font-variant:small-caps; text-decoration-line:line-through; text-decoration-style:double; letter-spacing:1px">Premier</span> Second</p>',
    });
    const sourceMarks = editor.state.doc.nodeAt(1)?.marks || [];
    const source = sourceMarks.find(mark => mark.type.name === "writerCharacterFormat");
    expect(source).toBeDefined();
    editor.chain().setTextSelection({ from: 9, to: 15 }).setMark("writerCharacterFormat", source!.attrs).run();
    const targetMarks = editor.state.doc.nodeAt(9)?.marks || [];
    const target = targetMarks.find(mark => mark.type.name === "writerCharacterFormat");
    expect(target?.attrs).toMatchObject({ smallCaps: true, doubleStrike: true, letterSpacing: "1px" });
  });

  it("préserve les autres attributs lorsqu’un seul format avancé est modifié", () => {
    editor = new Editor({ extensions: [StarterKit, WriterCharacterFormat], content: "<p>Texte BERSA</p>" });
    editor.commands.setTextSelection({ from: 1, to: 12 });
    expect(updateWriterCharacterFormat(editor, { smallCaps: true })).toBe(true);
    expect(updateWriterCharacterFormat(editor, { doubleStrike: true })).toBe(true);
    expect(updateWriterCharacterFormat(editor, { letterSpacing: "1px" })).toBe(true);
    expect(updateWriterCharacterFormat(editor, { doubleStrike: false })).toBe(true);
    const marks = editor.state.doc.nodeAt(1)?.marks || [];
    const format = marks.find(mark => mark.type.name === "writerCharacterFormat");
    expect(format?.attrs).toMatchObject({ smallCaps: true, doubleStrike: false, letterSpacing: "1px" });
    expect(editor.getHTML()).toMatch(/font-variant:\s*small-caps/);
    expect(editor.getHTML()).toMatch(/letter-spacing:\s*1px/);
  });

  it("conserve le barré simple importé, y compris avec un soulignement, dans Word", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterCharacterFormat],
      content: '<p><span style="text-decoration-line:underline line-through">Passage marqué</span></p>',
    });
    const text = editor.getJSON().content?.[0]?.content?.[0];
    const format = text?.marks?.find(mark => mark.type === "writerCharacterFormat");
    expect(format?.attrs).toMatchObject({ underline: true, strike: true, doubleStrike: false });
    expect(editor.getHTML()).toMatch(/text-decoration-line:\s*underline line-through/);

    const archive = new TextDecoder().decode(buildDocxBytes(editor.getJSON()));
    expect(archive).toContain('<w:u w:val="single"/>');
    expect(archive).toContain("<w:strike/>");
    expect(archive).not.toContain("<w:dstrike/>");
  });

  it("distingue toujours le barré double du barré simple", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterCharacterFormat],
      content: '<p><span style="text-decoration-line:line-through;text-decoration-style:double">Barré double</span></p>',
    });
    const text = editor.getJSON().content?.[0]?.content?.[0];
    const format = text?.marks?.find(mark => mark.type === "writerCharacterFormat");
    expect(format?.attrs).toMatchObject({ strike: false, doubleStrike: true });
    const archive = new TextDecoder().decode(buildDocxBytes(editor.getJSON()));
    expect(archive).toContain("<w:dstrike/>");
    expect(archive).not.toContain("<w:strike/>");
  });

});
