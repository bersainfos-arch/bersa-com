import { describe, it, expect } from "vitest";
import mammoth from "mammoth";
import JSZip from "jszip";
import { buildDocxBytes, crc32, estimateMarginTextLines } from "@/lib/docx-export";
import { buildWriterSectionLayout } from "@/lib/writer-layout";
import { readDocxLayout, restoreDocxImageDimensions, restoreDocxDirectFormatting, restoreDocxTableFormatting, restoreDocxNumbering, restoreDocxPageBreaks, restoreDocxTextBoxes, structureDocxSectionPages, docxSectionLayoutToWriterSettings, restoreMammothFootnotes, restoreMammothComments, restoreDocxEndnotes, sanitizeDocumentHtml, isOpenXmlWordFileName, importDocumentFile } from "@/lib/document-import";

const doc = { type: "doc", content: [
  { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Mémoire de fin d'études" }] },
  { type: "paragraph", content: [{ type: "text", text: "Texte en gras", marks: [{ type: "bold" }] }] },
  { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Point A" }] }] }] },
  { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Cellule" }] }] }] }] },
] };

describe("export DOCX des signets et références croisées", () => {
  it("écrit une cible de signet unique et un lien interne OOXML vers cette cible", async () => {
    const bytes = buildDocxBytes({ type: "doc", content: [
      { type: "heading", attrs: { level: 1 }, content: [
        { type: "text", text: "Chapitre un", marks: [{ type: "bookmark", attrs: { name: "HeadingOne", id: "HeadingOne" } }] },
      ] },
      { type: "paragraph", content: [
        { type: "text", text: "Voir chapitre un", marks: [{ type: "link", attrs: { href: "#HeadingOne" } }] },
      ] },
    ] });
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:bookmarkStart w:id="1" w:name="HeadingOne"/>');
    expect(xml).toContain('<w:bookmarkEnd w:id="1"/>');
    expect(xml).toContain('<w:hyperlink w:anchor="HeadingOne"');
    expect((xml.match(/w:name="HeadingOne"/g) || [])).toHaveLength(1);
  });
});

describe("restauration des styles Word OOXML", () => {
  it("associe les éléments imbriqués même lorsque leur texte se répète", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="9"/></w:numPr></w:pPr><w:r><w:t>Élément répété</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="9"/></w:numPr></w:pPr><w:r><w:t>Élément répété</w:t></w:r></w:p>' +
      '</w:body></w:document>');
    zip.file("word/numbering.xml", '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:abstractNum w:abstractNumId="5">' +
      '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/></w:lvl>' +
      '<w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="upperRoman"/></w:lvl>' +
      '</w:abstractNum><w:num w:numId="9"><w:abstractNumId w:val="5"/></w:num></w:numbering>');
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxNumbering(
      '<ol><li>Élément répété<ol><li>Élément répété</li></ol></li></ol>',
      bytes,
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const lists = Array.from(parsed.querySelectorAll("ol"));
    expect(lists[0]?.getAttribute("type")).toBe("a");
    expect(lists[1]?.getAttribute("type")).toBe("I");
    expect(parsed.querySelectorAll('[data-writer-numbering-restored="true"]')).toHaveLength(2);
    expect(parsed.querySelector('[data-writer-numbering-level="1"]')).not.toBeNull();
  });

  it("rétablit les styles alphabétiques et romains ainsi que le début de numérotation Word", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="7"/></w:numPr></w:pPr><w:r><w:t>Premier élément</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="8"/></w:numPr></w:pPr><w:r><w:t>Deuxième élément</w:t></w:r></w:p>' +
      '</w:body></w:document>');
    zip.file("word/numbering.xml", '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/></w:lvl></w:abstractNum>' +
      '<w:abstractNum w:abstractNumId="4"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperRoman"/></w:lvl></w:abstractNum>' +
      '<w:num w:numId="7"><w:abstractNumId w:val="3"/></w:num>' +
      '<w:num w:numId="8"><w:abstractNumId w:val="4"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="4"/></w:lvlOverride></w:num>' +
      '</w:numbering>');
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxNumbering(
      '<ol><li>Premier élément</li></ol><ol><li>Deuxième élément</li></ol>',
      bytes,
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const lists = Array.from(parsed.querySelectorAll("ol"));
    expect(lists[0]?.getAttribute("type")).toBe("a");
    expect(lists[1]?.getAttribute("type")).toBe("I");
    expect(lists[1]?.getAttribute("start")).toBe("4");
    expect(parsed.querySelectorAll('[data-writer-numbering-restored="true"]')).toHaveLength(2);
  });

  it("conserve simultanément le soulignement et le barré Word, y compris le double barré", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:r><w:rPr><w:u w:val="single"/><w:strike/></w:rPr><w:t>double format</w:t></w:r>' +
      '<w:r><w:rPr><w:dstrike/></w:rPr><w:t> double barré</w:t></w:r></w:p></w:body></w:document>');
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting("<p>double format double barré</p>", bytes);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const runs = Array.from(parsed.querySelectorAll<HTMLElement>("[data-word-run='true']"));
    const combined = runs.find(run => run.textContent === "double format");
    const double = runs.find(run => run.textContent === " double barré");
    expect(combined?.style.textDecorationLine).toContain("underline");
    expect(combined?.style.textDecorationLine).toContain("line-through");
    expect(double?.style.textDecorationLine).toContain("line-through");
    expect(double?.style.textDecorationStyle).toBe("double");
  });

  it("récupère les styles hérités et les propriétés directes des paragraphes et runs", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", '<?xml version="1.0"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:pPr><w:pStyle w:val="Body"/><w:spacing w:before="240" w:after="120"/></w:pPr>' +
      '<w:r><w:t>Texte </w:t></w:r>' +
      '<w:r><w:rPr><w:color w:val="FF0000"/><w:sz w:val="32"/><w:b/></w:rPr><w:t>rouge</w:t></w:r>' +
      '</w:p></w:body></w:document>');
    zip.file("word/styles.xml", '<?xml version="1.0"?>' +
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:style w:type="paragraph" w:styleId="Normal"><w:rPr><w:rFonts w:ascii="Arial"/><w:sz w:val="24"/><w:color w:val="0000FF"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Body"><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/></w:pPr></w:style>' +
      '</w:styles>');
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting("<p>Texte rouge</p>", bytes);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const paragraph = parsed.querySelector<HTMLElement>("p");
    const styledRuns = Array.from(parsed.querySelectorAll<HTMLElement>("[data-word-run='true']"));
    const styledRun = styledRuns.find(run => run.textContent === "rouge");
    const inheritedRun = styledRuns.find(run => run.textContent === "Texte ");
    expect(paragraph?.style.textAlign).toBe("center");
    expect(paragraph?.style.marginTop).toBe("12pt");
    expect(paragraph?.getAttribute("data-word-style")).toBe("Body");
    expect(styledRun?.textContent).toBe("rouge");
    expect(styledRun?.style.color).toBe("rgb(255, 0, 0)");
    expect(styledRun?.style.fontSize).toBe("16pt");
    expect(styledRun?.style.fontWeight).toBe("700");
    expect(inheritedRun?.style.color).toBe("rgb(0, 0, 255)");
    expect(inheritedRun?.style.fontFamily).toContain("Arial");
  });

  it("applique le style de paragraphe Word défini par défaut lorsqu'aucun pStyle n'est présent", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:r><w:t>Paragraphe normal</w:t></w:r></w:p></w:body></w:document>');
    zip.file("word/styles.xml", '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:color w:val="800080"/></w:rPr></w:style>' +
      '</w:styles>');
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting("<p>Paragraphe normal</p>", bytes);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    expect(parsed.querySelector("p")?.style.textAlign).toBe("center");
    expect(parsed.querySelector<HTMLElement>("[data-word-run='true']")?.style.color).toBe("rgb(128, 0, 128)");
  });

  it("respecte l'ordre des styles Word : style dérivé, style de caractère puis mise en forme directe", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:pPr><w:pStyle w:val="Body"/></w:pPr>' +
      '<w:r><w:t>hérité</w:t></w:r>' +
      '<w:r><w:rPr><w:rStyle w:val="StrongChar"/><w:color w:val="FF0000"/></w:rPr><w:t>direct</w:t></w:r>' +
      '</w:p></w:body></w:document>');
    zip.file("word/styles.xml", '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:style w:type="paragraph" w:styleId="Normal"><w:rPr><w:color w:val="0000FF"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Body"><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="00AA00"/></w:rPr></w:style>' +
      '<w:style w:type="character" w:styleId="BaseChar"><w:rPr><w:color w:val="FFAA00"/></w:rPr></w:style>' +
      '<w:style w:type="character" w:styleId="StrongChar"><w:basedOn w:val="BaseChar"/><w:rPr><w:b/></w:rPr></w:style>' +
      '</w:styles>');
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting('<p>héritédirect</p>', bytes);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const runs = Array.from(parsed.querySelectorAll<HTMLElement>("[data-word-run='true']"));
    expect(runs.find(run => run.textContent === "hérité")?.style.color).toBe("rgb(0, 170, 0)");
    const direct = runs.find(run => run.textContent === "direct");
    expect(direct?.style.color).toBe("rgb(255, 0, 0)");
    expect(direct?.style.fontWeight).toBe("700");
  });

  it("applique le style du paragraphe à l'intérieur d'une cellule, pas à toute la cellule", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:tbl><w:tr><w:tc><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>Cellule formatée</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
      '</w:body></w:document>');
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting('<table><tbody><tr><td><p>Cellule formatée</p></td></tr></tbody></table>', bytes);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    expect(parsed.querySelector("td")?.getAttribute("style")).toBeNull();
    expect(parsed.querySelector<HTMLElement>("td p")?.style.textAlign).toBe("center");
  });
});

