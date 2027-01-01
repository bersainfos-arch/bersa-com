import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { importDocumentFile, restoreDocxDirectFormatting, restoreDocxFootnotes, sanitizeDocumentHtml } from "@/lib/document-import";
import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { WriterPageNode } from "@/lib/writer-page-node";
import { normalizeWriterDocumentHtml } from "@/lib/writer-document-html-migration";
import { buildDocxBytes } from "@/lib/docx-export";

const WriterDocument = Node.create({ name: "doc", topNode: true, content: "writerPage+" });

describe("correspondance du texte Word avec les tabulations et retours à la ligne", () => {
  it("restaure les styles du paragraphe et des runs après des éléments OOXML séparés", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p>
          <w:pPr><w:jc w:val="center"/></w:pPr>
          <w:r><w:t>Avant</w:t></w:r>
          <w:r><w:tab/></w:r>
          <w:r><w:t>Après</w:t></w:r>
          <w:r><w:rPr><w:color w:val="FF0000"/></w:rPr><w:br/></w:r>
          <w:r><w:rPr><w:b/></w:rPr><w:t>Fin</w:t></w:r>
        </w:p></w:body>
      </w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting("<p>Avant\tAprès<br>Fin</p>", bytes);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const paragraph = parsed.querySelector<HTMLElement>("p");
    const finalRun = Array.from(parsed.querySelectorAll<HTMLElement>("[data-word-run='true']"))
      .find(run => run.textContent === "Fin");

    expect(paragraph?.style.textAlign).toBe("center");
    expect(finalRun?.style.fontWeight).toBe("700");
    const styledBreak = parsed.querySelector<HTMLElement>("[data-word-run='true'] br");
    expect(styledBreak?.parentElement?.style.color).toBe("rgb(255, 0, 0)");
    expect(paragraph?.textContent).toContain("Avant");
    expect(paragraph?.textContent).toContain("Après");
    expect(paragraph?.textContent).toContain("Fin");
  });
  it("importe les paragraphes, marques, tabulations et hyperliens des notes Word", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p><w:r><w:t>Corps du mémoire</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p></w:body>
      </w:document>`);
    zip.file("word/footnotes.xml", `<?xml version="1.0"?>
      <w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <w:footnote w:id="1">
          <w:p><w:pPr><w:pStyle w:val="Notedebasdepage"/><w:rPr><w:rFonts w:cs="Times New Roman"/><w:lang w:val="fr-FR"/></w:rPr></w:pPr>
            <w:r><w:footnoteRef/></w:r>
            <w:r><w:rPr><w:b/><w:rFonts w:ascii="Times New Roman"/><w:sz w:val="20"/></w:rPr><w:t>Texte gras</w:t></w:r>
            <w:r><w:rPr><w:i/></w:rPr><w:t> et italique</w:t></w:r>
            <w:r><w:tab/></w:r>
            <w:hyperlink r:id="rId1"><w:r><w:t>source</w:t></w:r></w:hyperlink>
          </w:p>
          <w:p><w:r><w:t>Deuxième paragraphe</w:t></w:r></w:p>
        </w:footnote>
      </w:footnotes>`);
    zip.file("word/styles.xml", `<?xml version="1.0"?>\n      <w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="Notedebasdepage"><w:rPr><w:sz w:val="20"/></w:rPr></w:style></w:styles>`);
    zip.file("word/_rels/footnotes.xml.rels", `<?xml version="1.0"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.org/note" TargetMode="External"/>
      </Relationships>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxFootnotes('<p>Corps du mémoire<a href="#footnote-1">1</a></p>', bytes);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const marker = parsed.querySelector("sup.footnote-ref");
    const content = JSON.parse(marker?.getAttribute("data-note-content") || "[]");

    expect(content).toHaveLength(2);
    expect(content[0]?.attrs).toMatchObject({ styleId: "Notedebasdepage", lang: "fr-FR", fontFamily: "Times New Roman", fontSize: "10pt" });
    expect(content[0]?.content?.some((node: { text?: string }) => node.text === "\t")).toBe(true);
    expect(content[0]?.content?.some((node: { marks?: Array<{ type: string }> }) =>
      node.marks?.some(mark => mark.type === "bold"))).toBe(true);
    expect(content[0]?.content?.some((node: { marks?: Array<{ type: string; attrs?: { fontFamily?: string; fontSize?: string } }> }) =>
      node.marks?.some(mark => mark.type === "textStyle" && mark.attrs?.fontFamily === "Times New Roman" && mark.attrs?.fontSize === "10pt"))).toBe(true);
    expect(content[0]?.content?.some((node: { marks?: Array<{ type: string; attrs?: { href?: string } }> }) =>
      node.marks?.some(mark => mark.type === "link" && mark.attrs?.href === "https://example.org/note"))).toBe(true);
    expect(content[1]?.content?.[0]?.text).toBe("Deuxième paragraphe");
  });

});


