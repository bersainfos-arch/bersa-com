import { describe, expect, it, vi } from "vitest";
import type { Editor } from "@tiptap/react";
import {
  acceptTrackedInsertion,
  acceptTrackedDeletion,
  listTrackedInsertions,
  listComments,
  listTrackedDeletions,
  rejectTrackedDeletion,
  rejectTrackedInsertion,
  updateComment,
  citation,
  bibliographyHtml,
  parseSources,
  citationStyleStorageKey,
  parseCitationStyle,
} from "@/lib/review-marks";

function makeTrackedEditor(markName = "trackedInsert") {
  const trackedMark = { type: { name: markName }, attrs: {} };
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
    schema: { marks: { trackedInsert: {}, trackedDelete: {}, comment: { create: vi.fn(() => ({ type: { name: "comment" }, attrs: { text: "Aline : Texte corrigé" } })) } } },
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


  it("énumère les suppressions suivies avec le texte conservé", () => {
    const { editor } = makeTrackedEditor("trackedDelete");
    expect(listTrackedDeletions(editor)).toEqual([{ from: 3, to: 8, text: "salut" }]);
  });

  it("accepte une suppression en retirant définitivement le texte marqué", () => {
    const { editor, tr, dispatch } = makeTrackedEditor("trackedDelete");
    expect(acceptTrackedDeletion(editor, 3, 8)).toBe(true);
    expect(tr.delete).toHaveBeenCalledWith(3, 8);
    expect(tr.setMeta).toHaveBeenCalledWith("trackSkip", true);
    expect(dispatch).toHaveBeenCalledWith(tr);
  });

  it("refuse une suppression en retirant uniquement sa marque", () => {
    const { editor, tr, dispatch } = makeTrackedEditor("trackedDelete");
    const mark = editor.schema.marks["trackedDelete"];
    expect(rejectTrackedDeletion(editor, 3, 8)).toBe(true);
    expect(tr.removeMark).toHaveBeenCalledWith(3, 8, mark);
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

  it("regroupe les fragments d'une suppression suivie et concatène le texte", () => {
    const editor = editorWithSegments([
      { pos: 1, text: "Bon", markName: "trackedDelete" },
      { pos: 4, text: "jour", markName: "trackedDelete" },
    ]);
    expect(listTrackedDeletions(editor)).toEqual([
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


describe("sources et bibliographie Writer", () => {
  const source = { id: "s1", author: "Dupont, Marie", year: "2025", title: "Les documents numériques", publisher: "Éditions BERSA" };

  it("génère une citation auteur-date et une bibliographie APA triée", () => {
    expect(citation(source)).toBe("(Dupont, 2025)");
    const html = bibliographyHtml([source, { ...source, id: "s2", author: "Amani, Jean", title: "Écrire sur mobile" }]);
    expect(html.indexOf("Amani, Jean")).toBeLessThan(html.indexOf("Dupont, Marie"));
    expect(html).toContain("<em>Les documents numériques</em>");
  });

  it("échappe les champs avant de les convertir en HTML", () => {
    const unsafe = { ...source, author: "<script>alert(1)</script>", title: "A & B <ouvrage>", publisher: "\"Maison\"" };
    const html = bibliographyHtml([unsafe]);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("A &amp; B &lt;ouvrage&gt;");
    expect(html).not.toContain("<script>");
  });

  it("ignore les notices locales corrompues ou incomplètes", () => {
    expect(parseSources("not-json")).toEqual([]);
    expect(parseSources(JSON.stringify([source, { id: "bad", author: "A" }, null]))).toEqual([source]);
  });

  it("conserve les anciennes notices et accepte URL et DOI facultatifs", () => {
    const enriched = { ...source, url: "https://example.org/article", doi: "10.1234/example" };
    expect(parseSources(JSON.stringify([source, enriched]))).toEqual([source, enriched]);
  });

  it("ajoute un DOI ou une URL échappée aux notices bibliographiques", () => {
    expect(bibliographyHtml([{ ...source, doi: "10.1234/demo" }])).toContain("https://doi.org/10.1234/demo");
    expect(bibliographyHtml([{ ...source, url: "https://example.org/a?x=1&y=2" }])).toContain("https://example.org/a?x=1&amp;y=2");
  });
});


describe("persistance du style bibliographique par document", () => {
  it("utilise une clé distincte par document et revient à APA pour une valeur inconnue", () => {
    expect(citationStyleStorageKey("document A")).toBe("bersa_writer_citation_style_v1:document%20A");
    expect(citationStyleStorageKey(undefined)).toBe("bersa_writer_citation_style_v1:document");
    expect(parseCitationStyle("mla")).toBe("mla");
    expect(parseCitationStyle("chicago")).toBe("chicago");
    expect(parseCitationStyle("inconnu")).toBe("apa");
    expect(parseCitationStyle(null)).toBe("apa");
  });
});

describe("styles de citation et bibliographie", () => {
 const source = { id: "s1", author: "Dupont, Marie", year: "2024", title: "Les pratiques documentaires", publisher: "Éditions du Savoir" };
 it("conserve APA comme style par défaut", () => { expect(citation(source)).toBe("(Dupont, 2024)"); expect(bibliographyHtml([source])).toContain("Dupont, Marie (2024)."); });
 it("formate les citations MLA et Chicago auteur-date", () => { expect(citation(source, "mla")).toBe("(Dupont)"); expect(citation(source, "chicago")).toBe("(Dupont 2024)"); });
 it("génère les bibliographies MLA et Chicago et échappe le HTML", () => { expect(bibliographyHtml([source], "mla")).toContain("<em>Les pratiques documentaires</em>"); expect(bibliographyHtml([source], "chicago")).toContain("Dupont, Marie. 2024. <em>Les pratiques documentaires</em>. Éditions du Savoir."); expect(bibliographyHtml([{ ...source, title: "<script>x</script>" }])).not.toContain("<script>"); });
});
