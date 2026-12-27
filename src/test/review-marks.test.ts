import { describe, expect, it, vi } from "vitest";
import type { Editor } from "@tiptap/react";
import {
  acceptTrackedInsertion,
  listComments,
  listTrackedInsertions,
  rejectTrackedInsertion,
  updateComment,
  listTrackedDeletions,
  acceptTrackedDeletion,
  rejectTrackedDeletion,
  acceptAllTrackedDeletions,
  rejectAllTrackedDeletions,
} from "@/lib/review-marks";

function makeTrackedEditor() {
  const trackedMark = { type: { name: "trackedInsert" }, attrs: {} };
  const textNode = { isText: true, nodeSize: 5, text: "salut", marks: [trackedMark] };
  const tr = {
    removeMark: vi.fn(),
    addMark: vi.fn(),
    delete: vi.fn(),
    setMeta: vi.fn(),
  };
  tr.removeMark.mockReturnValue(tr);
  tr.addMark.mockReturnValue(tr);
  tr.delete.mockReturnValue(tr);
  tr.setMeta.mockReturnValue(tr);
  const dispatch = vi.fn();
  const editor = {
    schema: { marks: { trackedInsert: {}, comment: { create: vi.fn(() => ({ type: { name: "comment" }, attrs: { text: "Aline : Texte corrigé" } })) } } },
    state: {
      doc: {
        descendants: (callback: (visitedNode: typeof textNode, pos: number) => void) => callback(textNode, 3),
      },
      tr,
    },
    view: { dispatch },
  } as unknown as Editor;
  return { editor, tr, dispatch };
}

describe("révisions individuelles Writer", () => {
  it("énumère les insertions suivies avec leur position et leur texte", () => {
    const { editor } = makeTrackedEditor();
    expect(listTrackedInsertions(editor)).toEqual([
      { from: 3, to: 8, text: "salut" },
    ]);
  });

  it("accepte une insertion en retirant uniquement sa marque de suivi", () => {
    const { editor, tr, dispatch } = makeTrackedEditor();
    expect(acceptTrackedInsertion(editor, 3, 8)).toBe(true);
    expect(tr.removeMark).toHaveBeenCalledWith(3, 8, editor.schema.marks["trackedInsert"]);
    expect(tr.setMeta).toHaveBeenCalledWith("trackSkip", true);
    expect(dispatch).toHaveBeenCalledWith(tr);
  });


  it("modifie le contenu d’un commentaire sans déplacer son ancrage", () => {
    const { editor, tr, dispatch } = makeTrackedEditor();
    const commentType = editor.schema.marks["comment"];
    expect(updateComment(editor, 3, 8, "Aline : Texte corrigé")).toBe(true);
    expect(tr.removeMark).toHaveBeenCalledWith(3, 8, commentType);
    expect(commentType?.create).toHaveBeenCalledWith({ text: "Aline : Texte corrigé" });
    expect(tr.addMark).toHaveBeenCalledWith(3, 8, expect.objectContaining({ attrs: { text: "Aline : Texte corrigé" } }));
    expect(dispatch).toHaveBeenCalledWith(tr);
  });

  it("refuse une insertion en supprimant uniquement sa plage", () => {
    const { editor, tr, dispatch } = makeTrackedEditor();
    expect(rejectTrackedInsertion(editor, 3, 8)).toBe(true);
    expect(tr.delete).toHaveBeenCalledWith(3, 8);
    expect(tr.setMeta).toHaveBeenCalledWith("trackSkip", true);
    expect(dispatch).toHaveBeenCalledWith(tr);
  });
});


function editorWithSegments(segments: Array<{
  pos: number;
  text: string;
  markName: string;
  attrs?: Record<string, unknown>;
}>): Editor {
  return {
    state: {
      doc: {
        descendants: (callback: (node: unknown, pos: number) => void) => {
          for (const segment of segments) {
            callback({
              isText: true,
              text: segment.text,
              nodeSize: segment.text.length,
              marks: [{
                type: { name: segment.markName },
                attrs: segment.attrs ?? {},
              }],
            }, segment.pos);
          }
        },
      },
    },
  } as unknown as Editor;
}

