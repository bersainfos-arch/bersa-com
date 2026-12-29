import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { restoreDocxDirectFormatting, restoreDocxFootnotes } from "@/lib/document-import";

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
          <w:r><w:br/></w:r>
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
    zip.file("word/styles.xml", `<?xml version="1.0"?>\n      <w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="Notedebasdepage"><w:rPr><w:sz w:val="20"/></w:rPr></w:style></w:styles>`);\n    zip.file("word/_rels/footnotes.xml.rels", `<?xml version="1.0"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.org/note" TargetMode="External"/>
      </Relationships>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxFootnotes('<p>Corps du mémoire<a href="#footnote-1">1</a></p>', bytes);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const marker = parsed.querySelector("sup.footnote-ref");
    const content = JSON.parse(marker?.getAttribute("data-note-content") || "[]");

    expect(content).toHaveLength(2);\n    expect(content[0]?.attrs).toMatchObject({ styleId: "Notedebasdepage", lang: "fr-FR", fontFamily: "Times New Roman", fontSize: "10pt" });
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
