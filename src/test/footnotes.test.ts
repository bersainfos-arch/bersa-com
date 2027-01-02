import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import { applyFootnoteOptions, collectFootnotes, deleteFootnote, Endnote, Footnote, formatFootnoteNumber, insertFootnote, isFootnoteRichContentComplete, preserveFootnoteParagraphAttributes, scrollToWriterFootnote, updateFootnote, updateFootnoteContent } from "@/lib/footnotes";
import { importDocumentFile, restoreDocxFootnotes, restoreDocxEndnotes, restoreMammothFootnotes } from "@/lib/document-import";
import JSZip from "jszip";
import { Bookmark, findBookmarkRange } from "@/lib/writer-layout";
import { sanitizeDocumentHtml } from "@/lib/document-import";
import { normalizeWriterDocumentHtml } from "@/lib/writer-document-html-migration";
import { buildDocxBytes } from "@/lib/docx-export";
import mammoth from "mammoth";
import { serializeWriterDraft, parseWriterDraft } from "@/lib/writer-draft";
import { WriterPageNode } from "@/lib/writer-page-node";
import { resolveWriterFootnotePageIndicesInOrder } from "@/lib/editor-pagination";

const WriterDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "writerPage+",
});

const writerImportExtensions = [
  StarterKit.configure({ document: false, orderedList: false }),
  WriterDocument,
  WriterPageNode,
  Endnote,
  Bookmark,
];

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
    expect(formatFootnoteNumber(4000, "roman")).toBe("4000");
    expect(formatFootnoteNumber(Number.POSITIVE_INFINITY, "letters")).toBe("a");
    expect(formatFootnoteNumber(Number.NaN, "roman")).toBe("i");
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

  it("permet d’annuler et de rétablir les réglages des notes dans l’historique", () => {
    const e = makeEditor();
    insertFootnote(e, "Première note");
    insertFootnote(e, "Deuxième note");

    expect(applyFootnoteOptions(e, { numberFormat: "roman", startAt: 5, separatorStyle: "dotted" })).toBe(true);
    expect(collectFootnotes(e).map(note => [note.number, note.displayNumber, note.separatorStyle])).toEqual([
      [5, "v", "dotted"],
      [6, "vi", "dotted"],
    ]);

    expect(e.commands.undo()).toBe(true);
    expect(collectFootnotes(e).map(note => [note.number, note.displayNumber, note.separatorStyle])).toEqual([
      [1, "1", "solid"],
      [2, "2", "solid"],
    ]);

    expect(e.commands.redo()).toBe(true);
    expect(collectFootnotes(e).map(note => [note.number, note.displayNumber, note.separatorStyle])).toEqual([
      [5, "v", "dotted"],
      [6, "vi", "dotted"],
    ]);
  });

  it("supprime une note et renumérote les notes restantes", () => {
    const e = makeEditor();
    insertFootnote(e, "Première note");
    insertFootnote(e, "Deuxième note");
    const [first, second] = collectFootnotes(e);
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    deleteFootnote(e, first!.pos);
    expect(collectFootnotes(e).map(note => [note.number, note.note])).toEqual([[1, "Deuxième note"]]);
  });

  it("ignore une position obsolète au lieu de modifier ou supprimer un autre nœud", () => {
    const e = makeEditor();
    const before = e.getJSON();
    updateFootnote(e, 1, "Ne pas écraser le paragraphe");
    deleteFootnote(e, 1);
    expect(e.getJSON()).toEqual(before);
    expect(e.getText()).toContain("Texte de départ");
  });

  it("refuse de modifier les options lorsqu'aucune note n'existe", () => {
    const e = makeEditor();
    expect(applyFootnoteOptions(e, { numberFormat: "letters" })).toBe(false);
  });
  it.each([
    '<p><sup><a href="#footnote-1">1</a></sup></p><ol><li id="footnote-1">Note importée</li></ol>',
    '<p><a href="#footnote-1"><sup>1</sup></a></p><ol><li id="footnote-1">Note importée</li></ol>',
    '<p><a href="#footnote-ref-1"><sup>1</sup></a></p><ol><li id="footnote-1">Note importée</li></ol>',
    '<p><a href="#_ftnref1"><sup>1</sup></a></p><ol><li id="footnote-1">Note importée</li></ol>',
  ])("détache l'appel de note du lien de navigation externe Word", html => {
    const restored = restoreMammothFootnotes(html);
    const doc = new DOMParser().parseFromString(restored, "text/html");
    const reference = doc.querySelector<HTMLElement>("sup.footnote-ref");
    expect(reference).not.toBeNull();
    expect(reference?.parentElement?.tagName).toBe("P");
    expect(reference?.closest("a:not(.footnote-link)")).toBeNull();
    expect(reference?.dataset["note"]).toBe("Note importée");
  });

  it("conserve les résultats des champs REF non dynamiques pour retrouver le paragraphe de note", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body><w:p><w:r><w:t>Avant </w:t></w:r>
        <w:r><w:fldChar w:fldCharType="begin"/></w:r>
        <w:r><w:instrText xml:space="preserve"> REF HeadingOne \\h </w:instrText></w:r>
        <w:r><w:fldChar w:fldCharType="separate"/></w:r>
        <w:r><w:t>Chapitre un</w:t></w:r>
        <w:r><w:fldChar w:fldCharType="end"/></w:r>
        <w:r><w:fldChar w:fldCharType="begin"/></w:r>
        <w:r><w:instrText> PAGE </w:instrText></w:r>
        <w:r><w:fldChar w:fldCharType="separate"/></w:r>
        <w:r><w:t>99</w:t></w:r>
        <w:r><w:fldChar w:fldCharType="end"/></w:r>
        <w:r><w:footnoteReference w:id="1"/></w:r>
      </w:p></w:body></w:document>`);
    zip.file("word/footnotes.xml", `<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:footnote w:id="1"><w:p><w:r><w:t>Note liée au champ</w:t></w:r></w:p></w:footnote>
    </w:footnotes>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxFootnotes("<p>Avant Chapitre un</p>", buffer);
    const doc = new DOMParser().parseFromString(restored, "text/html");
    expect(doc.querySelector<HTMLElement>("sup.footnote-ref")?.dataset["note"]).toBe("Note liée au champ");
    expect(doc.querySelector("p")?.textContent).toContain("Chapitre un");
  });

  it("restaure une note DOCX même lorsque le paragraphe d’appel ne contient aucun texte", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p><w:r><w:footnoteReference w:id="1"/></w:r></w:p></w:body>
      </w:document>`);
    zip.file("word/footnotes.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>
        <w:footnote w:id="1"><w:p><w:r><w:t>Note restaurée depuis OOXML</w:t></w:r></w:p></w:footnote>
      </w:footnotes>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = '<p><a href="#footnote-1"><sup>1</sup></a></p>';
    const restored = await restoreDocxFootnotes(html, buffer);
    const doc = new DOMParser().parseFromString(restored, "text/html");
    expect(doc.querySelector<HTMLElement>("sup.footnote-ref")?.dataset["note"])
      .toBe("Note restaurée depuis OOXML");
    expect(doc.querySelector("sup.footnote-ref")?.id).toBe("fnref-docx-1-0");
  });

  it("restaure une note DOCX dans une cellule de tableau flottant sans la perdre", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">
      <w:body><w:p><w:r><w:t>Avant le tableau</w:t></w:r></w:p>
        <wp:anchor><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cellule flottante </w:t></w:r><w:r><w:footnoteReference w:id="7"/></w:r></w:p></w:tc></w:tr></w:tbl></wp:anchor>
      </w:body></w:document>`);
    zip.file("word/footnotes.xml", `<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:footnote w:id="7"><w:p><w:r><w:t>Note dans le tableau flottant</w:t></w:r></w:p></w:footnote>
    </w:footnotes>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = '<p>Avant le tableau</p><table><tbody><tr><td><p>Cellule flottante <a href="#footnote-7"><sup>7</sup></a></p></td></tr></tbody></table>';
    const restored = await restoreDocxFootnotes(html, buffer);
    const doc = new DOMParser().parseFromString(restored, "text/html");
    const reference = doc.querySelector<HTMLTableCellElement>("td sup.footnote-ref");
    expect(reference?.dataset["note"]).toBe("Note dans le tableau flottant");
    expect(reference?.dataset["fnDocxId"]).toBe("7");
    expect(doc.querySelectorAll("td sup.footnote-ref")).toHaveLength(1);
  });

  it("conserve le format riche des notes OOXML jusqu'au modèle ProseMirror", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:footnoteReference w:id="1"/></w:r></w:p></w:body></w:document>');
    zip.file("word/footnotes.xml", '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnote w:id="1"><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Texte important</w:t></w:r><w:r><w:t xml:space="preserve"> et suite</w:t></w:r></w:p></w:footnote></w:footnotes>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxFootnotes('<p><a href="#footnote-1"><sup>1</sup></a></p>', buffer);
    const html = new DOMParser().parseFromString(restored, "text/html");
    const marker = html.querySelector<HTMLElement>("sup.footnote-ref");
    expect(marker?.dataset["note"]).toBe("Texte important et suite");
    expect(marker?.dataset["noteContent"]).toBeTruthy();

    const importedEditor = new Editor({ extensions: [StarterKit, Footnote], content: restored });
    try {
      const imported = collectFootnotes(importedEditor);
      expect(imported).toHaveLength(1);
      expect(imported[0]?.noteContent).toEqual(expect.arrayContaining([
        expect.objectContaining({
          type: "paragraph",
          content: expect.arrayContaining([
            expect.objectContaining({ type: "text", text: "Texte important", marks: expect.arrayContaining([expect.objectContaining({ type: "bold" })]) }),
          ]),
        }),
      ]));
      const serializedMarker = new DOMParser().parseFromString(importedEditor.getHTML(), "text/html")
        .querySelector<HTMLElement>("sup.footnote-ref");
      expect(JSON.parse(serializedMarker?.getAttribute("data-note-content") || "[]")[0]?.content[0]?.marks)
        .toEqual(expect.arrayContaining([expect.objectContaining({ type: "bold" })]));
    } finally {
      importedEditor.destroy();
    }
  });

  it("conserve le texte riche des notes placé dans les conteneurs OOXML transparents", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:footnoteReference w:id="1"/></w:r></w:p></w:body></w:document>');
    zip.file("word/footnotes.xml", '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnote w:id="1"><w:p><w:ins w:id="7" w:author="Auteur"><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Texte inséré</w:t></w:r></w:ins><w:customXml><w:r><w:t xml:space="preserve"> et conservé</w:t></w:r></w:customXml><w:del w:id="8"><w:r><w:delText> texte supprimé</w:delText><w:t> texte retiré non visible</w:t></w:r></w:del><w:moveFrom w:id="9"><w:r><w:delText> texte déplacé</w:delText><w:t> texte déplacé non visible</w:t></w:r></w:moveFrom></w:p></w:footnote></w:footnotes>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxFootnotes('<p><a href="#footnote-1"><sup>1</sup></a></p>', buffer);
    const marker = new DOMParser().parseFromString(restored, "text/html").querySelector<HTMLElement>("sup.footnote-ref");
    expect(marker?.dataset["note"]).toBe("Texte inséré et conservé");
    expect(marker?.dataset["note"]).not.toContain("supprimé");
    expect(marker?.dataset["note"]).not.toContain("déplacé");
    const rich = JSON.parse(marker?.getAttribute("data-note-content") || "[]");
    expect(JSON.stringify(rich)).not.toContain("non visible");
    expect(rich[0]?.content).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "text", text: "Texte inséré", marks: expect.arrayContaining([expect.objectContaining({ type: "bold" })]) }),
      expect.objectContaining({ type: "text", text: " et conservé" }),
    ]));
    const richText = JSON.stringify(rich);
    expect(richText).not.toContain("supprimé");
    expect(richText).not.toContain("déplacé");
  });

  it("restaure les polices de thème Office dans le contenu riche des notes", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:footnoteReference w:id="1"/></w:r></w:p></w:body></w:document>');
    zip.file("word/footnotes.xml", '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnote w:id="1"><w:p><w:r><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi"/><w:color w:themeColor="accent2"/></w:rPr><w:t>Note avec police et couleur du thème</w:t></w:r></w:p></w:footnote></w:footnotes>');
    zip.file("word/theme/theme1.xml", '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:clrScheme name="Office"><a:accent2><a:srgbClr val="C0504D"/></a:accent2></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Cambria"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxFootnotes('<p><a href="#footnote-1"><sup>1</sup></a></p>', buffer);
    const marker = new DOMParser().parseFromString(restored, "text/html").querySelector<HTMLElement>("sup.footnote-ref");
    const noteContent = JSON.parse(marker?.getAttribute("data-note-content") || "[]");
    expect(noteContent[0]?.content[0]?.marks).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "textStyle", attrs: expect.objectContaining({ fontFamily: "Calibri", color: "#c0504d" }) }),
    ]));
  });

  it("préserve l’alignement et les styles de paragraphe OOXML des notes", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:footnoteReference w:id="1"/></w:r></w:p></w:body></w:document>');
    zip.file("word/footnotes.xml", '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnote w:id="1"><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:i/><w:u w:val="single"/><w:strike/><w:sz w:val="24"/><w:color w:val="336699"/></w:rPr><w:t>Segment stylé</w:t></w:r></w:p></w:footnote></w:footnotes>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxFootnotes('<p><a href="#footnote-1"><sup>1</sup></a></p>', buffer);
    const marker = new DOMParser().parseFromString(restored, "text/html").querySelector<HTMLElement>("sup.footnote-ref");
    const noteContent = JSON.parse(marker?.getAttribute("data-note-content") || "[]");
    expect(noteContent[0]?.attrs?.textAlign).toBe("right");
    expect(noteContent[0]?.content[0]?.marks).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "italic" }),
      expect.objectContaining({ type: "underline" }),
      expect.objectContaining({ type: "strike" }),
      expect.objectContaining({ type: "textStyle", attrs: expect.objectContaining({ fontSize: "12pt", color: "#336699" }) }),
    ]));
  });

  it("restaure les 225 notes d’un document DOCX long avec plusieurs sections", async () => {
    const zip = new JSZip();
    // Le mémoire réel contient 225 appels dans 182 paragraphes :
    // les 43 premiers paragraphes portent chacun deux appels.
    const paragraphReferences = Array.from({ length: 182 }, (_, paragraphIndex) => {
      const firstId = paragraphIndex + 1 + Math.min(paragraphIndex, 43);
      const ids = paragraphIndex < 43 ? [firstId, firstId + 1] : [firstId];
      const sectionBreak = (paragraphIndex + 1) % 37 === 0 ? "<w:pPr><w:sectPr/></w:pPr>" : "";
      return { ids, xml: `<w:p>${sectionBreak}${ids.map(id => `<w:r><w:footnoteReference w:id="${id}"/></w:r>`).join("")}</w:p>` };
    });
    const references = paragraphReferences.map(paragraph => paragraph.xml).join("");
    const notes = Array.from({ length: 225 }, (_, index) =>
      `<w:footnote w:id="${index + 1}"><w:p><w:r><w:t>Contenu de la note ${index + 1}</w:t></w:r></w:p></w:footnote>`,
    ).join("");
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>${references}</w:body>
      </w:document>`);
    zip.file("word/footnotes.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>
        ${notes}
      </w:footnotes>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = paragraphReferences.map(paragraph =>
      `<p>${paragraph.ids.map(id => `<a href="#footnote-${id}"><sup>${id}</sup></a>`).join(" ")}</p>`,
    ).join("");
    const restored = await restoreDocxFootnotes(html, buffer);
    const doc = new DOMParser().parseFromString(restored, "text/html");
    expect(doc.querySelectorAll("sup.footnote-ref")).toHaveLength(225);
    expect(doc.querySelector('sup.footnote-ref[data-note="Contenu de la note 225"]')).not.toBeNull();

    // Vérifie le passage HTML -> schéma ProseMirror, pas seulement le HTML importé.
    const importedEditor = new Editor({ extensions: [StarterKit, Footnote], content: restored });
    try {
      const importedNotes = collectFootnotes(importedEditor);
      expect(importedNotes).toHaveLength(225);
      expect(importedNotes[0]?.note).toBe("Contenu de la note 1");
      expect(importedNotes[224]?.note).toBe("Contenu de la note 225");
      expect(importedNotes[224]?.number).toBe(225);
    } finally {
      importedEditor.destroy();
    }
  });

  it("préserve les paragraphes, marques et liens du secours Mammoth dans le modèle de note riche", () => {
    const html = '<p><a href="#footnote-1"><sup>1</sup></a></p><ol><li id="footnote-1"><p>1. <strong>Texte gras</strong> et <em>italique</em></p><p>Deuxième paragraphe avec <a href="https://example.org/source">source</a>.</p><a href="#footnote-ref-1">↩</a></li></ol>';
    const restored = restoreMammothFootnotes(html);
    const doc = new DOMParser().parseFromString(restored, "text/html");
    const marker = doc.querySelector<HTMLElement>("sup.footnote-ref");
    const rich = JSON.parse(marker?.getAttribute("data-note-content") || "[]");
    expect(rich).toHaveLength(2);
    expect(rich[0]?.content).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "text", text: "Texte gras", marks: expect.arrayContaining([expect.objectContaining({ type: "bold" })]) }),
      expect.objectContaining({ type: "text", text: "italique", marks: expect.arrayContaining([expect.objectContaining({ type: "italic" })]) }),
    ]));
    expect(rich[1]?.content).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "text", text: "source", marks: expect.arrayContaining([expect.objectContaining({ type: "link", attrs: { href: "https://example.org/source" } })]) }),
    ]));

    const importedEditor = new Editor({ extensions: [StarterKit, Link, Footnote], content: restored });
    try {
      const imported = collectFootnotes(importedEditor);
      expect(imported).toHaveLength(1);
      expect(imported[0]?.noteContent).toHaveLength(2);
      const importedContent = imported[0]?.noteContent as Array<Record<string, any>> | null | undefined;
      expect(importedContent?.[0]?.["content"]).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: "text", text: "Texte gras", marks: expect.arrayContaining([expect.objectContaining({ type: "bold" })]) }),
      ]));
      expect(JSON.stringify(importedContent)).not.toContain('"text":""');
      expect(() => importedContent?.map(block => importedEditor.schema.nodeFromJSON(block))).not.toThrow();
    } finally {
      importedEditor.destroy();
    }
  });

  it("préserve les paragraphes et retours à la ligne d’une note Word importée", () => {
    const html = '<p><a href="#footnote-1"><sup>1</sup></a></p><ol><li id="footnote-1"><p>Première partie de la note.</p><p>Deuxième partie<br>suite de la note.</p><a href="#footnote-ref-1">↩</a></li></ol>';
    const restored = restoreMammothFootnotes(html);
    const doc = new DOMParser().parseFromString(restored, "text/html");
    expect(doc.querySelector<HTMLElement>("sup.footnote-ref")?.dataset["note"])
      .toBe("Première partie de la note.\nDeuxième partie\nsuite de la note.");
    expect(doc.querySelector("li#footnote-1")).toBeNull();
  });

  it("reconnaît les ancres Word historiques même si leur casse diffère", () => {
    const html = '<p><a href="#_FTN1"><sup>1</sup></a></p><ol><li id="footnote-1">1. Note importée depuis Word</li></ol>';
    const restored = restoreMammothFootnotes(html);
    const doc = new DOMParser().parseFromString(restored, "text/html");
    const reference = doc.querySelector<HTMLElement>("sup.footnote-ref");
    expect(reference?.dataset["fnNum"]).toBe("1");
    expect(reference?.dataset["note"]).toBe("Note importée depuis Word");
    expect(doc.querySelector("ol li#footnote-1")).toBeNull();
  });

  it("reconnaît les ancres Word encodées dans l’URL", () => {
    const html = '<p><a href="#%5FFTN1"><sup>1</sup></a></p><ol><li id="footnote-1">1. Note encodée</li></ol>';
    const restored = restoreMammothFootnotes(html);
    const doc = new DOMParser().parseFromString(restored, "text/html");
    expect(doc.querySelector<HTMLElement>("sup.footnote-ref")?.dataset["note"]).toBe("Note encodée");
    expect(doc.querySelector("ol li#footnote-1")).toBeNull();
  });

  it("conserve le numéro de départ d’un document Word sans réglage explicite", () => {
    const html = '<p><a href="#footnote-5"><sup>5</sup></a></p><ol><li id="footnote-5">5. Note cinq</li></ol>';
    const restored = restoreMammothFootnotes(html);
    const doc = new DOMParser().parseFromString(restored, "text/html");
    const reference = doc.querySelector<HTMLElement>("sup.footnote-ref");
    expect(reference?.dataset["fnNum"]).toBe("5");
    expect(reference?.dataset["fnStart"]).toBe("5");
    expect(reference?.textContent).toBe("5");
  });

  it("restaure des numéros séquentiels uniques au format choisi lors de l’import Word", () => {
    const html = '<p><sup><a href="#footnote-1">1</a></sup> et <sup><a href="#footnote-2">2</a></sup></p><ol><li id="footnote-1">1. Première note<a href="#footnote-ref-1">↩</a></li><li id="footnote-2">2. Deuxième note<a href="#footnote-ref-2">↩</a></li></ol>';
    const restored = restoreMammothFootnotes(html, {
      footnoteNumberFormat: "roman",
      footnoteStartAt: 5,
      footnoteSeparator: "dotted",
    });
    const doc = new DOMParser().parseFromString(restored, "text/html");
    const references = Array.from(doc.querySelectorAll<HTMLElement>("sup.footnote-ref"));
    expect(references.map(reference => reference.dataset["fnNum"])).toEqual(["5", "6"]);
    expect(references.map(reference => reference.textContent)).toEqual(["v", "vi"]);
    expect(references.map(reference => reference.id)).toEqual(["fnref-mammoth-1-0", "fnref-mammoth-2-1"]);
    expect(references.every(reference => reference.dataset["fnSeparator"] === "dotted")).toBe(true);
  });

  it("modifie une note riche sans perdre ses paragraphes ni ses marques", () => {
    const e = makeEditor();
    insertFootnote(e, "Ancienne note");
    const item = collectFootnotes(e)[0];
    expect(item).toBeDefined();
    const content = [{
      type: "paragraph",
      attrs: { styleId: "Notedebasdepage", lang: "fr-FR", fontSize: "10pt" },
      content: [{ type: "text", text: "Texte riche", marks: [{ type: "bold" }, { type: "italic" }] }],
    }];
    updateFootnoteContent(e, item!.pos, "Texte riche", content);
    const updated = collectFootnotes(e)[0];
    expect(updated?.note).toBe("Texte riche");
    expect(updated?.noteContent).toEqual(content);
  });

  it("préserve les attributs distincts de chaque paragraphe et transmet ceux du dernier aux nouveaux paragraphes", () => {
    const previous = [
      { type: "paragraph", attrs: { styleId: "NoteCorps", lang: "fr-FR", fontSize: "9pt" } },
      { type: "paragraph", attrs: { styleId: "NoteSuite", lang: "en-US", fontSize: "10pt" } },
    ];
    const parsed = [
      { type: "paragraph", attrs: { textAlign: "left" } },
      { type: "paragraph", attrs: { textAlign: "right" } },
      { type: "paragraph", attrs: {} },
    ];
    expect(preserveFootnoteParagraphAttributes(parsed, previous)).toEqual([
      { type: "paragraph", attrs: { styleId: "NoteCorps", lang: "fr-FR", fontSize: "9pt", textAlign: "left" } },
      { type: "paragraph", attrs: { styleId: "NoteSuite", lang: "en-US", fontSize: "10pt", textAlign: "right" } },
      { type: "paragraph", attrs: { styleId: "NoteSuite", lang: "en-US", fontSize: "10pt" } },
    ]);
  });

  it("conserve le contenu riche des notes après sérialisation et réouverture du document", () => {
    const e = makeEditor();
    insertFootnote(e, "Ancienne note");
    const item = collectFootnotes(e)[0];
    expect(item).toBeDefined();
    const content = [
      { type: "paragraph", attrs: { textAlign: "left" }, content: [
        { type: "text", text: "Texte en gras", marks: [{ type: "bold" }] },
      ] },
      { type: "paragraph", attrs: { textAlign: "right" }, content: [
        { type: "text", text: "Deuxième paragraphe", marks: [{ type: "italic" }] },
      ] },
    ];
    updateFootnoteContent(e, item!.pos, "Texte en gras\nDeuxième paragraphe", content);
    const reopened = new Editor({ extensions: [StarterKit, Footnote], content: e.getHTML() });
    try {
      expect(collectFootnotes(reopened)[0]?.noteContent).toEqual(content);
      expect(collectFootnotes(reopened)[0]?.note).toBe("Texte en gras\nDeuxième paragraphe");
    } finally {
      reopened.destroy();
    }
  });

});
describe("intégrité du contenu des notes importées", () => {
  it("conserve le rendu riche lorsque tous les caractères du texte source sont présents", () => {
    expect(isFootnoteRichContentComplete("Référence juridique et auteur.", "Référence juridique et auteur.")).toBe(true);
    expect(isFootnoteRichContentComplete("Référence\n juridique et auteur.", "Référence juridique et auteur.")).toBe(true);
  });

  it("bascule vers le texte OOXML complet lorsqu'une partie manque dans le contenu riche", () => {
    expect(isFootnoteRichContentComplete("Référence juridique.", "Référence juridique et auteur.")).toBe(false);
    expect(isFootnoteRichContentComplete("", "Contenu intégral de la note.")).toBe(false);
  });
});


