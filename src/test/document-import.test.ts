import { describe, expect, it } from "vitest";
import { attachSourceFileReference, preserveDocxPageBreaks, readDocxPageLayout } from "@/lib/document-import";

describe("importation fidèle des réglages et coupures de documents", () => {
  it("lit le format, l'orientation, les marges et la couleur de page d'un DOCX", () => {
    const xml = `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:background w:color="F3F4F6"/>
        <w:body><w:p><w:r><w:t>Texte</w:t></w:r></w:p>
          <w:sectPr><w:pgSz w:w="11906" w:h="16838" w:orient="portrait"/>
            <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
          </w:sectPr>
        </w:body>
      </w:document>`;
    expect(readDocxPageLayout(xml)).toEqual({
      format: "A4",
      orientation: "Portrait",
      margin: "Normales",
      pageColor: "#F3F4F6",
    });
  });

  it("reconnaît un document Letter en paysage avec marges étroites", () => {
    const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body><w:sectPr><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/>
      <w:pgMar w:left="720" w:right="720"/></w:sectPr></w:body></w:document>`;
    expect(readDocxPageLayout(xml)).toMatchObject({ format: "Letter", orientation: "Paysage", margin: "Étroites" });
  });

  it("réinjecte un saut de page Word explicite entre deux paragraphes HTML", () => {
    const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p><w:r><w:t>Avant</w:t><w:br w:type="page"/></w:r></w:p>
        <w:p><w:r><w:t>Après</w:t></w:r></w:p>
      </w:body></w:document>`;
    const html = "<p>Avant</p><p>Après</p>";
    const result = preserveDocxPageBreaks(html, xml);
    const parsed = new DOMParser().parseFromString(result, "text/html");
    expect(parsed.body.querySelector("p")?.textContent).toBe("Avant");
    expect(parsed.body.querySelector(".page-break")?.nextElementSibling?.textContent).toBe("Après");
  });

  it("respecte un saut de page avant un paragraphe", () => {
    const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p><w:r><w:t>Avant</w:t></w:r></w:p>
        <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Après</w:t></w:r></w:p>
      </w:body></w:document>`;
    const result = preserveDocxPageBreaks("<p>Avant</p><p>Après</p>", xml);
    const parsed = new DOMParser().parseFromString(result, "text/html");
    expect(parsed.body.querySelector(".page-break")?.nextElementSibling?.textContent).toBe("Après");
  });
});