describe("fidélité de la pagination Word à l'import", () => {
  it("ne crée pas de première page vide pour une section initiale portée par un paragraphe Word vide", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:pPr><w:sectPr><w:type w:val="nextPage"/></w:sectPr></w:pPr></w:p>
        <w:p><w:r><w:t>Le document commence ici</w:t></w:r></w:p>
        <w:sectPr/>
      </w:body></w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const withBreaks = await restoreDocxPageBreaks("<p>Le document commence ici</p>", bytes);
    const structured = await structureDocxSectionPages(withBreaks, bytes);
    const parsed = new DOMParser().parseFromString(structured, "text/html");
    const pages = Array.from(parsed.querySelectorAll("section[data-writer-page]"));

    expect(pages).toHaveLength(1);
    expect(pages[0]?.textContent).toContain("Le document commence ici");
    expect(parsed.querySelector(".page-break[data-section-start]")).toBeNull();
  });


  it("ne crée pas de première page vide lorsque le premier paragraphe porte pageBreakBefore", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Premier contenu</w:t></w:r></w:p>
        <w:p><w:r><w:t>Suite du document</w:t></w:r></w:p>
        <w:sectPr/>
      </w:body></w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxPageBreaks("<p>Premier contenu</p><p>Suite du document</p>", bytes);
    const structured = await structureDocxSectionPages(restored, bytes);
    const parsed = new DOMParser().parseFromString(structured, "text/html");

    expect(parsed.querySelectorAll("section[data-writer-page]")).toHaveLength(1);
    expect(parsed.querySelector(".page-break")).toBeNull();
    expect(parsed.body.textContent).toContain("Premier contenu");
    expect(parsed.body.textContent).toContain("Suite du document");
  });

  it.each([
    ["oddPage", 3],
    ["evenPage", 2],
  ] as const)("respecte le début de section Word %s sans décaler les pages", async (sectionType, expectedPages) => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:r><w:t>Première section</w:t></w:r><w:pPr><w:sectPr><w:type w:val="${sectionType}"/></w:sectPr></w:pPr></w:p>
        <w:p><w:r><w:t>Nouvelle section</w:t></w:r></w:p>
        <w:sectPr/>
      </w:body></w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxPageBreaks("<p>Première section</p><p>Nouvelle section</p>", bytes);
    const structured = await structureDocxSectionPages(restored, bytes);
    const parsed = new DOMParser().parseFromString(structured, "text/html");
    const pages = Array.from(parsed.querySelectorAll("section[data-writer-page]"));
    expect(pages).toHaveLength(expectedPages);
    expect(pages[0]?.textContent).toContain("Première section");
    expect(pages[expectedPages - 1]?.textContent).toContain("Nouvelle section");
    expect(pages.map(page => page.getAttribute("data-section-index"))).toEqual(
      sectionType === "oddPage" ? ["0", "0", "1"] : ["0", "1"],
    );
    if (sectionType === "oddPage") {
      expect(pages[1]?.textContent?.trim()).toBe("");
    }
  });

  it("conserve un saut de page Word porté par un paragraphe vide", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:r><w:t>Première page</w:t></w:r></w:p>
        <w:p><w:r><w:br w:type="page"/></w:r></w:p>
        <w:p><w:r><w:t>Deuxième page</w:t></w:r></w:p>
        <w:sectPr/>
      </w:body></w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxPageBreaks("<p>Première page</p><p>Deuxième page</p>", bytes);
    const structured = await structureDocxSectionPages(restored, bytes);
    const parsed = new DOMParser().parseFromString(structured, "text/html");
    const pages = Array.from(parsed.querySelectorAll("section[data-writer-page]"));

    expect(pages).toHaveLength(2);
    expect(pages[0]?.textContent).toContain("Première page");
    expect(pages[1]?.textContent).toContain("Deuxième page");
    expect(pages[0]?.getAttribute("data-page-settings")).toBeTruthy();
  });

  it("restaure les sauts de page explicites et les changements de section", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:r><w:t>Première page</w:t></w:r></w:p>
        <w:p><w:pPr><w:pageBreakBefore/><w:tabs><w:tab w:val="left" w:pos="1418"/></w:tabs><w:widowControl w:val="0"/></w:pPr><w:r><w:t>Deuxième page</w:t><w:lastRenderedPageBreak/></w:r></w:p>
        <w:p><w:r><w:t>Troisième page</w:t><w:br w:type="page"/></w:r></w:p>
        <w:p><w:pPr><w:sectPr><w:type w:val="nextPage"/></w:sectPr></w:pPr><w:r><w:t>Quatrième page</w:t></w:r></w:p>
        <w:sectPr/>
      </w:body></w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxPageBreaks(
      "<p>Première page</p><p>Deuxième page</p><p>Troisième page</p><p>Quatrième page</p>",
      bytes,
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const paragraphs = Array.from(parsed.querySelectorAll("p"));
    // lastRenderedPageBreak ne doit pas être transformé en saut manuel :
    // il dépend de l'ancienne pagination Word et doit être recalculé par Writer.
    expect(parsed.querySelectorAll(".page-break")).toHaveLength(3);
    expect(paragraphs[1]?.previousElementSibling?.classList.contains("page-break")).toBe(true);
    expect(paragraphs[1]?.getAttribute("data-tab-size")).toBe("2.5cm");
    expect(paragraphs[1]?.getAttribute("data-widow-control")).toBe("false");
    expect(paragraphs[1]?.nextElementSibling?.classList.contains("page-break")).toBe(false);
    expect(paragraphs[2]?.nextElementSibling?.classList.contains("page-break")).toBe(true);
    expect(paragraphs[3]?.nextElementSibling?.classList.contains("page-break")).toBe(true);
    expect(paragraphs.map(paragraph => paragraph.textContent)).toEqual([
      "Première page", "Deuxième page", "Troisième page", "Quatrième page",
    ]);
  });

  it("respecte les valeurs false explicites de pageBreakBefore dans les styles Word", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:x="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:r><w:t>Début</w:t></w:r></w:p>
        <w:p><w:pPr><w:pageBreakBefore x:val="0"/></w:pPr><w:r><w:t>Sans coupure zéro</w:t></w:r></w:p>
        <w:p><w:pPr><w:pageBreakBefore x:val="false"/></w:pPr><w:r><w:t>Sans coupure false</w:t></w:r></w:p>
        <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Avec coupure</w:t></w:r></w:p>
        <w:sectPr/>
      </w:body></w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxPageBreaks(
      "<p>Début</p><p>Sans coupure zéro</p><p>Sans coupure false</p><p>Avec coupure</p>",
      bytes,
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const paragraphs = Array.from(parsed.querySelectorAll("p"));
    expect(parsed.querySelectorAll(".page-break")).toHaveLength(1);
    expect(paragraphs[1]?.previousElementSibling?.classList.contains("page-break")).toBe(false);
    expect(paragraphs[2]?.previousElementSibling?.classList.contains("page-break")).toBe(false);
    expect(paragraphs[3]?.previousElementSibling?.classList.contains("page-break")).toBe(true);
  });
  it("résout les relations OOXML relatives qui remontent d'un dossier", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>
        <w:p><w:r><w:t>Corps</w:t></w:r></w:p>
        <w:sectPr><w:headerReference w:type="default" r:id="rIdHeader"/></w:sectPr>
      </w:body></w:document>`);
    zip.file("word/_rels/document.xml.rels", `<?xml version="1.0"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="../customXml/header.xml"/>
      </Relationships>`);
    zip.file("customXml/header.xml", `<?xml version="1.0"?>
      <w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>En-tête conservé</w:t></w:r></w:p></w:hdr>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const imported = await readDocxLayout(bytes);
    expect(imported?.headerText).toBe("En-tête conservé");
  });

  it("hérite de l'en-tête et du pied de page de la section précédente si la dernière section ne les redéfinit pas", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>
        <w:p><w:pPr><w:sectPr><w:headerReference w:type="default" r:id="rIdHeader"/><w:footerReference w:type="default" r:id="rIdFooter"/></w:sectPr></w:pPr><w:r><w:t>Première section</w:t></w:r></w:p>
        <w:p><w:r><w:t>Dernière section</w:t></w:r></w:p>
        <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
      </w:body></w:document>`);
    zip.file("word/_rels/document.xml.rels", `<?xml version="1.0"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>
        <Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
      </Relationships>`);
    zip.file("word/header1.xml", `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>En-tête hérité</w:t></w:r></w:p></w:hdr>`);
    zip.file("word/footer1.xml", `<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Pied hérité</w:t></w:r></w:p></w:ftr>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const imported = await readDocxLayout(bytes);
    expect(imported).toMatchObject({ headerText: "En-tête hérité", footerText: "Pied hérité" });
  });

  it("conserve la géométrie de la section intermédiaire et lit la section finale", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:pPr><w:sectPr><w:type w:val="oddPage"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="720" w:right="900" w:bottom="720" w:left="900" w:header="360" w:footer="360" w:gutter="0"/><w:cols w:num="2" w:space="360"/></w:sectPr></w:pPr><w:r><w:t>Première section</w:t></w:r></w:p>
        <w:p><w:r><w:t>Section suivante</w:t></w:r></w:p>
        <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/><w:cols w:num="8" w:space="240"/></w:sectPr>
      </w:body></w:document>`);
    zip.file("word/_rels/document.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>');
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const imported = await readDocxLayout(bytes);
    const html = await restoreDocxPageBreaks("<p>Première section</p><p>Section suivante</p>", bytes);
    const marker = new DOMParser().parseFromString(html, "text/html").querySelector(".section-break");
    expect(imported?.format).toBe("A4");
    expect(imported?.columns).toBe(8);
    expect(marker?.getAttribute("data-section-layout")).toContain('"type":"oddPage"');
    expect(marker?.getAttribute("data-section-layout")).toContain('"width":"12240"');
    expect(marker?.getAttribute("data-section-layout")).toContain('"columns":"2"');
  });
});

describe("sections Word continues", () => {
  it("importe une frontière continue sans la transformer en saut de page", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:pPr><w:sectPr><w:type w:val="continuous"/><w:pgSz w:w="12240" w:h="15840"/><w:cols w:num="2" w:equalWidth="0"><w:col w:w="4200" w:space="240"/><w:col w:w="7200" w:space="0"/></w:cols></w:sectPr></w:pPr><w:r><w:t>Avant colonnes</w:t></w:r></w:p>
        <w:p><w:r><w:t>Après colonnes</w:t></w:r></w:p>
        <w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:cols w:num="2" w:equalWidth="0"><w:col w:w="4200" w:space="240"/><w:col w:w="7200" w:space="0"/></w:cols></w:sectPr>
      </w:body></w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxPageBreaks("<p>Avant colonnes</p><p>Après colonnes</p>", bytes);
    const marker = new DOMParser().parseFromString(restored, "text/html").querySelector(".section-break");
    expect(marker).not.toBeNull();
    expect(marker?.getAttribute("data-section-layout")).toContain('"type":"continuous"');
    expect(marker?.getAttribute("data-section-layout")).toContain('"columns":"2"');
    expect(marker?.getAttribute("data-section-layout")).toContain('"columnEqualWidth":"0"');
    expect(marker?.getAttribute("data-section-layout")).toContain('"width":"4200"');
    expect(marker?.getAttribute("data-section-layout")).toContain('"width":"7200"');
  });

  it("résout les dimensions et marges héritées sur une frontière continue sans créer de feuille", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:r><w:t>Début de section</w:t></w:r><w:pPr><w:sectPr>
          <w:type w:val="continuous"/><w:pgSz w:w="11906" w:h="16838"/>
          <w:pgMar w:top="720" w:right="900" w:bottom="840" w:left="1080"/>
        </w:sectPr></w:pPr></w:p>
        <w:p><w:r><w:t>Suite continue</w:t></w:r></w:p>
        <w:sectPr><w:cols w:num="2" w:space="360"/></w:sectPr>
      </w:body></w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxPageBreaks("<p>Début de section</p><p>Suite continue</p>", bytes);
    const structured = await structureDocxSectionPages(restored, bytes);
    const parsed = new DOMParser().parseFromString(structured, "text/html");
    const pages = parsed.querySelectorAll("section[data-writer-page]");
    const boundary = parsed.querySelector<HTMLElement>("[data-section-break='true']");
    const layout = JSON.parse(boundary?.getAttribute("data-section-layout") || "{}");

    expect(pages).toHaveLength(1);
    expect(boundary?.getAttribute("data-section-layout-resolved")).toBe("true");
    expect(layout).toMatchObject({
      type: "continuous", width: "11906", height: "16838",
      top: "720", right: "900", bottom: "840", left: "1080", columns: 2,
    });
  });

  it("réexporte une section continue sans la convertir en saut de page", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Avant colonnes" }] },
        { type: "pageBreak", attrs: { sectionBreak: true, sectionLayout: JSON.stringify({
          type: "continuous", width: "12240", height: "15840", columns: "2", columnSpace: "360",
          columnDefinitions: [{ width: "4200", space: "240" }, { width: "7200", space: "0" }],
        }) } },
        { type: "paragraph", content: [{ type: "text", text: "Après colonnes" }] },
      ],
    });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:type w:val="continuous"/>');
    expect(xml).toContain('<w:cols w:num="2" w:equalWidth="0"><w:col w:w="4200" w:space="240"/><w:col w:w="7200" w:space="0"/></w:cols>');
    expect(xml).not.toContain('<w:br w:type="page"/>');
  });
});

describe("colonnes inégales de la dernière section Word", () => {
  it("importe puis réexporte les largeurs exactes des colonnes de la section finale", async () => {
    const source = new JSZip();
    source.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p><w:r><w:t>Texte final</w:t></w:r></w:p>
          <w:sectPr><w:pgSz w:w="12240" w:h="15840"/>
            <w:cols w:num="2" w:equalWidth="0" w:sep="1">
              <w:col w:w="4200" w:space="240"/>
              <w:col w:w="7200" w:space="0"/>
            </w:cols>
          </w:sectPr>
        </w:body>
      </w:document>`);
    const sourceBuffer = await source.generateAsync({ type: "arraybuffer" });
    const layout = await readDocxLayout(sourceBuffer);
    expect(layout).toMatchObject({
      columns: 2,
      columnEqualWidth: false,
      columnDefinitions: [
        { width: "4200", space: "240" },
        { width: "7200", space: "0" },
      ],
    });

    const output = buildDocxBytes({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Texte final" }] }],
    }, {
      columns: layout!.columns,
      columnEqualWidth: layout!.columnEqualWidth,
      columnDefinitions: layout!.columnDefinitions,
    });
    const archive = await JSZip.loadAsync(output);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:cols w:num="2" w:equalWidth="0"><w:col w:w="4200" w:space="240"/><w:col w:w="7200" w:space="0"/></w:cols>');
  });
});

describe("export des sections Word", () => {
  it("uniformise le format et les marges de chaque section sur le réglage du document", async () => {
    const sectionDocument = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Première section" }] },
        { type: "pageBreak", attrs: { sectionBreak: true, sectionLayout: JSON.stringify({
          type: "oddPage", width: "12240", height: "15840", top: "720", right: "900",
          bottom: "720", left: "900", header: "360", footer: "360", gutter: "0",
          columns: "2", columnSpace: "360", columnSeparator: "1",
        }) } },
        { type: "paragraph", content: [{ type: "text", text: "Section suivante" }] },
      ],
    };
    const zip = await JSZip.loadAsync(buildDocxBytes(sectionDocument));
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:type w:val="oddPage"/>');
    expect(xml).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
    expect(xml).toContain('w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"');
    expect(xml).toContain('<w:cols w:num="2" w:space="360" w:sep="1"/>');
  });

  it("ne double pas le saut de page quand Word place un paragraphe technique après un saut explicite", () => {
    const documentWithPageEnd = {
      type: "doc",
      content: [
        { type: "writerPage", content: [
          { type: "paragraph", content: [{ type: "text", text: "Page un" }] },
          { type: "pageBreak" },
          { type: "paragraph" },
        ] },
        { type: "writerPage", content: [
          { type: "paragraph", content: [{ type: "text", text: "Page deux" }] },
        ] },
      ],
    };
    const xml = new TextDecoder().decode(buildDocxBytes(documentWithPageEnd));
    expect(xml.match(/<w:br w:type="page"\/>/g) || []).toHaveLength(1);
  });
});

describe("interopérabilité OpenDocument", () => {
  it("importe un ODT en conservant titres, texte accentué, liens, listes et tableaux", async () => {
    const zip = new JSZip();
    zip.file("mimetype", "application/vnd.oasis.opendocument.text");
    zip.file("content.xml", `<?xml version="1.0"?>
      <office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
        xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
        xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
        xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
        xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
        xmlns:xlink="http://www.w3.org/1999/xlink">
        <office:body><office:text>
          <text:h text:outline-level="1">Titre universel</text:h>
          <text:p>Bonjour <text:span text:style-name="Strong">le monde</text:span> et <text:a xlink:href="https://example.org">le lien</text:a>.</text:p>
          <text:list><text:list-item><text:p>Élément un</text:p></text:list-item></text:list>
          <table:table><table:table-row><table:table-cell><text:p>Cellule</text:p></table:table-cell></table:table-row></table:table>
        </office:text></office:body>
      </office:document-content>`);
    zip.file("styles.xml", `<?xml version="1.0"?>
      <office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
        xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
        xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0">
        <office:styles><style:style style:name="Strong" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style></office:styles>
      </office:document-styles>`);
    const bytes = await zip.generateAsync({ type: "uint8array" });
    const file = { name: "compatibilite.odt", size: bytes.byteLength, arrayBuffer: async () => new Uint8Array(bytes).buffer as ArrayBuffer } as File;
    const imported = await importDocumentFile(file);
    expect(imported.html).toContain("<h1>Titre universel</h1>");
    expect(imported.html).toContain("<strong>le monde</strong>");
    expect(imported.html).toContain('href="https://example.org"');
    expect(imported.html).toContain("<ul><li><p>Élément un</p></li></ul>");
    expect(imported.html).toContain("<td><p>Cellule</p></td>");
  });
});