describe("références Word hors zones de texte", () => {
  it("associe les appels de notes de bas de page au paragraphe principal, pas à une zone de texte homonyme", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:pict><w:txbxContent>
            <w:p><w:r><w:t>Texte identique</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>
          </w:txbxContent></w:pict></w:r></w:p>
          <w:p><w:r><w:t>Texte identique</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>
        </w:body>
      </w:document>`);
    zip.file("word/footnotes.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>
        <w:footnote w:id="1"><w:p><w:r><w:t>Note de la zone de texte</w:t></w:r></w:p></w:footnote>
        <w:footnote w:id="2"><w:p><w:r><w:t>Note du corps principal</w:t></w:r></w:p></w:footnote>
      </w:footnotes>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxFootnotes("<p>Texte identique</p>", buffer);
    const doc = new DOMParser().parseFromString(restored, "text/html");
    expect(doc.querySelector("sup.footnote-ref")?.getAttribute("data-note")).toBe("Note du corps principal");
    expect(doc.querySelector("sup.footnote-ref")?.getAttribute("data-fn-num")).toBe("2");
  });

  it("associe les appels de notes de fin au paragraphe principal, pas à une zone de texte homonyme", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:pict><w:txbxContent>
            <w:p><w:r><w:t>Texte identique</w:t></w:r><w:r><w:endnoteReference w:id="1"/></w:r></w:p>
          </w:txbxContent></w:pict></w:r></w:p>
          <w:p><w:r><w:t>Texte identique</w:t></w:r><w:r><w:endnoteReference w:id="2"/></w:r></w:p>
        </w:body>
      </w:document>`);
    zip.file("word/endnotes.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:endnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:endnote w:id="1"><w:p><w:r><w:t>Note de fin de la zone de texte</w:t></w:r></w:p></w:endnote>
        <w:endnote w:id="2"><w:p><w:r><w:t>Note de fin du corps principal</w:t></w:r></w:p></w:endnote>
      </w:endnotes>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxEndnotes("<p>Texte identique</p>", buffer);
    const doc = new DOMParser().parseFromString(restored, "text/html");
    expect(doc.querySelector('a[href="#endnote-2"]')).not.toBeNull();
    expect(doc.querySelector('a[href="#endnote-1"]')).toBeNull();
    expect(doc.querySelector("#endnote-2")?.textContent).toContain("Note de fin du corps principal");
    const ids = Array.from(doc.querySelectorAll<HTMLElement>("[id]")).map(element => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    const backLink = doc.querySelector<HTMLAnchorElement>('a[aria-label="Retour au texte"]');
    const backTargetId = backLink?.getAttribute("href")?.slice(1);
    const backTarget = backTargetId ? doc.getElementById(backTargetId) : null;
    expect(backTarget?.closest("sup.endnote-ref")).not.toBeNull();
  });
});


