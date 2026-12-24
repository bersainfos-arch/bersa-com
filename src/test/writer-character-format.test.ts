import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { WriterCharacterFormat } from "@/lib/writer-character-format";

let editor: Editor | undefined;
afterEach(() => editor?.destroy());

describe("mise en forme avancée des caractères", () => {
  it("importe les petites capitales, le double barré et l’espacement depuis le HTML", () => {
    editor = new Editor({
      extensions: [StarterKit, WriterCharacterFormat],
      content: '<p><span style="font-variant:small-caps; text-decoration-line:line-through; text-decoration-style:double; letter-spacing:1px">École BERSA</span></p>',
    });
    const marks = editor.getJSON().content?.[0]?.content?.[0]?.marks || [];
    const format = marks.find(mark => mark.type === "writerCharacterFormat");
    expect(format?.attrs).toMatchObject({ smallCaps: true, doubleStrike: true, letterSpacing: "1px" });
  });

  it("rend les propriétés dans le papier HTML et les conserve dans le JSON", () => {
    editor = new Editor({ extensions: [StarterKit, WriterCharacterFormat], content: "<p>Texte avancé</p>" });
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
    editor.chain().setMark("writerCharacterFormat", { smallCaps: true, doubleStrike: true, letterSpacing: "0.5px" }).run();
    const html = editor.getHTML();
    expect(html).toContain("font-variant: small-caps");
    expect(html).toContain("text-decoration-style: double");
    expect(html).toContain("letter-spacing: 0.5px");
    expect(editor.getJSON().content?.[0]?.content?.[0]?.marks).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "writerCharacterFormat", attrs: expect.objectContaining({ smallCaps: true, doubleStrike: true, letterSpacing: "0.5px" }) }),
    ]));
  });
});
