import { describe, expect, it, vi } from "vitest";
import type { Editor } from "@tiptap/react";
import {
  acceptTrackedInsertion,
  listTrackedInsertions,
  rejectTrackedInsertion,
  updateComment,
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