describe("aller-retour DOCX des notes de fin natives", () => {
  it("convertit les renvois Word en nœuds Writer et réexporte word/endnotes.xml", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p><w:r><w:t>Texte principal</w:t></w:r><w:r><w:endnoteReference w:id="4"/></w:r></w:p></w:body>
      </w:document>`);
    zip.file("word/endnotes.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:endnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:endnote w:id="4"><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Contenu de la note de fin</w:t></w:r></w:p></w:endnote>
      </w:endnotes>`);
    const source = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxEndnotes("<p>Texte principal</p>", source);
    const normalized = normalizeWriterDocumentHtml(sanitizeDocumentHtml(restored));
    const imported = new Editor({ extensions: writerImportExtensions, content: normalized });
    try {
      const endnoteNode: any[] = [];
      imported.state.doc.descendants(node => { if (node.type.name === "endnote") endnoteNode.push(node.toJSON()); });
      expect(endnoteNode).toHaveLength(1);
      expect(endnoteNode[0]?.attrs?.number).toBe(4);
      expect(endnoteNode[0]?.attrs?.noteContent?.[0]?.content?.[0]?.text).toBe("Contenu de la note de fin");
      // Le nœud de renvoi ne suffit pas : le corps des notes de fin doit aussi
      // survivre au parsing et rester visible dans le document.
      expect(imported.getText()).toContain("Notes de fin");
      expect(imported.getText()).toContain("Contenu de la note de fin");
      expect(imported.getHTML()).toContain("Contenu de la note de fin");
      const saved = serializeWriterDraft(imported.getJSON(), { format: "A4" });
      const reopened = new Editor({ extensions: writerImportExtensions, content: parseWriterDraft(saved).document as any });
      try {
        const reopenedNotes: any[] = [];
        reopened.state.doc.descendants(node => { if (node.type.name === "endnote") reopenedNotes.push(node.toJSON()); });
        expect(reopenedNotes[0]?.attrs?.noteContent).toEqual(endnoteNode[0]?.attrs?.noteContent);
        const exported = await JSZip.loadAsync(buildDocxBytes(reopened.getJSON()));
        const documentXml = await exported.file("word/document.xml")!.async("string");
        const endnotesXml = await exported.file("word/endnotes.xml")!.async("string");
        const relationships = await exported.file("word/_rels/document.xml.rels")!.async("string");
        const contentTypes = await exported.file("[Content_Types].xml")!.async("string");
        expect(documentXml).toContain('<w:endnoteReference w:id="4"/>');
        expect(documentXml).not.toContain("Notes de fin");
        expect(endnotesXml).toContain('<w:endnote w:id="4">');
        expect(endnotesXml).toContain("<w:endnoteRef/>");
        expect(endnotesXml).toContain("Contenu de la note de fin");
        expect(relationships).toContain('Target="endnotes.xml"');
        expect(contentTypes).toContain("/word/endnotes.xml");
      } finally { reopened.destroy(); }
    } finally { imported.destroy(); }
  });
});

