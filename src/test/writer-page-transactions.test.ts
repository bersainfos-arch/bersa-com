import { afterEach, describe, expect, it } from "vitest";
import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TextSelection } from "@tiptap/pm/state";
import { WriterPageNode } from "@/lib/writer-page-node";
import { moveWriterBlockToNextPage } from "@/lib/writer-page-transactions";

const WriterDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "writerPage+",
});
const extensions = [StarterKit.configure({ document: false }), WriterDocument, WriterPageNode];

describe("déplacement expérimental de blocs entre feuilles Writer", () => {
  let editor: Editor | null = null;

  afterEach(() => {
    editor?.destroy();
    editor = null;
  });

  it("déplace un paragraphe complet, garde ses marques et sa sélection, puis annule/rétablit", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions,
      content: {
        type: "doc",
        content: [
          {
            type: "writerPage",
            attrs: { pageId: "source" },
            content: [{
              type: "paragraph",
              content: [{ type: "text", text: "Move me", marks: [{ type: "bold" }] }],
            }],
          },
          {
            type: "writerPage",
            attrs: { pageId: "destination" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Already here" }] }],
          },
        ],
      },
    });

    const blockPos = 1;
    const textFrom = blockPos + 1;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, textFrom + 1, textFrom + 4)));

    const transaction = moveWriterBlockToNextPage(editor.state, blockPos);
    expect(transaction).not.toBeNull();
    editor.view.dispatch(transaction!);

    const pages = editor.state.doc.content.content;
    expect(pages).toHaveLength(2);
    expect(pages[0]?.attrs["pageId"]).toBe("source");
    expect(pages[1]?.attrs["pageId"]).toBe("destination");
    expect(pages[0]?.childCount).toBe(1);
    expect(pages[1]?.childCount).toBe(3);
    expect(pages[1]?.child(0).textContent).toBe("Already here");
    expect(pages[1]?.child(1).textContent).toBe("Move me");
    expect(pages[1]?.child(1).firstChild?.marks.map(mark => mark.type.name)).toContain("bold");
    expect(editor.state.doc.textContent).toBe("Already hereMove me");
    expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, "")).toBe("ove");
    expect(() => editor!.state.doc.check()).not.toThrow();

    expect(editor.commands.undo()).toBe(true);
    expect(editor.state.doc.content.content[0]?.textContent).toBe("Move me");
    expect(editor.state.doc.content.content[1]?.textContent).toBe("Already here");
    expect(editor.commands.redo()).toBe(true);
    expect(editor.state.doc.content.content[0]?.childCount).toBe(1);
    expect(editor.state.doc.content.content[1]?.textContent).toBe("Already hereMove me");
    expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, "")).toBe("ove");
  });

  it("déplace un bloc imbriqué sans altérer la structure de liste ni le texte", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions,
      content: {
        type: "doc",
        content: [
          {
            type: "writerPage",
            attrs: { pageId: "list-source" },
            content: [{
              type: "bulletList",
              content: [{
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Élément conservé" }] }],
              }],
            }],
          },
          {
            type: "writerPage",
            attrs: { pageId: "list-destination" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Destination" }] }],
          },
        ],
      },
    });

    const transaction = moveWriterBlockToNextPage(editor.state, 1);
    expect(transaction).not.toBeNull();
    editor.view.dispatch(transaction!);

    const pages = editor.state.doc.content.content;
    expect(pages[0]?.childCount).toBe(0);
    expect(pages[1]?.childCount).toBe(2);
    expect(pages[1]?.child(1).type.name).toBe("bulletList");
    expect(pages[1]?.child(1).textContent).toBe("Élément conservé");
    expect(editor.state.doc.textContent).toBe("DestinationÉlément conservé");
    expect(() => editor!.state.doc.check()).not.toThrow();

    expect(editor.commands.undo()).toBe(true);
    expect(editor.state.doc.textContent).toBe("Élément conservéDestination");
    expect(editor.commands.redo()).toBe(true);
    expect(editor.state.doc.textContent).toBe("DestinationÉlément conservé");
    expect(() => editor!.state.doc.check()).not.toThrow();
  });

  it("refuse une sélection qui ne peut pas être déplacée sans la couper", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Premier" }] },
            { type: "paragraph", content: [{ type: "text", text: "Second" }] },
          ],
        }, {
          type: "writerPage",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Suivant" }] }],
        }],
      },
    });

    const firstTextFrom = 2;
    const secondTextTo = 1 + ("Premier".length + 2) + 1 + "Second".length;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, firstTextFrom, secondTextTo)));
    expect(moveWriterBlockToNextPage(editor.state, 1)).toBeNull();
    expect(editor.state.doc.textContent).toBe("PremierSecondSuivant");
  });

  it("refuse le déplacement si aucune feuille suivante n'existe", () => {
    editor = new Editor({
      element: document.createElement("div"),
      extensions,
      content: {
        type: "doc",
        content: [{
          type: "writerPage",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Unique" }] }],
        }],
      },
    });

    expect(moveWriterBlockToNextPage(editor.state, 1)).toBeNull();
    expect(editor.state.doc.textContent).toBe("Unique");
  });
});