describe("export Word réel", () => {
  it("produit une archive ZIP .docx (signature PK) et non du HTML", () => {
    const bytes = buildDocxBytes(doc);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
  });
  it("applique les réglages de base Word/WPS au nouveau document", () => {
    const archive = new TextDecoder().decode(buildDocxBytes(doc));
    expect(archive).toContain('w:ascii="Aptos"');
    expect(archive).toContain('<w:sz w:val="22"/>');
    expect(archive).toContain('<w:pgMar w:top="1440"');
    expect(archive).toContain('<w:spacing w:after="143" w:line="276"');
  });
  it("préserve les proportions des colonnes définies dans Writer", async () => {
    const archive = await JSZip.loadAsync(buildDocxBytes({
      type: "doc",
      content: [{
        type: "table",
        content: [{
          type: "tableRow",
          content: [
            { type: "tableCell", attrs: { colwidth: [100] }, content: [{ type: "paragraph", content: [{ type: "text", text: "Colonne étroite" }] }] },
            { type: "tableCell", attrs: { colwidth: [300] }, content: [{ type: "paragraph", content: [{ type: "text", text: "Colonne large" }] }] },
          ],
        }],
      }],
    }));
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:gridCol w:w="2256"/><w:gridCol w:w="6770"/>');
    expect(xml).toContain('<w:tcW w:w="2256" w:type="dxa"/>');
    expect(xml).toContain('<w:tcW w:w="6770" w:type="dxa"/>');

    const buffer = buildDocxBytes({
      type: "doc",
      content: [{
        type: "table",
        content: [{
          type: "tableRow",
          content: [
            { type: "tableCell", attrs: { colwidth: [100] }, content: [{ type: "paragraph", content: [{ type: "text", text: "Colonne étroite" }] }] },
            { type: "tableCell", attrs: { colwidth: [300] }, content: [{ type: "paragraph", content: [{ type: "text", text: "Colonne large" }] }] },
          ],
        }],
      }],
    });
    const bytes = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    const converted = await mammoth.convertToHtml({ buffer: Buffer.from(buffer) });
    const restored = await restoreDocxTableFormatting(converted.value, bytes);
    const cells = Array.from(new DOMParser().parseFromString(restored, "text/html").querySelectorAll("td,th"));
    const narrow = (cells[0]?.getAttribute("colwidth") || "").split(",").map(Number);
    const wide = (cells[1]?.getAttribute("colwidth") || "").split(",").map(Number);
    expect(narrow).toHaveLength(1);
    expect(wide).toHaveLength(1);
    expect(narrow[0]).toBe(150);
    expect(wide[0]).toBe(451);
    expect((wide[0] || 0) / (narrow[0] || 1)).toBeCloseTo(3, 1);
  });

  it("conserve la largeur totale d'un tableau Word plus étroit que la page", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "table",
        attrs: { tableWidth: 300 },
        content: [{
          type: "tableRow",
          content: [
            { type: "tableCell", attrs: { colwidth: [100] }, content: [{ type: "paragraph", content: [{ type: "text", text: "Petite colonne" }] }] },
            { type: "tableCell", attrs: { colwidth: [200] }, content: [{ type: "paragraph", content: [{ type: "text", text: "Grande colonne" }] }] },
          ],
        }],
      }],
    });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:tblW w:w="4500" w:type="dxa"/>');
    expect(xml).toContain('<w:gridCol w:w="1500"/><w:gridCol w:w="3000"/>');
    const converted = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    const restored = await restoreDocxTableFormatting(
      converted.value,
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    );
    const table = new DOMParser().parseFromString(restored, "text/html").querySelector("table");
    expect(table?.getAttribute("data-writer-table-width")).toBe("300");
    expect(table?.style.width).toBe("300px");
  });

  it("préserve les styles alphabétiques et romains des listes multiniveaux", async () => {
    const archive = await JSZip.loadAsync(buildDocxBytes({
      type: "doc",
      content: [{
        type: "orderedList",
        attrs: { type: "a" },
        content: [{
          type: "listItem",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Niveau alphabétique" }] },
            {
              type: "orderedList",
              attrs: { type: "i" },
              content: [{
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Niveau romain" }] }],
              }],
            },
          ],
        }],
      }],
    }));
    const numbering = await archive.file("word/numbering.xml")!.async("string");
    const documentXml = await archive.file("word/document.xml")!.async("string");
    expect(numbering).toContain('<w:numFmt w:val="lowerLetter"/>');
    expect(numbering).toContain('<w:numFmt w:val="lowerRoman"/>');
    expect(documentXml).toContain('<w:numId w:val="3"/>');
    expect(documentXml).toContain('<w:numId w:val="4"/>');
    expect(documentXml).toContain('<w:ilvl w:val="1"/>');
  });

  it("exporte jusqu'à 12 colonnes avec espacement et séparateur configurables", () => {
    const archive = new TextDecoder().decode(buildDocxBytes(doc, {
      columns: 8,
      columnGap: 32,
      columnSeparator: true,
    }));
    expect(archive).toContain('<w:cols w:num="8" w:space="480" w:sep="1"/>');
  });

  it("borne les réglages DOCX de colonnes aux valeurs prises en charge", () => {
    const archive = new TextDecoder().decode(buildDocxBytes(doc, {
      columns: 99,
      columnGap: 500,
    }));
    expect(archive).toContain('<w:cols w:num="12" w:space="1080"/>');
  });

  it("le fichier se relit comme un document Word avec titre, gras, liste et tableau", async () => {
    const bytes = buildDocxBytes(doc);
    const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    expect(value).toContain("<h1>Mémoire de fin d'études</h1>");
    expect(value).toContain("<strong>Texte en gras</strong>");
    expect(value).toContain("<li>Point A</li>");
    expect(value).toContain("<td><p>Cellule</p></td>");
  });
  it("exporte les petites capitales, le double barré et l’espacement des caractères", () => {
    const archive = new TextDecoder().decode(buildDocxBytes({
      type: "doc",
      content: [{ type: "paragraph", content: [{
        type: "text",
        text: "Caractères avancés",
        marks: [{ type: "writerCharacterFormat", attrs: { smallCaps: true, doubleStrike: true, letterSpacing: "1px" } }],
      }] }],
    }));
    expect(archive).toContain("<w:smallCaps/>");
    expect(archive).toContain("<w:dstrike/>");
    expect(archive).toContain('<w:spacing w:val="15"/>');
  });
  it("évite une page Word vide quand la nouvelle page commence déjà par pageBreakBefore", () => {
    const documentWithPageStart = {
      type: "doc",
      content: [
        { type: "writerPage", content: [
          { type: "paragraph", content: [{ type: "text", text: "Contenu de la première page" }] },
        ] },
        { type: "writerPage", content: [
          { type: "paragraph" },
          { type: "paragraph", attrs: { pageBreakBefore: true }, content: [{ type: "text", text: "Texte de la page suivante" }] },
        ] },
      ],
    };
    const xml = new TextDecoder().decode(buildDocxBytes(documentWithPageStart));
    expect(xml.match(/<w:br w:type="page"\/>/g) || []).toHaveLength(0);
    expect(xml).toContain("<w:pageBreakBefore/>");
    expect(xml).toContain("Texte de la page suivante");
  });

  it("n'ajoute pas de saut structurel devant une page qui commence par un saut explicite", () => {
    const documentWithLeadingBreak = {
      type: "doc",
      content: [
        { type: "writerPage", content: [
          { type: "paragraph", content: [{ type: "text", text: "Première page" }] },
        ] },
        { type: "writerPage", content: [
          { type: "pageBreak" },
          { type: "paragraph", content: [{ type: "text", text: "Page après le saut" }] },
        ] },
      ],
    };
    const xml = new TextDecoder().decode(buildDocxBytes(documentWithLeadingBreak));
    expect(xml.match(/<w:br w:type="page"\/>/g) || []).toHaveLength(1);
    expect(xml).toContain("Page après le saut");
  });

  it("ignore les paragraphes des formes flottantes pour aligner les vrais sauts de page", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
        xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
        xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">
        <w:body>
          <w:p><w:r><w:t>Couverture</w:t><w:drawing><wp:anchor><wps:wsp><wps:txbx><w:txbxContent>
            <w:p><w:r><w:t>Texte répété</w:t></w:r></w:p>
          </w:txbxContent></wps:txbx></wps:wsp></wp:anchor></w:drawing></w:r></w:p>
          <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Texte répété</w:t></w:r></w:p>
          <w:sectPr/>
        </w:body>
      </w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxPageBreaks("<p>Couverture</p><p>Texte répété</p>", bytes);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const secondParagraph = Array.from(parsed.body.querySelectorAll("p")).find(p => p.textContent === "Texte répété");
    expect(secondParagraph?.previousElementSibling?.classList.contains("page-break")).toBe(true);
  });

  it("calcule le CRC32 standard", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
  it("exporte une bordure de page Word avec la couleur globale configurée", async () => {
    const archive = await JSZip.loadAsync(buildDocxBytes(doc, { pageBorder: true, pageBorderColor: "#1E3A8A" }));
    const documentXml = await archive.file("word/document.xml")?.async("string");
    expect(documentXml).toContain('<w:pgBorders w:offsetFrom="page">');
    expect(documentXml).toContain('w:color="1E3A8A"');
    expect(documentXml).not.toContain("${borderColor}");
  });

  it("exporte les bordures et couleurs propres à chaque section Word", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [
        { type: "writerPage", attrs: { pageSettings: { pageBorder: true, pageBorderColor: "#1e3a8a" } }, content: [
          { type: "paragraph", content: [{ type: "text", text: "Section bleue" }] },
        ] },
        { type: "writerPage", attrs: { pageSettings: { pageBorder: true, pageBorderColor: "#b45309" } }, content: [
          { type: "paragraph", content: [{ type: "text", text: "Section orange" }] },
        ] },
        { type: "writerPage", attrs: { pageSettings: { pageBorder: false, pageBorderColor: "#0f766e" } }, content: [
          { type: "paragraph", content: [{ type: "text", text: "Section sans bordure" }] },
        ] },
      ],
    }, { pageBorder: true, pageBorderColor: "#cbd5e1" });
    const archive = await JSZip.loadAsync(bytes);
    const documentXml = await archive.file("word/document.xml")?.async("string");
    expect((documentXml?.match(/<w:pgBorders/g) || [])).toHaveLength(2);
    expect(documentXml).toContain('w:color="1E3A8A"');
    expect(documentXml).toContain('w:color="B45309"');
    expect(documentXml).not.toContain('w:color="CBD5E1"');
    expect(documentXml).not.toContain('w:color="0F766E"');
  });

  it("préserve une première page différente sans numérotation imposée", () => {
    const archive = new TextDecoder().decode(buildDocxBytes(doc, { differentFirstPage: true, headerText: "BERSA", pageNumbers: false }));
    expect(archive).toContain("<w:titlePg/>");
    expect(archive).not.toContain(" PAGE ");
  });

  it("préserve le cadre d’image et applique le rognage séparément dans le DrawingML Word", () => {
    const image = { id: "rIdImg1", name: "image-test", data: new Uint8Array([1, 2, 3]), ext: "png", w: 400, h: 200 };
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "image", attrs: { src: "image-test", writerCrop: "10,20,5,15" } }],
    }, {}, [image]);
    const archive = new TextDecoder().decode(bytes);
    expect(archive).toContain('<a:srcRect l="15000" t="10000" r="20000" b="5000"/>');
    // Le cadre conserve 400 × 200 px ; le srcRect ne doit pas réduire l'extent une seconde fois.
    expect(archive).toContain('<wp:extent cx="3810000" cy="1905000"/>');
    expect(archive).toContain('<a:ext cx="3810000" cy="1905000"/>');
  });

  it("conserve les dimensions exactes du cadre Writer même lorsqu’une image est rognée", () => {
    const image = { id: "rIdImg1", name: "image-redimensionnee", data: new Uint8Array([1, 2, 3]), ext: "png", w: 400, h: 200 };
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "image", attrs: { src: "image-redimensionnee", width: 200, height: 100, writerCrop: "10,20,5,15" } }],
    }, {}, [image]);
    const archive = new TextDecoder().decode(bytes);
    // Le cadre reste à 200 × 100 px ; le rognage est porté uniquement par a:srcRect.
    expect(archive).toContain('<wp:extent cx="1905000" cy="952500"/>');
    expect(archive).toContain('<a:ext cx="1905000" cy="952500"/>');
  });

  it("place l'auteur à gauche et le numéro de page à droite sur une seule ligne Word", async () => {
    const zip = await JSZip.loadAsync(buildDocxBytes(doc, {
      footerText: "BERSA-BERCEAU DU SAVOIR",
      footerAlign: "left",
      pageNumbers: true,
      pageNumberAlign: "right",
    }));
    const footer = await zip.file("word/footer1.xml")!.async("string");
    expect(footer).toContain('<w:tabs><w:tab w:val="right" w:pos="9026"/></w:tabs>');
    expect(footer).toContain('<w:t xml:space="preserve">BERSA-BERCEAU DU SAVOIR</w:t>');
    expect(footer).toContain("<w:r><w:tab/></w:r>");
    expect(footer).toContain('<w:instrText xml:space="preserve"> PAGE </w:instrText>');
  });

  it("exporte la pagination dans l'en-tête Word quand cette position est choisie", async () => {
    const zip = await JSZip.loadAsync(buildDocxBytes(doc, {
      headerText: "Rapport BERSA",
      headerAlign: "left",
      footerText: "BERSA-BERCEAU DU SAVOIR",
      pageNumbers: true,
      pageNumberPosition: "header",
      pageNumberAlign: "right",
    }));
    const header = await zip.file("word/header1.xml")!.async("string");
    const footer = await zip.file("word/footer1.xml")!.async("string");
    expect(header).toContain('<w:tabs><w:tab w:val="right" w:pos="9026"/></w:tabs>');
    expect(header).toContain('<w:t xml:space="preserve">Rapport BERSA</w:t>');
    expect(header).toContain("<w:r><w:tab/></w:r>");
    expect(header).toContain('<w:instrText xml:space="preserve"> PAGE </w:instrText>');
    expect(footer).toContain("BERSA-BERCEAU DU SAVOIR");
    expect(footer).not.toContain(" PAGE ");
  });

  it("réserve une seule ligne pour un pied auteur-pagination partagé dans le cadre physique commun", () => {
    const archive = new TextDecoder().decode(buildDocxBytes(doc, {
      marginCm: 1.27,
      footerText: "BERSA",
      footerAlign: "left",
      pageNumbers: true,
      pageNumberAlign: "right",
    }));
    // Le pied auteur-pagination reste dans la bande de pied Word.
    // Il ne gonfle pas la marge physique inférieure de 1,27 cm.
    expect(archive).toContain('w:bottom="720"');
  });

  it("garde la même ligne auteur-pagination sur le pied de première page", () => {
    const archive = new TextDecoder().decode(buildDocxBytes(doc, {
      differentFirstPage: true,
      footerText: "BERSA-BERCEAU DU SAVOIR",
      firstFooterText: "BERSA-BERCEAU DU SAVOIR",
      footerAlign: "left",
      pageNumbers: true,
      pageNumberAlign: "right",
    }));
    expect(archive.match(/<w:tabs><w:tab w:val="right" w:pos="9026"\/><\/w:tabs>/g)).toHaveLength(2);
  });

  it("exporte les vraies notes de bas de page et leur contenu", async () => {
    const bytes = buildDocxBytes({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Document" }, { type: "footnote", attrs: { number: 1, note: "Référence administrative" } }] }] });
    const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    expect(value).toContain("Référence administrative");
    expect(value).toContain('id="footnote-1"');
  });

  it("réimporte les appels et le texte des vraies notes DOCX dans le HTML Writer", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "paragraph", content: [
        { type: "text", text: "Texte avant la note " },
        { type: "footnote", attrs: { number: 1, note: "Contenu réel de la note Word" } },
        { type: "text", text: " et après." },
      ] }],
    });
    const converted = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    const restored = restoreMammothFootnotes(converted.value);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const reference = parsed.querySelector<HTMLElement>("sup.footnote-ref");
    expect(reference?.dataset["note"]).toBe("Contenu réel de la note Word");
    expect(reference?.dataset["fnNum"]).toBe("1");
    expect(parsed.body.textContent).toContain("Texte avant la note");
    expect(parsed.body.textContent).toContain("et après.");
    expect(parsed.querySelector('li[id^="footnote-"]')).toBeNull();
  });

  it("importe les en-têtes, pieds de page et réglages de page Word dans Writer", async () => {
    const bytes = buildDocxBytes(doc, {
      headerText: "En-tête importé",
      footerText: "Pied importé",
      headerAlign: "center",
      footerAlign: "right",
      pageNumbers: true,
      pageNumberPosition: "header",
      pageNumberFormat: "roman",
      differentFirstPage: true,
      firstHeaderText: "Couverture",
      firstFooterText: "Pied de couverture",
      format: "A4",
      landscape: true,
      marginCm: 3.17,
      pageColor: "#f8fafc",
      pageBorder: true,
      columns: 2,
      lineNumbers: true,
    });
    const buffer = Uint8Array.from(bytes).buffer as ArrayBuffer;
    const imported = await readDocxLayout(buffer);
    expect(imported?.headerText).toBe("En-tête importé");
    expect(imported?.footerText).toBe("Pied importé");
    expect(imported?.headerAlign).toBe("center");
    expect(imported?.footerAlign).toBe("right");
    expect(imported?.pageNumbers).toBe(true);
    expect(imported?.pageNumberPosition).toBe("header");
    expect(imported?.pageNumberFormat).toBe("roman");
    expect(imported?.differentFirstPage).toBe(true);
    expect(imported?.firstHeaderText).toBe("Couverture");
    expect(imported?.firstFooterText).toBe("Pied de couverture");
    expect(imported?.orientation).toBe("Paysage");
    expect(imported?.format).toBe("A4");
    expect(imported?.margin).toBe("Larges");
    expect(imported?.pageColor).toBe("#f8fafc");
    expect(imported?.pageBorder).toBe(true);
    expect(imported?.columns).toBe(2);
    expect(imported?.lineNumbers).toBe(true);
  });

  it("préserve les retours à la ligne dans les en-têtes et pieds de page Word", async () => {
    const bytes = buildDocxBytes(doc, {
      headerText: "Première ligne\nDeuxième ligne",
      footerText: "Pied de page",
    });
    const imported = await readDocxLayout(Uint8Array.from(bytes).buffer as ArrayBuffer);
    expect(imported?.headerText).toBe("Première ligne\nDeuxième ligne");
    expect(imported?.footerText).toBe("Pied de page");
  });

  it("sépare correctement les paragraphes multiples des en-têtes et pieds de page Word", async () => {
    const zip = await JSZip.loadAsync(buildDocxBytes(doc, {
      headerText: "Premier en-tête",
      footerText: "Premier pied",
    }));
    const header = await zip.file("word/header1.xml")!.async("string");
    const footer = await zip.file("word/footer1.xml")!.async("string");
    zip.file("word/header1.xml", header.replace("</w:hdr>", "<w:p><w:r><w:t>Deuxième en-tête</w:t></w:r></w:p></w:hdr>"));
    zip.file("word/footer1.xml", footer.replace("</w:ftr>", "<w:p><w:r><w:t>Deuxième pied</w:t></w:r></w:p></w:ftr>"));
    const bytes = await zip.generateAsync({ type: "uint8array" });
    const imported = await readDocxLayout(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    expect(imported?.headerText).toBe("Premier en-tête\nDeuxième en-tête");
    expect(imported?.footerText).toBe("Premier pied\nDeuxième pied");
  });

  it("réimporte les notes Word comme de vrais appels de notes Writer", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "paragraph", content: [
        { type: "text", text: "Texte source" },
        { type: "footnote", attrs: { number: 1, note: "Note réimportée" } },
      ] }],
    });
    const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    const restored = restoreMammothFootnotes(value);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const reference = parsed.querySelector("sup.footnote-ref");
    expect(reference?.getAttribute("data-fn-num")).toBe("1");
    expect(reference?.getAttribute("data-note")).toContain("Note réimportée");
    expect(parsed.querySelector('li[id^="footnote-"]')).toBeNull();
  });

  it("récupère plusieurs notes Word même lorsque leurs identifiants d'origine ne sont pas contigus", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "paragraph", content: [
        { type: "text", text: "Texte " },
        { type: "footnote", attrs: { number: 4, note: "Note numéro quatre" } },
        { type: "text", text: " puis " },
        { type: "footnote", attrs: { number: 9, note: "Note numéro neuf" } },
      ] }],
    });
    const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    const parsed = new DOMParser().parseFromString(restoreMammothFootnotes(value), "text/html");
    const references = Array.from(parsed.querySelectorAll<HTMLElement>("sup.footnote-ref"));
    expect(references).toHaveLength(2);
    expect(references.map(node => node.getAttribute("data-fn-num"))).toEqual(["4", "9"]);
    expect(references.map(node => node.getAttribute("data-note"))).toEqual([
      "Note numéro quatre", "Note numéro neuf",
    ]);
    expect(parsed.querySelectorAll('li[id^="footnote-"]')).toHaveLength(0);
  });

  it("importe aussi les ancres de notes Word historiques (_ftn1)", () => {
    const html = '<p>Texte <a id="_ftnref1" href="#_ftn1"><sup>1</sup></a></p><ol><li id="_ftn1">1. Référence historique <a href="#_ftnref1">retour</a></li></ol>';
    const restored = restoreMammothFootnotes(html);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const reference = parsed.querySelector("sup.footnote-ref");
    expect(reference?.getAttribute("data-fn-num")).toBe("1");
    expect(reference?.getAttribute("data-note")).toContain("Référence historique");
    expect(parsed.querySelector('li[id="_ftn1"]')).toBeNull();
    expect(parsed.querySelector('a[href="#_ftn1"]')).toBeNull();
  });

  it("exporte les blocs de plusieurs feuilles Writer dans le bon ordre sans perdre les accents", async () => {
    const paginated = {
      type: "doc",
      content: [
        {
          type: "writerPage",
          attrs: { pageId: "export-page-1" },
          content: [
            { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Première feuille" }] },
            { type: "paragraph", content: [{ type: "text", text: "Été, déjà préservé." }] },
          ],
        },
        {
          type: "writerPage",
          attrs: { pageId: "export-page-2" },
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Deuxième feuille — contenu fidèle." }] },
            { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Élément de liste" }] }] }] },
          ],
        },
      ],
    };
    const bytes = buildDocxBytes(paginated);
    const archiveText = new TextDecoder().decode(bytes);
    expect(archiveText).toContain('<w:br w:type="page"/>');
    const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    expect(value).toContain("Première feuille");
    expect(value).toContain("Été, déjà préservé.");
    expect(value).toContain("Deuxième feuille — contenu fidèle.");
    expect(value).toContain("<li>Élément de liste</li>");
    expect(value.indexOf("Première feuille")).toBeLessThan(value.indexOf("Deuxième feuille"));
  });


  it("exporte les dimensions et marges propres à une feuille Writer dans la section DOCX", () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [
        {
          type: "writerPage",
          attrs: {
            pageSettings: {
              format: "A4",
              orientation: "Portrait",
              pageWidthPx: 794,
              pageHeightPx: 1123,
              pageInsets: { top: 96, right: 72, bottom: 110, left: 72 },
              columns: 2,
              columnGap: 24,
            },
          },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Section aux dimensions propres" }] }],
        },
        {
          type: "writerPage",
          attrs: { pageSettings: { format: "A4", orientation: "Paysage" } },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Section suivante" }] }],
        },
      ],
    });
    const archiveText = new TextDecoder().decode(bytes);
    expect(archiveText).toContain('<w:pgSz w:w="11910" w:h="16845"');
    expect(archiveText).toContain('<w:pgMar w:top="1440" w:right="1080" w:bottom="1650" w:left="1080"');
    expect(archiveText).toContain('<w:cols w:num="2"');
    expect(archiveText).toContain("Section aux dimensions propres");
    expect(archiveText).toContain("Section suivante");
  });

  it("ne double pas un saut manuel déjà placé à la fin d'une feuille", () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [
        { type: "writerPage", content: [
          { type: "paragraph", content: [{ type: "text", text: "Avant" }] },
          { type: "pageBreak" },
        ] },
        { type: "writerPage", content: [
          { type: "paragraph", content: [{ type: "text", text: "Après" }] },
        ] },
      ],
    });
    const archiveText = new TextDecoder().decode(bytes);
    expect(archiveText.match(/<w:br w:type="page"\/>/g)).toHaveLength(1);
  });

});