describe("aller-retour DOCX des notes riches", () => {
  it("préserve le contenu structuré, le gras et l’alignement après export puis réimport", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "paragraph", content: [
        { type: "text", text: "Texte avant " },
        { type: "footnote", attrs: { number: 7, note: "Contenu de secours", noteContent: [{
          type: "paragraph",
          attrs: { textAlign: "right", fontFamily: "Arial", fontSize: "10pt" },
          content: [{ type: "text", text: "Note riche réimportée", marks: [{ type: "bold" }] }],
        }] } },
        { type: "text", text: " texte après." },
      ] }],
    });
    const converted = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    const restored = await restoreDocxFootnotes(converted.value, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    const safe = sanitizeDocumentHtml(restored);
    const normalized = normalizeWriterDocumentHtml(safe);
    const imported = new Editor({ extensions: [StarterKit, Footnote], content: normalized });
    try {
      const notes = collectFootnotes(imported);
      expect(notes).toHaveLength(1);
      expect(notes[0]?.number).toBe(7);
      const saved = serializeWriterDraft(imported.getJSON(), { format: "A4" });
      const reopened = new Editor({ extensions: [StarterKit, Footnote], content: parseWriterDraft(saved).document as any });
      try {
        expect(collectFootnotes(reopened)[0]?.noteContent).toEqual(notes[0]?.noteContent);
      } finally { reopened.destroy(); }
      expect(notes[0]?.noteContent).toEqual(expect.arrayContaining([
        expect.objectContaining({
          type: "paragraph",
          attrs: expect.objectContaining({ textAlign: "right" }),
          content: expect.arrayContaining([
            expect.objectContaining({
              type: "text",
              text: "Note riche réimportée",
              marks: expect.arrayContaining([expect.objectContaining({ type: "bold" })]),
            }),
          ]),
        }),
      ]));
    } finally { imported.destroy(); }
  });
});
describe("chaîne complète d'import des notes de bas de page", () => {
  it("conserve les appels et le contenu des notes après restauration OOXML, nettoyage et parsing Writer", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Phrase avec note</w:t></w:r><w:r><w:footnoteReference w:id="4"/></w:r></w:p>
    </w:body></w:document>`);
    zip.file("word/footnotes.xml", `<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>
      <w:footnote w:id="4"><w:p><w:r><w:t>Note complète à conserver.</w:t></w:r></w:p></w:footnote>
    </w:footnotes>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxFootnotes("<p>Phrase avec note</p>", buffer);
    const safe = sanitizeDocumentHtml(restored);
    const normalized = normalizeWriterDocumentHtml(safe);
    const imported = new Editor({ extensions: [StarterKit, Footnote], content: normalized });
    try {
      const notes = collectFootnotes(imported);
      expect(notes).toHaveLength(1);
      expect(notes[0]?.number).toBe(4);
      expect(notes[0]?.note).toBe("Note complète à conserver.");
      expect(imported.getHTML()).toContain('href="#fn-docx-4-0"');
    } finally {
      imported.destroy();
    }
  });
});

