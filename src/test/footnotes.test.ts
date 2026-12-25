import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { applyFootnoteOptions, collectFootnotes, Footnote, formatFootnoteNumber, insertFootnote } from "@/lib/footnotes";

let editor: Editor | undefined;
afterEach(() => editor?.destroy());

function makeEditor() {
  editor = new Editor({
    extensions: [StarterKit, Footnote],
    content: "<p>Texte de départ</p>",
  });
  return editor;
}

describe("options de notes de bas de page", () => {
  it("formate les numéros en chiffres arabes, romains et lettres", () => {
    expect(formatFootnoteNumber(4, "arabic")).toBe("4");
    expect(formatFootnoteNumber(4, "roman")).toBe("iv");
    expect(formatFootnoteNumber(27, "letters")).toBe("aa");
  });

  it("applique le format, le départ et le séparateur à toutes les notes", () => {
    const e = makeEditor();
    insertFootnote(e, "Première note");
    insertFootnote(e, "Deuxième note");
    expect(applyFootnoteOptions(e, { numberFormat: "roman", startAt: 5, separatorStyle: "dotted" })).toBe(true);
    expect(collectFootnotes(e).map(note => [note.number, note.displayNumber, note.separatorStyle])).toEqual([
      [5, "v", "dotted"],
      [6, "vi", "dotted"],
    ]);
    expect(e.getHTML()).toContain('data-fn-format="roman"');
    expect(e.getHTML()).toContain('data-fn-separator="dotted"');
  });

  it("refuse de modifier les options lorsqu'aucune note n'existe", () => {
    const e = makeEditor();
    expect(applyFootnoteOptions(e, { numberFormat: "letters" })).toBe(false);
  });
});