it("n'exporte pas une page blanche après un saut manuel final", () => {
  const bytes = buildDocxBytes({
    type: "doc",
    content: [{
      type: "writerPage",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Dernière page utile" }] },
        { type: "pageBreak" },
        { type: "paragraph" },
      ],
    }],
  });
  const archiveText = new TextDecoder().decode(bytes);
  expect(archiveText).not.toContain('<w:br w:type="page"/>');
  expect(archiveText).toContain("Dernière page utile");
});


describe("mesure des en-têtes et pieds Word", () => {
  it("compte les lignes qui se replient dans la largeur imprimable", () => {
    expect(estimateMarginTextLines("Ligne courte", 40)).toBe(1);
    expect(estimateMarginTextLines("un deux trois quatre cinq six sept huit neuf dix", 12)).toBeGreaterThan(1);
    expect(estimateMarginTextLines("première ligne\nseconde ligne", 40)).toBe(2);
  });
});


describe("fidélité des dimensions des images Word importées", () => {
  it("récupère les dimensions DrawingML sans déformer le ratio des images", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
        xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <w:body><w:p>
          <w:r><w:drawing><wp:inline><wp:extent cx="5715000" cy="2857500"/><a:xfrm rot="5400000"/><a:blipFill><a:srcRect t="10000" r="5000" b="0" l="15000"/></a:blipFill>
            <a:graphic><a:graphicData><a:blip r:embed="rId1" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/></a:graphicData></a:graphic>
          </wp:inline></w:drawing></w:r>
          <w:r><w:drawing><wp:inline><wp:extent cx="2857500" cy="5715000"/>
            <a:graphic><a:graphicData><a:blip r:embed="rId2" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/></a:graphicData></a:graphic>
          </wp:inline></w:drawing></w:r>
        </w:p></w:body></w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxImageDimensions('<p><img src="first.png"/><img src="second.png"/></p>', bytes);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const images = Array.from(parsed.querySelectorAll("img"));
    expect(images[0]?.getAttribute("width")).toBe("600");
    expect(images[1]?.getAttribute("width")).toBe("300");
    expect(images[0]?.getAttribute("height")).toBe("300");
    expect(images[1]?.getAttribute("height")).toBe("600");
    expect(images[0]?.getAttribute("data-writer-rotation")).toBe("90");
    expect(images[0]?.getAttribute("data-writer-crop")).toBe("10,5,0,15");
    expect(images[1]?.getAttribute("data-writer-rotation")).toBe("0");
    expect(images[1]?.getAttribute("data-writer-crop")).toBe("0,0,0,0");
    expect(images[0]?.style.maxWidth).toBe("100%");
    expect(images[1]?.style.maxWidth).toBe("100%");
  });

  it("reconstruit une forme Word avec zone de texte, dimensions et position", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><w:body>
        <w:p><w:r><w:t>Couverture</w:t><w:drawing><wp:anchor><wp:positionH><wp:posOffset>95250</wp:posOffset></wp:positionH><wp:positionV><wp:posOffset>190500</wp:posOffset></wp:positionV><a:graphic><a:graphicData><wps:wsp><wps:spPr><a:xfrm rot="5400000"><a:off x="0" y="0"/><a:ext cx="1905000" cy="952500"/></a:xfrm><a:prstGeom prst="rect"/><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln><a:solidFill><a:srgbClr val="2457C5"/></a:solidFill></a:ln></wps:spPr><wps:txBody><a:bodyPr/><a:lstStyle/><w:txbxContent><w:p><w:pPr><w:jc w:val="left"/></w:pPr><w:r><w:rPr><w:sz w:val="36"/><w:color w:val="C02020"/></w:rPr><w:t>Texte de la couverture dans la forme</w:t></w:r></w:p></w:txbxContent></wps:txBody></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>
        <w:sectPr/>
      </w:body></w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxTextBoxes("<p>Couverture</p>", bytes);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const shape = parsed.querySelector("svg[data-bersa-vector-shape]");
    expect(shape?.getAttribute("data-bersa-shape")).toBe("Rectangle");
    expect(shape?.getAttribute("width")).toBe("200");
    expect(shape?.getAttribute("height")).toBe("100");
    expect(shape?.getAttribute("data-bersa-text")).toBe("Texte de la couverture dans la forme");
    expect(shape?.getAttribute("data-bersa-stroke")).toBe("#2457C5");
    expect(shape?.getAttribute("data-bersa-offset-x")).toBe("10");
    expect(shape?.getAttribute("data-bersa-offset-y")).toBe("20");
    expect(shape?.getAttribute("data-bersa-text-size")).toBe("24");
    expect(shape?.getAttribute("data-bersa-text-color")).toBe("#C02020");
    expect(shape?.getAttribute("data-bersa-text-align")).toBe("left");
    expect(shape?.parentElement?.tagName.toLowerCase()).toBe("body");
  });

  it("restaure les anciennes formes Word VML et leurs zones de texte", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:v="urn:schemas-microsoft-com:vml"><w:body>
        <w:p><w:r><w:t>Texte avant forme</w:t><w:pict>
          <v:shape id="_x0000_s1025" style="position:absolute;margin-left:10pt;margin-top:0pt;width:240pt;height:80pt;rotation:0" fillcolor="#FFF2CC" strokecolor="#2457C5">
            <v:textbox><w:txbxContent><w:p><w:pPr><w:jc w:val="left"/></w:pPr><w:r><w:rPr><w:sz w:val="30"/><w:color w:val="C02020"/></w:rPr><w:t>Ancien texte dans une forme</w:t></w:r></w:p><w:p><w:r><w:t>Deuxième ligne de la forme</w:t></w:r></w:p></w:txbxContent></v:textbox>
          </v:shape>
        </w:pict></w:r></w:p>
        <w:sectPr/>
      </w:body></w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxTextBoxes("<p>Texte avant forme</p>", bytes);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const shape = parsed.querySelector('svg[data-bersa-vector-shape][data-bersa-shape-id^="docx-vml"]');
    expect(shape?.getAttribute("width")).toBe("320");
    expect(shape?.getAttribute("height")).toBe("107");
    expect(shape?.getAttribute("data-bersa-text")).toBe("Ancien texte dans une forme\nDeuxième ligne de la forme");
    expect(shape?.getAttribute("data-bersa-fill")).toBe("#FFF2CC");
    expect(shape?.getAttribute("data-bersa-stroke")).toBe("#2457C5");
    expect(shape?.getAttribute("data-bersa-offset-x")).toBe("13");
    expect(shape?.getAttribute("data-bersa-offset-y")).toBe("0");
    expect(shape?.getAttribute("data-bersa-text-size")).toBe("20");
    expect(shape?.getAttribute("data-bersa-text-color")).toBe("#C02020");
    expect(shape?.getAttribute("data-bersa-text-align")).toBe("left");
    expect(shape?.parentElement?.tagName.toLowerCase()).toBe("body");
  });

  it("laisse intact le HTML lorsque le DOCX ne contient pas de dimensions d’image", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p/></w:body></w:document>');
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = '<p><img src="photo.png" alt="Photo"/></p>';
    expect(await restoreDocxImageDimensions(html, bytes)).toBe(html);
  });
});