describe("ancres des notes et références après parsing ProseMirror", () => {
  it("conserve les cibles des notes de fin et les liens de retour dans l'éditeur", async () => {
    const zip = new JSZip();
    zip.file("word/endnotes.xml", `<w:endnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:endnote w:id="7"><w:p><w:r><w:t>Référence bibliographique complète.</w:t></w:r></w:p></w:endnote>
    </w:endnotes>`);
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Consulter la référence</w:t></w:r><w:r><w:endnoteReference w:id="7"/></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxEndnotes("<p>Consulter la référence</p>", buffer);
    const safeHtml = sanitizeDocumentHtml(html);
    const normalizedHtml = normalizeWriterDocumentHtml(safeHtml);
    const imported = new Editor({ extensions: [StarterKit, Endnote, Bookmark], content: normalizedHtml });
    try {
      const endnoteNodes: Array<{ attrs: Record<string, unknown> }> = [];
      imported.state.doc.descendants(node => { if (node.type.name === "endnote") endnoteNodes.push({ attrs: node.attrs as Record<string, unknown> }); });
      expect(endnoteNodes).toHaveLength(1);
      expect(endnoteNodes[0]?.attrs["number"]).toBe(7);
      expect(endnoteNodes[0]?.attrs["note"]).toBe("Référence bibliographique complète.");
      expect(endnoteNodes[0]?.attrs["noteContent"]).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: "paragraph", content: expect.arrayContaining([expect.objectContaining({ type: "text", text: "Référence bibliographique complète." })]) }),
      ]));
      const target = imported.view.dom.querySelector<HTMLElement>('[data-bookmark="endnote-7"]');
      const reference = imported.view.dom.querySelector<HTMLAnchorElement>('a[href="#endnote-7"]');
      const backLink = imported.view.dom.querySelector<HTMLAnchorElement>('a[href^="#endnote-ref-7"]');
      expect(target?.id).toBe("endnote-7");
      expect(reference).not.toBeNull();
      expect(backLink).not.toBeNull();
      expect(imported.view.dom.querySelector(backLink?.getAttribute("href") || "___")).not.toBeNull();
      expect(imported.view.dom.textContent).toContain("Référence bibliographique complète.");
    } finally {
      imported.destroy();
    }
  });
});


