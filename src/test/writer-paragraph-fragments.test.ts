import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { joinTextblockFragments, splitTextblockPreservingMarks } from "@/lib/writer-paragraph-fragments";

describe("fragments de paragraphes Writer", () => {
  let editor: Editor | null = null;

  afterEach(() => {
    editor?.destroy();
    editor = null;
  });

  it("préserve l'ordre des caractères et les marques lors d'une coupure", () => {
    const element = document.createElement("div");
    editor = new Editor({ element, extensions: [StarterKit] });
    const paragraph = editor.schema.nodes["paragraph"]!.create(null, [
      editor.schema.text("AB", [editor.schema.marks["bold"]!.create()]),
      editor.schema.text("CD", [editor.schema.marks["italic"]!.create()]),
    ]);

    const split = splitTextblockPreservingMarks(paragraph, 3);

    expect(split.before.textContent).toBe("ABC");
    expect(split.after.textContent).toBe("D");
    expect(split.before.child(0).marks.map(mark => mark.type.name)).toContain("bold");
    expect(split.before.child(1).marks.map(mark => mark.type.name)).toContain("italic");
    expect(split.after.child(0).marks.map(mark => mark.type.name)).toContain("italic");
    expect(split.before.copy(split.before.content.append(split.after.content)).eq(paragraph)).toBe(true);
    expect(joinTextblockFragments(split.before, split.after).eq(paragraph)).toBe(true);

    const heading = editor.schema.nodes["heading"]!.create(
      { level: 2 },
      editor.schema.text("Titre continu", [editor.schema.marks["bold"]!.create()]),
    );
    const headingSplit = splitTextblockPreservingMarks(heading, 5);
    expect(headingSplit.before.type).toBe(heading.type);
    expect(headingSplit.after.type).toBe(heading.type);
    expect(headingSplit.before.attrs).toEqual({ ...heading.attrs });
    expect(headingSplit.after.attrs).toEqual({ ...heading.attrs });
    expect(headingSplit.before.textContent + headingSplit.after.textContent).toBe("Titre continu");
    expect(headingSplit.after.firstChild?.marks.map(mark => mark.type.name)).toContain("bold");
  });

  it("refuse de recoller des fragments de types ou attributs incompatibles", () => {
    const element = document.createElement("div");
    editor = new Editor({ element, extensions: [StarterKit] });
    const heading = editor.schema.nodes["heading"]!.create(
      { level: 2 },
      editor.schema.text("Titre"),
    );
    const otherHeading = editor.schema.nodes["heading"]!.create(
      { level: 3 },
      editor.schema.text("Suite"),
    );
    expect(() => joinTextblockFragments(heading, otherHeading)).toThrow(
      "Les fragments doivent être des blocs de texte compatibles.",
    );
  });

  it("refuse les positions hors bloc et les blocs non textuels", () => {
    const element = document.createElement("div");
    editor = new Editor({ element, extensions: [StarterKit] });
    const paragraph = editor.schema.nodes["paragraph"]!.create(null, editor.schema.text("ABC"));
    const heading = editor.schema.nodes["heading"]!.create({ level: 2 }, editor.schema.text("ABC"));

    expect(() => splitTextblockPreservingMarks(paragraph, 0)).toThrow(RangeError);
    expect(() => splitTextblockPreservingMarks(paragraph, 3)).toThrow(RangeError);
    expect(() => splitTextblockPreservingMarks(heading, 1)).not.toThrow();
    expect(() => splitTextblockPreservingMarks(editor!.schema.nodes["doc"]!.create(), 0)).toThrow(
      "Le nœud à diviser doit être un bloc de texte.",
    );
  });
  it("refuse une coupure au milieu d'un caractère Unicode sur deux unités UTF-16", () => {
    const element = document.createElement("div");
    editor = new Editor({ element, extensions: [StarterKit] });
    const paragraph = editor.schema.nodes["paragraph"]!.create(null, editor.schema.text("A😀B"));

    expect(() => splitTextblockPreservingMarks(paragraph, 2)).toThrow(
      "La coupure ne peut pas séparer les deux unités d'un caractère Unicode.",
    );

    const split = splitTextblockPreservingMarks(paragraph, 3);
    expect(split.before.textContent).toBe("A😀");
    expect(split.after.textContent).toBe("B");
    expect(joinTextblockFragments(split.before, split.after).eq(paragraph)).toBe(true);
  });

  it("refuse une coupure à travers un saut de ligne inline atomique", () => {
    const element = document.createElement("div");
    editor = new Editor({ element, extensions: [StarterKit] });
    const paragraph = editor.schema.nodes["paragraph"]!.create(null, [
      editor.schema.text("Avant"),
      editor.schema.nodes["hardBreak"]!.create(),
      editor.schema.text("Après"),
    ]);

    const splitBeforeBreak = splitTextblockPreservingMarks(paragraph, 5);
    expect(splitBeforeBreak.before.textContent).toBe("Avant");
    expect(splitBeforeBreak.after.child(0).type.name).toBe("hardBreak");
    expect(splitBeforeBreak.after.textContent).toBe("Après");

    const splitAfterBreak = splitTextblockPreservingMarks(paragraph, 6);
    expect(splitAfterBreak.before.child(1).type.name).toBe("hardBreak");
    expect(splitAfterBreak.before.textContent).toBe("Avant");
    expect(splitAfterBreak.after.textContent).toBe("Après");
    expect(joinTextblockFragments(splitBeforeBreak.before, splitBeforeBreak.after).eq(paragraph)).toBe(true);
    expect(joinTextblockFragments(splitAfterBreak.before, splitAfterBreak.after).eq(paragraph)).toBe(true);
  });

});