describe("compatibilité des variantes Word OOXML", () => {
  it.each(["rapport.docx", "rapport.docm", "modele.dotx", "modele.dotm", "RAPPORT.DOCX"])("reconnaît le conteneur Word %s", name => {
    expect(isOpenXmlWordFileName(name)).toBe(true);
  });
  it.each(["rapport.doc", "rapport.pdf", "rapport.docx.pdf", "document.txt"])("ne confond pas le format %s avec OOXML", name => {
    expect(isOpenXmlWordFileName(name)).toBe(false);
  });
});


describe("hiérarchie complète des titres DOCX", () => {
  it("exporte les niveaux 1 à 6 avec leurs styles Word correspondants", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [1, 2, 3, 4, 5, 6].map(level => ({
        type: "heading",
        attrs: { level },
        content: [{ type: "text", text: `Titre niveau ${level}` }],
      })),
    });
    const zip = await JSZip.loadAsync(bytes);
    const documentXml = await zip.file("word/document.xml")!.async("string");
    const stylesXml = await zip.file("word/styles.xml")!.async("string");
    for (let level = 1; level <= 6; level++) {
      expect(documentXml).toContain(`w:pStyle w:val="Heading${level}"`);
      expect(stylesXml).toContain(`w:styleId="Heading${level}"`);
    }
  });
});


describe("mise en forme avancée des paragraphes", () => {
  it("exporte les tabulations et les options de pagination du paragraphe", () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "paragraph", attrs: { paragraphTabSize: "2.5cm", widowControl: false, pageBreakBefore: true }, content: [{ type: "text", text: "Début de page avec tabulation" }] }],
    });
    const xml = new TextDecoder().decode(bytes);
    expect(xml).toContain("<w:pageBreakBefore/>");
    expect(xml).toContain("<w:widowControl w:val=\"0\"/>");
    expect(xml).toContain("<w:tabs><w:tab w:val=\"left\" w:pos=\"1418\"/></w:tabs>");
  });
  it("exporte la couleur, l'épaisseur et le style de bordure ainsi que le fond", () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "paragraph",
        attrs: {
          paragraphBorder: true,
          paragraphBorderColor: "#2457C5",
          paragraphBorderWidth: "2pt",
          paragraphBorderStyle: "dashed",
          paragraphBackground: "#FFF2CC",
          paragraphDirection: "rtl",
        },
        content: [{ type: "text", text: "Paragraphe encadré" }],
      }],
    });
    const xml = new TextDecoder().decode(bytes);
    expect(xml).toContain('w:val="dashed" w:sz="16"');
    expect(xml).toContain('w:color="2457C5"');
    expect(xml).toContain('w:fill="FFF2CC"');
    expect(xml).toContain("<w:bidi/>");
    expect(xml).toContain("Paragraphe encadré");
  });
});

describe("aller-retour des réglages de page DOCX", () => {
  it("conserve format, orientation, en-têtes, pieds, numérotation et options de page après réimport", async () => {
    const bytes = buildDocxBytes(doc, {
      marginCm: 1.27,
      landscape: true,
      format: "A4",
      headerText: "En-tête principal BERSA",
      footerText: "Pied de page BERSA",
      firstHeaderText: "En-tête de couverture",
      firstFooterText: "Pied de couverture",
      headerAlign: "left",
      footerAlign: "center",
      headerDistance: "1.8cm",
      footerDistance: "2cm",
      pageNumbers: true,
      pageNumberPosition: "header",
      pageNumberAlign: "right",
      pageNumberFormat: "roman",
      differentFirstPage: true,
      pageBorder: true,
      pageColor: "#fff2cc",
      columns: 2,
      lineNumbers: true,
    });
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const restored = await readDocxLayout(buffer);
    expect(restored).toMatchObject({
      format: "A4",
      orientation: "Paysage",
      margin: "Étroites",
      headerText: "En-tête principal BERSA",
      footerText: "Pied de page BERSA",
      firstHeaderText: "En-tête de couverture",
      firstFooterText: "Pied de couverture",
      headerAlign: "left",
      footerAlign: "center",
      differentFirstPage: true,
      pageNumbers: true,
      pageNumberPosition: "header",
      pageNumberAlign: "right",
      pageNumberFormat: "roman",
      pageBorder: true,
      pageColor: "#fff2cc",
      columns: 2,
      lineNumbers: true,
    });
  });
});


describe("fidélité papier des tableaux et formes", () => {
  it("exporte les couleurs des cellules de modèles dans les propriétés Word", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "table",
        content: [{
          type: "tableRow",
          content: [
            { type: "tableHeader", attrs: { backgroundColor: "#dbeafe", borderColor: "#ff0000", borderWidth: 2, borderStyle: "double" }, content: [{ type: "paragraph", content: [{ type: "text", text: "En-tête" }] }] },
            { type: "tableCell", attrs: { backgroundColor: "#f8fbff" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Cellule" }] }] },
          ],
        }],
      }],
    });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('w:fill="DBEAFE"');
    expect(xml).toContain('w:fill="F8FBFF"');
    expect(xml).toContain('<w:tblHeader w:val="true"/>');
    expect(xml).toContain('w:val="double" w:sz="12" w:color="FF0000"');
    expect(xml).toContain("En-tête");
    expect(xml).toContain("Cellule");
  });

  it.each([
    ["Étoile à 12 branches", "star12"],
    ["Flèche vers la gauche", "leftArrow"],
    ["Bulle nuage", "cloudCallout"],
    ["Décision", "flowChartDecision"],
    ["Bannière ondulée", "wave"],
    ["Accolade gauche", "leftBrace"],
  ])("exporte la forme %s comme géométrie Word %s", async (shape, preset) => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "writerShape", attrs: { shape, width: 240, height: 150, fill: "#fff2cc", stroke: "#1e3a8a", strokeWidth: 4, rotation: 45, align: "right" } }],
    });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain(`<a:prstGeom prst="${preset}"`);
    expect(xml).toContain(`name="${shape}"`);
    expect(xml).toContain('rot="2700000"');
    expect(xml).toContain('<w:jc w:val="right"/>');
  });
});


describe("sauts de section Writer", () => {
  it("exporte dans Word les réglages capturés au moment du saut de section", async () => {
    const sectionLayout = buildWriterSectionLayout({
      format: "A4",
      orientation: "Paysage",
      margin: "Étroites",
      columns: 3,
      columnGap: 20,
      columnSeparator: true,
      headerDistance: "0.5in",
      footerDistance: "1cm",
      differentFirstPage: true,
    });
    const bytes = buildDocxBytes({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Section précédente" }] },
        { type: "pageBreak", attrs: { sectionBreak: true, sectionLayout } },
        { type: "paragraph", content: [{ type: "text", text: "Section suivante" }] },
      ],
    }, { format: "A5", landscape: false, marginCm: 3.17 });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>');
    expect(xml).toContain('<w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="720" w:footer="567" w:gutter="0"/>');
    expect(xml).toContain('<w:cols w:num="3" w:space="300" w:sep="1"/>');
    expect(xml).toContain("<w:titlePg/>");
  });

  it("donne priorité aux dimensions et marges propres à chaque section sur les réglages globaux", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Section globale" }] },
        { type: "pageBreak", attrs: { sectionBreak: true, sectionLayout: JSON.stringify({
          type: "nextPage", width: "10000", height: "15000",
          top: "500", right: "600", bottom: "700", left: "800",
          header: "300", footer: "350", gutter: "100",
        }) } },
        { type: "paragraph", content: [{ type: "text", text: "Section personnalisée" }] },
      ],
    }, { format: "A4", landscape: true, marginCm: 3.17 });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:pgSz w:w="10000" w:h="15000"/>');
    expect(xml).toContain('<w:pgMar w:top="500" w:right="600" w:bottom="700" w:left="800" w:header="300" w:footer="350" w:gutter="100"/>');
  });

  it("exporte et réimporte un saut de section comme marqueur distinct d'un saut de page", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Fin de section un" }] },
        { type: "pageBreak", attrs: { sectionBreak: true } },
        { type: "paragraph", content: [{ type: "text", text: "Début de section deux" }] },
      ],
    });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="11906" w:h="16838"/>');
    const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const restored = await restoreDocxPageBreaks(value, buffer);
    expect(restored).toContain('class="page-break section-break"');
    expect(restored).toContain('data-section-break="true"');
    expect(restored).toContain("Fin de section un");
    expect(restored).toContain("Début de section deux");
  });
});