describe("import DOCX de bout en bout avec notes de fin", () => {
  it("restaure les renvois et le contenu riche des notes de fin via le véritable importeur", async () => {
    const zip = new JSZip();
    zip.file("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/endnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml"/></Types>');
    zip.file("_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    zip.file("word/document.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:r><w:t>Voir la référence</w:t></w:r><w:r><w:endnoteReference w:id="7"/></w:r></w:p>' +
      '<w:sectPr/></w:body></w:document>');
    zip.file("word/endnotes.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:endnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:endnote w:id="7"><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Référence bibliographique complète.</w:t></w:r></w:p></w:endnote>' +
      '</w:endnotes>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const file = { name: "notes-fin.docx", size: buffer.byteLength, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", arrayBuffer: async () => buffer } as File;

    const imported = await importDocumentFile(file);
    const normalized = normalizeWriterDocumentHtml(sanitizeDocumentHtml(imported.html));
    const editor = new Editor({ extensions: writerImportExtensions, content: normalized });
    try {
      const endnotes: Array<Record<string, any>> = [];
      editor.state.doc.descendants(node => {
        if (node.type.name === "endnote") endnotes.push(node.toJSON());
      });
      expect(endnotes).toHaveLength(1);
      const endnoteAttrs = endnotes[0]?.["attrs"] as Record<string, any> | undefined;
      expect(endnoteAttrs?.["number"]).toBe(7);
      expect(endnoteAttrs?.["note"]).toBe("Référence bibliographique complète.");
      expect(endnoteAttrs?.["noteContent"]?.[0]?.["attrs"]?.["textAlign"]).toBe("right");
      expect(endnoteAttrs?.["noteContent"]?.[0]?.["content"]?.[0]?.["marks"]).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: "bold" }),
      ]));
      expect(editor.getText()).toContain("Notes de fin");
      expect(editor.getText()).toContain("Référence bibliographique complète.");
      expect((editor.getText().match(/Référence bibliographique complète\./g) || []).length).toBe(1);
    } finally {
      editor.destroy();
    }
  });
});

