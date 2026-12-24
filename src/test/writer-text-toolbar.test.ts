import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { changeCase } from "@/lib/writer-layout";

let editor: Editor | undefined;
afterEach(() => editor?.destroy());

describe("commandes de la barre Texte — modifier la casse", () => {
  it("transforme uniquement la sélection et conserve les marques typographiques", () => {
    editor = new Editor({
      extensions: [StarterKit],
      content: "<p><strong>Bonjour</strong> BERSA</p>",
    });
    editor.commands.setTextSelection({ from: 1, to: 8 });
    expect(changeCase(editor, "upper")).toBe(true);
    expect(editor.state.doc.textContent).toBe("BONJOUR BERSA");
    const firstText = editor.state.doc.nodeAt(1);
    expect(firstText?.text).toBe("BONJOUR");
    expect(firstText?.marks.some(mark => mark.type.name === "bold")).toBe(true);
    expect(editor.state.doc.nodeAt(8)?.text).toBe(" BERSA");
  });

  it("gère les accents français, les apostrophes et les traits d’union", () => {
    editor = new Editor({
      extensions: [StarterKit],
      content: "<p>école de l’art franco-belge</p>",
    });
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
    expect(changeCase(editor, "title")).toBe(true);
    expect(editor.state.doc.textContent).toBe("École De L’Art Franco-Belge");
  });

  it("applique la casse phrase sans modifier les autres paragraphes", () => {
    editor = new Editor({
      extensions: [StarterKit],
      content: "<p>bonjour le monde. une deuxième phrase ! encore une.</p><p>NE PAS MODIFIER</p>",
    });
    editor.commands.setTextSelection({ from: 1, to: 52 });
    expect(changeCase(editor, "sentence")).toBe(true);
    expect(editor.state.doc.textContent).toBe("Bonjour le monde. Une deuxième phrase ! Encore une.NE PAS MODIFIER");
  });

  it("reconnaît les débuts de mots et de phrases entre deux formats typographiques", () => {
    editor = new Editor({
      extensions: [StarterKit],
      content: "<p>bonjour. <strong>deuxième</strong> mot</p><p><em>troisième</em> mot</p>",
    });
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
    expect(changeCase(editor, "sentence")).toBe(true);
    expect(editor.state.doc.textContent).toBe("Bonjour. Deuxième motTroisième mot");
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
    expect(changeCase(editor, "title")).toBe(true);
    expect(editor.state.doc.textContent).toBe("Bonjour. Deuxième MotTroisième Mot");
  });

  it("conserve le contexte d’un mot lorsque la sélection commence au milieu", () => {
    editor = new Editor({ extensions: [StarterKit], content: "<p>bonjour</p>" });
    editor.commands.setTextSelection({ from: 4, to: 8 });
    expect(changeCase(editor, "title")).toBe(true);
    expect(editor.state.doc.textContent).toBe("bonjour");
  });

  it("conserve le contexte de phrase avant une sélection partielle", () => {
    editor = new Editor({ extensions: [StarterKit], content: "<p>une phrase. bonjour encore</p>" });
    editor.commands.setTextSelection({ from: 13, to: 28 });
    expect(changeCase(editor, "sentence")).toBe(true);
    expect(editor.state.doc.textContent).toBe("une phrase. Bonjour encore");
  });

  it("reconnaît le contexte d’un mot à travers plusieurs marques", () => {
    editor = new Editor({ extensions: [StarterKit], content: "<p>avant <strong>bonjour</strong> après</p>" });
    editor.commands.setTextSelection({ from: 7, to: 14 });
    expect(changeCase(editor, "title")).toBe(true);
    expect(editor.state.doc.textContent).toBe("avant Bonjour après");
  });

  it("ne modifie rien lorsqu’aucun texte n’est sélectionné", () => {
    editor = new Editor({ extensions: [StarterKit], content: "<p>Texte intact</p>" });
    editor.commands.setTextSelection(3);
    expect(changeCase(editor, "upper")).toBe(false);
    expect(editor.state.doc.textContent).toBe("Texte intact");
  });
});