describe("options des notes de bas de page", () => {
  it("exporte les paragraphes et tabulations des notes dans la structure Word", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "paragraph", content: [
        { type: "text", text: "Texte " },
        { type: "footnote", attrs: { note: "Première partie\tSuite\nDeuxième paragraphe", number: 1 } },
      ] }],
    });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/footnotes.xml")!.async("string");
    expect(xml).toContain("<w:tab/>");
    expect(xml).toContain("<w:t xml:space=\"preserve\">Deuxième paragraphe</w:t>");
    expect((xml.match(/<w:p>/g) || []).length).toBeGreaterThanOrEqual(4);
  });

  it("exporte le format, le départ et le séparateur des notes vers Word", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Texte avec note " }, { type: "footnote", attrs: { note: "Contenu de la note", number: 5, startAt: 5, numberFormat: "roman", separatorStyle: "dotted" } }] },
      ],
    });
    const archive = await JSZip.loadAsync(bytes);
    const documentXml = await archive.file("word/document.xml")!.async("string");
    const footnotesXml = await archive.file("word/footnotes.xml")!.async("string");
    expect(documentXml).toContain('<w:footnotePr><w:numFmt w:val="lowerRoman"/><w:numStart w:val="5"/></w:footnotePr>');
    expect(footnotesXml).toContain('<w:bottom w:val="dotted"');
    expect(footnotesXml).toContain('w:id="5"');
    expect(footnotesXml).toContain("Contenu de la note");
    const layout = await readDocxLayout(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    expect(layout?.footnoteNumberFormat).toBe("roman");
    expect(layout?.footnoteStartAt).toBe(5);
    expect(layout?.footnoteSeparator).toBe("dotted");

    // Word peut définir les paramètres globaux dans settings.xml lorsque
    // aucune surcharge n'est présente dans sectPr.
    archive.file("word/document.xml", documentXml.replace(/<w:footnotePr>[\s\S]*?<\/w:footnotePr>/, ""));
    archive.file("word/settings.xml",
      '<?xml version="1.0" encoding="UTF-8"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnotePr><w:numFmt w:val="lowerRoman"/><w:numStart w:val="5"/><w:numRestart w:val="eachSect"/></w:footnotePr></w:settings>',
    );
    archive.file("word/footnotes.xml", footnotesXml.replace(
      '<w:bottom w:val="dotted"',
      '<w:bottom w:val="dotted" w:color="336699" w:sz="12" w:space="4"',
    ));
    const globalBytes = await archive.generateAsync({ type: "uint8array" });
    const globalLayout = await readDocxLayout(globalBytes.buffer.slice(
      globalBytes.byteOffset, globalBytes.byteOffset + globalBytes.byteLength,
    ) as ArrayBuffer);
    expect(globalLayout?.footnoteNumberFormat).toBe("roman");
    expect(globalLayout?.footnoteStartAt).toBe(5);
    expect(globalLayout?.footnoteNumberingRestart).toBe("eachSection");
    expect(globalLayout?.footnoteSeparatorColor).toBe("#336699");
    expect(globalLayout?.footnoteSeparatorWidth).toBe(12);
    expect(globalLayout?.footnoteSeparatorSpace).toBe(4);

    const restored = restoreMammothFootnotes(
      '<p>Texte <a href="#footnote-1"><sup>1</sup></a></p><ol><li id="footnote-1">Contenu de la note</li></ol>',
      layout,
    );
    expect(restored).toContain('data-fn-format="roman"');
    expect(restored).toContain('data-fn-start="5"');
    expect(restored).toContain('data-fn-separator="dotted"');
    expect(restored).toContain('data-fn-num="5"');
  });
});

describe("mise en forme avancée des formes Word", () => {
  it("préserve la couleur et la taille du texte ainsi que le contour fin", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "writerShape",
        attrs: {
          shape: "Rectangle arrondi", width: 280, height: 160, fill: "#fff2cc",
          stroke: "#2563eb", strokeWidth: 2, rotation: 0, align: "center",
          text: "Titre de forme", textColor: "#b91c1c", textSize: 18,
        },
      }],
    });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('w="19050"');
    expect(xml).toContain('sz="1800"');
    expect(xml).toContain('<a:srgbClr val="B91C1C"/>');
    expect(xml).toContain("Titre de forme");
  });
});


describe("commentaires de révision Word", () => {
  it("exporte les commentaires BERSA comme commentaires natifs OOXML avec auteur et ancrage", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "paragraph",
        content: [{
          type: "text",
          text: "Passage à relire",
          marks: [{ type: "comment", attrs: { text: "Aline : Vérifier cette référence." } }],
        }],
      }],
    });
    const archive = await JSZip.loadAsync(bytes);
    const documentXml = await archive.file("word/document.xml")!.async("string");
    const commentsXml = await archive.file("word/comments.xml")!.async("string");
    const relationships = await archive.file("word/_rels/document.xml.rels")!.async("string");
    const contentTypes = await archive.file("[Content_Types].xml")!.async("string");
    expect(documentXml).toContain('<w:commentRangeStart w:id="0"/>');
    expect(documentXml).toContain('<w:commentRangeEnd w:id="0"/>');
    expect(documentXml).toContain('<w:commentReference w:id="0"/>');
    expect(commentsXml).toContain('w:author="Aline"');
    expect(commentsXml).toContain("Vérifier cette référence.");
    expect(relationships).toContain('Target="comments.xml"');
    expect(contentTypes).toContain('PartName="/word/comments.xml"');
  });
});


describe("importation des commentaires Word", () => {
  it("rattache le commentaire OOXML au passage correspondant dans le HTML importé", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "paragraph",
        content: [{
          type: "text",
          text: "Passage à relire",
          marks: [{ type: "comment", attrs: { text: "Aline : Vérifier cette référence." } }],
        }],
      }],
    });
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const html = await restoreMammothComments("<p>Passage à relire</p>", buffer);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const marker = parsed.querySelector("span[data-comment]");
    expect(marker?.getAttribute("data-comment")).toBe("Aline : Vérifier cette référence.");
    expect(marker?.textContent).toBe("Passage à relire");
  });
});


describe("formats papier Office à l'import et à l'export", () => {
  it.each(["A4", "A5", "A6", "A3", "B4", "B5", "B4ISO", "Letter", "Legal", "Executive", "Statement", "Tabloid", "Folio", "Quarto", "10x14"] as const)(
    "conserve le format %s dans les métadonnées DOCX", async format => {
      const bytes = buildDocxBytes(doc, { format });
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const layout = await readDocxLayout(buffer);
      expect(layout?.format).toBe(format);
      if (format === "B5") {
        const zip = await JSZip.loadAsync(bytes);
        const xml = await zip.file("word/document.xml")!.async("string");
        expect(xml).toContain('w:w="10318" w:h="14570"');
      }
    },
  );
});


describe("numérotation Word imbriquée", () => {
  it("conserve le niveau et le départ personnalisé d'une sous-liste", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "orderedList",
        attrs: { type: "1" },
        content: [{
          type: "listItem",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Niveau principal" }] },
            {
              type: "orderedList",
              attrs: { type: "a", start: 3 },
              content: [{
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Sous-élément" }] }],
              }],
            },
          ],
        }],
      }],
    });
    const archive = await JSZip.loadAsync(bytes);
    const documentXml = await archive.file("word/document.xml")!.async("string");
    const numberingXml = await archive.file("word/numbering.xml")!.async("string");
    expect(documentXml).toContain('<w:ilvl w:val="1"/>');
    expect(documentXml).toContain('<w:numId w:val="7"/>');
    expect(numberingXml).toContain('<w:lvlOverride w:ilvl="1"><w:startOverride w:val="3"/></w:lvlOverride>');
  });
});

describe("exportation de la numérotation Word", () => {
  it("conserve le style et le début personnalisé d'une liste ordonnée", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "orderedList",
        attrs: { type: "I", start: 4 },
        content: [{
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Quatrième élément" }] }],
        }],
      }],
    });
    const archive = await JSZip.loadAsync(bytes);
    const documentXml = await archive.file("word/document.xml")!.async("string");
    const numberingXml = await archive.file("word/numbering.xml")!.async("string");
    expect(documentXml).toContain('<w:numId w:val="7"/>');
    expect(numberingXml).toContain('<w:num w:numId="7"><w:abstractNumId w:val="5"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="4"/></w:lvlOverride></w:num>');
  });
});

describe("exportation des cellules fusionnées vers Word", () => {
  it("écrit les fusions horizontales et verticales en OOXML gridSpan et vMerge", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              {
                type: "tableCell",
                attrs: { colspan: 2, rowspan: 2 },
                content: [{ type: "paragraph", content: [{ type: "text", text: "Cellule fusionnée" }] }],
              },
              {
                type: "tableCell",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Cellule droite" }] }],
              },
            ],
          },
          {
            type: "tableRow",
            content: [{
              type: "tableCell",
              content: [{ type: "paragraph", content: [{ type: "text", text: "Deuxième ligne" }] }],
            }],
          },
        ],
      }],
    });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:gridSpan w:val="2"/>');
    expect(xml).toContain('<w:vMerge w:val="restart"/>');
    expect(xml).toContain('<w:vMerge w:val="continue"/>');
    expect(xml).toContain("Cellule fusionnée");
    expect(xml).toContain("Deuxième ligne");
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const converted = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    const restored = await restoreDocxTableFormatting(converted.value, buffer);
    const mergedCell = new DOMParser().parseFromString(restored, "text/html").querySelector("td, th") as HTMLTableCellElement | null;
    expect(mergedCell?.colSpan).toBe(2);
    expect(mergedCell?.rowSpan).toBe(2);
    expect(mergedCell?.getAttribute("data-writer-colspan")).toBe("2");
    expect(mergedCell?.getAttribute("data-writer-rowspan")).toBe("2");
  });
});


describe("bordures de cellules Word par côté", () => {
  it("conserve quatre bordures différentes à l'import et à l'export", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "table",
        content: [{
          type: "tableRow",
          content: [{
            type: "tableCell",
            attrs: {
              borderTopColor: "#dc2626", borderTopWidth: 1, borderTopStyle: "solid",
              borderRightColor: "#2563eb", borderRightWidth: 2, borderRightStyle: "double",
              borderBottomWidth: 0, borderBottomStyle: "none",
              borderLeftColor: "#16a34a", borderLeftWidth: 1.5, borderLeftStyle: "dotted",
            },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Bordures distinctes" }] }],
          }],
        }],
      }],
    });
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:top w:val="single"');
    expect(xml).toContain('w:color="DC2626"');
    expect(xml).toContain('<w:right w:val="double"');
    expect(xml).toContain('w:color="2563EB"');
    expect(xml).toContain('<w:bottom w:val="nil"/>');
    expect(xml).toContain('<w:left w:val="dotted"');
    const converted = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    const restored = await restoreDocxTableFormatting(converted.value, buffer);
    const cell = new DOMParser().parseFromString(restored, "text/html").querySelector("td, th");
    expect(cell?.getAttribute("data-writer-cell-border-top-color")).toBe("#dc2626");
    expect(cell?.getAttribute("data-writer-cell-border-right-style")).toBe("double");
    expect(cell?.getAttribute("data-writer-cell-border-right-width")).toBe("2");
    expect(cell?.getAttribute("data-writer-cell-border-bottom-style")).toBe("none");
    expect(cell?.getAttribute("data-writer-cell-border-left-style")).toBe("dotted");
  });
});

describe("restauration des propriétés de cellules Word à l'import", () => {
  it("conserve la couleur de fond et les bordures uniformes", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "table",
        content: [{
          type: "tableRow",
          content: [{
            type: "tableCell",
            attrs: { backgroundColor: "#fff2cc", borderColor: "#2563eb", borderWidth: 2, borderStyle: "double" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Cellule à préserver" }] }],
          }],
        }],
      }],
    });
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const converted = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    const restored = await restoreDocxTableFormatting(converted.value, buffer);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const cell = parsed.querySelector("td, th") as HTMLElement | null;
    expect(cell?.getAttribute("data-writer-cell-bg")).toBe("#fff2cc");
    expect(cell?.getAttribute("data-writer-cell-border-color")).toBe("#2563eb");
    expect(cell?.getAttribute("data-writer-cell-border-style")).toBe("double");
    expect(cell?.style.backgroundColor).toBe("rgb(255, 242, 204)");
    expect(cell?.style.borderTopStyle).toBe("double");
  });
});