describe("import DOCX de bout en bout avec notes de bas de page", () => {
  it("récupère les notes OOXML via le véritable importeur, puis les conserve dans le schéma multipage Writer", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "paragraph",
        content: [
          { type: "text", text: "Texte du document avec une note " },
          { type: "footnote", attrs: {
            number: 3,
            note: "Texte de secours",
            noteContent: [{
              type: "paragraph",
              attrs: { textAlign: "right" },
              content: [{ type: "text", text: "Note importée par la chaîne complète", marks: [{ type: "bold" }] }],
            }],
          } },
        ],
      }],
    });
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const file = {
      name: "note-complete.docx",
      size: buffer.byteLength,
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      arrayBuffer: async () => buffer,
    } as File;

    const imported = await importDocumentFile(file);
    const parsed = new DOMParser().parseFromString(imported.html, "text/html");
    const reference = parsed.querySelector<HTMLElement>("sup.footnote-ref");
    expect(reference?.dataset["note"]).toBe("Note importée par la chaîne complète");
    expect(reference?.dataset["noteContent"]).toContain("Note importée par la chaîne complète");

    const normalized = normalizeWriterDocumentHtml(sanitizeDocumentHtml(imported.html));
    const editor = new Editor({
      extensions: [
        StarterKit.configure({ document: false, orderedList: false }),
        WriterDocument,
        WriterPageNode,
        Footnote,
        Bookmark,
      ],
      content: normalized,
    });
    try {
      const notes = collectFootnotes(editor);
      expect(notes).toHaveLength(1);
      expect(notes[0]?.number).toBe(1);
      expect(notes[0]?.note).toBe("Note importée par la chaîne complète");
      expect(notes[0]?.noteContent).toEqual(expect.arrayContaining([
        expect.objectContaining({
          type: "paragraph",
          attrs: expect.objectContaining({ textAlign: "right" }),
          content: expect.arrayContaining([
            expect.objectContaining({
              type: "text",
              text: "Note importée par la chaîne complète",
              marks: expect.arrayContaining([expect.objectContaining({ type: "bold" })]),
            }),
          ]),
        }),
      ]));
    } finally {
      editor.destroy();
    }
  });
});