describe("groupement des plages de révision", () => {
  it("regroupe les fragments d'un même ajout suivi et concatène le texte", () => {
    const editor = editorWithSegments([
      { pos: 1, text: "Bon", markName: "trackedInsert" },
      { pos: 4, text: "jour", markName: "trackedInsert" },
    ]);
    expect(listTrackedInsertions(editor)).toEqual([
      { from: 1, to: 8, text: "Bonjour" },
    ]);
  });

  it("ne duplique pas le texte d'un commentaire réparti sur plusieurs fragments", () => {
    const attrs = { text: "Auteur : commentaire" };
    const editor = editorWithSegments([
      { pos: 2, text: "un ", markName: "comment", attrs },
      { pos: 5, text: "passage", markName: "comment", attrs },
    ]);
    expect(listComments(editor)).toEqual([
      { from: 2, to: 12, text: "Auteur : commentaire" },
    ]);
  });

  it("ne fusionne pas deux commentaires distincts ou des plages séparées", () => {
    const editor = editorWithSegments([
      { pos: 1, text: "A", markName: "comment", attrs: { text: "Premier" } },
      { pos: 2, text: "B", markName: "comment", attrs: { text: "Second" } },
      { pos: 5, text: "C", markName: "comment", attrs: { text: "Second" } },
    ]);
    expect(listComments(editor)).toEqual([
      { from: 1, to: 2, text: "Premier" },
      { from: 2, to: 3, text: "Second" },
      { from: 5, to: 6, text: "Second" },
    ]);
  });
});


describe("suppressions suivies Writer", () => {
  it("énumère le texte supprimé conservé comme révision", () => {
    const editor = editorWithSegments([
      { pos: 4, text: "ancien", markName: "trackedDelete" },
    ]);
    expect(listTrackedDeletions(editor)).toEqual([
      { from: 4, to: 10, text: "ancien" },
    ]);
  });

  it("accepte une suppression en retirant sa marque et garde le texte absent du flux normal", () => {
    const tr = { delete: vi.fn(), setMeta: vi.fn() };
    tr.delete.mockReturnValue(tr);
    tr.setMeta.mockReturnValue(tr);
    const dispatch = vi.fn();
    const type = {};
    const editor = {
      schema: { marks: { trackedDelete: type } },
      state: { tr, doc: { content: { size: 20 } } },
      view: { dispatch },
    } as unknown as Editor;
    expect(acceptTrackedDeletion(editor, 4, 10)).toBe(true);
    expect(tr.delete).toHaveBeenCalledWith(4, 10);
    expect(dispatch).toHaveBeenCalledWith(tr);
  });

  it("refuse une suppression en retirant la révision et restaurant le texte", () => {
    const tr = { removeMark: vi.fn(), setMeta: vi.fn() };
    tr.removeMark.mockReturnValue(tr);
    tr.setMeta.mockReturnValue(tr);
    const dispatch = vi.fn();
    const type = {};
    const editor = {
      schema: { marks: { trackedDelete: type } },
      state: { tr },
      view: { dispatch },
    } as unknown as Editor;
    expect(rejectTrackedDeletion(editor, 4, 10)).toBe(true);
    expect(tr.removeMark).toHaveBeenCalledWith(4, 10, type);
    expect(dispatch).toHaveBeenCalledWith(tr);
  });

  it("accepte ou refuse toutes les suppressions en une transaction", () => {
    const ranges = [
      { pos: 2, text: "A", markName: "trackedDelete" },
      { pos: 7, text: "BC", markName: "trackedDelete" },
    ];
    const editor = editorWithSegments(ranges);
    const tr = { removeMark: vi.fn(), delete: vi.fn(), setMeta: vi.fn() };
    tr.removeMark.mockReturnValue(tr);
    tr.delete.mockReturnValue(tr);
    tr.setMeta.mockReturnValue(tr);
    const dispatch = vi.fn();
    Object.assign(editor.state, { tr, doc: { content: { size: 20 }, descendants: (callback: (node: unknown, pos: number) => void) => {
      for (const item of ranges) callback({ isText: true, text: item.text, nodeSize: item.text.length, marks: [{ type: { name: item.markName }, attrs: {} }] }, item.pos);
    } } });
    Object.assign(editor, { view: { dispatch }, schema: { marks: { trackedDelete: {} } } });
    expect(acceptAllTrackedDeletions(editor)).toBe(2);
    expect(tr.delete).toHaveBeenCalledWith(7, 9);
    expect(tr.delete).toHaveBeenCalledWith(2, 3);
    expect(rejectAllTrackedDeletions(editor)).toBe(2);
    expect(tr.removeMark).toHaveBeenCalledWith(0, 20, editor.schema.marks["trackedDelete"]);
  });
});