describe("hauteur des lignes de tableaux Word", () => {
  it("conserve les hauteurs exactes et minimales de l'import jusqu'au réexport DOCX", async () => {
    const document = {
      type: "doc",
      content: [{
        type: "table",
        content: [
          {
            type: "tableRow",
            attrs: { rowHeight: 42, rowHeightRule: "exact" },
            content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Ligne exacte" }] }] }],
          },
          {
            type: "tableRow",
            attrs: { rowHeight: 64, rowHeightRule: "atLeast" },
            content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Ligne minimale" }] }] }],
          },
        ],
      }],
    };
    const bytes = buildDocxBytes(document);
    const archive = await JSZip.loadAsync(bytes);
    const sourceXml = await archive.file("word/document.xml")!.async("string");
    expect(sourceXml).toContain('<w:trHeight w:val="630" w:hRule="exact"/>');
    expect(sourceXml).toContain('<w:trHeight w:val="960" w:hRule="atLeast"/>');

    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const converted = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    const restored = await restoreDocxTableFormatting(converted.value, buffer);
    const rows = Array.from(new DOMParser().parseFromString(restored, "text/html").querySelectorAll("tr"));
    expect(rows).toHaveLength(2);
    expect(rows[0]?.getAttribute("data-writer-row-height")).toBe("42");
    expect(rows[0]?.getAttribute("data-writer-row-height-rule")).toBe("exact");
    expect(rows[1]?.getAttribute("data-writer-row-height")).toBe("64");
    expect(rows[1]?.getAttribute("data-writer-row-height-rule")).toBe("atLeast");
  });
});
describe("mise en page indépendante de chaque feuille dans Word et WPS", () => {
  it("réimporte les bordures et couleurs propres à chaque section Word/WPS", async () => {
    const zip = new JSZip();
    const border = (color: string) => `<w:pgBorders w:offsetFrom="page"><w:top w:val="single" w:color="${color}"/><w:left w:val="single" w:color="${color}"/><w:bottom w:val="single" w:color="${color}"/><w:right w:val="single" w:color="${color}"/></w:pgBorders>`;
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Première section</w:t></w:r><w:pPr><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/>${border("1E3A8A")}</w:sectPr></w:pPr></w:p>
      <w:p><w:r><w:t>Deuxième section</w:t></w:r></w:p>
      <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/>${border("B45309")}</w:sectPr>
    </w:body></w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await structureDocxSectionPages(
      '<p>Première section</p><div class="page-break section-break" data-section-break="true"></div><p>Deuxième section</p>',
      bytes,
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const pages = Array.from(parsed.querySelectorAll<HTMLElement>("section[data-writer-page]"));
    expect(pages).toHaveLength(2);
    const firstSettings = JSON.parse(pages[0]?.getAttribute("data-page-settings") || "{}");
    const secondSettings = JSON.parse(pages[1]?.getAttribute("data-page-settings") || "{}");
    expect(firstSettings).toMatchObject({ pageBorder: true, pageBorderColor: "#1e3a8a" });
    expect(secondSettings).toMatchObject({ pageBorder: true, pageBorderColor: "#b45309" });
  });

  it("exporte les dimensions, marges et colonnes de chaque page dans des sections OOXML distinctes", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [
        { type: "writerPage", attrs: { pageSettings: { format: "A4", orientation: "Portrait", margin: "Étroites", columns: 2, columnGap: 18, columnSeparator: true, columnEqualWidth: false, columnDefinitions: [{ width: "4200", space: "240" }, { width: "4700", space: "0" }] } }, content: [
          { type: "paragraph", content: [{ type: "text", text: "Première feuille A4" }] },
        ] },
        { type: "writerPage", attrs: { pageSettings: { format: "Letter", orientation: "Paysage", margin: "Larges", columns: 3, columnGap: 30, columnSeparator: false } }, content: [
          { type: "paragraph", content: [{ type: "text", text: "Deuxième feuille Letter paysage" }] },
        ] },
      ],
    });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain("<w:type w:val=\"nextPage\"/>");
    expect(xml).toContain("<w:pgSz w:w=\"11906\" w:h=\"16838\"/>");
    expect(xml).toContain("<w:cols w:num=\"2\" w:equalWidth=\"0\" w:sep=\"1\"><w:col w:w=\"4200\" w:space=\"240\"/><w:col w:w=\"4700\" w:space=\"0\"/></w:cols>");
    expect(xml).toContain("<w:pgSz w:w=\"15840\" w:h=\"12240\" w:orient=\"landscape\"/>");
    expect(xml).toContain("w:top=\"1984\" w:right=\"1984\" w:bottom=\"1984\" w:left=\"1984\"");
    expect(xml).toContain("<w:cols w:num=\"3\" w:space=\"450\"/>");
    expect((xml.match(/<w:sectPr>/g) || []).length).toBe(2);
  });

  it("réimporte les réglages de section exportés sans perdre le format des deux feuilles", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [
        { type: "writerPage", attrs: { pageSettings: { format: "A4", orientation: "Portrait", margin: "Étroites", columns: 2, columnGap: 18, columnSeparator: true, columnEqualWidth: false, columnDefinitions: [{ width: "4200", space: "240" }, { width: "4700", space: "0" }] } }, content: [
          { type: "paragraph", content: [{ type: "text", text: "Contenu A4" }] },
        ] },
        { type: "writerPage", attrs: { pageSettings: { format: "Letter", orientation: "Paysage", margin: "Larges", columns: 3, columnGap: 30 } }, content: [
          { type: "paragraph", content: [{ type: "text", text: "Contenu Letter" }] },
        ] },
      ],
    });
    const docxBuffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(docxBuffer).set(bytes);
    const restored = await restoreDocxPageBreaks("<p>Contenu A4</p><p>Contenu Letter</p>", docxBuffer);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const boundary = parsed.querySelector<HTMLElement>("[data-section-break='true']");
    expect(boundary).not.toBeNull();
    const layout = JSON.parse(boundary?.getAttribute("data-section-layout") || "{}");
    expect(layout.width).toBe("11906");
    expect(layout.height).toBe("16838");
    expect(layout.columns).toBe("2");
    expect(layout.columnEqualWidth).toBe("0");
    expect(layout.columnDefinitions).toEqual([{ width: "4200", space: "240" }, { width: "4700", space: "0" }]);
  });

  it("conserve les réglages de section lorsqu'un saut manuel termine la page précédente", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [
        { type: "writerPage", attrs: { pageSettings: { format: "A4", margin: "Étroites" } }, content: [
          { type: "paragraph", content: [{ type: "text", text: "Avant le saut" }] },
          { type: "pageBreak" },
        ] },
        { type: "writerPage", attrs: { pageSettings: { format: "Letter", orientation: "Paysage" } }, content: [
          { type: "paragraph", content: [{ type: "text", text: "Après le saut" }] },
        ] },
      ],
    });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:br w:type="page"/>');
    expect(xml).toContain('<w:type w:val="continuous"/>');
    expect(xml).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
    expect((xml.match(/<w:br w:type="page"\/>/g) || [])).toHaveLength(1);
    expect((xml.match(/<w:sectPr>/g) || [])).toHaveLength(2);
  });

  it("conserve les réglages de section lorsqu'un saut manuel commence la page suivante", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [
        { type: "writerPage", attrs: { pageSettings: { format: "A4", margin: "Étroites" } }, content: [
          { type: "paragraph", content: [{ type: "text", text: "Avant le saut" }] },
        ] },
        { type: "writerPage", attrs: { pageSettings: { format: "Letter", orientation: "Paysage" } }, content: [
          { type: "pageBreak" },
          { type: "paragraph", content: [{ type: "text", text: "Après le saut" }] },
        ] },
      ],
    });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:type w:val="continuous"/>');
    expect(xml).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
    expect((xml.match(/<w:br w:type="page"\/>/g) || [])).toHaveLength(1);
    expect((xml.match(/<w:sectPr>/g) || [])).toHaveLength(2);
  });
});

describe("sécurisation des identifiants de notes dans DOCX", () => {
  it("attribue des identifiants uniques et synchronisés aux références et aux notes", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "paragraph",
        content: [
          { type: "text", text: "A" },
          { type: "footnote", attrs: { number: 7, note: "Première note" } },
          { type: "text", text: "B" },
          { type: "footnote", attrs: { number: 7, note: "Deuxième note" } },
          { type: "text", text: "C" },
          { type: "footnote", attrs: { number: "invalide", note: "Troisième note" } },
        ],
      }],
    });
    const archive = await JSZip.loadAsync(bytes);
    const documentXml = await archive.file("word/document.xml")!.async("string");
    const footnotesXml = await archive.file("word/footnotes.xml")!.async("string");
    const referenceIds = [...documentXml.matchAll(/<w:footnoteReference w:id="(\d+)"\/>/g)].map(match => match[1]);
    const noteIds = [...footnotesXml.matchAll(/<w:footnote w:id="(\d+)">/g)].map(match => match[1]);
    expect(referenceIds).toEqual(["7", "8", "9"]);
    expect(noteIds).toEqual(["7", "8", "9"]);
    expect(new Set(referenceIds).size).toBe(referenceIds.length);
  });

  it("conserve les distances d’en-tête et de pied nulles dans le XML Word exporté", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "writerPage",
        attrs: { pageSettings: {
          format: "A4", orientation: "Portrait",
          pageInsets: { top: 72, right: 72, bottom: 72, left: 72 },
          headerDistance: "0cm", footerDistance: "0cm",
          headerText: "En-tête conservé", footerText: "Pied conservé",
        } },
        content: [{ type: "paragraph", content: [{ type: "text", text: "Corps du document" }] }],
      }],
    });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('w:header="0"');
    expect(xml).toContain('w:footer="0"');
    expect(await archive.file("word/section0Header0.xml")!.async("string")).toContain("En-tête conservé");
    expect(await archive.file("word/section0Footer0.xml")!.async("string")).toContain("Pied conservé");
  });

  it("exporte les en-têtes et pieds distincts de chaque section DOCX", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [
        { type: "writerPage", attrs: { pageSettings: {
          format: "A4", headerText: "En-tête première section", footerText: "Pied première section",
          firstHeaderText: "Première page section 1", evenFooterText: "Pied pair section 1", differentOddEvenPages: true,
        } }, content: [{ type: "paragraph", content: [{ type: "text", text: "Section une" }] }] },
        { type: "writerPage", attrs: { pageSettings: {
          format: "Letter", headerText: "En-tête deuxième section", footerText: "Pied deuxième section",
        } }, content: [{ type: "paragraph", content: [{ type: "text", text: "Section deux" }] }] },
      ],
    });
    const archive = await JSZip.loadAsync(bytes);
    const documentXml = await archive.file("word/document.xml")!.async("string");
    const rels = await archive.file("word/_rels/document.xml.rels")!.async("string");
    const firstHeader = await archive.file("word/section0Header0.xml")!.async("string");
    const secondHeader = await archive.file("word/section1Header0.xml")!.async("string");
    const firstFooter = await archive.file("word/section0Footer0.xml")!.async("string");
    const secondFooter = await archive.file("word/section1Footer0.xml")!.async("string");
    expect(documentXml).toContain('r:id="rIdSection0Header0"');
    expect(documentXml).toContain('r:id="rIdSection1Header0"');
    expect(documentXml).toContain('r:id="rIdSection0Footer0"');
    expect(documentXml).toContain('r:id="rIdSection1Footer0"');
    expect(rels).toContain('Target="section0Header0.xml"');
    expect(rels).toContain('Target="section1Footer0.xml"');
    expect(firstHeader).toContain("En-tête première section");
    expect(secondHeader).toContain("En-tête deuxième section");
    expect(firstFooter).toContain("Pied première section");
    expect(secondFooter).toContain("Pied deuxième section");
    expect(await archive.file("word/section0Header1.xml")!.async("string")).toContain("Première page section 1");
    expect(await archive.file("word/section0Footer2.xml")!.async("string")).toContain("Pied pair section 1");
  });
});


describe("héritage des dimensions de page entre sections DOCX", () => {
  it("conserve le format et les marges lorsque la dernière section omet les propriétés inchangées", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:r><w:t>Contenu de la première section</w:t></w:r>
          <w:pPr><w:sectPr><w:type w:val="nextPage"/>
            <w:pgSz w:w="11906" w:h="16838"/>
            <w:pgMar w:top="720" w:right="900" w:bottom="840" w:left="1080" w:header="360" w:footer="360"/>
            <w:cols w:num="1"/>
          </w:sectPr></w:pPr>
        </w:p>
        <w:p><w:r><w:t>Contenu de la deuxième section</w:t></w:r></w:p>
        <w:sectPr><w:cols w:num="2" w:space="360"/></w:sectPr>
      </w:body></w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxPageBreaks(
      "<p>Contenu de la première section</p><p>Contenu de la deuxième section</p>",
      bytes,
    );
    const structured = await structureDocxSectionPages(restored, bytes);
    const parsed = new DOMParser().parseFromString(structured, "text/html");
    const pages = Array.from(parsed.querySelectorAll<HTMLElement>("section[data-writer-page]"));
    const first = JSON.parse(pages[0]?.getAttribute("data-page-settings") || "{}");
    const second = JSON.parse(pages[1]?.getAttribute("data-page-settings") || "{}");

    expect(pages).toHaveLength(2);
    expect(first).toMatchObject({
      format: "A4",
      orientation: "Portrait",
      pageInsets: { top: 48, right: 60, bottom: 56, left: 72 },
    });
    expect(second).toMatchObject({
      format: "A4",
      orientation: "Portrait",
      pageInsets: { top: 48, right: 60, bottom: 56, left: 72 },
      columns: 2,
    });
    expect(pages[0]?.textContent).toContain("Contenu de la première section");
    expect(pages[1]?.textContent).toContain("Contenu de la deuxième section");
  });
});