describe("références croisées DOCX de bout en bout", () => {
  it("conserve les signets et les champs REF après importation, normalisation multipage et sérialisation Writer", async () => {
    const zip = new JSZip();
    zip.file("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    zip.file("_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    zip.file("word/document.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:bookmarkStart w:id="7" w:name="ChapitreCible"/><w:r><w:t>Chapitre cible</w:t></w:r><w:bookmarkEnd w:id="7"/></w:p>' +
      '<w:p><w:r><w:t>Voir le chapitre </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
      '<w:r><w:instrText xml:space="preserve"> REF ChapitreCible \\\\h </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>' +
      '<w:sectPr/></w:body></w:document>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const file = { name: "references.docx", size: buffer.byteLength, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", arrayBuffer: async () => buffer } as File;

    const imported = await importDocumentFile(file);
    const importedDom = new DOMParser().parseFromString(imported.html, "text/html");
    const importedBookmark = importedDom.querySelector<HTMLElement>('span[data-bookmark="ChapitreCible"]');
    const importedReference = importedDom.querySelector<HTMLAnchorElement>("a[data-writer-cross-reference]");
    expect(importedBookmark?.id).toMatch(/^ChapitreCible(?:-writer-7)?$/);
    expect(importedReference?.textContent).toBe("1");
    expect(importedReference?.getAttribute("href")).toBe("#" + importedBookmark?.id);

    const normalized = normalizeWriterDocumentHtml(sanitizeDocumentHtml(imported.html));
    const editor = new Editor({
      extensions: [StarterKit.configure({ document: false, orderedList: false, link: false }), Link, WriterDocument, WriterPageNode, Bookmark],
      content: normalized,
    });
    try {
      expect(findBookmarkRange(editor, "ChapitreCible")).not.toBeNull();
      const serialized = new DOMParser().parseFromString(editor.getHTML(), "text/html");
      const serializedBookmark = serialized.querySelector<HTMLElement>('span[data-bookmark="ChapitreCible"]');
      const serializedReference = serialized.querySelector<HTMLAnchorElement>('a[href]');
      expect(serializedBookmark?.id).toBe(importedBookmark?.id);
      expect(serializedReference?.getAttribute("href")).toBe("#" + serializedBookmark?.id);
      expect(serializedReference?.textContent).toBe("1");
    } finally {
      editor.destroy();
    }
  });
});


describe("identifiants OOXML indépendants du numéro visible", () => {
  it("conserve les numéros répétés tout en attribuant des w:id uniques à l'export DOCX", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [
        { type: "paragraph", content: [
          { type: "text", text: "Section 1 " },
          { type: "footnote", attrs: { number: 1, note: "Première note" } },
        ] },
        { type: "paragraph", content: [
          { type: "text", text: "Section 2 " },
          { type: "footnote", attrs: { number: 1, note: "Deuxième note" } },
        ] },
      ],
    });
    const zip = await JSZip.loadAsync(bytes);
    const documentXml = await zip.file("word/document.xml")!.async("string");
    const footnotesXml = await zip.file("word/footnotes.xml")!.async("string");
    expect(documentXml.match(/<w:footnoteReference w:id="\d+"\/>/g)).toEqual([
      '<w:footnoteReference w:id="1"/>',
      '<w:footnoteReference w:id="2"/>',
    ]);
    expect(footnotesXml).toContain('<w:footnote w:id="1">');
    expect(footnotesXml).toContain('<w:footnote w:id="2">');
    expect(footnotesXml).toContain("Première note");
    expect(footnotesXml).toContain("Deuxième note");
  });
});


describe("identité interne des notes importées", () => {
  it("distingue deux notes qui partagent le même numéro visible", () => {
    const e = new Editor({
      extensions: [StarterKit, Footnote],
      content: '<p>Premier appel <sup class="footnote-ref" id="fnref-docx-1-0" data-fn-id="docx-1-0" data-fn-docx-id="1" data-fn-num="1" data-note="Première note"><a href="#fn-docx-1-0">1</a></sup></p><p>Second appel <sup class="footnote-ref" id="fnref-docx-2-1" data-fn-id="docx-2-1" data-fn-docx-id="2" data-fn-num="1" data-note="Deuxième note"><a href="#fn-docx-2-1">1</a></sup></p>',
    });
    try {
      const notes = collectFootnotes(e);
      expect(notes.map(note => note.number)).toEqual([1, 1]);
      expect(notes.map(note => note.id)).toEqual(["docx-1-0", "docx-2-1"]);
      const rendered = new DOMParser().parseFromString(e.getHTML(), "text/html");
      expect(rendered.querySelectorAll('sup[data-fn-num="1"]')).toHaveLength(2);
      expect(rendered.querySelectorAll('a[href="#fn-docx-1-0"], a[href="#fn-docx-2-1"]')).toHaveLength(2);
    } finally {
      e.destroy();
    }
  });
  it("associe les notes à leur identifiant même lorsque leur numéro visible est identique", () => {
    const pages = resolveWriterFootnotePageIndicesInOrder([
      { kind: "page" },
      { kind: "footnote", id: "docx-11-0", number: 1 },
      { kind: "page" },
      { kind: "footnote", id: "docx-12-1", number: 1 },
    ], 2);
    expect(pages.get("docx-11-0")).toBe(0);
    expect(pages.get("docx-12-1")).toBe(1);
    expect(pages.size).toBe(2);
  });

});


describe("navigation des appels de notes de bas de page", () => {
  it("défile jusqu'à la note de la couche papier sans dépendre d'une ancre dans ProseMirror", () => {
    const root = document.createElement("div");
    const note = document.createElement("section");
    note.id = "fn-docx-4-0";
    const scrollIntoView = vi.fn();
    note.scrollIntoView = scrollIntoView;
    root.append(note);
    expect(scrollToWriterFootnote(root, "#fn-docx-4-0")).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "smooth" });
  });

  it("décode les identifiants et ne détourne pas les liens externes ou les notes absentes", () => {
    const root = document.createElement("div");
    const note = document.createElement("section");
    note.id = "fn-note avec espace";
    note.scrollIntoView = vi.fn();
    root.append(note);
    expect(scrollToWriterFootnote(root, "#fn-note%20avec%20espace")).toBe(true);
    expect(scrollToWriterFootnote(root, "https://example.com")).toBe(false);
    expect(scrollToWriterFootnote(root, "#fn-absente")).toBe(false);
    expect(scrollToWriterFootnote(root, "#%E0%A4%A")).toBe(false);
  });
});