describe("retours à la ligne DOCX de bout en bout", () => {
  it("conserve les tabulations et les sauts de ligne OOXML après importation et parsing multipage Writer", async () => {
    const zip = new JSZip();
    zip.file("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    zip.file("_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    zip.file("word/document.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:r><w:t>Avant</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>Après</w:t></w:r>' +
      '<w:r><w:br/></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>Fin</w:t></w:r></w:p>' +
      '<w:sectPr/></w:body></w:document>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const file = { name: "retours-ligne.docx", size: buffer.byteLength, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", arrayBuffer: async () => buffer } as File;

    const imported = await importDocumentFile(file);
    const importedDom = new DOMParser().parseFromString(imported.html, "text/html");
    const importedParagraph = importedDom.querySelector("p");
    expect(importedParagraph?.textContent).toContain("Avant");
    expect(importedParagraph?.textContent).toContain("Après");
    expect(importedParagraph?.querySelector("br")).not.toBeNull();
    expect(importedParagraph?.textContent).toContain("\t");

    const normalized = normalizeWriterDocumentHtml(sanitizeDocumentHtml(imported.html));
    const editor = new Editor({
      extensions: [StarterKit.configure({ document: false, orderedList: false }), WriterDocument, WriterPageNode],
      content: { type: "doc", content: [{ type: "writerPage", content: [{ type: "paragraph" }] }] },
    });
    editor.commands.setContent(normalized, { parseOptions: { preserveWhitespace: "full" } });
    try {
      const serialized = new DOMParser().parseFromString(editor.getHTML(), "text/html");
      const paragraph = serialized.querySelector("p");
      expect(paragraph?.querySelector("br")).not.toBeNull();
      expect(paragraph?.textContent).toContain("Avant");
      expect(paragraph?.textContent).toContain("Après");
      expect(paragraph?.textContent).toContain("\t");
      expect(serialized.querySelector("strong")?.textContent).toBe("Fin");

      const exported = await buildDocxBytes(editor.getJSON());
      const exportedZip = await JSZip.loadAsync(exported);
      const exportedXml = await exportedZip.file("word/document.xml")?.async("string");
      expect(exportedXml).toContain("<w:tab/>");
      expect(exportedXml).toContain("<w:br/>");
      expect(exportedXml).toContain("Avant");
      expect(exportedXml).toContain("Après");
      expect(exportedXml).toContain("Fin");
    } finally {
      editor.destroy();
    }
  });
});

describe("espaces OOXML et correspondance des styles de runs", () => {
  it("conserve un run gras après des espaces Word normalisés par le convertisseur", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p>
          <w:r><w:t>mot</w:t></w:r>
          <w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">  suivant</w:t></w:r>
        </w:p></w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });

    // Mammoth peut réduire les deux espaces du run source à un seul dans le HTML.
    const html = await restoreDocxDirectFormatting("<p>mot suivant</p>", buffer);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const paragraph = parsed.querySelector("p");
    const boldRun = Array.from(parsed.querySelectorAll<HTMLElement>("[data-word-run='true']"))
      .find(run => (run.textContent || "").trim() === "suivant");

    expect(paragraph?.textContent).toBe("mot suivant");
    expect(boldRun?.textContent?.trim()).toBe("suivant");
    expect(boldRun?.style.fontWeight).toBe("700");
  });
});

describe("préservation structurelle des paragraphes vides DOCX", () => {
  it("recrée les paragraphes vides omis par le convertisseur même sans style vertical explicite", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>Premier paragraphe</w:t></w:r></w:p>
          <w:p/>
          <w:p><w:r><w:t>Deuxième paragraphe</w:t></w:r></w:p>
          <w:sectPr/>
        </w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    // Simule un convertisseur qui omet le paragraphe vide intermédiaire.
    const html = await restoreDocxDirectFormatting(
      "<p>Premier paragraphe</p><p>Deuxième paragraphe</p>",
      buffer,
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const paragraphs = Array.from(parsed.body.querySelectorAll("p"));

    expect(paragraphs).toHaveLength(3);
    expect(paragraphs[0]?.textContent).toBe("Premier paragraphe");
    expect(paragraphs[1]?.textContent).toBe("");
    expect(paragraphs[2]?.textContent).toBe("Deuxième paragraphe");
  });
});