describe("DOCX internal bookmarks and links", () => {
  it("writes bookmark targets and internal table-of-contents links without external relationships", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Sommaire chapitre", marks: [{ type: "link", attrs: { href: "#HeadingOne" } }] }] },
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Chapitre un", marks: [{ type: "bookmark", attrs: { name: "HeadingOne" } }] }] },
      ],
    });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    const rels = await archive.file("word/_rels/document.xml.rels")!.async("string");
    expect(xml).toContain('<w:hyperlink w:anchor="HeadingOne"');
    expect(xml).toContain('<w:bookmarkStart w:id="1" w:name="HeadingOne"/>');
    expect(xml).toContain('<w:bookmarkEnd w:id="1"/>');
    expect(rels).not.toContain('Target="#HeadingOne"');
  });
});
describe("dimensions physiques DOCX", () => {
  it("réexporte exactement les dimensions physiques personnalisées importées", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "writerPage",
        attrs: { pageSettings: {
          format: "A4",
          orientation: "Portrait",
          pageWidthPx: 13000 / 15,
          pageHeightPx: 19000 / 15,
          pageInsets: { top: 80, right: 1100 / 15, bottom: 1300 / 15, left: 60 },
        } },
        content: [{ type: "paragraph", content: [{ type: "text", text: "Papier personnalisé" }] }],
      }],
    });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:pgSz w:w="13000" w:h="19000"/>');
  });

  it("conserve les dimensions exactes d'un format Word personnalisé", () => {
    const settings = docxSectionLayoutToWriterSettings(JSON.stringify({
      width: "13000", height: "19000", orientation: "portrait",
      left: "900", right: "1100", top: "1200", bottom: "1300",
    }));
    expect(settings).not.toBeNull();
    expect(settings?.["pageWidthPx"]).toBeCloseTo(13000 / 15);
    expect(settings?.["pageHeightPx"]).toBeCloseTo(19000 / 15);
    expect(settings?.["format"]).toBe("A4");
    expect(settings?.["orientation"]).toBe("Portrait");
    expect(settings?.["pageInsets"]).toEqual({
      top: 80, right: 1100 / 15, bottom: 1300 / 15, left: 60,
    });
  });
});

  it("préserve la couleur, l’épaisseur et l’espacement du séparateur des notes à l’export DOCX", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{ type: "paragraph", content: [
        { type: "text", text: "Texte" },
        { type: "footnote", attrs: { number: 1, note: "Note de référence" } },
      ] }],
    }, {
      footnoteSeparatorColor: "#336699",
      footnoteSeparatorWidth: 12,
      footnoteSeparatorSpace: 4,
    });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/footnotes.xml")!.async("string");
    expect(xml).toContain('w:val="single" w:sz="12" w:space="4" w:color="336699"');
  });

describe("export DOCX des notes de fin", () => {
  it("écrit les références, le contenu riche et les relations OOXML des notes de fin", async () => {
    const bytes = buildDocxBytes({ type: "doc", content: [
      { type: "paragraph", content: [
        { type: "text", text: "Une affirmation" },
        { type: "endnote", attrs: {
          number: 3,
          note: "Source de référence",
          noteContent: [{
            type: "paragraph",
            attrs: { textAlign: "right" },
            content: [{ type: "text", text: "Source de référence", marks: [{ type: "bold" }] }],
          }],
        } },
      ] },
    ] });
    const zip = await JSZip.loadAsync(bytes);
    const documentXml = await zip.file("word/document.xml")!.async("string");
    const endnotesXml = await zip.file("word/endnotes.xml")!.async("string");
    const relationships = await zip.file("word/_rels/document.xml.rels")!.async("string");
    const contentTypes = await zip.file("[Content_Types].xml")!.async("string");

    expect(documentXml).toContain('<w:endnoteReference w:id="3"/>');
    expect(endnotesXml).toContain('<w:endnote w:id="3">');
    expect(endnotesXml).toContain("<w:endnoteRef/>");
    expect(endnotesXml).toContain("Source de référence");
    expect(endnotesXml).toContain("<w:b/>");
    expect(endnotesXml).toContain('<w:jc w:val="right"/>');
    expect(relationships).toContain('relationships/endnotes" Target="endnotes.xml"');
    expect(contentTypes).toContain('/word/endnotes.xml');
    expect(contentTypes).toContain('wordprocessingml.endnotes+xml');
  });

  it("ne duplique pas dans le corps la section de notes de fin déjà représentée par les références natives", async () => {
    const bytes = buildDocxBytes({ type: "doc", content: [
      { type: "paragraph", content: [
        { type: "text", text: "Texte principal" },
        { type: "endnote", attrs: { number: 1, note: "Note unique" } },
      ] },
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Notes de fin" }] },
      { type: "orderedList", content: [{
        type: "listItem",
        content: [{ type: "paragraph", content: [
          { type: "text", text: "Note unique", marks: [{ type: "bookmark", attrs: { name: "endnote-1" } }] },
        ] }],
      }] },
    ] });
    const zip = await JSZip.loadAsync(bytes);
    const documentXml = await zip.file("word/document.xml")!.async("string");
    const endnotesXml = await zip.file("word/endnotes.xml")!.async("string");

    expect(documentXml).toContain("Texte principal");
    expect(documentXml).not.toContain("Notes de fin");
    expect(documentXml).not.toContain("Note unique");
    expect(endnotesXml.match(/<w:endnote w:id="1">/g)).toHaveLength(1);
    expect(endnotesXml).toContain("Note unique");
  });
});

  it("effectue un aller-retour DOCX des notes de fin avec renvoi cliquable et contenu riche", async () => {
    const bytes = buildDocxBytes({ type: "doc", content: [
      { type: "paragraph", content: [
        { type: "text", text: "Texte principal avec référence" },
        { type: "endnote", attrs: {
          number: 6,
          note: "Référence bibliographique complète",
          noteContent: [{
            type: "paragraph",
            content: [{ type: "text", text: "Référence bibliographique complète", marks: [{ type: "italic" }] }],
          }],
        } },
      ] },
    ] });
    const html = await restoreDocxEndnotes("<p>Texte principal avec référence</p>", bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer);
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");

    expect(parsed.querySelector('sup.endnote-ref[data-en-num="6"]')).not.toBeNull();
    expect(parsed.querySelector('a[href="#endnote-6"]')).not.toBeNull();
    expect(parsed.querySelector("[data-writer-endnotes] #endnote-6")?.textContent).toContain("Référence bibliographique complète");
    expect(parsed.querySelector("[data-writer-endnotes] #endnote-6 em")?.textContent).toContain("Référence bibliographique complète");
    expect(parsed.querySelector('#endnote-6 a[href^="#endnote-ref-6"]')).not.toBeNull();
  });

describe("importation DOCX complète des notes de fin", () => {
  it("conserve les renvois et l'annexe de notes après le pipeline réel d'import", async () => {
    const bytes = buildDocxBytes({ type: "doc", content: [
      { type: "paragraph", content: [
        { type: "text", text: "Argument documenté" },
        { type: "endnote", attrs: {
          number: 4,
          note: "Ouvrage de référence",
          noteContent: [{
            type: "paragraph",
            content: [{ type: "text", text: "Ouvrage de référence", marks: [{ type: "bold" }] }],
          }],
        } },
      ] },
    ] });
    const file = {
      name: "notes-de-fin.docx",
      size: bytes.byteLength,
      arrayBuffer: async () => bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer,
    } as File;
    const imported = await importDocumentFile(file);

    expect(imported.html).toContain("Argument documenté");
    expect(imported.html).toContain('class="endnote-ref"');
    expect(imported.html).toContain('data-en-num="4"');
    expect(imported.html).toContain('data-writer-endnotes="true"');
    expect(imported.html).toContain("Ouvrage de référence");
    expect(imported.html).toContain("<strong>Ouvrage de référence</strong>");
  });
});

describe("distances d’en-tête et de pied DOCX", () => {
  it("conserve les distances nulles fournies par les options globales", async () => {
    const archive = await JSZip.loadAsync(buildDocxBytes(
      { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Corps" }] }] },
      { headerDistance: "0cm", footerDistance: "0cm" },
    ));
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('w:header="0"');
    expect(xml).toContain('w:footer="0"');
  });
});

describe("géométrie DOCX propre à chaque section Writer", () => {
  it("exporte les dimensions et les quatre marges de chaque section sans réutiliser celles de la dernière", async () => {
    const document = {
      type: "doc",
      content: [
        {
          type: "writerPage",
          attrs: { pageSettings: {
            pageWidthPx: 800, pageHeightPx: 1000,
            pageInsets: { top: 60, right: 70, bottom: 80, left: 50 },
            headerDistance: "1cm", footerDistance: "1.5cm",
          } },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Section A4 personnalisée" }] }],
        },
        {
          type: "writerPage",
          attrs: { pageSettings: {
            pageWidthPx: 900, pageHeightPx: 1200,
            pageInsets: { top: 90, right: 100, bottom: 110, left: 80 },
            headerDistance: "2cm", footerDistance: "2.5cm",
          } },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Section suivante" }] }],
        },
      ],
    };
    const archive = await JSZip.loadAsync(buildDocxBytes(document));
    const xml = await archive.file("word/document.xml")!.async("string");
    const sectionProperties = xml.split("<w:sectPr>").slice(1).map(part => `<w:sectPr>${part.split("</w:sectPr>")[0]}</w:sectPr>`);

    expect(sectionProperties).toHaveLength(2);
    expect(sectionProperties[0]).toContain('<w:pgSz w:w="12000" w:h="15000"/>');
    expect(sectionProperties[0]).toContain('w:top="900" w:right="1050" w:bottom="1200" w:left="750"');
    expect(sectionProperties[0]).toContain('w:header="567" w:footer="851"');
    expect(sectionProperties[1]).toContain('<w:pgSz w:w="13500" w:h="18000"/>');
    expect(sectionProperties[1]).toContain('w:top="1350" w:right="1500" w:bottom="1650" w:left="1200"');
    expect(sectionProperties[1]).toContain('w:header="1134" w:footer="1418"');
  });
});


describe("marges physiques globales DOCX", () => {
  it("conserve les quatre marges asymétriques lorsque le document ne contient pas de marqueur writerPage", async () => {
    const archive = await JSZip.loadAsync(buildDocxBytes(
      { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Corps importé" }] }] },
      { pageInsets: { top: 60, right: 80, bottom: 100, left: 40 }, headerDistance: "0cm", footerDistance: "0cm" },
    ));
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('w:top="900" w:right="1200" w:bottom="1500" w:left="600"');
  });
});


describe("aller-retour DOCX des marges et des marges d’en-tête/pied", () => {
  it("importe puis réexporte les distances et les quatre marges physiques d’une section", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>
        <w:p><w:r><w:t>Contenu à préserver</w:t></w:r><w:pPr><w:sectPr><w:headerReference w:type="default" r:id="rIdHeader"/><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="900" w:right="1000" w:bottom="1100" w:left="800" w:header="300" w:footer="450" w:gutter="0"/></w:sectPr></w:pPr></w:p>
        <w:sectPr/>
      </w:body></w:document>`);
    zip.file("word/_rels/document.xml.rels", `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>`);
    zip.file("word/header1.xml", '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>En-tête source</w:t></w:r></w:p></w:hdr>');
    zip.file("word/footer1.xml", '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Pied source</w:t></w:r></w:p></w:ftr>');
    const source = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxPageBreaks("<p>Contenu à préserver</p>", source);
    const structured = await structureDocxSectionPages(restored, source);
    const imported = new DOMParser().parseFromString(structured, "text/html");
    const page = imported.querySelector<HTMLElement>("section[data-writer-page]");
    expect(page).not.toBeNull();
    const settings = JSON.parse(page?.getAttribute("data-page-settings") || "{}");
    expect(settings).toMatchObject({ headerText: "En-tête source", footerText: "Pied source" });
    expect(settings.pageInsets.top).toBeCloseTo(60);
    expect(settings.pageInsets.right).toBeCloseTo(1000 / 15);
    expect(settings.pageInsets.bottom).toBeCloseTo(1100 / 15);
    expect(settings.pageInsets.left).toBeCloseTo(800 / 15);
    expect(settings.headerDistance).toBe("0.52917cm");
    expect(settings.footerDistance).toBe("0.79375cm");

    const exported = await JSZip.loadAsync(buildDocxBytes({ type: "doc", content: [{
      type: "writerPage", attrs: { pageSettings: settings },
      content: [{ type: "paragraph", content: [{ type: "text", text: "Contenu à préserver" }] }],
    }] }));
    const documentXml = await exported.file("word/document.xml")!.async("string");
    expect(documentXml).toContain('w:top="900" w:right="1000" w:bottom="1100" w:left="800"');
    expect(documentXml).toContain('w:header="300" w:footer="450"');
    expect(await exported.file("word/section0Header0.xml")!.async("string")).toContain("En-tête source");
    expect(await exported.file("word/section0Footer0.xml")!.async("string")).toContain("Pied source");
  });
  it("supprime le point décimal final des distances DOCX entières", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Texte</w:t></w:r><w:pPr><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="900" w:right="1000" w:bottom="1100" w:left="800" w:header="72000" w:footer="144000"/></w:sectPr></w:pPr></w:p>
      <w:sectPr/>
    </w:body></w:document>`);
    const source = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxPageBreaks("<p>Texte</p>", source);
    const structured = await structureDocxSectionPages(restored, source);
    const imported = new DOMParser().parseFromString(structured, "text/html");
    const page = imported.querySelector<HTMLElement>("section[data-writer-page]");
    const settings = JSON.parse(page?.getAttribute("data-page-settings") || "{}");
    expect(settings.headerDistance).toBe("127cm");
    expect(settings.footerDistance).toBe("254cm");
  });
});
