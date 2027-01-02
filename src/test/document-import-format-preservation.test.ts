import { describe, expect, it } from "vitest";
import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TextStyleKit } from "@tiptap/extension-text-style";
import TextAlign from "@tiptap/extension-text-align";
import { WriterPageNode } from "@/lib/writer-page-node";
import { Footnote, collectFootnotes } from "@/lib/footnotes";
import { normalizeWriterDocumentHtml } from "@/lib/writer-document-html-migration";
import Link from "@tiptap/extension-link";
import { Bookmark, WriterLayout } from "@/lib/writer-layout";
import { decodeDocumentText, decodeRtfToHtml, readRtfLayout, htmlPageBreaksToWriterHtml, pdfTextItemsToPlainText, pdfTextItemsToHtml, pdfOcrTextToHtml, pdfPagesToWriterHtml, docxSectionLayoutToWriterSettings, isOpenXmlWordFileName, readDocxLayout, readOdtLayout, pdfPageSizesToWriterLayout, htmlPageRulesToWriterLayout, restoreDocxDirectFormatting, restoreDocxNumbering, restoreDocxTableFormatting, restoreDocxBookmarks, sanitizeDocumentHtml, restoreDocxEndnotes, restoreDocxFootnotes, restoreDocxImageDimensions, restoreDocxTextBoxes, restoreDocxPageBreaks, structureDocxSectionPages, retainDocxSourcePageCount, importDocumentFile, WRITER_IMPORT_ACCEPT, WRITER_IMPORT_EXTENSIONS, WRITER_IMPORT_FORMATS } from "@/lib/document-import";
import { buildDocxBytes } from "@/lib/docx-export";
import { parseWriterImageDimension } from "@/lib/writer-image-model";
import { layoutWriterShapeTextRuns } from "@/lib/writer-shape";


describe("extraction du texte PDF", () => {
  it("évite de doubler l'espace entre les deux premiers mots d'un paragraphe", () => {
    const html = pdfTextItemsToHtml([
      { str: "Premier", transform: [10, 0, 0, 10, 20, 700], width: 34, height: 10 },
      { str: " mot du paragraphe", transform: [10, 0, 0, 10, 54.5, 700], width: 90, height: 10, hasEOL: true },
    ]);
    const visibleText = new DOMParser().parseFromString(html, "text/html").body.textContent;
    expect(visibleText).toBe("Premier mot du paragraphe");
    expect(visibleText).not.toContain("Premier  mot");
    const plain = pdfTextItemsToPlainText([
      { str: "Premier", transform: [10, 0, 0, 10, 20, 700], width: 34, height: 10 },
      { str: " mot du paragraphe", transform: [10, 0, 0, 10, 54.5, 700], width: 90, height: 10, hasEOL: true },
    ]);
    expect(plain).toBe("Premier mot du paragraphe\n");
  });

  it("conserve une séparation quand PDF.js signale un espace géométrique entre deux fragments", () => {
    const html = pdfTextItemsToHtml([
      { str: "Premier", transform: [10, 0, 0, 10, 20, 700], width: 34, height: 10 },
      { str: "mot", transform: [10, 0, 0, 10, 57, 700], width: 20, height: 10, hasEOL: true },
    ]);
    expect(new DOMParser().parseFromString(html, "text/html").body.textContent).toBe("Premier mot");
  });

  it("regroupe les lignes PDF d'un même paragraphe et sépare les paragraphes par leur écart vertical", () => {
    const html = pdfTextItemsToHtml([
      { str: "Première ligne", transform: [10, 0, 0, 10, 20, 700], height: 10, hasEOL: true },
      { str: "Deuxième ligne", transform: [10, 0, 0, 10, 20, 688], height: 10, hasEOL: true },
      { str: "Nouveau paragraphe", transform: [10, 0, 0, 10, 20, 660], height: 10, hasEOL: true },
    ]);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    expect(parsed.body.querySelectorAll("p")).toHaveLength(2);
    expect(parsed.body.querySelectorAll("p")[0]?.innerHTML).toContain("<br>");
    expect(parsed.body.textContent).toBe("Première ligneDeuxième ligneNouveau paragraphe");
  });

  it("convertit les fins de ligne PDF.js en vrais retours à la ligne", () => {
    const text = pdfTextItemsToPlainText([
      { str: "Première ligne", hasEOL: true },
      { str: "Deuxième ligne", hasEOL: true },
      { str: "Dernière ligne", hasEOL: false },
    ]);
    expect(text).toBe("Première ligne\nDeuxième ligne\nDernière ligne ");
    expect(text.match(/\n/g)).toHaveLength(2);
  });
});

describe("import DOCX de bout en bout", () => {
  it("conserve les styles hérités jusque dans le modèle TipTap final de Writer", async () => {
    const zip = await import("jszip");
    const source = buildDocxBytes({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Texte du corps à préserver" }] }],
    });
    const archive = await zip.default.loadAsync(source);
    archive.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:pPr><w:pStyle w:val="CorpsBersa"/></w:pPr><w:r><w:t>Texte du corps à préserver</w:t></w:r></w:p>
        <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr>
      </w:body></w:document>`);
    archive.file("word/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Aptos"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>
        <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Calibri"/><w:sz w:val="28"/><w:color w:val="1F4E79"/><w:b/></w:rPr></w:style>
        <w:style w:type="paragraph" w:styleId="CorpsBersa"><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="both"/><w:spacing w:after="240"/></w:pPr><w:rPr><w:rFonts w:ascii="Aptos"/><w:sz w:val="26"/><w:i/></w:rPr></w:style>
      </w:styles>`);
    const bytes = await archive.generateAsync({ type: "arraybuffer" });
    const file = {
      name: "corps-style-heritage.docx",
      size: bytes.byteLength,
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      arrayBuffer: async () => bytes,
    } as File;

    const imported = await importDocumentFile(file);
    const clean = sanitizeDocumentHtml(imported.html);
    const normalized = normalizeWriterDocumentHtml(clean);
    const WriterDocument = Node.create({ name: "doc", topNode: true, content: "writerPage+" });
    const editor = new Editor({
      extensions: [
        StarterKit.configure({ document: false, orderedList: false }),
        WriterDocument,
        WriterPageNode,
        TextStyleKit,
        TextAlign.configure({ types: ["heading", "paragraph", "tableCell", "tableHeader"] }),
      ],
      content: normalized,
    });
    try {
      const json = JSON.stringify(editor.getJSON());
      expect(json).toContain("Aptos");
      expect(json).toContain("Calibri");
      expect(json).toContain('"fontSize":"13pt"');
      expect(json).toContain('"type":"bold"');
      expect(json).toContain('"type":"italic"');
      expect(json).toContain('"color":"#1f4e79"');
      expect(json).toContain('"textAlign":"justify"');
      expect(editor.getText()).toContain("Texte du corps à préserver");
    } finally {
      editor.destroy();
    }
  });

  it("conserve l'alignement propre de chaque paragraphe Word : gauche, centré, droite et justifié", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:pPr><w:jc w:val="left"/></w:pPr><w:r><w:t>Paragraphe gauche</w:t></w:r></w:p>
        <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>Paragraphe centré</w:t></w:r></w:p>
        <w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t>Paragraphe droite</w:t></w:r></w:p>
        <w:p><w:pPr><w:jc w:val="both"/></w:pPr><w:r><w:t>Paragraphe justifié</w:t></w:r></w:p>
        <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr>
      </w:body></w:document>`);
    zip.file("word/styles.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const file = {
      name: "alignements-paragraphes.docx",
      size: bytes.byteLength,
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      arrayBuffer: async () => bytes,
    } as File;

    const imported = await importDocumentFile(file);
    const parsed = new DOMParser().parseFromString(imported.html, "text/html");
    const expected = [
      ["Paragraphe gauche", "left"],
      ["Paragraphe centré", "center"],
      ["Paragraphe droite", "right"],
      ["Paragraphe justifié", "justify"],
    ] as const;
    for (const [label, alignment] of expected) {
      const paragraph = Array.from(parsed.querySelectorAll("p")).find(node => node.textContent === label);
      expect(paragraph, label).toBeDefined();
      expect((paragraph as HTMLElement).style.textAlign, label).toBe(alignment);
    }
  });

  it("passe par le véritable importeur et restitue le contenu dans une feuille Writer", async () => {
    const source = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Rapport de validation" }] },
        { type: "paragraph", attrs: { textAlign: "justify" }, content: [
          { type: "text", text: "Texte " },
          { type: "text", text: "important", marks: [{ type: "bold" }, { type: "textStyle", attrs: { fontFamily: "Arial", fontSize: "14pt", color: "#c00000" } }] },
        ] },
        { type: "writerShape", attrs: { shape: "Rectangle", width: 180, height: 90, text: "Forme réellement importée", fill: "#fff2cc", stroke: "#1f4e79" } },
      ],
    };
    const bytes = buildDocxBytes(source, { format: "Letter", landscape: true, marginCm: 1.5 });
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    // L'environnement de test ne fournit pas toujours File.arrayBuffer().
    // Le contrat de l'importeur est le nom, la taille et la lecture binaire.
    const file = {
      name: "roundtrip-writer.docx",
      size: buffer.byteLength,
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      arrayBuffer: async () => buffer,
    } as File;

    const imported = await importDocumentFile(file);
    const parsed = new DOMParser().parseFromString(imported.html, "text/html");
    const pages = Array.from(parsed.querySelectorAll("section[data-writer-page]"));

    expect(pages).toHaveLength(1);
    expect(pages[0]?.textContent).toContain("Rapport de validation");
    expect(pages[0]?.textContent).toContain("Texte important");
    expect(pages[0]?.querySelector("strong, b")).not.toBeNull();
    const importedRun = Array.from(pages[0]?.querySelectorAll<HTMLElement>('[data-word-run]') || [])
      .find(run => run.textContent === "important");
    expect(importedRun?.getAttribute("style")).toContain("Arial");
    expect(importedRun?.getAttribute("style")).toContain("14pt");
    expect(importedRun?.getAttribute("style")).toContain("#c00000");
    const importedShape = pages[0]?.querySelector<SVGElement>('svg[data-bersa-vector-shape]');
    expect(importedShape).not.toBeNull();
    expect(importedShape?.getAttribute("data-bersa-text")).toBe("Forme réellement importée");
    expect(importedShape?.getAttribute("data-bersa-fill")?.toLowerCase()).toBe("#fff2cc");
    expect(importedShape?.getAttribute("data-bersa-stroke")?.toLowerCase()).toBe("#1f4e79");
    expect(imported.layout).toMatchObject({ format: "Letter", orientation: "Paysage" });
    expect(parsed.querySelector(".page-break")).toBeNull();
  });
});

describe("en-têtes et pieds DOCX liés aux sections", () => {
  it("importe les relations Word réelles et conserve les marges physiques dans la feuille Writer", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
        xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <w:body>
          <w:p><w:r><w:t>Corps du document de contrôle</w:t></w:r></w:p>
          <w:sectPr>
            <w:headerReference w:type="default" r:id="rIdHeader"/>
            <w:footerReference w:type="default" r:id="rIdFooter"/>
            <w:pgSz w:w="11906" w:h="16838"/>
            <w:pgMar w:top="1080" w:right="720" w:bottom="900" w:left="1440"
              w:header="360" w:footer="420" w:gutter="120"/>
          </w:sectPr>
        </w:body>
      </w:document>`);
    zip.file("word/_rels/document.xml.rels", `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>
        <Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
      </Relationships>`);
    zip.file("word/header1.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>EN-TÊTE DE CONTRÔLE</w:t></w:r></w:p>
      </w:hdr>`);
    zip.file("word/footer1.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t>PIED DE CONTRÔLE</w:t></w:r></w:p>
      </w:ftr>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const structured = await structureDocxSectionPages("<p>Corps du document de contrôle</p>", bytes);
    const parsed = new DOMParser().parseFromString(structured, "text/html");
    const page = parsed.querySelector<HTMLElement>("section[data-writer-page]");
    expect(parsed.querySelectorAll("section[data-writer-page]")).toHaveLength(1);
    expect(page?.textContent).toContain("Corps du document de contrôle");
    const rawSettings = page?.getAttribute("data-page-settings");
    expect(rawSettings).toBeTruthy();
    const settings = JSON.parse(rawSettings || "{}") as Record<string, unknown>;
    expect(settings).toMatchObject({
      headerText: "EN-TÊTE DE CONTRÔLE",
      footerText: "PIED DE CONTRÔLE",
      headerAlign: "center",
      footerAlign: "right",
      headerDistance: "0.635cm",
      footerDistance: "0.74083cm",
    });
    const physical = docxSectionLayoutToWriterSettings(JSON.stringify({
      width: "11906", height: "16838", top: "1080", right: "720",
      bottom: "900", left: "1440", gutter: "120", header: "360", footer: "420",
    }));
    expect(physical?.["pageInsets"]).toMatchObject({
      left: expect.any(Number), right: expect.any(Number),
      top: expect.any(Number), bottom: expect.any(Number),
    });
    expect((physical?.["pageInsets"] as Record<string, number>)["left"])
      .toBeGreaterThan((physical?.["pageInsets"] as Record<string, number>)["right"] as number);
  });
});

describe("styles de tableaux WPS et Word", () => {
  it("restaure les règles firstRow/lastRow du style OOXML sans écraser le format direct", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:tbl><w:tblPr><w:tblStyle w:val="MediumGrid3Accent1"/><w:tblLook w:firstRow="1" w:lastRow="1" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>
        <w:tblGrid><w:gridCol w:w="2400"/></w:tblGrid>
        <w:tr><w:tc><w:p><w:r><w:t>En-tête du tableau</w:t></w:r></w:p></w:tc></w:tr>
        <w:tr><w:tc><w:p><w:r><w:t>Première ligne de données</w:t></w:r></w:p></w:tc></w:tr>
        <w:tr><w:tc><w:tcPr><w:tcMar><w:top w:w="30" w:type="dxa"/></w:tcMar><w:shd w:val="clear" w:fill="C00000"/></w:tcPr><w:p><w:r><w:t>Cellule personnalisée</w:t></w:r></w:p></w:tc></w:tr>
      </w:tbl><w:sectPr/>
    </w:body></w:document>`);
    zip.file("word/styles.xml", `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:style w:type="table" w:styleId="NormalTable"><w:name w:val="Normal Table"/>
        <w:tblPr><w:tblCellMar><w:top w:w="120" w:type="dxa"/><w:left w:w="90" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar></w:tblPr>
      </w:style>
      <w:style w:type="table" w:styleId="MediumGrid3"><w:name w:val="Medium Grid 3 Accent 1"/><w:basedOn w:val="NormalTable"/>
        <w:tblPr><w:tblBorders><w:top w:val="single" w:sz="8" w:color="4F81BD"/><w:left w:val="single" w:sz="8" w:color="4F81BD"/><w:bottom w:val="single" w:sz="8" w:color="4F81BD"/><w:right w:val="single" w:sz="8" w:color="4F81BD"/><w:insideH w:val="single" w:sz="4" w:color="9BBB59"/><w:insideV w:val="single" w:sz="4" w:color="9BBB59"/></w:tblBorders></w:tblPr>
        <w:tblStylePr w:type="firstRow"><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr><w:tcPr><w:shd w:val="clear" w:fill="4F81BD"/></w:tcPr></w:tblStylePr>
        <w:tblStylePr w:type="band1Horz"><w:tcPr><w:shd w:val="clear" w:fill="DCE6F1" w:themeFill="text1" w:themeFillTint="7F"/></w:tcPr></w:tblStylePr>
        <w:tblStylePr w:type="lastRow"><w:rPr><w:color w:val="auto" w:themeColor="accent1"/></w:rPr><w:tcPr><w:shd w:val="clear" w:fill="9BBB59"/></w:tcPr></w:tblStylePr>
      </w:style>
    </w:styles>`);
    zip.file("word/theme/theme1.xml", `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:clrScheme name="Office"><a:accent1><a:srgbClr val="4F81BD"/></a:accent1><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1></a:clrScheme></a:themeElements></a:theme>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxTableFormatting(
      "<table><tbody><tr><td><p>En-tête du tableau</p></td></tr><tr><td><p>Première ligne de données</p></td></tr><tr><td><p>Cellule personnalisée</p></td></tr></tbody></table>",
      buffer,
    );
    const table = new DOMParser().parseFromString(html, "text/html").querySelector("table");
    const cells = Array.from(table?.querySelectorAll("td") || []);
    expect(table?.getAttribute("data-writer-table-style")).toBe("MediumGrid3Accent1");
    expect(table?.getAttribute("data-writer-table-cell-margins")).toBe("120,90,60,90");
    expect(cells[0]?.style.backgroundColor).toBe("rgb(79, 129, 189)");
    expect(cells[0]?.style.fontWeight).toBe("bold");
    expect(cells[0]?.style.color).toBe("rgb(255, 255, 255)");
    expect(cells[0]?.getAttribute("style")).toContain("padding:8px");
    expect(cells[0]?.style.borderTopStyle).toBe("solid");
    expect(["#4f81bd", "rgb(79, 129, 189)"]).toContain(cells[0]?.style.borderTopColor);
    // WPS themeFill/text1 plus themeFillTint takes precedence over cached w:fill.
    expect(cells[1]?.style.backgroundColor).toBe("rgb(127, 127, 127)");
    expect(cells[2]?.style.backgroundColor).toBe("rgb(192, 0, 0)");
    expect(cells[2]?.style.color).toBe("rgb(79, 129, 189)");
    expect(cells[2]?.style.paddingTop).toBe("2px");
    expect(cells[1]?.style.borderLeftStyle).toBe("solid");
    expect(["#4f81bd", "rgb(79, 129, 189)"]).toContain(cells[1]?.style.borderLeftColor);
  });

  it("n'active pas lastRow lorsque w:tblLook est absent (défaut OOXML/WPS)", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:tbl><w:tblPr><w:tblStyle w:val="MediumGrid3Accent1"/></w:tblPr>
        <w:tr><w:tc><w:p><w:r><w:t>En-tête</w:t></w:r></w:p></w:tc></w:tr>
        <w:tr><w:tc><w:p><w:r><w:t>Dernière ligne</w:t></w:r></w:p></w:tc></w:tr>
      </w:tbl><w:sectPr/>
    </w:body></w:document>`);
    zip.file("word/styles.xml", `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:style w:type="table" w:styleId="MediumGrid3Accent1"><w:name w:val="Medium Grid 3 Accent 1"/>
        <w:tblStylePr w:type="firstRow"><w:tcPr><w:shd w:fill="4F81BD"/></w:tcPr></w:tblStylePr>
        <w:tblStylePr w:type="band1Horz"><w:tcPr><w:shd w:fill="DCE6F1"/></w:tcPr></w:tblStylePr>
        <w:tblStylePr w:type="lastRow"><w:tcPr><w:shd w:fill="9BBB59"/></w:tcPr></w:tblStylePr>
      </w:style>
    </w:styles>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxTableFormatting(
      "<table><tbody><tr><td>En-tête</td></tr><tr><td>Dernière ligne</td></tr></tbody></table>",
      buffer,
    );
    const cells = Array.from(new DOMParser().parseFromString(html, "text/html").querySelectorAll("td"));
    expect(cells[0]?.style.backgroundColor).toBe("rgb(79, 129, 189)");
    expect(cells[1]?.style.backgroundColor).toBe("rgb(220, 230, 241)");
    expect(cells[1]?.style.backgroundColor).not.toBe("rgb(155, 187, 89)");
  });
});

describe("signets et liens internes DOCX", () => {
  it("rétablit les cibles des signets et les liens de table des matières après conversion", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:hyperlink w:anchor="HeadingOne"><w:r><w:t>Chapitre un</w:t></w:r></w:hyperlink></w:p>' +
      '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:bookmarkStart w:id="7" w:name="HeadingOne"/>' +
      '<w:r><w:t>Chapitre un</w:t></w:r><w:bookmarkEnd w:id="7"/></w:p>' +
      '</w:body></w:document>');
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = '<p><a>Chapitre un</a></p><h1>Chapitre un</h1>';
    const restored = await restoreDocxBookmarks(html, bytes);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    expect(parsed.querySelector("h1")?.id).toBe("");
    expect(parsed.querySelector('h1 span[data-bookmark="HeadingOne"]')?.id).toBe("HeadingOne");
    expect(parsed.querySelectorAll('[id="HeadingOne"]')).toHaveLength(1);
    expect(parsed.querySelector('h1 span[data-bookmark="HeadingOne"]')?.textContent).toBe("Chapitre un");
    expect(parsed.querySelector("p a")?.getAttribute("href")).toBe("#HeadingOne");
    expect(parsed.querySelector("p")?.textContent).toBe("Chapitre un");
    expect(parsed.querySelector("h1")?.textContent).toBe("Chapitre un");
  });

  it("ignore les paragraphes enveloppes de zones de texte lors du rattachement des signets et renvois", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:hyperlink w:anchor="HeadingOne"><w:r><w:t>Chapitre un</w:t></w:r></w:hyperlink></w:p>' +
      '<w:p><w:r><w:pict><w:txbxContent><w:p><w:bookmarkStart w:id="1" w:name="TextBoxOnly"/>' +
      '<w:r><w:t>Chapitre un</w:t></w:r><w:bookmarkEnd w:id="1"/></w:p></w:txbxContent></w:pict></w:r></w:p>' +
      '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:bookmarkStart w:id="2" w:name="HeadingOne"/>' +
      '<w:r><w:t>Chapitre un</w:t></w:r><w:bookmarkEnd w:id="2"/></w:p>' +
      '</w:body></w:document>');
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = '<p><a>Chapitre un</a></p><h1>Chapitre un</h1>';
    const restored = await restoreDocxBookmarks(html, bytes);
    const parsed = new DOMParser().parseFromString(restored, "text/html");

    expect(parsed.querySelector("h1")?.id).toBe("");
    expect(parsed.querySelector('h1 span[data-bookmark="HeadingOne"]')?.id).toBe("HeadingOne");
    expect(parsed.querySelectorAll('[id="HeadingOne"]')).toHaveLength(1);
    expect(parsed.querySelector('h1 span[data-bookmark="HeadingOne"]')?.textContent).toBe("Chapitre un");
    expect(parsed.querySelector('span[data-bookmark="TextBoxOnly"]')).toBeNull();
    expect(parsed.querySelector("p a")?.getAttribute("href")).toBe("#HeadingOne");
  });

  it("conserve deux signets distincts dans un même paragraphe sans les imbriquer", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:bookmarkStart w:id="11" w:name="PointA"/><w:r><w:t>Texte ancré</w:t></w:r>' +
      '<w:bookmarkEnd w:id="11"/><w:bookmarkStart w:id="12" w:name="PointB"/><w:bookmarkEnd w:id="12"/></w:p>' +
      '<w:p><w:hyperlink w:anchor="PointA"><w:r><w:t>Premier lien</w:t></w:r></w:hyperlink>' +
      '<w:r><w:t> et </w:t></w:r><w:hyperlink w:anchor="PointB"><w:r><w:t>second lien</w:t></w:r></w:hyperlink></w:p>' +
      '</w:body></w:document>');
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxBookmarks(
      '<p>Texte ancré</p><p><a>Premier lien</a> et <a>second lien</a></p>',
      bytes,
    );
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const first = parsed.querySelector('[data-bookmark="PointA"]');
    const second = parsed.querySelector('[data-bookmark="PointB"]');
    expect(first?.id).toBe("PointA");
    expect(second?.id).toBe("PointB");
    expect(first?.parentElement).toBe(second?.parentElement);
    expect(first?.contains(second || null)).toBe(false);
    expect(second?.contains(first || null)).toBe(false);
    expect(parsed.querySelector('a[href="#PointA"]')?.textContent).toBe("Premier lien");
    expect(parsed.querySelector('a[href="#PointB"]')?.textContent).toBe("second lien");
    expect(parsed.querySelectorAll('[id="PointA"], [id="PointB"]')).toHaveLength(2);
  });

  it("rétablit les champs REF et PAGEREF Word comme liens internes", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:bookmarkStart w:id="3" w:name="HeadingOne"/><w:r><w:t>Chapitre un</w:t></w:r><w:bookmarkEnd w:id="3"/></w:p>' +
      '<w:p><w:r><w:t>Voir </w:t></w:r><w:fldSimple w:instr=" REF HeadingOne \\\\h "><w:r><w:t>Chapitre un</w:t></w:r></w:fldSimple></w:p>' +
      '<w:p><w:r><w:t>Page </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGEREF HeadingOne \\\\h </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>3</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>' +
      '</w:body></w:document>');
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxBookmarks("<p>Chapitre un</p><p>Voir Chapitre un</p><p>Page 3</p>", bytes);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    expect(parsed.querySelector('p:nth-of-type(2) a[href="#HeadingOne"]')?.textContent).toBe("Chapitre un");
    expect(parsed.querySelector('p:nth-of-type(3) a[href="#HeadingOne"]')?.textContent).toBe("3");
    expect(parsed.querySelectorAll('[id="HeadingOne"]')).toHaveLength(1);
  });
  it("avance après un renvoi Word déjà lié avant de reconstruire le suivant au même résultat", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml",
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:bookmarkStart w:id="1" w:name="NoteA"/><w:r><w:t>Première note</w:t></w:r><w:bookmarkEnd w:id="1"/></w:p>' +
      '<w:p><w:bookmarkStart w:id="2" w:name="NoteB"/><w:r><w:t>Deuxième note</w:t></w:r><w:bookmarkEnd w:id="2"/></w:p>' +
      '<w:p><w:r><w:t>Voir </w:t></w:r>' +
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> NOTEREF NoteA \\h </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>3</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>' +
      '<w:r><w:t> puis </w:t></w:r>' +
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> NOTEREF NoteB \\h </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>3</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>' +
      '</w:p></w:body></w:document>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxBookmarks(
      '<p>Première note</p><p>Deuxième note</p><p>Voir <a href="#mammoth-first">3</a> puis 3</p>',
      buffer,
    );
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const links = Array.from(parsed.querySelectorAll<HTMLAnchorElement>("p:last-of-type a"));
    expect(links.map(link => link.textContent)).toEqual(["3", "3"]);
    expect(links.map(link => link.getAttribute("href"))).toEqual(["#NoteA", "#NoteB"]);
    expect(links.some(link => link.querySelector("a"))).toBe(false);
  });

  it("ne modifie pas le HTML lorsqu'un signet ne possède aucune cible convertie", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:bookmarkStart w:id="1" w:name="MissingTarget"/><w:r><w:t>Texte absent</w:t></w:r></w:p>' +
      '</w:body></w:document>');
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = "<p>Texte conservé</p>";
    await expect(restoreDocxBookmarks(html, bytes)).resolves.toBe(html);
  });
});

describe("contrat unique des formats importables dans Writer", () => {
  it("dérive le sélecteur de fichiers du registre canonique sans liste parallèle", () => {
    expect(WRITER_IMPORT_ACCEPT).toBe(WRITER_IMPORT_EXTENSIONS.join(","));
    expect(WRITER_IMPORT_EXTENSIONS).toEqual([
      ...WRITER_IMPORT_FORMATS.openXmlWord,
      ...WRITER_IMPORT_FORMATS.openDocument,
      ...WRITER_IMPORT_FORMATS.richText,
      ...WRITER_IMPORT_FORMATS.web,
      ...WRITER_IMPORT_FORMATS.pdf,
      ...WRITER_IMPORT_FORMATS.spreadsheetText,
      ...WRITER_IMPORT_FORMATS.markdown,
      ...WRITER_IMPORT_FORMATS.plainText,
      ...WRITER_IMPORT_FORMATS.image,
    ]);
    expect(WRITER_IMPORT_EXTENSIONS).not.toContain(".doc");
    expect(WRITER_IMPORT_EXTENSIONS).toContain(".rtf");
    expect(WRITER_IMPORT_FORMATS.image).toContain(".gif");
    expect(WRITER_IMPORT_FORMATS.image).toContain(".jpe");
  });

  it("reconnaît les variantes Word OOXML sans sensibilité à la casse", () => {
    for (const name of ["rapport.docx", "modele.DOTX", "document.docm", "modele.DOTM"]) {
      expect(isOpenXmlWordFileName(name)).toBe(true);
    }
    expect(isOpenXmlWordFileName("ancien.doc")).toBe(false);
    expect(isOpenXmlWordFileName("document.rtf")).toBe(false);
  });
});

describe("import RTF", () => {
  it("conserve les paragraphes, marques typographiques, échappements et caractères Unicode", () => {
    const html = decodeRtfToHtml("{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}Texte {\\b gras} et {\\i italique}.\\par Deuxi\\'e8me ligne : \\'e9t\\u233? \\{ok\\}.}");
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.body.querySelectorAll("p")).toHaveLength(2);
    expect(Array.from(doc.body.querySelectorAll("p span")).find(node => node.textContent === "Texte ")?.getAttribute("style")).toContain("font-family:'Arial'");
    expect(Array.from(doc.body.querySelectorAll("p span")).find(node => node.textContent === "gras")?.getAttribute("style")).toContain("font-weight:bold");
    expect(Array.from(doc.body.querySelectorAll("p span")).find(node => node.textContent === "italique")?.getAttribute("style")).toContain("font-style:italic");
    expect(doc.body.textContent).toContain("Deuxième ligne");
    expect(doc.body.textContent).toContain("été");
    expect(doc.body.textContent).toContain("{ok}");
    expect(doc.body.textContent).not.toContain("Arial");
  });

  it("importe un fichier RTF par le sélecteur Writer et refuse un flux invalide", async () => {
    const source = "{\\rtf1\\ansi\\paperw11906\\paperh16838\\margl1440\\margr1440\\margt720\\margb720\\b BERSA\\b0  Writer\\par Deuxième paragraphe\\page Troisième feuille}";
    const bytes = new TextEncoder().encode(source);
    const file = {
      name: "rapport.rtf",
      size: bytes.byteLength,
      arrayBuffer: async () => bytes.buffer,
    } as File;
    const imported = await importDocumentFile(file);
    const doc = new DOMParser().parseFromString(imported.html, "text/html");
    expect(doc.body.textContent).toContain("BERSA Writer");
    expect(Array.from(doc.body.querySelectorAll<HTMLElement>("span")).find(node => node.textContent === "BERSA")?.style.fontWeight).toBe("bold");
    expect(doc.body.querySelectorAll("p")).toHaveLength(3);
    expect(doc.body.querySelectorAll(".page-break")).toHaveLength(1);
    expect(imported.layout?.format).toBe("A4");
    expect(imported.layout?.pageInsets?.top).toBeCloseTo(48, 0);
    expect(() => decodeRtfToHtml("pas du RTF")).toThrow("Fichier RTF invalide.");
  });
});

describe("import RTF — dimensions et sauts de page", () => {
  it("lit les dimensions physiques RTF et distingue les frontières de pages", () => {
    const source = "{\\rtf1\\ansi\\paperw16838\\paperh11906\\landscape\\margl720\\margr720\\margt720\\margb720 Texte\\page Suite}";
    expect(readRtfLayout(source)).toMatchObject({ format: "A4", orientation: "Paysage" });
    const html = decodeRtfToHtml(source);
    expect(new DOMParser().parseFromString(html, "text/html").querySelectorAll(".page-break")).toHaveLength(1);
    const zeroMargins = readRtfLayout("{\\rtf1\\ansi\\paperw11906\\paperh16838\\margl0\\margr0\\margt0\\margb0 Texte}");
    expect(zeroMargins?.pageInsets).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });
});

describe("reconnaissance des règles de page HTML", () => {
  it("lit le format et les quatre marges d'une règle @page standard", () => {
    const html = '<style>@page { size: A4 portrait; margin: 2cm 1.5cm 3cm 1cm; }</style><p>Texte</p>';
    const layout = htmlPageRulesToWriterLayout(html);
    expect(layout).toMatchObject({ format: "A4", orientation: "Portrait" });
    expect(layout?.pageInsets?.top).toBeCloseTo(2 * 96 / 2.54, 0);
    expect(layout?.pageInsets?.right).toBeCloseTo(1.5 * 96 / 2.54, 0);
    expect(layout?.pageInsets?.bottom).toBeCloseTo(3 * 96 / 2.54, 0);
    expect(layout?.pageInsets?.left).toBeCloseTo(96 / 2.54, 0);
  });
  it("conserve les marges CSS explicitement nulles", () => {
    expect(htmlPageRulesToWriterLayout('<style>@page { size: A4; margin: 0; }</style><p>Texte</p>'))
      .toMatchObject({ pageInsets: { top: 0, right: 0, bottom: 0, left: 0 } });
  });
  it("reconnaît les règles @page nommées des documents Word exportés en HTML", () => {
    const html = '<style>@page WordSection1 { size: Letter landscape; margin: 1in; } .WordSection1 { page: WordSection1; }</style><div class="WordSection1">Texte</div>';
    expect(htmlPageRulesToWriterLayout(html)).toMatchObject({ format: "Letter", orientation: "Paysage" });
  });
  it("refuse de choisir arbitrairement entre plusieurs pages HTML différentes", () => {
    const html = '<style>@page First { size: A4; } @page Second { size: Letter; } .a{page:First}.b{page:Second}</style><div class="a">A</div><div class="b">B</div>';
    expect(htmlPageRulesToWriterLayout(html)).toBeUndefined();
  });
  it("ne lit pas de règles distantes ni de dimensions personnalisées non reconnues", () => {
    expect(htmlPageRulesToWriterLayout('<p>Sans règle de page</p>')).toBeUndefined();
    const custom = htmlPageRulesToWriterLayout('<style>@page { size: 17cm 26cm; margin: 2cm; }</style>');
    expect(custom).toMatchObject({ format: "A4", orientation: "Portrait" });
    expect(custom?.pageInsets?.top).toBeCloseTo(2 * 96 / 2.54, 0);
  });
});

describe("reconnaissance du format physique des PDF", () => {
  it("reconnaît un PDF A4 et applique les marges standard BERSA absentes du format PDF", () => {
    expect(pdfPageSizesToWriterLayout([{ width: 595.28, height: 841.89 }])).toMatchObject({
      format: "A4", orientation: "Portrait", margin: "Normales",
      pageInsets: { top: 96, right: 96, bottom: 96, left: 96 },
    });
  });
  it("reconnaît un format Letter paysage", () => {
    expect(pdfPageSizesToWriterLayout([{ width: 792, height: 612 }, { width: 792, height: 612 }]))
      .toMatchObject({ format: "Letter", orientation: "Paysage" });
  });
  it("refuse les pages PDF mixtes mais conserve les dimensions d'un format personnalisé", () => {
    expect(pdfPageSizesToWriterLayout([{ width: 595.28, height: 841.89 }, { width: 612, height: 792 }])).toBeUndefined();
    expect(pdfPageSizesToWriterLayout([{ width: 500, height: 700 }])).toMatchObject({
      format: "A4",
      orientation: "Portrait",
      pageWidthPx: 500 * 96 / 72,
      pageHeightPx: 700 * 96 / 72,
    });
  });
  it("ignore les dimensions absentes, nulles ou invalides", () => {
    expect(pdfPageSizesToWriterLayout([])).toBeUndefined();
    expect(pdfPageSizesToWriterLayout([{ width: 0, height: 841.89 }])).toBeUndefined();
    expect(pdfPageSizesToWriterLayout([{ width: Number.NaN, height: 841.89 }])).toBeUndefined();
  });
});

describe("lecture des réglages DOCX sans relations annexes", () => {
  it("déduit le nombre de colonnes des définitions individuelles si w:num est absent", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p/><w:sectPr>
          <w:cols w:equalWidth="0">
            <w:col w:w="3600" w:space="180"/>
            <w:col w:w="3600" w:space="180"/>
            <w:col w:w="3600" w:space="0"/>
          </w:cols>
        </w:sectPr></w:body>
      </w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const layout = await readDocxLayout(bytes);
    expect(layout?.columns).toBe(3);
  });

  it("préserve la couleur de fond déclarée dans le document Word", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:background w:color="F3F0E8"/>
        <w:body><w:p><w:r><w:t>Document avec fond</w:t></w:r></w:p><w:sectPr/></w:body>
      </w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    expect(await readDocxLayout(bytes)).toMatchObject({ pageColor: "#f3f0e8" });
  });

  it("préserve les couleurs de thème du fond et de la bordure de page WPS", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:background w:themeColor="accent2" w:themeTint="80"/>
      <w:body><w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/>
        <w:pgBorders w:offsetFrom="page">
          <w:top w:val="single" w:sz="12" w:space="24"/>
          <w:right w:val="single" w:themeColor="accent1" w:themeTint="7F"/>
          <w:bottom w:val="none"/>
        </w:pgBorders>
      </w:sectPr></w:body>
    </w:document>`);
    zip.file("word/theme/theme1.xml", `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements>
      <a:clrScheme name="Office"><a:accent1><a:srgbClr val="4F81BD"/></a:accent1><a:accent2><a:srgbClr val="C0504D"/></a:accent2></a:clrScheme>
    </a:themeElements></a:theme>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    expect(await readDocxLayout(bytes)).toMatchObject({
      pageBorder: true,
      pageBorderColor: "#a7c0de",
      pageColor: "#e0a8a6",
      pageBorderEdges: {
        top: { val: "single", sz: 12, space: 24, color: "#000000" },
        right: { val: "single", color: "#a7c0de" },
        bottom: { val: "none" },
      },
    });
  });

  it("conserve les styles de bordure par côté dans un aller-retour DOCX", async () => {
    const { buildDocxBytes } = await import("@/lib/docx-export");
    const bytes = buildDocxBytes(
      { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Page avec bordure WPS" }] }] } as never,
      {
        pageBorder: true,
        pageBorderColor: "#a7c0de",
        pageColor: "#e0a8a6",
        pageBorderEdges: {
          top: { val: "double", sz: 12, space: 24, color: "#ff0000" },
          right: { val: "dashed", sz: 6, space: 8, color: "#00aa00" },
          bottom: { val: "dotted", sz: 4, space: 4, color: "#0000ff" },
          left: { val: "single", sz: 8, space: 18, color: "#222222" },
        },
      },
    );
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    expect(await readDocxLayout(buffer)).toMatchObject({
      pageBorder: true,
      pageBorderColor: "#ff0000",
      pageColor: "#e0a8a6",
      pageBorderEdges: {
        top: { val: "double", sz: 12, space: 24, color: "#ff0000" },
        right: { val: "dashed", sz: 6, space: 8, color: "#00aa00" },
        bottom: { val: "dotted", sz: 4, space: 4, color: "#0000ff" },
        left: { val: "single", sz: 8, space: 18, color: "#222222" },
      },
    });
  });

  it("considère nil comme une bordure désactivée selon OOXML", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgBorders>
        <w:top w:val="nil"/><w:right w:val="none"/><w:bottom w:val="nil"/><w:left w:val="none"/>
      </w:pgBorders></w:sectPr>
    </w:body></w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    expect(await readDocxLayout(bytes)).toMatchObject({ pageBorder: false });
  });

  it("préserve la position Word des notes de bas de page et respecte la priorité de section", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:footnotePr><w:pos w:val="beneathText"/></w:footnotePr></w:sectPr>
    </w:body></w:document>`);
    zip.file("word/settings.xml", `<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnotePr><w:pos w:val="pageBottom"/></w:footnotePr></w:settings>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    expect(await readDocxLayout(bytes)).toMatchObject({ footnotePosition: "beneathText" });
  });

  it("convertit la position des notes Word en réglage Writer", () => {
    const settings = docxSectionLayoutToWriterSettings(JSON.stringify({
      width: 11906, height: 16838, footnotePosition: "beneathText",
    }));
    expect(settings).toMatchObject({ footnotePosition: "beneathText" });
    expect(docxSectionLayoutToWriterSettings(JSON.stringify({
      width: 11906, height: 16838, footnotePosition: "pageBottom",
    }))).toMatchObject({ footnotePosition: "pageBottom" });
    expect(docxSectionLayoutToWriterSettings(JSON.stringify({
      width: 11906, height: 16838, footnotePosition: "invalid",
    }))).not.toHaveProperty("footnotePosition");
  });

  it("lit la position globale des notes Word lorsque la section ne la remplace pas", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>
    </w:body></w:document>`);
    zip.file("word/settings.xml", `<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnotePr><w:pos w:val="pageBottom"/></w:footnotePr></w:settings>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    expect(await readDocxLayout(bytes)).toMatchObject({ footnotePosition: "pageBottom" });
  });

  it("hérite la position globale si le réglage de section ne la remplace pas", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:footnotePr><w:numFmt w:val="lowerRoman"/></w:footnotePr></w:sectPr>
    </w:body></w:document>`);
    zip.file("word/settings.xml", `<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnotePr><w:pos w:val="pageBottom"/></w:footnotePr></w:settings>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    expect(await readDocxLayout(bytes)).toMatchObject({ footnotePosition: "pageBottom", footnoteNumberFormat: "roman" });
  });

  it("conserve les paramètres de page lorsque le paquet ne contient pas document.xml.rels", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p><w:r><w:t>Texte</w:t></w:r></w:p>
          <w:sectPr><w:pgSz w:w="11906" w:h="16838"/>
            <w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/>
            <w:cols w:num="4" w:space="240"/>
          </w:sectPr>
        </w:body>
      </w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const layout = await readDocxLayout(bytes);
    expect(layout).toMatchObject({ format: "A4", orientation: "Portrait", columns: 4, margin: "Étroites", pageInsets: { top: 48, right: 48, bottom: 48, left: 48 } });
  });
});

describe("reconnaissance du nombre de pages source Word", () => {
  it("lit le nombre de pages calculé par Word sans le confondre avec la pagination recalculée de Writer", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p/><w:sectPr/></w:body></w:document>`);
    zip.file("docProps/app.xml", `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Pages>95</Pages></Properties>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    expect(await readDocxLayout(buffer)).toMatchObject({ sourcePageCount: 95 });
  });

  it("ignore un nombre de pages absent, nul ou invalide", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p/><w:sectPr/></w:body></w:document>`);
    zip.file("docProps/app.xml", `<Properties><Pages>0</Pages></Properties>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    expect(await readDocxLayout(buffer)).not.toHaveProperty("sourcePageCount");
  });
});

describe("formatage des paragraphes contenant un appel de note Word", () => {
  it("apparie le paragraphe source même si Mammoth ajoute le numéro de note dans une ancre", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr>
        <w:r><w:t>Paragraphe justifié avec appel</w:t></w:r>
        <w:r><w:footnoteReference w:id="1"/></w:r>
        <w:r><w:rPr><w:b/></w:rPr><w:t> suite en gras</w:t></w:r>
      </w:p>
      <w:sectPr/>
    </w:body></w:document>`);
    zip.file("word/styles.xml", `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
        <w:name w:val="Normal"/><w:pPr><w:jc w:val="both"/></w:pPr>
      </w:style>
    </w:styles>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting(
      '<p>Paragraphe justifié avec appel<a href="#footnote-1"><sup>1</sup></a> suite en gras</p>',
      buffer,
    );
    const paragraph = new DOMParser().parseFromString(html, "text/html").querySelector("p");
    expect(paragraph?.getAttribute("data-word-style")).toBe("Normal");
    expect(paragraph?.getAttribute("style")).toContain("text-align:justify");
    expect(paragraph?.querySelector('a[href="#footnote-1"] sup')?.textContent).toBe("1");
    expect(Array.from(paragraph?.querySelectorAll<HTMLElement>('span[data-word-run]') || [])
      .some(span => span.textContent === " suite en gras" && span.style.fontWeight === "700")).toBe(true);
  });
});

describe("préservation des paragraphes Word vides", () => {
  it("restaure les espacements et l'interligne des paragraphes vides dans leur ordre", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:pStyle w:val="Normal"/><w:spacing w:after="240" w:line="360" w:lineRule="auto"/></w:pPr></w:p>
      <w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr><w:r><w:t>Texte suivant</w:t></w:r></w:p>
      <w:sectPr/>
    </w:body></w:document>`);
    zip.file("word/styles.xml", `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
    </w:styles>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting('<p><img src="image-importee.png" /></p><p></p><p>Texte suivant</p>', buffer);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const paragraphs = Array.from(doc.querySelectorAll("p"));
    expect(paragraphs[0]?.querySelector("img")?.getAttribute("src")).toBe("image-importee.png");
    expect(paragraphs[0]?.hasAttribute("data-word-style")).toBe(false);
    expect(paragraphs[1]?.getAttribute("data-word-style")).toBe("Normal");
    expect(paragraphs[1]?.getAttribute("style")).toContain("margin-bottom:12pt");
    expect(paragraphs[1]?.getAttribute("style")).toContain("line-height:1.5");
    expect(paragraphs[2]?.textContent).toBe("Texte suivant");
  });
});

describe("import multiparagraphe et alignements modifiables", () => {
  it("conserve 181 paragraphes dans l'ordre, leurs quatre alignements et permet de les modifier dans Writer", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    const alignments = ["left", "center", "right", "both"] as const;
    const sourceParagraphs: string[] = [];
    const convertedParagraphs: string[] = [];
    const expectedTexts: string[] = [];
    const expectedAlignments: string[] = [];
    for (let index = 0; index < 181; index += 1) {
      const alignment = alignments[index % alignments.length]!;
      const empty = index % 7 === 1 || index % 7 === 2;
      const paragraphProperties = `<w:pPr><w:jc w:val="${alignment}"/>${empty ? '<w:spacing w:line="312" w:lineRule="auto"/>' : ""}</w:pPr>`;
      if (empty) {
        sourceParagraphs.push(`<w:p>${paragraphProperties}</w:p>`);
      } else {
        const text = `Paragraphe ${String(index + 1).padStart(3, "0")}`;
        expectedTexts.push(text);
        expectedAlignments.push(alignment === "both" ? "justify" : alignment);
        sourceParagraphs.push(`<w:p>${paragraphProperties}<w:r><w:t>${text}</w:t></w:r></w:p>`);
        convertedParagraphs.push(`<p>${text}</p>`);
      }
    }
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${sourceParagraphs.join("")}<w:sectPr><w:docGrid w:type="lines" w:linePitch="312"/></w:sectPr></w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting(convertedParagraphs.join(""), buffer);
    const normalized = normalizeWriterDocumentHtml(sanitizeDocumentHtml(restored));
    const WriterDocument = Node.create({ name: "doc", topNode: true, content: "writerPage+" });
    const editor = new Editor({
      extensions: [
        StarterKit.configure({ document: false, orderedList: false }),
        WriterDocument,
        WriterPageNode,
        TextAlign.configure({ types: ["heading", "paragraph", "tableCell", "tableHeader"] }),
      ],
      content: normalized,
    });
    try {
      const paragraphs: Array<{ text: string; alignment: string | null }> = [];
      editor.state.doc.descendants(node => {
        if (node.type.name === "paragraph") {
          paragraphs.push({ text: node.textContent, alignment: node.attrs["textAlign"] ?? null });
        }
      });
      expect(paragraphs).toHaveLength(181);
      expect(paragraphs.filter(paragraph => paragraph.text).map(paragraph => paragraph.text)).toEqual(expectedTexts);
      expect(paragraphs.filter(paragraph => paragraph.text).every((paragraph, index) =>
        paragraph.alignment === expectedAlignments[index],
      )).toBe(true);

      const firstTextPosition = editor.state.doc.resolve(2);
      expect(firstTextPosition.parent.type.name).toBe("paragraph");
      editor.commands.setTextAlign("center");
      expect(editor.state.doc.child(0).child(0).attrs["textAlign"]).toBe("center");
      const reloaded = new Editor({
        extensions: [
          StarterKit.configure({ document: false, orderedList: false }),
          WriterDocument,
          WriterPageNode,
          TextAlign.configure({ types: ["heading", "paragraph", "tableCell", "tableHeader"] }),
        ],
        content: editor.getHTML(),
      });
      try {
        expect(reloaded.state.doc.child(0).child(0).attrs["textAlign"]).toBe("center");
        expect(reloaded.state.doc.textContent).toContain("Paragraphe 181");
      } finally {
        reloaded.destroy();
      }
    } finally {
      editor.destroy();
    }
  });
});

describe("structure intégrale du DOCX de référence", () => {
  it("conserve les 181 paragraphes et les 56 espaces Word, dont le vide avant Résumé et les onze avant l’introduction", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    const emptyPositions = new Set([
      2, 5, 7, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24,
      35, 37, 39, 43, 53, 55, 63, 65, 67, 69, 71, 81, 82, 83, 85,
      94, 96, 98, 100, 102, 104, 106, 108, 115, 117, 126, 128, 130,
      132, 143, 157, 159, 164, 165, 167, 169, 171, 173, 177, 179,
    ]);
    const sourceParagraphs: string[] = [];
    const convertedParagraphs: string[] = [];
    const expectedTexts: string[] = [];
    for (let position = 1; position <= 181; position += 1) {
      const alignment = position === 1 ? "center" : "both";
      if (emptyPositions.has(position)) {
        sourceParagraphs.push(`<w:p><w:pPr><w:jc w:val="${alignment}"/></w:pPr></w:p>`);
        continue;
      }
      const text = position === 1 ? "Titre de l’article"
        : position === 3 ? "Résumé"
        : position === 6 ? "Mots-clés"
        : position === 8 ? "Abstract"
        : position === 11 ? "Keywords"
        : position === 23 ? "0. INTRODUCTION"
        : `Paragraphe source ${position}`;
      expectedTexts.push(text);
      sourceParagraphs.push(`<w:p><w:pPr><w:jc w:val="${alignment}"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`);
      convertedParagraphs.push(`<p>${text}</p>`);
    }
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${sourceParagraphs.join("")}<w:sectPr><w:docGrid w:type="lines" w:linePitch="312"/></w:sectPr></w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting(convertedParagraphs.join(""), buffer);
    const normalized = normalizeWriterDocumentHtml(sanitizeDocumentHtml(restored));
    const WriterDocument = Node.create({ name: "doc", topNode: true, content: "writerPage+" });
    const editor = new Editor({
      extensions: [
        StarterKit.configure({ document: false, orderedList: false }),
        WriterDocument,
        WriterPageNode,
        WriterLayout,
        TextAlign.configure({ types: ["heading", "paragraph", "tableCell", "tableHeader"] }),
      ],
      content: normalized,
    });
    try {
      const paragraphs: Array<{ text: string; alignment: string | null }> = [];
      editor.state.doc.descendants(node => {
        if (node.type.name === "paragraph") {
          paragraphs.push({ text: node.textContent, alignment: node.attrs["textAlign"] ?? null });
        }
      });
      expect(paragraphs).toHaveLength(181);
      expect(paragraphs.filter(paragraph => !paragraph.text).length).toBe(56);
      expect(paragraphs.map(paragraph => paragraph.text).filter(Boolean)).toEqual(expectedTexts);
      expect(paragraphs[0]?.text).toBe("Titre de l’article");
      expect(paragraphs[0]?.alignment).toBe("center");
      expect(paragraphs[1]?.text).toBe("");
      expect(paragraphs[2]?.text).toBe("Résumé");
      expect(paragraphs[2]?.alignment).toBe("justify");
      expect(paragraphs[10]?.text).toBe("Keywords");
      expect(paragraphs.slice(11, 22).every(paragraph => paragraph.text === "")).toBe(true);
      expect(paragraphs[22]?.text).toBe("0. INTRODUCTION");
      expect(paragraphs.filter(paragraph => paragraph.text && paragraph.text !== "Titre de l’article")
        .every(paragraph => paragraph.alignment === "justify")).toBe(true);
      const htmlParagraphs = Array.from(editor.view.dom.querySelectorAll("p"));
      expect(htmlParagraphs[1]?.style.lineHeight).toBe("15.6pt");
      expect(htmlParagraphs.slice(11, 22).every(paragraph => paragraph.style.lineHeight === "15.6pt")).toBe(true);
    } finally {
      editor.destroy();
    }
  });
});

describe("appariement générique des paragraphes Word", () => {
  it("préserve les styles des paragraphes de tout contenu après omission de paragraphes vides par le convertisseur", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    const source = [
      { text: "", alignment: "left" },
      { text: "Alpha content", alignment: "center" },
      { text: "", alignment: "right" },
      { text: "Second section", alignment: "both" },
      { text: "第三段落", alignment: "right" },
      { text: "", alignment: "center" },
      { text: "Final paragraph", alignment: "left" },
    ];
    const sourceParagraphs = source.map(({ text, alignment }) =>
      `<w:p><w:pPr><w:jc w:val="${alignment}"/></w:pPr>${text ? `<w:r><w:t>${text}</w:t></w:r>` : ""}</w:p>`,
    );
    const convertedHtml = source.filter(paragraph => paragraph.text)
      .map(paragraph => `<p>${paragraph.text}</p>`).join("");
    zip.file("word/document.xml",
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${sourceParagraphs.join("")}<w:sectPr/></w:body></w:document>`,
    );
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting(convertedHtml, buffer);
    const paragraphs = Array.from(new DOMParser().parseFromString(restored, "text/html").body.querySelectorAll("p"));
    expect(paragraphs.map(paragraph => paragraph.textContent)).toEqual(
      source.filter(paragraph => paragraph.text).map(paragraph => paragraph.text),
    );
    expect(paragraphs.map(paragraph => paragraph.style.textAlign)).toEqual([
      "center", "justify", "right", "left",
    ]);
  });
});

describe("grille de lignes Word à l’import", () => {
  it("restaure la hauteur de ligne de la grille dans les paragraphes vides omis par Mammoth", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Avant</w:t></w:r></w:p>
      <w:p/>
      <w:p><w:r><w:t>Après</w:t></w:r></w:p>
      <w:sectPr><w:docGrid w:type="lines" w:linePitch="312"/></w:sectPr>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting("<p>Avant</p><p>Après</p>", buffer);
    const paragraphs = Array.from(new DOMParser().parseFromString(restored, "text/html").querySelectorAll("p"));
    expect(paragraphs).toHaveLength(3);
    expect(paragraphs[1]?.getAttribute("style")).toContain("line-height:15.6pt");
  });

  it("conserve une série de onze paragraphes vides Word entre les mots-clés et l’introduction", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    const paragraph = (text: string) => text
      ? '<w:p><w:pPr><w:jc w:val="both"/><w:spacing w:after="0"/></w:pPr><w:r><w:t>' + text + '</w:t></w:r></w:p>'
      : '<w:p><w:pPr><w:jc w:val="both"/><w:spacing w:after="0"/></w:pPr></w:p>';
    const body = [
      paragraph("Titre"),
      paragraph(""),
      paragraph("Résumé"),
      paragraph("Texte du résumé"),
      paragraph("Mots-clés"),
      ...Array.from({ length: 11 }, () => paragraph("")),
      paragraph("0. INTRODUCTION"),
    ].join("");
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body + '<w:sectPr><w:docGrid w:type="lines" w:linePitch="312"/></w:sectPr></w:body></w:document>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting(
      "<p>Titre</p><p>Résumé</p><p>Texte du résumé</p><p>Mots-clés</p><p>0. INTRODUCTION</p>",
      buffer,
    );
    const doc = new DOMParser().parseFromString(restored, "text/html");
    const paragraphs = Array.from(doc.querySelectorAll("p"));
    const introductionIndex = paragraphs.findIndex(item => item.textContent?.trim() === "0. INTRODUCTION");
    expect(introductionIndex).toBe(16);
    expect(paragraphs.slice(5, introductionIndex)).toHaveLength(11);
    expect(paragraphs.slice(5, introductionIndex).every(item =>
      item.textContent?.trim() === "" && item.getAttribute("style")?.includes("line-height:15.6pt"),
    )).toBe(true);
  });

  it("préserve la grille Word après le passage du HTML importé dans ProseMirror", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    const empty = '<w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p>';
    zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:r><w:t>Début</w:t></w:r></w:p>' + empty.repeat(11) +
      '<w:p><w:r><w:t>Suite</w:t></w:r></w:p>' +
      '<w:sectPr><w:docGrid w:type="lines" w:linePitch="312"/></w:sectPr></w:body></w:document>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting("<p>Début</p><p>Suite</p>", buffer);
    const Document = Node.create({ name: "doc", topNode: true, content: "writerPage+" });
    const editor = new Editor({
      extensions: [StarterKit.configure({ document: false }), Document, WriterPageNode, WriterLayout],
      content: normalizeWriterDocumentHtml(restored),
    });
    try {
      const paragraphs = Array.from(editor.view.dom.querySelectorAll("p"));
      expect(paragraphs).toHaveLength(13);
      expect(paragraphs.slice(1, 12).every(item =>
        item.textContent?.trim() === "" && item.style.lineHeight === "15.6pt",
      )).toBe(true);
    } finally {
      editor.destroy();
    }
  });

  it("combine la grille de lignes avec le minimum Word « au moins »", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:spacing w:line="240" w:lineRule="atLeast"/></w:pPr><w:r><w:t>Interligne minimum et grille</w:t></w:r></w:p>
      <w:sectPr><w:docGrid w:type="lines" w:linePitch="312"/></w:sectPr>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting("<p>Interligne minimum et grille</p>", buffer);
    const paragraph = new DOMParser().parseFromString(restored, "text/html").querySelector("p");
    expect(paragraph?.getAttribute("style")).toContain("line-height:max(15.6pt, 12pt, 1.2em)");
  });

  it("respecte les exceptions Word exact, snapToGrid désactivé et cellules de tableau", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Grille active</w:t></w:r></w:p>
      <w:p><w:pPr><w:spacing w:line="240" w:lineRule="exact"/></w:pPr><w:r><w:t>Interligne exact</w:t></w:r></w:p>
      <w:p><w:pPr><w:snapToGrid w:val="0"/></w:pPr><w:r><w:t>Grille désactivée</w:t></w:r></w:p>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cellule</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
      <w:sectPr><w:docGrid w:type="lines" w:linePitch="312"/></w:sectPr>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting(
      "<p>Grille active</p><p>Interligne exact</p><p>Grille désactivée</p><table><tr><td><p>Cellule</p></td></tr></table>",
      buffer,
    );
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const paragraphs = Array.from(parsed.querySelectorAll("p"));
    expect(paragraphs[0]?.getAttribute("style")).toContain("line-height:15.6pt");
    expect(paragraphs[1]?.getAttribute("style")).toContain("line-height:12pt");
    expect(paragraphs[1]?.getAttribute("style")).not.toContain("15.6pt");
    expect(paragraphs[2]?.getAttribute("style") ?? "").not.toContain("15.6pt");
    const tableParagraph = parsed.querySelector("td p");
    expect(tableParagraph?.getAttribute("style") ?? "").not.toContain("15.6pt");
  });

  it("traite l'interligne Word « au moins » comme un minimum, pas comme une valeur exacte", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:spacing w:line="240" w:lineRule="atLeast"/></w:pPr><w:r><w:rPr><w:sz w:val="36"/></w:rPr><w:t>Interligne minimum</w:t></w:r></w:p>
      <w:sectPr/>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting("<p><span style='font-size:18pt'>Interligne minimum</span></p>", buffer);
    const paragraph = new DOMParser().parseFromString(restored, "text/html").querySelector("p");
    expect(paragraph?.getAttribute("style")).toContain("line-height:max(12pt, 1.2em)");
  });
});

describe("restauration de la position des images Word", () => {
  it("ignore les images des zones de texte pour ne pas décaler les dimensions du corps", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <w:body>
        <w:p><w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml"><v:textbox><w:txbxContent><w:p><w:r><w:drawing><wp:anchor><wp:extent cx="95250" cy="95250"/><a:graphic><a:graphicData><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:blipFill><a:blip r:embed="rIdTextBox"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>
        <w:p><w:r><w:drawing><wp:anchor><wp:extent cx="1905000" cy="952500"/><a:graphic><a:graphicData><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:blipFill><a:blip r:embed="rIdBody"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>
        <w:sectPr/>
      </w:body>
    </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxImageDimensions('<p><img src="body-image.png" /></p>', buffer);
    const image = new DOMParser().parseFromString(html, "text/html").querySelector("img");
    expect(image?.getAttribute("width")).toBe("200");
    expect(image?.getAttribute("height")).toBe("100");
  });
  it("récupère alignement, décalages, habillage et calque des images ancrées", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <w:body><w:p><w:r><w:drawing><wp:anchor behindDoc="1">
        <wp:positionH relativeFrom="rightMargin"><wp:posOffset>228600</wp:posOffset></wp:positionH>
        <wp:positionV relativeFrom="paragraph"><wp:posOffset>342900</wp:posOffset></wp:positionV>
        <wp:extent cx="1143000" cy="762000"/><wp:wrapSquare wrap="both"/>
        <a:graphic><a:graphicData><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
          <pic:blipFill><a:blip r:embed="rId1"/></pic:blipFill>
          <pic:spPr><a:xfrm rot="0"><a:ext cx="1143000" cy="762000"/></a:xfrm></pic:spPr>
        </pic:pic></a:graphicData></a:graphic>
      </wp:anchor></w:drawing></w:r></w:p></w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxImageDimensions(`<p><img src="data:image/png;base64,AA==" /></p>`, buffer);
    const image = new DOMParser().parseFromString(html, "text/html").querySelector("img");
    expect(image?.getAttribute("data-writer-position")).toBe("right");
    expect(image?.getAttribute("data-writer-wrap")).toBe("square");
    expect(image?.getAttribute("data-writer-offset-x")).toBe("24");
    expect(image?.getAttribute("data-writer-offset-y")).toBe("36");
    expect(image?.getAttribute("data-writer-layer")).toBe("back");
  });
});
describe("préservation des notes de fin DOCX", () => {
  it("conserve les appels et le contenu des notes de fin comme section liée", () => {
    const html = sanitizeDocumentHtml(`
      <p>Une affirmation<a href="#endnote-1" id="endnote-ref-1"><sup>1</sup></a>.</p>
      <ol><li id="endnote-1"><p>Référence complète de la note de fin.</p>
        <a href="#endnote-ref-1">Retour</a></li></ol>
    `);
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelector('a[href="#endnote-1"]')).not.toBeNull();
    expect(doc.querySelector("#endnote-1")?.textContent).toContain("Référence complète de la note de fin.");
    expect(doc.querySelector('a[href="#endnote-ref-1"]')).not.toBeNull();
  });
});

describe("import réel des notes de bas de page Word", () => {
  it("restaure le texte depuis footnotes.xml même si Mammoth ne fournit que le marqueur", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/footnotes.xml", `<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>
      <w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>
      <w:footnote w:id="2"><w:p><w:r><w:t>Texte complet de la note importée.</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>Suite tabulée</w:t></w:r></w:p>
        <w:p><w:r><w:t>Deuxième paragraphe de la note.</w:t></w:r></w:p>
        <w:p><w:r><w:t>Troisième paragraphe.</w:t></w:r></w:p></w:footnote>
    </w:footnotes>`);
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Affirmation dans le texte</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxFootnotes('<p>Affirmation dans le texte<a href="#footnote-2"><sup>2</sup></a></p>', buffer);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const marker = parsed.querySelector("sup.footnote-ref");
    expect(marker?.getAttribute("data-note")).toContain("Texte complet de la note importée.");
    expect(marker?.getAttribute("data-note")).toContain("Deuxième paragraphe de la note.");
    expect(marker?.getAttribute("data-note")).toContain("\tSuite tabulée");
    expect(marker?.getAttribute("data-note")).toContain("\nTroisième paragraphe.");
    expect(marker?.getAttribute("data-fn-num")).toBe("2");
    expect(parsed.querySelector("a[href='#fn-2']")).not.toBeNull();
  });
});

  it("restaure plusieurs appels de notes distinctes dans un même paragraphe Word", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/footnotes.xml", `<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:footnote w:id="4"><w:p><w:r><w:t>Première note du paragraphe.</w:t></w:r></w:p></w:footnote>
      <w:footnote w:id="9"><w:p><w:r><w:t>Deuxième note du paragraphe.</w:t></w:r></w:p></w:footnote>
    </w:footnotes>`);
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Phrase avec deux sources</w:t></w:r>
        <w:r><w:footnoteReference w:id="4"/></w:r><w:r><w:t> et une autre</w:t></w:r>
        <w:r><w:footnoteReference w:id="9"/></w:r>
      </w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxFootnotes(
      '<p>Phrase avec deux sources<a href="#footnote-4"><sup>4</sup></a> et une autre<a href="#footnote-9"><sup>9</sup></a></p>',
      buffer,
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const markers = Array.from(parsed.querySelectorAll<HTMLElement>("p sup.footnote-ref"));
    expect(markers).toHaveLength(2);
    expect(markers.map(marker => marker.getAttribute("data-note"))).toEqual([
      "Première note du paragraphe.",
      "Deuxième note du paragraphe.",
    ]);
    expect(markers.map(marker => marker.getAttribute("data-fn-num"))).toEqual(["4", "9"]);
    expect(parsed.querySelectorAll("#fnref-docx-4-0, #fnref-docx-9-1")).toHaveLength(2);
  });

  it("ne rattache pas les références sans texte à un paragraphe arbitraire et avance sur les paragraphes identiques", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/footnotes.xml", `<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:footnote w:id="1"><w:p><w:r><w:t>Note de la première occurrence.</w:t></w:r></w:p></w:footnote>
      <w:footnote w:id="2"><w:p><w:r><w:t>Note de la deuxième occurrence.</w:t></w:r></w:p></w:footnote>
      <w:footnote w:id="3"><w:p><w:r><w:t>Note sans ancrage textuel.</w:t></w:r></w:p></w:footnote>
    </w:footnotes>`);
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:footnoteReference w:id="3"/></w:r></w:p>
      <w:p><w:r><w:t>Phrase répétée</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>
      <w:p><w:r><w:t>Phrase répétée</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    await expect(restoreDocxFootnotes(
      '<p>Premier paragraphe</p><p>Phrase répétée</p><p>Phrase répétée</p>',
      buffer,
    )).rejects.toThrow(/appel\(s\) de note de bas de page n'ont pas pu être rattachés avec certitude/);
  });


it("privilégie le paragraphe exact plutôt qu’un bloc contenant seulement son préfixe", async () => {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  zip.file("word/footnotes.xml", `<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:footnote w:id="1"><w:p><w:r><w:t>Note liée au paragraphe exact.</w:t></w:r></w:p></w:footnote>
  </w:footnotes>`);
  zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
    <w:p><w:r><w:t>Phrase courte</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>
  </w:body></w:document>`);
  const buffer = await zip.generateAsync({ type: "arraybuffer" });
  const html = await restoreDocxFootnotes(
    "<p>Phrase courte avec une suite différente.</p><p>Phrase courte</p>",
    buffer,
  );
  const parsed = new DOMParser().parseFromString(html, "text/html");
  expect(parsed.querySelector("p:first-child sup.footnote-ref")).toBeNull();
  expect(parsed.querySelector("p:last-child sup.footnote-ref")?.getAttribute("data-note"))
    .toBe("Note liée au paragraphe exact.");
});

describe("import réel des notes de fin Word", () => {
  it("importe les vraies notes de fin depuis word/endnotes.xml sans les confondre avec les notes de bas de page", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/endnotes.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:endnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:endnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:endnote>
        <w:endnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:endnote>
        <w:endnote w:id="4"><w:p><w:r><w:t>Première note de fin.</w:t></w:r></w:p>
          <w:p><w:r><w:t>Complément de la note.</w:t></w:r></w:p></w:endnote>
        <w:endnote w:id="5"><w:p><w:r><w:t>Deuxième note de fin.</w:t></w:r></w:p></w:endnote>
      </w:endnotes>`);
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>Texte principal avec deux renvois</w:t></w:r>
            <w:r><w:endnoteReference w:id="4"/></w:r>
            <w:r><w:endnoteReference w:id="5"/></w:r>
          </w:p>
        </w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxEndnotes("<p>Texte principal avec deux renvois</p>", buffer);
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
    const section = parsed.querySelector("[data-writer-endnotes]");
    expect(section).not.toBeNull();
    const endnoteItems = Array.from(section?.querySelectorAll("li") || []);
    expect(endnoteItems[0]?.textContent).toContain("Première note de fin.");
    expect(endnoteItems[0]?.textContent).toContain("Complément de la note.");
    expect(endnoteItems[1]?.textContent).toContain("Deuxième note de fin.");
    expect(section?.querySelector("#endnote-4")?.closest("li")).toBe(endnoteItems[0]);
    expect(section?.querySelector("#endnote-5")?.closest("li")).toBe(endnoteItems[1]);
    expect(section?.querySelectorAll("li")).toHaveLength(2);
    expect(parsed.body.textContent).toContain("Texte principal");
    expect(parsed.querySelector('a[href="#endnote-4"]')?.id).toBe("endnote-ref-4");
    expect(parsed.querySelector('a[href="#endnote-5"]')?.id).toBe("endnote-ref-5");
    expect(section?.querySelector('a[href="#endnote-ref-4"]')).not.toBeNull();
    expect(section?.querySelector('a[href="#endnote-ref-5"]')).not.toBeNull();
  });

  it("conserve des renvois distincts et des retours pour une même note citée plusieurs fois", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/endnotes.xml", `<w:endnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:endnote w:id="7"><w:p><w:r><w:t>Note répétée.</w:t></w:r></w:p></w:endnote>
    </w:endnotes>`);
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Premier passage</w:t></w:r><w:r><w:endnoteReference w:id="7"/></w:r><w:r><w:endnoteReference w:id="7"/></w:r></w:p>
      <w:p><w:r><w:t>Second passage</w:t></w:r><w:r><w:endnoteReference w:id="7"/></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxEndnotes("<p>Premier passage</p><p>Second passage</p>", buffer);
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
    const references = Array.from(parsed.querySelectorAll<HTMLAnchorElement>('a[href="#endnote-7"]'));
    const returns = Array.from(parsed.querySelectorAll('#endnote-7 a[href^="#endnote-ref-7"]'));
    expect(references).toHaveLength(3);
    expect(new Set(references.map(reference => reference.id)).size).toBe(3);
    expect(returns).toHaveLength(3);
    for (const reference of references) {
      expect(parsed.getElementById(reference.id)).toBe(reference);
      expect(parsed.querySelector(`#endnote-7 a[href="#${reference.id}"]`)).not.toBeNull();
    }
  });

});

describe("reconnaissance des cadres de page OpenDocument", () => {
  it("restaure les notes de bas de page ODT comme appels Writer riches sans les injecter dans le corps", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("mimetype", "application/vnd.oasis.opendocument.text");
    zip.file("content.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <office:document-content
        xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
        xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
        xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
        xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0">
        <office:automatic-styles>
          <style:style style:name="Emphasis" style:family="text">
            <style:text-properties fo:font-style="italic"/>
          </style:style>
        </office:automatic-styles>
        <office:body><office:text><text:p>Texte principal
          <text:note text:note-class="footnote" text:id="ftn1">
            <text:note-citation>1</text:note-citation>
            <text:note-body><text:p>Référence <text:span text:style-name="Emphasis">riche</text:span>
              <text:note text:note-class="footnote" text:id="nested">
                <text:note-citation>9</text:note-citation>
                <text:note-body><text:p>Note imbriquée non prise en charge</text:p></text:note-body>
              </text:note>
            </text:p></text:note-body>
          </text:note>
        </text:p></office:text></office:body>
      </office:document-content>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const file = { name: "notes.odt", size: bytes.byteLength, arrayBuffer: async () => bytes } as File;
    const imported = await importDocumentFile(file);
    const parsed = new DOMParser().parseFromString(imported.html, "text/html");
    const marker = parsed.querySelector<HTMLElement>("sup.footnote-ref");
    expect(marker?.dataset["note"]).toBe("Référence riche");
    expect(marker?.dataset["fnId"]).toBe("odt-ftn1-1");
    expect(marker?.querySelector("a")?.getAttribute("href")).toBe("#fn-odt-ftn1-1");
    expect(imported.html).not.toContain("Note imbriquée non prise en charge");
    const noteContent = JSON.parse(marker?.getAttribute("data-note-content") || "[]");
    expect(noteContent[0]?.type).toBe("paragraph");
    expect(noteContent[0]?.content).toEqual([
      { type: "text", text: "Référence " },
      { type: "text", text: "riche", marks: [{ type: "italic" }] },
    ]);
    expect(parsed.body.textContent).toContain("Texte principal");
    expect(parsed.body.textContent).not.toContain("Référence riche");
  });

  it("importe les notes de fin ODT à la fin du document sans les confondre avec les notes de bas de page", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("mimetype", "application/vnd.oasis.opendocument.text");
    zip.file("content.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <office:document-content
        xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
        xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
        xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
        xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0">
        <office:automatic-styles>
          <style:style style:name="StrongEndnote" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>
        </office:automatic-styles>
        <office:body><office:text><text:p>Corps avant note
          <text:note text:note-class="endnote" text:id="end1">
            <text:note-citation>1</text:note-citation>
            <text:note-body><text:p>Texte de <text:span text:style-name="StrongEndnote">note finale</text:span>
              <text:note text:note-class="endnote" text:id="nested-end">
                <text:note-citation>9</text:note-citation><text:note-body><text:p>Imbriquée</text:p></text:note-body>
              </text:note>
            </text:p></text:note-body>
          </text:note>
          <text:note text:note-class="footnote" text:id="foot1">
            <text:note-citation>2</text:note-citation><text:note-body><text:p>Vraie note de bas de page</text:p></text:note-body>
          </text:note>
        </text:p></office:text></office:body>
      </office:document-content>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const file = { name: "notes-fin.odt", size: buffer.byteLength, type: "application/vnd.oasis.opendocument.text", arrayBuffer: async () => buffer } as File;
    const imported = await importDocumentFile(file);
    const parsed = new DOMParser().parseFromString(imported.html, "text/html");
    const main = parsed.querySelector("body > p");
    const endnotes = parsed.querySelector<HTMLElement>("[data-writer-endnotes]");
    expect(main?.textContent).toContain("Corps avant note");
    expect(main?.querySelector('a[href^="#endnote-odt-end1-"]')).not.toBeNull();
    expect(main?.querySelector("sup.footnote-ref[data-note]")?.getAttribute("data-note")).toBe("Vraie note de bas de page");
    expect(main?.textContent).not.toContain("Texte de note finale");
    expect(endnotes?.textContent).toContain("Texte de note finale");
    expect(endnotes?.querySelector('[data-bookmark^="endnote-odt-end1-"] strong')?.textContent).toBe("note finale");
    expect(endnotes?.querySelector('a[href^="#endnote-ref-odt-end1-"]')).not.toBeNull();
    expect(imported.html).not.toContain("Imbriquée");
  });

  it("lit le format, l’orientation et les quatre marges du style de page ODT", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("styles.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
        xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
        xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0">
        <office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"/></office:master-styles>
        <office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties
          fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-left="2cm"
          fo:margin-right="1.5cm" fo:margin-top="2.5cm" fo:margin-bottom="3cm"/>
        </style:page-layout></office:automatic-styles>
      </office:document-styles>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    expect(await readOdtLayout(buffer)).toMatchObject({
      format: "A4", orientation: "Portrait",
      pageInsets: { left: expect.any(Number), right: expect.any(Number), top: expect.any(Number), bottom: expect.any(Number) },
    });
    const layout = await readOdtLayout(buffer);
    expect(layout?.pageInsets?.left).toBeCloseTo(2 * 96 / 2.54, 0);
    expect(layout?.pageInsets?.right).toBeCloseTo(1.5 * 96 / 2.54, 0);
    expect(layout?.pageInsets?.top).toBeCloseTo(2.5 * 96 / 2.54, 0);
    expect(layout?.pageInsets?.bottom).toBeCloseTo(3 * 96 / 2.54, 0);
  });

  it("choisit le master Standard plutôt que FirstPage et résout les styles automatiques de content.xml", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("styles.xml", `<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
      xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0">
      <office:master-styles>
        <style:master-page style:name="FirstPage" style:page-layout-name="first-layout"/>
        <style:master-page style:name="Standard" style:page-layout-name="standard-layout"/>
      </office:master-styles></office:document-styles>`);
    zip.file("content.xml", `<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
      xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0">
      <office:automatic-styles>
        <style:page-layout style:name="first-layout"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-left="4cm"/></style:page-layout>
        <style:page-layout style:name="standard-layout"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-left="2cm"/></style:page-layout>
      </office:automatic-styles></office:document-content>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const layout = await readOdtLayout(buffer);
    expect(layout).toMatchObject({ format: "A4" });
    expect(layout?.pageInsets?.left).toBeCloseTo(2 * 96 / 2.54, 0);
  });

  it("préserve la couleur de fond de page ODT", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("styles.xml", `<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
      xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
      xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0">
      <office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"/></office:master-styles>
      <office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties
        fo:page-width="21cm" fo:page-height="29.7cm" fo:background-color="#f3f0e8"/></style:page-layout></office:automatic-styles>
    </office:document-styles>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    expect(await readOdtLayout(buffer)).toMatchObject({ pageColor: "#f3f0e8" });
  });

  it("applique les marges standard quand le style ODT ne déclare pas les attributs de marge", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("styles.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
        xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
        xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0">
        <office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"/></office:master-styles>
        <office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties
          fo:page-width="21cm" fo:page-height="29.7cm"/>
        </style:page-layout></office:automatic-styles>
      </office:document-styles>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    expect(await readOdtLayout(buffer)).toMatchObject({
      format: "A4", orientation: "Portrait", margin: "Normales",
      pageInsets: { left: 96, right: 96, top: 96, bottom: 96 },
    });
  });
});

describe("verrouillage et reconnaissance des cadres DOCX importés", () => {
  it("préserve les distances d’en-tête et de pied Word explicitement nulles", () => {
    const settings = docxSectionLayoutToWriterSettings(JSON.stringify({
      width: "11906", height: "16838", top: "1440", right: "1440", bottom: "1440", left: "1440",
      header: "0", footer: "0",
    }));
    expect(settings).toMatchObject({ headerDistance: "0.00cm", footerDistance: "0.00cm" });
    const defaults = docxSectionLayoutToWriterSettings(JSON.stringify({
      width: "11906", height: "16838", top: "1440", right: "1440", bottom: "1440", left: "1440",
    }));
    expect(defaults).toMatchObject({ headerDistance: "1.27cm", footerDistance: "1.27cm" });
  });

  it("convertit les quatre marges OOXML sans les réduire à une seule marge horizontale", () => {
    const settings = docxSectionLayoutToWriterSettings(JSON.stringify({
      type: "nextPage", width: "11906", height: "16838", orientation: "portrait",
      top: "900", right: "720", bottom: "1080", left: "1440",
      header: "720", footer: "720",
    }));
    expect(settings).toMatchObject({
      format: "A4",
      orientation: "Portrait",
      pageInsets: {
        top: 60,
        right: 48,
        bottom: 72,
        left: 96,
      },
    });
    expect(["Étroites", "Normales", "Larges"]).toContain(settings?.["margin"]);
  });

  it("applique les marges Word par défaut quand les attributs de marge sont absents ou invalides", () => {
    const settings = docxSectionLayoutToWriterSettings(JSON.stringify({
      width: "11906", height: "16838", orientation: "portrait",
    }));
    expect(settings).toMatchObject({
      format: "A4", orientation: "Portrait", margin: "Normales",
      pageInsets: { top: 96, right: 96, bottom: 96, left: 96 },
    });
    const partiallyInvalid = docxSectionLayoutToWriterSettings(JSON.stringify({
      width: "11906", height: "16838", top: "720", right: "invalid", bottom: "0", left: "720",
    }));
    expect(partiallyInvalid?.["pageInsets"]).toMatchObject({ top: 48, right: 96, bottom: 0, left: 48 });
    const explicitZeroMargins = docxSectionLayoutToWriterSettings(JSON.stringify({
      width: "11906", height: "16838", left: "0", right: "0", top: "0", bottom: "0",
    }));
    expect(explicitZeroMargins?.["pageInsets"]).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    const unknownPaper = docxSectionLayoutToWriterSettings(JSON.stringify({
      width: "9000", height: "16000", orientation: "landscape", left: "720", right: "720", top: "720", bottom: "720",
    }));
    expect(unknownPaper).toMatchObject({
      format: "A4", orientation: "Paysage",
      pageWidthPx: 600, pageHeightPx: 1066.6666666666667,
    });
    expect(unknownPaper?.["pageInsets"]).toMatchObject({ left: 48, right: 48, top: 48, bottom: 48 });
  });

  it("ajoute la marge de reliure Word à la marge gauche imprimable", () => {
    const settings = docxSectionLayoutToWriterSettings(JSON.stringify({
      width: "11906", height: "16838", left: "720", right: "720",
      top: "720", bottom: "720", gutter: "360",
    }));
    expect(settings?.["pageInsets"]).toMatchObject({
      left: 72,
      right: 48,
      top: 48,
      bottom: 48,
    });
  });

  it("ne réduit pas les marges Word valides à un préréglage artificiel", () => {
    const settings = docxSectionLayoutToWriterSettings(JSON.stringify({
      width: "11906", height: "16838", left: "6000", right: "720",
      top: "5400", bottom: "720",
    }));
    expect(settings?.["pageInsets"]).toMatchObject({
      left: 400,
      right: 48,
      top: 360,
      bottom: 48,
    });
    const exceedsSheet = docxSectionLayoutToWriterSettings(JSON.stringify({
      width: "11906", height: "16838", left: "60000", right: "50000",
      top: "70000", bottom: "80000",
    }));
    expect(exceedsSheet?.["pageInsets"]).toEqual({
      left: 4000, right: 3333.3333333333335,
      top: 4666.666666666667, bottom: 5333.333333333333,
    });
  });

  it("conserve les en-têtes et pieds distincts de chaque section DOCX", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <w:body>
          <w:p><w:pPr><w:sectPr>
            <w:headerReference w:type="default" r:id="rIdHeader1"/>
            <w:footerReference w:type="default" r:id="rIdFooter1"/>
            <w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/>
          </w:sectPr></w:pPr><w:r><w:t>Première section</w:t></w:r></w:p>
          <w:p><w:r><w:t>Deuxième section</w:t></w:r></w:p>
          <w:sectPr>
            <w:headerReference w:type="default" r:id="rIdHeader2"/>
            <w:footerReference w:type="default" r:id="rIdFooter2"/>
            <w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/>
          </w:sectPr>
        </w:body>
      </w:document>`);
    zip.file("word/_rels/document.xml.rels", `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdHeader1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>
        <Relationship Id="rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
        <Relationship Id="rIdHeader2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header2.xml"/>
        <Relationship Id="rIdFooter2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer2.xml"/>
      </Relationships>`);
    zip.file("word/header1.xml", `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>En-tête première section </w:t></w:r><w:fldSimple w:instr=" PAGE \\* MERGEFORMAT "><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:hdr>`);
    zip.file("word/footer1.xml", `<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Pied première section</w:t></w:r></w:p></w:ftr>`);
    zip.file("word/header2.xml", `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>En-tête deuxième section</w:t></w:r></w:p></w:hdr>`);
    zip.file("word/footer2.xml", `<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Pied deuxième section</w:t></w:r></w:p></w:ftr>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const source = document.createElement("div");
    source.innerHTML = "<p>Première section</p>";
    const marker = document.createElement("div");
    marker.className = "page-break section-break";
    marker.setAttribute("data-section-break", "true");
    marker.setAttribute("data-section-layout", JSON.stringify({
      type: "nextPage", width: "11906", height: "16838", top: "720", right: "720", bottom: "720", left: "720",
    }));
    source.append(marker, document.createElement("p"));
    source.lastElementChild!.textContent = "Deuxième section";
    const html = await structureDocxSectionPages(source.innerHTML, buffer);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const pages = Array.from(parsed.querySelectorAll("section[data-writer-page]"));
    expect(pages).toHaveLength(2);
    expect(JSON.parse(pages[0]?.getAttribute("data-page-settings") || "{}")).toMatchObject({
      headerText: "En-tête première section",
      footerText: "Pied première section",
    });
    expect(JSON.parse(pages[0]?.getAttribute("data-page-settings") || "{}")["headerText"]).not.toContain("1");
    expect(JSON.parse(pages[1]?.getAttribute("data-page-settings") || "{}")).toMatchObject({
      headerText: "En-tête deuxième section",
      footerText: "Pied deuxième section",
    });
  });

  it("sépare les sections DOCX en feuilles structurelles avec leurs propres réglages", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>Première section</w:t></w:r></w:p>
          <w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
        </w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const firstLayout = JSON.stringify({
      type: "nextPage", width: "11906", height: "16838", orientation: "portrait",
      top: "720", right: "900", bottom: "720", left: "900", header: "720", footer: "720",
    });
    const source = document.createElement("div");
    source.innerHTML = "<p>Première section</p>";
    const marker = document.createElement("div");
    marker.className = "page-break section-break";
    marker.setAttribute("data-section-break", "true");
    marker.setAttribute("data-section-layout", firstLayout);
    source.append(marker, document.createElement("p"));
    source.lastElementChild!.textContent = "Deuxième section";
    const html = await structureDocxSectionPages(source.innerHTML, buffer);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const pages = Array.from(parsed.querySelectorAll("section[data-writer-page]"));
    expect(pages).toHaveLength(2);
    expect(pages[0]?.textContent).toContain("Première section");
    expect(pages[1]?.textContent).toContain("Deuxième section");
    expect(JSON.parse(pages[0]?.getAttribute("data-page-settings") || "{}")).toMatchObject({
      format: "A4",
      pageWidthPx: 11906 / 15,
      pageHeightPx: 16838 / 15,
      pageInsets: { top: 48, right: 60, bottom: 48, left: 60 },
    });
    expect(JSON.parse(pages[1]?.getAttribute("data-page-settings") || "{}")).toMatchObject({
      format: "Letter",
      pageWidthPx: 816,
      pageHeightPx: 1056,
      pageInsets: { top: 96, right: 96, bottom: 96, left: 96 },
    });
    expect(parsed.querySelector(".page-break")).toBeNull();
  });
});

describe("échec explicite des métadonnées de sections DOCX illisibles", () => {
  it("refuse de convertir un document dont le XML des sections est corrompu", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", "<w:document><w:body><w:sectPr>");
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    await expect(structureDocxSectionPages("<p>Texte</p>", buffer))
      .rejects.toThrow("XML des sections, marges et réglages de pages");
  });

  it("refuse de perdre les en-têtes lorsque le fichier de relations est corrompu", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
        xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <w:body><w:p><w:r><w:t>Texte</w:t></w:r></w:p>
          <w:sectPr><w:headerReference w:type="default" r:id="rId1"/></w:sectPr>
        </w:body>
      </w:document>`);
    zip.file("word/_rels/document.xml.rels", "<Relationships>");
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    await expect(structureDocxSectionPages("<p>Texte</p>", buffer))
      .rejects.toThrow("relations des en-têtes et pieds de page");
  });

  it("refuse de perdre le contenu d'un en-tête dont le XML est corrompu", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
        xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <w:body><w:p><w:r><w:t>Texte</w:t></w:r></w:p>
          <w:sectPr><w:headerReference w:type="default" r:id="rId1"/></w:sectPr>
        </w:body>
      </w:document>`);
    zip.file("word/_rels/document.xml.rels", `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>
      </Relationships>`);
    zip.file("word/header1.xml", "<w:hdr>");
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    await expect(structureDocxSectionPages("<p>Texte</p>", buffer))
      .rejects.toThrow("fichier d’en-tête ou de pied de page est illisible");
  });
});

describe("pagination DOCX et rattachement du contenu à chaque feuille", () => {
  it("place le paragraphe imposé en début de page sur sa propre feuille sans déplacer le précédent", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>Contenu de la première page</w:t></w:r></w:p>
          <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Contenu de la deuxième page</w:t></w:r></w:p>
        </w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const withBreaks = await restoreDocxPageBreaks(
      "<p>Contenu de la première page</p><p>Contenu de la deuxième page</p>",
      buffer,
    );
    const structured = await structureDocxSectionPages(withBreaks, buffer);
    const parsed = new DOMParser().parseFromString(structured, "text/html");
    const pages = Array.from(parsed.querySelectorAll("section[data-writer-page]"));
    expect(pages).toHaveLength(2);
    expect(pages[0]?.textContent).toContain("Contenu de la première page");
    expect(pages[0]?.textContent).not.toContain("Contenu de la deuxième page");
    expect(pages[1]?.textContent).toContain("Contenu de la deuxième page");
    expect(parsed.querySelector(".page-break")).toBeNull();
  });

  it("importe le contenu converti même si le paragraphe portant un saut de page n'est pas apparié", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Texte source non reconnu</w:t></w:r></w:p></w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    await expect(restoreDocxPageBreaks("<p>Texte transformé par le convertisseur</p>", buffer))
      .resolves.toContain("Texte transformé par le convertisseur");
  });

  it("importe le contenu converti et reporte la section si le paragraphe source n'est pas apparié", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p><w:pPr><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:pPr><w:r><w:t>Section source non reconnue</w:t></w:r></w:p></w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxPageBreaks("<p>Contenu converti différent</p>", buffer);
    expect(restored).toContain("Contenu converti différent");
    expect(restored).toContain("data-section-break");
  });

  it("ne transforme pas une ancienne trace de pagination Word en saut éditorial forcé", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p><w:r><w:t>Texte avant trace</w:t><w:lastRenderedPageBreak/><w:t>texte après trace</w:t></w:r></w:p></w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const withBreaks = await restoreDocxPageBreaks("<p>Texte avant trace texte après trace</p>", buffer);
    const structured = await structureDocxSectionPages(withBreaks, buffer);
    const parsed = new DOMParser().parseFromString(structured, "text/html");
    expect(parsed.querySelectorAll("section[data-writer-page]")).toHaveLength(1);
    expect(parsed.body.textContent).toContain("Texte avant trace texte après trace");
  });
});

describe("préservation des en-têtes et pieds alternés importés", () => {
  it("récupère les réglages des pages paires depuis un fichier DOCX", async () => {
    const bytes = buildDocxBytes(
      { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Corps" }] }] },
      {
        headerText: "En-tête impair",
        footerText: "Pied impair",
        evenHeaderText: "En-tête pair",
        evenFooterText: "Pied pair",
        differentOddEvenPages: true,
      },
    );
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const layout = await readDocxLayout(buffer);
    expect(layout).toMatchObject({
      differentOddEvenPages: true,
      evenHeaderText: "En-tête pair",
      evenFooterText: "Pied pair",
    });
  });
});

describe("préservation de la mise en forme importée", () => {
  it("restaure alignement justifié, direction RTL, espacements automatiques et familles de polices Word", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p>
          <w:pPr><w:jc w:val="both"/><w:bidi w:val="1"/>
            <w:spacing w:beforeAut="1" w:afterAut="1"/>
          </w:pPr>
          <w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Noto Sans CJK" w:cs="Noto Naskh Arabic"/>
            <w:sz w:val="28"/><w:smallCaps w:val="1"/></w:rPr><w:t>Texte multilingue</w:t></w:r>
        </w:p></w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting("<p>Texte multilingue</p>", buffer);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const paragraph = parsed.querySelector("p");
    const paragraphStyle = paragraph?.getAttribute("style") || "";
    const runStyle = paragraph?.querySelector("[data-word-run]")?.getAttribute("style") || "";
    expect(paragraphStyle).toContain("text-align:justify");
    expect(paragraphStyle).toContain("direction:rtl");
    expect(paragraphStyle).toContain("margin-top:14pt");
    expect(paragraphStyle).toContain("margin-bottom:14pt");
    expect(runStyle).toContain("Arial");
    expect(runStyle).toContain("Noto Sans CJK");
    expect(runStyle).toContain("Noto Naskh Arabic");
    expect(runStyle).toContain("font-variant:small-caps");
    expect(sanitizeDocumentHtml(html)).toContain("direction: rtl");
  });

  it("résout les alias major/minor des polices du thème Office comme WPS", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p>
        <w:r><w:rPr><w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/></w:rPr><w:t>Police majeure</w:t></w:r>
        <w:r><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi"/></w:rPr><w:t>Police mineure</w:t></w:r>
      </w:p><w:sectPr/>
    </w:body></w:document>`);
    zip.file("word/theme/theme1.xml", `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements>
      <a:fontScheme name="Office"><a:majorFont><a:latin typeface="Cambria"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme>
    </a:themeElements></a:theme>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting("<p>Police majeurePolice mineure</p>", buffer);
    const spans = Array.from(new DOMParser().parseFromString(html, "text/html").querySelectorAll<HTMLElement>("span[data-word-run]"));
    const major = spans.find(span => span.textContent === "Police majeure");
    const minor = spans.find(span => span.textContent === "Police mineure");
    expect(major?.getAttribute("style")).toContain("Cambria");
    expect(minor?.getAttribute("style")).toContain("Calibri");
  });

  it("résout les couleurs de thème et les teintes OOXML comme WPS", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p>
        <w:r><w:rPr><w:color w:themeColor="accent1" w:themeTint="7F"/></w:rPr><w:t>Couleur accent teintée</w:t></w:r>
        <w:r><w:rPr><w:color w:themeColor="text1"/></w:rPr><w:t>Couleur texte système</w:t></w:r>
      </w:p><w:sectPr/>
    </w:body></w:document>`);
    zip.file("word/theme/theme1.xml", `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements>
      <a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:accent1><a:srgbClr val="4F81BD"/></a:accent1></a:clrScheme>
    </a:themeElements></a:theme>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting("<p>Couleur accent teintéeCouleur texte système</p>", buffer);
    const spans = Array.from(new DOMParser().parseFromString(html, "text/html").querySelectorAll<HTMLElement>("span[data-word-run]"));
    expect(spans.find(span => span.textContent === "Couleur accent teintée")?.style.color).toBe("rgb(167, 192, 222)");
    expect(spans.find(span => span.textContent === "Couleur texte système")?.style.color).toBe("rgb(0, 0, 0)");
  });

  it("préserve le retrait de première ligne DOCX sans modifier l’alignement du paragraphe", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:pPr><w:jc w:val="both"/><w:ind w:left="720" w:firstLine="360"/></w:pPr><w:r><w:t>Paragraphe avec alinéa</w:t></w:r></w:p>
          <w:p><w:pPr><w:jc w:val="center"/><w:ind w:left="720" w:hanging="360"/></w:pPr><w:r><w:t>Paragraphe avec retrait suspendu</w:t></w:r></w:p>
        </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting(
      "<p>Paragraphe avec alinéa</p><p>Paragraphe avec retrait suspendu</p>",
      buffer,
    );
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
    const paragraphs = Array.from(parsed.querySelectorAll("p"));
    expect(paragraphs[0]?.style.textAlign).toBe("justify");
    expect(paragraphs[0]?.style.marginLeft).toBe("36pt");
    expect(paragraphs[0]?.style.textIndent).toBe("18pt");
    expect(paragraphs[1]?.style.textAlign).toBe("center");
    expect(paragraphs[1]?.style.marginLeft).toBe("36pt");
    expect(paragraphs[1]?.style.textIndent).toBe("-18pt");
  });

  it("neutralise un retrait droit DOCX négatif qui ferait sortir le texte du papier", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p>
          <w:pPr><w:ind w:left="4253" w:right="-425" w:firstLine="0"/></w:pPr>
          <w:r><w:t>Mémoire présenté et défendu en vue de l’obtention du diplôme de Master en droit</w:t></w:r>
        </w:p></w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting(
      "<p>Mémoire présenté et défendu en vue de l’obtention du diplôme de Master en droit</p>",
      buffer,
    );
    const paragraph = new DOMParser().parseFromString(html, "text/html").querySelector("p");
    const style = paragraph?.getAttribute("style") || "";
    expect(style).toContain("margin-left:212.65pt");
    expect(style).not.toMatch(/margin-right\s*:/i);
    expect(sanitizeDocumentHtml(html)).not.toMatch(/margin-right:\s*-/i);
  });

  it("conserve les propriétés typographiques et de page sûres", () => {
    const html = '<p style="font-family: &quot;Times New Roman&quot;; font-size: 12pt; color: #123456; text-align: justify; text-decoration: underline; line-height: 1.5; letter-spacing: 0.2px; margin-top: 12pt; background-color: #ffff00">Texte</p>';
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
    const paragraph = parsed.querySelector("p");
    expect(paragraph?.textContent).toBe("Texte");
    const style = paragraph?.getAttribute("style") || "";
    for (const property of ["font-family", "font-size", "color", "text-align", "text-decoration", "line-height", "letter-spacing", "margin-top", "background-color"]) {
      expect(style).toContain(property);
    }
  });

  it("préserve l’habillage et l’alignement des images importées sans autoriser les styles actifs", () => {
    const html = '<p><img src="https://example.test/photo.jpg" style="float:left; clear:both; object-position:center; width:240px; position:fixed; background-image:url(https://bad.test/x)" alt="photo"></p>';
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
    const image = parsed.querySelector("img");
    const style = image?.getAttribute("style") || "";
    expect(style).toContain("float: left");
    expect(style).toContain("clear: both");
    expect(style).toContain("object-position: center");
    expect(style).toContain("width: 240px");
    expect(style).not.toContain("position: fixed");
    expect(style).not.toContain("background-image");
  });

  it("conserve les styles avancés de caractères sûrs", () => {
    const html = '<span style="font-variant:small-caps; text-decoration-line:line-through; text-decoration-style:double; letter-spacing:1px">Texte avancé</span>';
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
    const style = parsed.querySelector("span")?.getAttribute("style") || "";
    expect(style).toContain("font-variant");
    expect(style).toContain("text-decoration-line");
    expect(style).toContain("text-decoration-style");
    expect(style).toContain("letter-spacing");
  });
  it("retire les scripts, gestionnaires et styles CSS actifs sans supprimer le texte", () => {
    const html = '<script>alert(1)</script><style>@import url(https://bad.test/x)</style><p onclick="alert(2)" style="font-weight:bold; background-image:url(https://bad.test/x); position:fixed; color:#222">Conservé</p><a href="javascript:alert(3)">Lien</a>';
    const safe = sanitizeDocumentHtml(html);
    const parsed = new DOMParser().parseFromString(safe, "text/html");
    expect(parsed.querySelector("script")).toBeNull();
    expect(parsed.querySelector("style")).toBeNull();
    expect(parsed.querySelector("p")?.getAttribute("onclick")).toBeNull();
    expect(parsed.querySelector("p")?.getAttribute("style")).toContain("font-weight");
    expect(parsed.querySelector("p")?.getAttribute("style")).toContain("color");
    expect(parsed.querySelector("p")?.getAttribute("style")).not.toContain("background-image");
    expect(parsed.querySelector("p")?.getAttribute("style")).not.toContain("position");
    expect(parsed.querySelector("a")?.hasAttribute("href")).toBe(false);
    expect(parsed.body.textContent).toContain("Conservé");
    expect(parsed.body.textContent).toContain("Lien");
  });

  it("refuse les images SVG intégrées actives tout en gardant les images raster sûres", () => {
    const html = '<img src="data:image/svg+xml;base64,PHN2Zz4=" alt="svg"><img src="data:image/png;base64,AAAA" alt="png">';
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
    expect(parsed.querySelector('img[alt="svg"]')?.hasAttribute("src")).toBe(false);
    expect(parsed.querySelector('img[alt="png"]')?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
  });

  it("conserve les liens HTTPS et les images incorporées prises en charge", () => {
    const html = '<a href="https://example.test/doc">Source</a><img src="data:image/png;base64,AAAA" alt="image">';
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
    expect(parsed.querySelector("a")?.getAttribute("href")).toBe("https://example.test/doc");
    expect(parsed.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
  });

  it("préserve les images raster sûres dans les formes SVG sans accepter les SVG imbriqués", () => {
    const html = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100"><image href="data:image/png;base64,AAAA" width="160" height="100"/><image href="data:image/svg+xml;base64,PHN2Zz4=" width="10" height="10"/></svg>';
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
    const images = Array.from(parsed.querySelectorAll("svg image"));
    expect(images[0]?.getAttribute("href")).toBe("data:image/png;base64,AAAA");
    expect(images[1]?.hasAttribute("href")).toBe(false);
  });

  it("préserve exactement les caractères Unicode, les marques et les éléments imbriqués", () => {
    const source = "École · Français · Lingála · Kiswahili · 中文 · العربية · हिन्दी · e\u0301 · 👩🏽‍💻";
    const html = `<p><strong>${source}</strong> <em>italique</em> <u>souligné</u> <sup>2</sup><sub>n</sub></p><ol><li><p>Élément numéroté</p></li></ol><blockquote><p>Une citation</p></blockquote><table><tbody><tr><th><p>Colonne</p></th><td><p>Valeur</p></td></tr></tbody></table>`;
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
    expect(parsed.querySelector("strong")?.textContent).toBe(source);
    expect(parsed.querySelector("em")?.textContent).toBe("italique");
    expect(parsed.querySelector("u")?.textContent).toBe("souligné");
    expect(parsed.querySelector("sup")?.textContent).toBe("2");
    expect(parsed.querySelector("sub")?.textContent).toBe("n");
    expect(parsed.querySelector("ol li")?.textContent).toBe("Élément numéroté");
    expect(parsed.querySelector("blockquote")?.textContent).toBe("Une citation");
    expect(parsed.querySelector("table th")?.textContent).toBe("Colonne");
    expect(parsed.querySelector("table td")?.textContent).toBe("Valeur");
  });


  it("décode UTF-8, BOM UTF-16 et anciens fichiers Windows sans perdre les accents", () => {
    const utf8 = new TextEncoder().encode("École — Lingála — 中文");
    expect(decodeDocumentText(utf8)).toBe("École — Lingála — 中文");
    const utf8Bom = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]);
    expect(decodeDocumentText(utf8Bom)).toBe("École — Lingála — 中文");
    const utf16le = new Uint8Array([0xff, 0xfe, 0xc9, 0x00, 0x63, 0x00, 0x6f, 0x00, 0x6c, 0x00, 0x65, 0x00]);
    expect(decodeDocumentText(utf16le)).toBe("École");
    const windows1252 = new Uint8Array([0xc9, 0x63, 0x6f, 0x6c, 0x65, 0x20, 0x96, 0x20, 0x4c, 0x69, 0x6e, 0x67, 0x61, 0x6c, 0xe1]);
    expect(decodeDocumentText(windows1252)).toBe("École – Lingalá");
  });

});


describe("dimensions des images importées", () => {
  it("lit les dimensions HTML et CSS sans perdre les unités", () => {
    expect(parseWriterImageDimension("320")).toBe(320);
    expect(parseWriterImageDimension("320px")).toBe("320px");
    expect(parseWriterImageDimension("75%")).toBe("75%");
    expect(parseWriterImageDimension("12.5cm")).toBe("12.5cm");
    expect(parseWriterImageDimension("2rem")).toBe("2rem");
  });

  it("refuse les dimensions invalides ou dangereuses", () => {
    for (const value of ["0", "-10px", "120%", "auto", "calc(100% - 2px)", "url(https://bad.test/x)", ""]) {
      expect(parseWriterImageDimension(value)).toBeNull();
    }
    expect(parseWriterImageDimension(null)).toBeNull();
  });
});

describe("styles de caractères des notes Word", () => {
  it("résout les styles w:rStyle et leur chaîne basedOn dans le contenu riche importé", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/footnotes.xml", `<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <w:footnote w:id="1"><w:p><w:pPr><w:pStyle w:val="Notedebasdepage"/></w:pPr>
        <w:r><w:rPr><w:rStyle w:val="Appelnotedebasdep"/></w:rPr><w:t>Appel en exposant</w:t></w:r>
        <w:hyperlink r:id="rId1"><w:r><w:rPr><w:rStyle w:val="Lienhypertexte"/></w:rPr><w:t>source liée</w:t></w:r></w:hyperlink>
      </w:p></w:footnote>
    </w:footnotes>`);
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Texte ancre</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>
    </w:body></w:document>`);
    zip.file("word/styles.xml", `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:style w:type="paragraph" w:styleId="Notedebasdepage"><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
      <w:style w:type="character" w:styleId="BaseNote"><w:rPr><w:rFonts w:ascii="Times New Roman"/><w:lang w:val="fr-FR"/></w:rPr></w:style>
      <w:style w:type="character" w:styleId="Appelnotedebasdep"><w:basedOn w:val="BaseNote"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>
      <w:style w:type="character" w:styleId="Lienhypertexte"><w:rPr><w:color w:val="0000FF"/><w:u w:val="single"/></w:rPr></w:style>
    </w:styles>`);
    zip.file("word/_rels/footnotes.xml.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.org/source" TargetMode="External"/>
    </Relationships>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxFootnotes("<p>Texte ancre</p>", buffer);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const marker = parsed.querySelector("sup.footnote-ref");
    const content = JSON.parse(marker?.getAttribute("data-note-content") || "[]");
    expect(content).toHaveLength(1);
    expect(content[0].attrs.styleId).toBe("Notedebasdepage");
    expect(content[0].content[0].marks).toContainEqual({ type: "superscript" });
    expect(content[0].content[0].marks).toContainEqual({ type: "textStyle", attrs: { fontFamily: "Times New Roman", fontSize: "10pt", lang: "fr-FR" } });
    expect(content[0].content[1].marks).toContainEqual({ type: "link", attrs: { href: "https://example.org/source" } });
    expect(content[0].content[1].marks).toContainEqual({ type: "underline" });
  });
});



describe("restauration des formes DrawingML sans texte", () => {
  it("importe une forme décorative Word même sans zone de texte", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">
      <w:body><w:p><w:r><w:drawing><wp:anchor>
        <wp:extent cx="1143000" cy="762000"/>
        <a:graphic><a:graphicData><wps:wsp><wps:spPr>
          <a:xfrm rot="5400000"><a:ext cx="1143000" cy="762000"/></a:xfrm>
          <a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>
          <a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>
        </wps:spPr><wps:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="l"/><a:r><a:rPr sz="1200"><a:latin typeface="Georgia"/></a:rPr><a:t>Texte </a:t></a:r><a:r><a:rPr sz="1400" b="1"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill><a:latin typeface="Arial"/></a:rPr><a:t>important</a:t></a:r></a:p></wps:txBody>
        </wps:wsp></a:graphicData></a:graphic>
      </wp:anchor></w:drawing></w:r><w:r><w:t>Texte d’ancrage</w:t></w:r></w:p></w:body>
    </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxTextBoxes("<p>Texte d’ancrage</p>", buffer);
    const shape = new DOMParser().parseFromString(html, "text/html")
      .querySelector('svg[data-bersa-vector-shape][data-bersa-shape="Cercle"]');
    expect(shape).not.toBeNull();
    expect(shape?.getAttribute("data-bersa-text")).toBe("Texte important");
    expect(shape?.getAttribute("data-bersa-text-font-family")).toBe("Georgia");
    expect(shape?.getAttribute("data-bersa-text-size")).toBe("16");
    expect(shape?.getAttribute("data-bersa-text-align")).toBe("left");
    const runs = JSON.parse(shape?.getAttribute("data-bersa-text-runs") || "[]");
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatchObject({ text: "Texte ", fontFamily: "Georgia" });
    expect(runs[1]).toMatchObject({ text: "important", fontFamily: "Arial", color: "#C00000", bold: true });
    expect(shape?.getAttribute("data-bersa-fill")).toBe("#FF0000");
    expect(shape?.getAttribute("data-bersa-rotation")).toBe("90");
  });
});

describe("préservation des retours et tabulations dans les textes de formes DOCX", () => {
  it("restitue les sauts internes, tabulations, lignes vides et espaces significatifs", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">
      <w:body><w:p><w:r><w:drawing><wp:anchor><a:graphic><a:graphicData><wps:wsp><wps:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txBody><a:bodyPr/><a:lstStyle/>
        <a:p><a:r><a:t xml:space="preserve">  Avant</a:t></a:r><a:br/><a:r><a:t>Après</a:t></a:r><w:cr/><a:tab/><a:r><a:t>Suite  </a:t></a:r></a:p>
        <a:p><a:r><a:t>Deuxième paragraphe</a:t></a:r></a:p>
      </wps:txBody></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r><w:r><w:t>Texte d’ancrage</w:t></w:r></w:p></w:body>
    </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxTextBoxes("<p>Texte d’ancrage</p>", buffer);
    const shape = new DOMParser().parseFromString(html, "text/html").querySelector<SVGElement>("svg[data-bersa-vector-shape]");
    expect(shape?.getAttribute("data-bersa-text")).toBe("  Avant\nAprès\n\tSuite  \nDeuxième paragraphe");
  });

  it("ne tronque pas le texte des formes importées au-delà de 12 000 caractères", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    const longText = "Contenu long de forme ".repeat(700);
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">
      <w:body><w:p><w:r><w:drawing><wp:anchor><a:graphic><a:graphicData><wps:wsp><wps:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${longText}</a:t></a:r></a:p></wps:txBody></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r><w:r><w:t>Ancre</w:t></w:r></w:p></w:body>
    </w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxTextBoxes("<p>Ancre</p>", bytes);
    const shape = new DOMParser().parseFromString(html, "text/html").querySelector<SVGElement>("svg[data-bersa-vector-shape]");
    expect(longText.length).toBeGreaterThan(12000);
    expect(shape?.getAttribute("data-bersa-text")).toBe(longText);
  });
});

describe("préservation des formes décoratives VML", () => {
  it("importe une forme VML sans zone de texte avec ses dimensions, couleur et rotation", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
        xmlns:v="urn:schemas-microsoft-com:vml">
        <w:body><w:p><w:r><w:pict>
          <v:oval style="width:120pt;height:60pt;margin-left:8pt;margin-top:4pt;rotation:45"
            fillcolor="#00aa44" strokecolor="#112233"/>
        </w:pict></w:r></w:p></w:body>
      </w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxTextBoxes("<p>Texte avant la forme</p>", bytes);
    const shape = new DOMParser().parseFromString(html, "text/html").querySelector("svg[data-bersa-vector-shape]");
    expect(shape).not.toBeNull();
    expect(shape?.getAttribute("data-bersa-shape")).toBe("Cercle");
    expect(shape?.getAttribute("width")).toBe("160");
    expect(shape?.getAttribute("height")).toBe("80");
    expect(shape?.getAttribute("data-bersa-fill")).toBe("#00aa44");
    expect(shape?.getAttribute("data-bersa-rotation")).toBe("45");
    expect(shape?.getAttribute("data-bersa-text")).toBe("");
  });

  it("conserve les espaces, sauts manuels, tabulations et paragraphes vides du texte VML", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
        xmlns:v="urn:schemas-microsoft-com:vml">
        <w:body><w:p><w:r><w:pict>
          <v:shape style="width:180pt;height:90pt">
            <v:textbox><w:txbxContent>
              <w:p><w:r><w:t xml:space="preserve">  Avant  </w:t><w:br/><w:t>Après</w:t><w:cr/><w:tab/><w:t>Suite  </w:t></w:r></w:p>
              <w:p/>
              <w:p><w:r><w:t>Dernière ligne</w:t></w:r></w:p>
            </w:txbxContent></v:textbox>
          </v:shape>
        </w:pict></w:r></w:p></w:body>
      </w:document>`);
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxTextBoxes("<p>Texte avant la forme</p>", bytes);
    const shape = new DOMParser().parseFromString(html, "text/html").querySelector("svg[data-bersa-vector-shape]");
    expect(shape?.getAttribute("data-bersa-text")).toBe("  Avant  \nAprès\n\tSuite  \n\nDernière ligne");
  });
});

describe("affectation du contenu aux pages et marges propres à chaque section", () => {
  it("conserve le contenu de chaque page dans sa section et applique ses quatre marges détectées", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>Texte de la première page</w:t></w:r><w:pPr><w:sectPr>
            <w:pgSz w:w="11906" w:h="16838"/>
            <w:pgMar w:top="900" w:right="720" w:bottom="1080" w:left="1440"/>
          </w:sectPr></w:pPr></w:p>
          <w:p><w:r><w:t>Texte de la deuxième page</w:t></w:r></w:p>
          <w:sectPr>
            <w:pgSz w:w="11906" w:h="16838"/>
            <w:pgMar w:top="720" w:right="900" w:bottom="720" w:left="1080"/>
          </w:sectPr>
        </w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const source = document.createElement("div");
    source.innerHTML = "<p>Texte de la première page</p>";
    const marker = document.createElement("div");
    marker.className = "page-break section-break";
    marker.setAttribute("data-section-break", "true");
    marker.setAttribute("data-section-layout", JSON.stringify({
      type: "nextPage", width: "11906", height: "16838",
      top: "900", right: "720", bottom: "1080", left: "1440",
    }));
    const second = document.createElement("p");
    second.textContent = "Texte de la deuxième page";
    source.append(marker, second);

    const html = await structureDocxSectionPages(source.innerHTML, buffer);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const pages = Array.from(parsed.querySelectorAll("section[data-writer-page]"));
    expect(pages).toHaveLength(2);
    expect(pages[0]?.textContent).toContain("Texte de la première page");
    expect(pages[0]?.textContent).not.toContain("Texte de la deuxième page");
    expect(pages[1]?.textContent).toContain("Texte de la deuxième page");
    expect(pages[1]?.textContent).not.toContain("Texte de la première page");
    expect(JSON.parse(pages[0]?.getAttribute("data-page-settings") || "{}")["pageInsets"]).toEqual({
      top: 60, right: 48, bottom: 72, left: 96,
    });
    expect(JSON.parse(pages[1]?.getAttribute("data-page-settings") || "{}")["pageInsets"]).toEqual({
      top: 48, right: 60, bottom: 48, left: 72,
    });
  });
});

describe("conservation du nombre de pages Word source", () => {
  it("attache le nombre de pages à la première page importée sans imposer la pagination Writer", () => {
    const html = '<section data-writer-page=""><p>Première page</p></section><section data-writer-page=""><p>Deuxième page</p></section>';
    const retained = retainDocxSourcePageCount(html, 95);
    const parsed = new DOMParser().parseFromString(retained, "text/html");
    const pages = Array.from(parsed.querySelectorAll("section[data-writer-page]"));
    expect(pages).toHaveLength(2);
    expect(pages[0]?.getAttribute("data-source-page-count")).toBe("95");
    expect(pages[1]?.hasAttribute("data-source-page-count")).toBe(false);
    expect(retainDocxSourcePageCount(html, 0)).toBe(html);
  });
});


describe("format de caractères défini au niveau du paragraphe Word", () => {
  it("applique w:pPr/w:rPr aux runs sans écraser leurs formats locaux", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:rPr><w:b/><w:color w:val="FF0000"/><w:sz w:val="28"/></w:rPr></w:pPr>
        <w:r><w:t>Texte hérité du paragraphe</w:t></w:r>
        <w:r><w:rPr><w:i/><w:color w:val="0000FF"/></w:rPr><w:t>format local</w:t></w:r>
      </w:p><w:sectPr/>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting(
      "<p>Texte hérité du paragrapheformat local</p>",
      buffer,
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const spans = Array.from(parsed.querySelectorAll<HTMLSpanElement>("span[data-word-run]"));
    const inheritedOnly = spans.find(span => span.textContent === "Texte hérité du paragraphe");
    const locallyFormatted = spans.find(span => span.textContent === "format local");
    expect(inheritedOnly).toBeTruthy();
    expect(locallyFormatted).toBeTruthy();
    expect(inheritedOnly?.getAttribute("style")).toContain("font-weight:700");
    expect(inheritedOnly?.getAttribute("style")).toContain("color:#ff0000");
    expect(inheritedOnly?.getAttribute("style")).toContain("font-size:14pt");
    expect(locallyFormatted?.getAttribute("style")).toContain("font-weight:700");
    expect(locallyFormatted?.getAttribute("style")).toContain("font-style:italic");
    expect(locallyFormatted?.getAttribute("style")).toContain("color:#0000ff");
  });
});


describe("alignement des paragraphes de notes Word", () => {
  it("conserve l’alignement direct et celui hérité du style de paragraphe", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/footnotes.xml", `<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:footnote w:id="1">
        <w:p><w:pPr><w:pStyle w:val="NoteCentre"/></w:pPr><w:r><w:t>Paragraphe centré</w:t></w:r></w:p>
        <w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t>Paragraphe à droite</w:t></w:r></w:p>
      </w:footnote>
    </w:footnotes>`);
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Texte ancre</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>
    </w:body></w:document>`);
    zip.file("word/styles.xml", `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:style w:type="paragraph" w:styleId="NoteBase"><w:pPr><w:jc w:val="center"/></w:pPr></w:style>
      <w:style w:type="paragraph" w:styleId="NoteCentre"><w:basedOn w:val="NoteBase"/></w:style>
    </w:styles>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxFootnotes("<p>Texte ancre</p>", buffer);
    const marker = new DOMParser().parseFromString(html, "text/html").querySelector("sup.footnote-ref");
    const noteContent = JSON.parse(marker?.getAttribute("data-note-content") || "[]");
    expect(noteContent.map((paragraph: { attrs?: { textAlign?: string } }) => paragraph.attrs?.textAlign))
      .toEqual(["center", "right"]);
  });
});


describe("restauration des notes Word sur les documents volumineux", () => {
  it("rattache un grand volume d'appels dans l'ordre sans perdre les notes répétées", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    const count = 1200;
    const notes = Array.from({ length: count }, (_, index) =>
      `<w:footnote w:id="${index + 1}"><w:p><w:r><w:t>Contenu note ${index + 1}</w:t></w:r></w:p></w:footnote>`
    ).join("");
    const sourceParagraphs = Array.from({ length: count }, (_, index) =>
      `<w:p><w:r><w:t>Paragraphe source ${index + 1}</w:t></w:r><w:r><w:footnoteReference w:id="${index + 1}"/></w:r></w:p>`
    ).join("");
    const targetParagraphs = Array.from({ length: count }, (_, index) =>
      `<p>Paragraphe source ${index + 1}<a href="#footnote-${index + 1}"><sup>${index + 1}</sup></a></p>`
    ).join("");
    zip.file("word/footnotes.xml", `<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${notes}</w:footnotes>`);
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${sourceParagraphs}</w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });

    const html = await restoreDocxFootnotes(targetParagraphs, buffer);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const references = Array.from(parsed.querySelectorAll<HTMLElement>("sup.footnote-ref"));

    expect(references).toHaveLength(count);
    expect(references[0]?.getAttribute("data-note")).toBe("Contenu note 1");
    expect(references[count - 1]?.getAttribute("data-note")).toBe(`Contenu note ${count}`);
    expect(references[count - 1]?.getAttribute("data-fn-num")).toBe(String(count));
  });
});

describe("préservation des notes Word non encore rattachées", () => {
  it("ne supprime pas les notes dont le paragraphe source n'a pas été retrouvé", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/footnotes.xml", `<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:footnote w:id="1"><w:p><w:r><w:t>Note un</w:t></w:r></w:p></w:footnote>
      <w:footnote w:id="2"><w:p><w:r><w:t>Note deux</w:t></w:r></w:p></w:footnote>
    </w:footnotes>`);
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Paragraphe un</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>
      <w:p><w:r><w:t>Paragraphe deux absent du HTML</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxFootnotes(
      '<p>Paragraphe un<a href="#footnote-1">1</a></p><ol><li id="footnote-1">Note un</li><li id="footnote-2">Note deux</li></ol>',
      buffer,
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");
    expect(parsed.querySelector('sup.footnote-ref[data-note="Note un"]')).not.toBeNull();
    expect(parsed.querySelector("#footnote-1")).toBeNull();
    expect(parsed.querySelector("#footnote-2")?.textContent).toContain("Note deux");
  });
});


describe("position des notes par section DOCX", () => {
  it("n'hérite pas la position d'une section précédente et revient au réglage global Word", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>Texte de la première section</w:t></w:r><w:pPr><w:sectPr>
            <w:pgSz w:w="11906" w:h="16838"/>
            <w:footnotePr><w:pos w:val="beneathText"/></w:footnotePr>
          </w:sectPr></w:pPr></w:p>
          <w:p><w:r><w:t>Texte de la deuxième section</w:t></w:r></w:p>
          <w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>
        </w:body>
      </w:document>`);
    zip.file("word/settings.xml", `<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:footnotePr><w:pos w:val="pageBottom"/></w:footnotePr>
    </w:settings>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const source = document.createElement("div");
    source.innerHTML = "<p>Texte de la première section</p>";
    const marker = document.createElement("div");
    marker.className = "page-break section-break";
    marker.setAttribute("data-section-break", "true");
    marker.setAttribute("data-section-layout", JSON.stringify({ type: "nextPage", width: "11906", height: "16838" }));
    const second = document.createElement("p");
    second.textContent = "Texte de la deuxième section";
    source.append(marker, second);

    const html = await structureDocxSectionPages(source.innerHTML, buffer);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const pages = Array.from(parsed.querySelectorAll("section[data-writer-page]"));
    expect(pages).toHaveLength(2);
    expect(JSON.parse(pages[0]?.getAttribute("data-page-settings") || "{}")).toMatchObject({
      footnotePosition: "beneathText",
    });
    expect(JSON.parse(pages[1]?.getAttribute("data-page-settings") || "{}")).toMatchObject({
      footnotePosition: "pageBottom",
    });
  });
});


describe("normalisation des frontières de pages importées", () => {
  const makeSectionBuffer = async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p/><w:sectPr/></w:body>
      </w:document>`);
    return zip.generateAsync({ type: "arraybuffer" });
  };

  it("n'ajoute pas une feuille vide lorsqu'un saut de page termine le document importé", async () => {
    const buffer = await makeSectionBuffer();
    const html = await structureDocxSectionPages(
      '<p>Contenu réel de la page</p><div class="page-break"></div>',
      buffer,
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const pages = Array.from(parsed.querySelectorAll("section[data-writer-page]"));
    expect(pages).toHaveLength(1);
    expect(pages[0]?.textContent).toContain("Contenu réel de la page");
    expect(pages[0]?.textContent).not.toContain("Contenu réel de la pageContenu réel de la page");
  });

  it("ignore un saut de page isolé avant le premier contenu au lieu de décaler tout le document", async () => {
    const buffer = await makeSectionBuffer();
    const html = await structureDocxSectionPages(
      '<div class="page-break"></div><p>Début réel du document</p>',
      buffer,
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const pages = Array.from(parsed.querySelectorAll("section[data-writer-page]"));
    expect(pages).toHaveLength(1);
    expect(pages[0]?.textContent).toBe("Début réel du document");
  });
});
describe("export DOCX des textes de formes", () => {
  it("préserve police, alignement, paragraphes et texte long dans une forme", async () => {
    const longText = "A".repeat(240) + "\nDeuxième paragraphe";
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "writerShape",
        attrs: {
          shape: "Rectangle", width: 220, height: 110, text: longText,
          textFontFamily: "Georgia", textSize: 16, textColor: "#c00000", textAlign: "left",
        },
      }],
    });
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file("word/document.xml")?.async("string");
    expect(xml).toContain('<a:latin typeface="Georgia"/>');
    expect(xml).toContain('<a:pPr algn="l"/>');
    expect(xml).toContain("A".repeat(240));
    expect(xml).toContain("Deuxième paragraphe");
    expect(xml?.match(/<a:p>/g)).toHaveLength(2);
  });

  it("exporte les styles distincts des segments d'une même forme", async () => {
    const bytes = buildDocxBytes({
      type: "doc",
      content: [{
        type: "writerShape",
        attrs: {
          shape: "Rectangle", width: 220, height: 110, text: "Texte important",
          textRuns: [
            { text: "Texte ", fontFamily: "Georgia", fontSize: 16, color: "#172033" },
            { text: "important", fontFamily: "Arial", fontSize: 18, color: "#C00000", bold: true, italic: true, underline: true },
          ],
        },
      }],
    });
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file("word/document.xml")?.async("string");
    expect(xml).toContain('<a:latin typeface="Georgia"/>');
    expect(xml).toContain('<a:latin typeface="Arial"/>');
    expect(xml).toContain('sz="1350"');
    expect(xml).toContain('sz="1200"');
    expect(xml).toContain('b="1" i="1" u="sng"');
    expect(xml).toContain('<a:srgbClr val="C00000"/>');
    expect(xml).toContain(">Texte </a:t>");
    expect(xml).toContain(">important</a:t>");
  });
});




describe("correspondance des tableaux DOCX", () => {
  it("ignore les tableaux des zones de texte avant de restaurer les tableaux du corps", async () => {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
        xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">
        <w:body>
          <w:p><w:r><w:drawing><wps:wsp><wps:txBody>
            <w:tbl><w:tblPr><w:tblW w:w="1500" w:type="dxa"/></w:tblPr>
              <w:tr><w:tc><w:p><w:r><w:t>Tableau de forme</w:t></w:r></w:p></w:tc></w:tr>
            </w:tbl>
          </wps:txBody></wps:wsp></w:drawing></w:r></w:p>
          <w:tbl><w:tblPr><w:tblW w:w="3000" w:type="dxa"/></w:tblPr>
            <w:tr><w:tc><w:p><w:r><w:t>Tableau principal</w:t></w:r></w:p></w:tc></w:tr>
          </w:tbl>
          <w:sectPr/>
        </w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxTableFormatting(
      "<table><tbody><tr><td>Tableau principal</td></tr></tbody></table>", buffer,
    );
    const table = new DOMParser().parseFromString(restored, "text/html").querySelector("table");
    expect(table?.getAttribute("data-writer-table-width")).toBe("200");
    expect(table?.style.width).toBe("200px");
  });
});

describe("correspondance des styles DOCX", () => {
  it("ignore le texte des formes ancrées pour ne pas voler le style du corps", async () => {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
        xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <w:body>
          <w:p>
            <w:r><w:drawing><wps:wsp><wps:txBody>
              <a:bodyPr/><a:lstStyle/>
              <a:p><a:pPr algn="ctr"/><a:r><a:t>Texte identique</a:t></a:r></a:p>
            </wps:txBody></wps:wsp></w:drawing></w:r>
          </w:p>
          <w:p><w:pPr><w:pStyle w:val="BodyText"/><w:jc w:val="right"/></w:pPr>
            <w:r><w:t>Texte identique</w:t></w:r>
          </w:p>
          <w:sectPr/>
        </w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting("<p>Texte identique</p>", buffer);
    const paragraph = new DOMParser().parseFromString(restored, "text/html").querySelector("p");
    expect(paragraph?.getAttribute("data-word-style")).toBe("BodyText");
    expect(paragraph?.style.textAlign).toBe("right");
  });
});


describe("correspondance des styles DOCX", () => {
  it("ignore les paragraphes de zones de texte ancrées dans le flux du corps", async () => {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
        xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <w:body>
          <w:p>
            <w:r><w:drawing><wps:wsp><wps:txBody>
              <a:bodyPr/><a:lstStyle/>
              <a:p><a:pPr algn="ctr"/><a:r><a:t>Texte identique</a:t></a:r></a:p>
            </wps:txBody></wps:wsp></w:drawing></w:r>
          </w:p>
          <w:p><w:pPr><w:pStyle w:val="BodyText"/><w:jc w:val="right"/></w:pPr>
            <w:r><w:t>Texte identique</w:t></w:r>
          </w:p>
          <w:sectPr/>
        </w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting("<p>Texte identique</p>", buffer);
    const paragraph = new DOMParser().parseFromString(restored, "text/html").querySelector("p");
    expect(paragraph?.getAttribute("data-word-style")).toBe("BodyText");
    expect(paragraph?.style.textAlign).toBe("right");
  });
});

describe("rendu des styles mixtes dans les formes", () => {
  it("conserve la police, la taille, la couleur et les attributs par segment après le retour à la ligne", () => {
    const lines = ["Texte important", "suite"];
    const rendered = layoutWriterShapeTextRuns("Texte important\nsuite", [
      { text: "Texte ", fontFamily: "Georgia", fontSize: 16, color: "#172033" },
      { text: "important", fontFamily: "Arial", fontSize: 18, color: "#c00000", bold: true, italic: true, underline: true },
      { text: "\nsuite", fontFamily: "Georgia", fontSize: 16, color: "#172033" },
    ], lines, { fontFamily: "Arial", fontSize: 12, color: "#172033" });
    expect(rendered[0]).toHaveLength(2);
    expect(rendered[0]?.[0]).toMatchObject({ text: "Texte ", fontFamily: "Georgia", fontSize: 16 });
    expect(rendered[0]?.[1]).toMatchObject({ text: "important", fontFamily: "Arial", fontSize: 18, color: "#c00000", bold: true, italic: true, underline: true });
    expect(rendered[1]?.[0]).toMatchObject({ text: "suite", fontFamily: "Georgia", fontSize: 16 });
  });
});


describe("correspondance de la numérotation DOCX", () => {
  it("ignore les paragraphes des zones de texte avant d'associer les listes du corps", async () => {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:pict><w:txbxContent>
            <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>
              <w:r><w:t>Texte identique</w:t></w:r>
            </w:p>
          </w:txbxContent></w:pict></w:r></w:p>
          <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr>
            <w:r><w:t>Texte identique</w:t></w:r>
          </w:p>
          <w:sectPr/>
        </w:body>
      </w:document>`);
    zip.file("word/numbering.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:abstractNum w:abstractNumId="10"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum>
        <w:abstractNum w:abstractNumId="20"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="lowerRoman"/></w:lvl></w:abstractNum>
        <w:num w:numId="1"><w:abstractNumId w:val="10"/></w:num>
        <w:num w:numId="2"><w:abstractNumId w:val="20"/></w:num>
      </w:numbering>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxNumbering("<ol><li>Texte identique</li></ol>", buffer);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    expect(parsed.querySelector("ol")?.getAttribute("type")).toBe("i");
    expect(parsed.querySelector("li")?.getAttribute("data-writer-numbering-restored")).toBe("true");
  });

  it("restaure les puces OOXML WPS avec le glyphe et le niveau de liste", async () => {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="7"/></w:numPr></w:pPr><w:r><w:t>Élément à puce</w:t></w:r></w:p>
      <w:sectPr/>
    </w:body></w:document>`);
    zip.file("word/numbering.xml", `<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="▪"/><w:lvlJc w:val="left"/></w:lvl></w:abstractNum>
      <w:num w:numId="7"><w:abstractNumId w:val="3"/></w:num>
    </w:numbering>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxNumbering("<ul><li>Élément à puce</li></ul>", buffer);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    expect(parsed.querySelector("ul")?.style.listStyleType).toBe("square");
    expect(parsed.querySelector("ul")?.getAttribute("data-writer-numbering-marker")).toBe("▪");
    expect(parsed.querySelector("li")?.getAttribute("data-writer-numbering-level")).toBe("0");
    expect(parsed.querySelector("li")?.getAttribute("data-writer-numbering-format")).toBe("bullet");
  });

  it("convertit les glyphes privés Wingdings et Symbol des listes intégrées WPS en Unicode portable", async () => {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="9"/></w:numPr></w:pPr><w:r><w:t>Puces carrées WPS</w:t></w:r></w:p>
      <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="9"/></w:numPr></w:pPr><w:r><w:t>Puces rondes WPS</w:t></w:r></w:p>
      <w:p><w:pPr><w:numPr><w:ilvl w:val="2"/><w:numId w:val="9"/></w:numPr></w:pPr><w:r><w:t>Puces horloge WPS</w:t></w:r></w:p>
      <w:sectPr/>
    </w:body></w:document>`);
    zip.file("word/numbering.xml", `<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:abstractNum w:abstractNumId="12">
        <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="&#xF06E;"/><w:rPr><w:rFonts w:ascii="Wingdings" w:hAnsi="Wingdings"/></w:rPr></w:lvl>
        <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="&#xF0B7;"/><w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol"/></w:rPr></w:lvl>
        <w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="&#xF0B7;"/><w:rPr><w:rFonts w:ascii="Wingdings" w:hAnsi="Wingdings"/></w:rPr></w:lvl>
      </w:abstractNum>
      <w:num w:numId="9"><w:abstractNumId w:val="12"/></w:num>
    </w:numbering>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxNumbering(
      "<ul><li>Puces carrées WPS<ul><li>Puces rondes WPS<ul><li>Puces horloge WPS</li></ul></li></ul></li></ul>",
      buffer,
    );
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const items = Array.from(parsed.querySelectorAll("li"));
    expect(items[0]?.getAttribute("data-writer-numbering-marker")).toBe("■");
    expect(items[0]?.getAttribute("data-writer-numbering-source-marker")).toBe("\uF06E");
    expect(items[0]?.getAttribute("data-writer-numbering-font-family")).toBe("Wingdings");
    expect(items[1]?.getAttribute("data-writer-numbering-marker")).toBe("•");
    expect(items[1]?.getAttribute("data-writer-numbering-source-marker")).toBe("\uF0B7");
    expect(items[1]?.getAttribute("data-writer-numbering-font-family")).toBe("Symbol");
    expect(items[2]?.getAttribute("data-writer-numbering-marker")).toBe("🕐");
    expect(items[2]?.getAttribute("data-writer-numbering-source-marker")).toBe("\uF0B7");
    expect(items[2]?.getAttribute("data-writer-numbering-font-family")).toBe("Wingdings");
  });


  it("préserve le format Word decimalZero avec des zéros initiaux", async () => {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="31"/></w:numPr></w:pPr><w:r><w:t>Premier</w:t></w:r></w:p>
      <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="31"/></w:numPr></w:pPr><w:r><w:t>Deuxième</w:t></w:r></w:p>
      <w:sectPr/></w:body></w:document>`);
    zip.file("word/numbering.xml", `<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:abstractNum w:abstractNumId="30"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimalZero"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>
      <w:num w:numId="31"><w:abstractNumId w:val="30"/></w:num></w:numbering>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxNumbering("<ol><li>Premier</li><li>Deuxième</li></ol>", buffer);
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(restored), "text/html");
    const items = Array.from(parsed.querySelectorAll("li"));
    expect(items.map(item => item.getAttribute("data-writer-numbering-format"))).toEqual(["decimalZero", "decimalZero"]);
    expect(items.every(item => item.getAttribute("data-writer-numbering-marker-render") === "custom")).toBe(true);
    expect(parsed.querySelector("ol")?.getAttribute("type")).toBe("1");
  });

  it("restitue les neuf niveaux de numérotation intégrés aux modèles WPS", async () => {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    const formats = ["decimal", "lowerLetter", "lowerRoman", "decimal", "lowerLetter", "lowerRoman", "decimal", "lowerLetter", "lowerRoman"];
    const paragraphs = formats.map((_, index) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${index}"/><w:numId w:val="15"/></w:numPr></w:pPr><w:r><w:t>Niveau ${index + 1}</w:t></w:r></w:p>`).join("");
    const levels = formats.map((format, index) => {
      const indent = (index + 1) * 720;
      const hanging = index % 3 === 2 ? 180 : 360;
      const alignment = index % 3 === 2 ? "right" : "left";
      return `<w:lvl w:ilvl="${index}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="%${index + 1}."/><w:lvlJc w:val="${alignment}"/><w:pPr><w:ind w:left="${indent}" w:hanging="${hanging}"/></w:pPr></w:lvl>`;
    }).join("");
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}<w:sectPr/></w:body></w:document>`);
    zip.file("word/numbering.xml", `<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="25">${levels}</w:abstractNum><w:num w:numId="15"><w:abstractNumId w:val="25"/></w:num></w:numbering>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    let nestedHtml = "";
    for (let index = 8; index >= 0; index--) nestedHtml = `<ol><li>Niveau ${index + 1}${nestedHtml}</li></ol>`;
    const restored = await restoreDocxNumbering(nestedHtml, buffer);
    // La véritable chaîne d'import passe ensuite par ce sanitizer.
    const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(restored), "text/html");
    const items = Array.from(parsed.querySelectorAll("li"));
    const lists = Array.from(parsed.querySelectorAll("ol"));
    expect(items.map(item => item.getAttribute("data-writer-numbering-level"))).toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "8"]);
    expect(items.map(item => item.getAttribute("data-writer-numbering-marker"))).toEqual(["%1.", "%2.", "%3.", "%4.", "%5.", "%6.", "%7.", "%8.", "%9."]);
    expect(items.map(item => item.getAttribute("data-writer-numbering-indent-left-twips"))).toEqual(["720", "1440", "2160", "2880", "3600", "4320", "5040", "5760", "6480"]);
    expect(items.map(item => item.getAttribute("data-writer-numbering-hanging-twips"))).toEqual(["360", "360", "180", "360", "360", "180", "360", "360", "180"]);
    expect(items.map(item => item.getAttribute("data-writer-numbering-alignment"))).toEqual(["left", "left", "right", "left", "left", "right", "left", "left", "right"]);
    expect(items.map(item => item.getAttribute("data-writer-numbering-marker-render"))).toEqual(Array(9).fill("custom"));
    expect(items.map(item => item.getAttribute("data-writer-numbering-marker-prefix"))).toEqual(Array(9).fill(""));
    expect(items.map(item => item.getAttribute("data-writer-numbering-marker-suffix"))).toEqual(Array(9).fill("."));
    expect(lists.map(list => list.style.paddingLeft)).toEqual(["48px", "48px", "48px", "48px", "48px", "48px", "48px", "48px", "48px"]);
    expect(lists.map(list => list.getAttribute("type"))).toEqual(["1", "a", "i", "1", "a", "i", "1", "a", "i"]);
  });
});


describe("références croisées Word", () => {
  it("transforme un champ REF complexe en lien vers le signet cible", async () => {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:bookmarkStart w:id="4" w:name="ChapitreCible"/><w:r><w:t>Chapitre cible</w:t></w:r><w:bookmarkEnd w:id="4"/></w:p>
          <w:p><w:r><w:t>Voir le chapitre </w:t></w:r>
            <w:r><w:fldChar w:fldCharType="begin"/></w:r>
            <w:r><w:instrText xml:space="preserve"> REF ChapitreCible \\h </w:instrText></w:r>
            <w:r><w:fldChar w:fldCharType="separate"/></w:r>
            <w:r><w:t>1</w:t></w:r>
            <w:r><w:fldChar w:fldCharType="end"/></w:r>
          </w:p>
        </w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxBookmarks("<p>Chapitre cible</p><p>Voir le chapitre 1</p>", buffer);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const link = Array.from(parsed.querySelectorAll<HTMLAnchorElement>("a"))
      .find(anchor => anchor.textContent === "1");
    expect(parsed.querySelector("p[data-writer-bookmark='ChapitreCible']")?.id).toBe("");
    expect(parsed.querySelector('[data-bookmark="ChapitreCible"]')?.id).toBe("ChapitreCible");
    expect(parsed.querySelectorAll('[id="ChapitreCible"]')).toHaveLength(1);
    expect(link?.getAttribute("href")).toBe("#ChapitreCible");
    expect(link?.getAttribute("data-writer-cross-reference")).toMatch(/^REF/);

    // Vérifier que le lien et le signet survivent au parseur ProseMirror.
    const editor = new Editor({
      extensions: [StarterKit, Link.configure({ openOnClick: false, autolink: false, linkOnPaste: false }), Bookmark],
      content: restored,
    });
    try {
      const parsedLink = Array.from(editor.view.dom.querySelectorAll<HTMLAnchorElement>("a"))
        .find(anchor => anchor.getAttribute("href") === "#ChapitreCible");
      expect(parsedLink?.textContent).toBe("1");
      let retainedLinkMark = false;
      let retainedBookmarkMark = false;
      editor.state.doc.descendants(node => {
        if (!node.isText) return;
        retainedLinkMark ||= node.marks.some(mark => mark.type.name === "link" && mark.attrs["href"] === "#ChapitreCible");
        retainedBookmarkMark ||= node.marks.some(mark => mark.type.name === "bookmark" && mark.attrs["name"] === "ChapitreCible");
      });
      expect(retainedLinkMark).toBe(true);
      expect(retainedBookmarkMark).toBe(true);
    } finally {
      editor.destroy();
    }
  });

  it("restaure aussi les références croisées Word sous forme de champ simple", async () => {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:bookmarkStart w:id="8" w:name="AnnexeA"/><w:r><w:t>Annexe A</w:t></w:r><w:bookmarkEnd w:id="8"/></w:p>
          <w:p><w:r><w:t>Consulter </w:t></w:r><w:fldSimple w:instr=" REF AnnexeA \\h "><w:r><w:t>Annexe A</w:t></w:r></w:fldSimple></w:p>
        </w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxBookmarks("<p>Annexe A</p><p>Consulter Annexe A</p>", buffer);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const link = Array.from(parsed.querySelectorAll<HTMLAnchorElement>("a"))
      .find(anchor => anchor.textContent === "Annexe A" && anchor.getAttribute("href") === "#AnnexeA");
    expect(link).toBeTruthy();
  });

  it("associe les résultats identiques de références croisées à des ancres distinctes", async () => {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:bookmarkStart w:id="21" w:name="NoteA"/><w:r><w:t>Note cible A</w:t></w:r><w:bookmarkEnd w:id="21"/></w:p>
      <w:p><w:bookmarkStart w:id="22" w:name="PageB"/><w:r><w:t>Page cible B</w:t></w:r><w:bookmarkEnd w:id="22"/></w:p>
      <w:p><w:r><w:t>Voir note </w:t></w:r>
        <w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> NOTEREF NoteA \\h </w:instrText></w:r>
        <w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>3</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>
        <w:r><w:t> puis page </w:t></w:r>
        <w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGEREF PageB \\h </w:instrText></w:r>
        <w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>3</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>
      </w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxBookmarks(
      '<p>Note cible A</p><p>Page cible B</p><p>Voir note <a href="#old-note">3</a> puis page <a href="#old-page">3</a></p>',
      buffer,
    );
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const links = Array.from(parsed.querySelectorAll<HTMLAnchorElement>("p a"));
    expect(links.map(link => link.getAttribute("href"))).toEqual(["#NoteA", "#PageB"]);
    expect(links.map(link => link.getAttribute("data-writer-cross-reference"))).toEqual([
      "NOTEREF NoteA", "PAGEREF PageB",
    ]);
  });

  it("restaure les champs NOTEREF et PAGEREF complexes vers leurs signets", async () => {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:bookmarkStart w:id="11" w:name="NoteCible"/><w:r><w:t>Texte de la note</w:t></w:r><w:bookmarkEnd w:id="11"/></w:p>
      <w:p><w:bookmarkStart w:id="12" w:name="PageCible"/><w:r><w:t>Début du chapitre</w:t></w:r><w:bookmarkEnd w:id="12"/></w:p>
      <w:p><w:r><w:t>Voir la note </w:t></w:r>
        <w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> NOTEREF NoteCible \\h </w:instrText></w:r>
        <w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>3</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>
        <w:r><w:t> et la page </w:t></w:r>
        <w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGEREF PageCible \\h </w:instrText></w:r>
        <w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>12</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>
      </w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxBookmarks(
      "<p>Texte de la note</p><p>Début du chapitre</p><p>Voir la note 3 et la page 12</p>",
      buffer,
    );
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const noteLink = Array.from(parsed.querySelectorAll<HTMLAnchorElement>("a")).find(anchor => anchor.textContent === "3");
    const pageLink = Array.from(parsed.querySelectorAll<HTMLAnchorElement>("a")).find(anchor => anchor.textContent === "12");
    expect(noteLink?.getAttribute("href")).toBe("#NoteCible");
    expect(noteLink?.getAttribute("data-writer-cross-reference")).toMatch(/^NOTEREF/);
    expect(pageLink?.getAttribute("href")).toBe("#PageCible");
    expect(pageLink?.getAttribute("data-writer-cross-reference")).toMatch(/^PAGEREF/);
  });
});

describe("imports DOCX sans faux succès", () => {
  it("apparie les paragraphes malgré les caractères invisibles et variantes Unicode entre Word et Mammoth", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:jc w:val="both"/></w:pPr><w:r><w:t>Inter\u00adnationalisation du savoir</w:t></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting(
      "<p>Internationalisation du savoir</p>",
      buffer,
    );
    const paragraph = new DOMParser().parseFromString(restored, "text/html").querySelector("p");
    expect(paragraph?.style.textAlign).toBe("justify");
    expect(paragraph?.textContent).toBe("Internationalisation du savoir");
  });

  it("apparie un paragraphe justifié lorsque le convertisseur omet le résultat d'un champ Word", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:jc w:val="both"/></w:pPr>
        <w:r><w:t xml:space="preserve">Référence disponible sur : </w:t></w:r>
        <w:r><w:fldChar w:fldCharType="begin"/></w:r>
        <w:r><w:instrText xml:space="preserve"> HYPERLINK "https://example.org/article" </w:instrText></w:r>
        <w:r><w:fldChar w:fldCharType="separate"/></w:r>
        <w:r><w:t>https://example.org/article</w:t></w:r>
        <w:r><w:fldChar w:fldCharType="end"/></w:r>
        <w:r><w:t xml:space="preserve"> (consulté le 31 décembre).</w:t></w:r>
      </w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting(
      "<p>Référence disponible sur :  (consulté le 31 décembre).</p>",
      buffer,
    );
    const paragraph = new DOMParser().parseFromString(restored, "text/html").querySelector("p");
    expect(paragraph?.style.textAlign).toBe("justify");
    expect(paragraph?.textContent).toContain("Référence disponible sur");
  });

  it("tolère un paragraphe Word vide aligné lorsque Mammoth l'omet", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:jc w:val="both"/></w:pPr><w:r><w:t></w:t></w:r></w:p>
      <w:p><w:r><w:t>Texte réel conservé</w:t></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting("<p>Texte réel conservé</p>", buffer);
    expect(new DOMParser().parseFromString(restored, "text/html").body.textContent)
      .toContain("Texte réel conservé");
  });

  it("empêche un paragraphe Word vide de consommer une cible HTML vide située après le paragraphe suivant", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="900"/></w:tabs><w:jc w:val="both"/></w:pPr></w:p>
      <w:p><w:pPr><w:jc w:val="both"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Résumé</w:t></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    // Simule une sortie Mammoth où le paragraphe vide initial est omis,
    // mais où un bloc vide apparaît plus loin dans le HTML converti.
    const restored = await restoreDocxDirectFormatting("<p>Résumé</p><p></p>", buffer);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    expect(parsed.querySelector("p")?.textContent).toBe("Résumé");
    expect(parsed.querySelector("p")?.style.textAlign).toBe("justify");
    expect(parsed.querySelector("p")?.querySelector('[data-word-run="true"]')?.textContent).toBe("Résumé");
  });

  it("préserve les espacements Word explicitement réglés à zéro", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="276" w:lineRule="auto"/></w:pPr><w:r><w:t>Premier paragraphe</w:t></w:r></w:p>
      <w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:t>Deuxième paragraphe</w:t></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting(
      "<p>Premier paragraphe</p><p>Deuxième paragraphe</p>",
      buffer,
    );
    const paragraphs = Array.from(new DOMParser().parseFromString(restored, "text/html").querySelectorAll("p"));
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]?.style.marginTop).toBe("0pt");
    expect(paragraphs[0]?.style.marginBottom).toBe("0pt");
    expect(paragraphs[0]?.style.lineHeight).toBe("1.15");
    expect(paragraphs[1]?.style.marginTop).toBe("0pt");
    expect(paragraphs[1]?.style.marginBottom).toBe("0pt");
  });

  it("préserve le paragraphe vide initial du DOCX avant « Résumé » grâce à la grille Word", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:jc w:val="both"/></w:pPr></w:p>
      <w:p><w:pPr><w:jc w:val="both"/></w:pPr><w:r><w:t>Résumé</w:t></w:r></w:p>
      <w:sectPr><w:docGrid w:type="lines" w:linePitch="312"/></w:sectPr>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    // Mammoth peut omettre le premier paragraphe vide. La grille de lignes
    // Word fournit néanmoins sa géométrie et il doit rester avant « Résumé ».
    const restored = await restoreDocxDirectFormatting("<p>Résumé</p>", buffer);
    const paragraphs = Array.from(new DOMParser().parseFromString(restored, "text/html").querySelectorAll("p"));
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]?.textContent).toBe("");
    expect(paragraphs[0]?.style.lineHeight).toBe("15.6pt");
    expect(paragraphs[1]?.textContent).toBe("Résumé");
    expect(paragraphs[1]?.style.textAlign).toBe("justify");
  });

  it("recrée les paragraphes Word vides omis par Mammoth à leur position d'origine", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Premier paragraphe</w:t></w:r></w:p>
      <w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="480" w:lineRule="auto"/></w:pPr></w:p>
      <w:p><w:r><w:t>Deuxième paragraphe</w:t></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    // Mammoth a omis le paragraphe vide situé entre les deux blocs.
    const restored = await restoreDocxDirectFormatting(
      "<p>Premier paragraphe</p><p>Deuxième paragraphe</p>",
      buffer,
    );
    const paragraphs = Array.from(new DOMParser().parseFromString(restored, "text/html").querySelectorAll("p"));
    expect(paragraphs).toHaveLength(3);
    expect(paragraphs[0]?.textContent).toBe("Premier paragraphe");
    expect(paragraphs[1]?.textContent).toBe("");
    expect(paragraphs[1]?.style.marginTop).toBe("0pt");
    expect(paragraphs[1]?.style.marginBottom).toBe("0pt");
    expect(paragraphs[1]?.style.lineHeight).toBe("2");
    expect(paragraphs[2]?.textContent).toBe("Deuxième paragraphe");
  });

  it("recrée un paragraphe Word vide dont la géométrie vient d'un style hérité", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/styles.xml", `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:style w:type="paragraph" w:styleId="Espace"><w:pPr><w:spacing w:before="0" w:after="0" w:line="480" w:lineRule="auto"/></w:pPr></w:style>
    </w:styles>`);
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Avant</w:t></w:r></w:p>
      <w:p><w:pPr><w:pStyle w:val="Espace"/></w:pPr></w:p>
      <w:p><w:r><w:t>Après</w:t></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting("<p>Avant</p><p>Après</p>", buffer);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const paragraphs = Array.from(parsed.querySelectorAll("p"));
    expect(paragraphs.map(paragraph => paragraph.textContent)).toEqual(["Avant", "", "Après"]);
    expect(paragraphs[1]?.style.lineHeight).toBe("2");
  });

  it("conserve le contenu converti si un paragraphe Word ne peut pas être apparié", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>Paragraphe source centré</w:t></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const converted = "<p>Contenu converti différent</p>";
    await expect(restoreDocxDirectFormatting(converted, buffer)).resolves.toBe(converted);
  });

  it("refuse de valider un import si les appels de notes Word n'ont pas leur fichier de contenu", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Texte avec note</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    await expect(restoreDocxFootnotes("<p>Texte avec note</p>", buffer))
      .rejects.toThrow(/word\/footnotes.xml est absent/);
  });
});

describe("sauts de page Word avec notes", () => {
  it("conserve la frontière de page après un paragraphe qui contient un appel de note", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Texte avec note</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>
      <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Contenu de la page suivante</w:t></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxPageBreaks(
      '<p>Texte avec note<a href="#footnote-1"><sup>1</sup></a></p><p>Contenu de la page suivante</p>',
      buffer,
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const marker = parsed.querySelector(".page-break");
    expect(marker).not.toBeNull();
    expect(marker?.nextElementSibling?.textContent).toContain("Contenu de la page suivante");
  });
});

describe("intégration des notes Word dans le document Writer", () => {
  it("conserve le contenu de la note après conversion HTML et analyse ProseMirror", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/footnotes.xml", `<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:footnote w:id="3"><w:p><w:r><w:t>Contenu intégral de la note de référence.</w:t></w:r></w:p></w:footnote>
    </w:footnotes>`);
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Phrase source</w:t></w:r><w:r><w:footnoteReference w:id="3"/></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxFootnotes(
      '<p>Phrase source<a href="#footnote-3"><sup>3</sup></a></p>',
      buffer,
    );
    const normalized = normalizeWriterDocumentHtml(sanitizeDocumentHtml(restored));
    const WriterDocument = Node.create({ name: "doc", topNode: true, content: "writerPage+" });
    const editor = new Editor({
      extensions: [
        StarterKit.configure({ document: false, orderedList: false }),
        WriterDocument,
        WriterPageNode,
        Footnote,
      ],
      content: normalized,
    });
    try {
      const notes = collectFootnotes(editor);
      expect(notes).toHaveLength(1);
      expect(notes[0]?.number).toBe(3);
      expect(notes[0]?.note).toContain("Contenu intégral de la note de référence.");
      expect(editor.getHTML()).toContain('class="footnote-ref"');
    } finally {
      editor.destroy();
    }
  });
});


describe("règles de pagination Word héritées à l'importation", () => {
  it("préserve keepNext, keepLines et widowControl depuis les styles et leurs surcharges directes", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/styles.xml", `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:style w:type="paragraph" w:styleId="Base"><w:pPr>
        <w:keepNext/><w:keepLines/><w:widowControl w:val="0"/>
      </w:pPr></w:style>
      <w:style w:type="paragraph" w:styleId="HeadingRef"><w:basedOn w:val="Base"/></w:style>
    </w:styles>`);
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:pStyle w:val="HeadingRef"/></w:pPr><w:r><w:t>Titre hérité</w:t></w:r></w:p>
      <w:p><w:pPr><w:pStyle w:val="HeadingRef"/><w:keepNext w:val="0"/><w:keepLines w:val="0"/><w:widowControl/></w:pPr><w:r><w:t>Paragraphe surchargé</w:t></w:r></w:p>
    </w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxDirectFormatting(
      "<p>Titre hérité</p><p>Paragraphe surchargé</p>",
      buffer,
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const [inherited, overridden] = Array.from(parsed.querySelectorAll("p"));
    expect(inherited?.dataset["keepNext"]).toBe("true");
    expect(inherited?.dataset["keep"]).toBe("true");
    expect(inherited?.dataset["widowControl"]).toBe("false");
    expect(overridden?.dataset["keepNext"]).toBe("false");
    expect(overridden?.dataset["keep"]).toBe("false");
    expect(overridden?.dataset["widowControl"]).toBe("true");
  });
});

describe("import ODT — fidélité des paragraphes et de la mise en page", () => {
  it("conserve les styles de paragraphe hérités, l'alignement, les espacements et les paragraphes vides", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("mimetype", "application/vnd.oasis.opendocument.text");
    zip.file("content.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <office:document-content
        xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
        xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
        xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0">
        <office:body><office:text>
          <text:p text:style-name="BodyBase">Paragraphe hérité</text:p>
          <text:p text:style-name="BodyJustified">Paragraphe justifié</text:p>
          <text:p text:style-name="BodyJustified"/>
          <text:p>Paragraphe suivant</text:p>
        </office:text></office:body>
      </office:document-content>`);
    zip.file("styles.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <office:document-styles
        xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
        xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0">
        <office:styles>
          <style:style style:name="BodyBase" style:family="paragraph">
            <style:paragraph-properties fo:text-align="start" fo:margin-bottom="6pt"
              xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"/>
          </style:style>
          <style:style style:name="BodyJustified" style:family="paragraph" style:parent-style-name="BodyBase">
            <style:paragraph-properties fo:text-align="justify" fo:margin-left="0.4cm"
              fo:text-indent="0.2cm" fo:line-height="120%"
              xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"/>
          </style:style>
        </office:styles>
      </office:document-styles>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const file = {
      name: "document-general.odt",
      size: buffer.byteLength,
      type: "application/vnd.oasis.opendocument.text",
      arrayBuffer: async () => buffer,
    } as File;

    const imported = await importDocumentFile(file);
    const parsed = new DOMParser().parseFromString(imported.html, "text/html");
    const paragraphs = Array.from(parsed.querySelectorAll("p"));
    expect(paragraphs.map(paragraph => paragraph.textContent)).toEqual([
      "Paragraphe hérité", "Paragraphe justifié", "", "Paragraphe suivant",
    ]);
    expect(paragraphs[0]?.style.marginBottom).toBe("6pt");
    expect(paragraphs[1]?.style.textAlign).toBe("justify");
    expect(paragraphs[1]?.style.marginLeft).toBe("0.4cm");
    expect(paragraphs[1]?.style.textIndent).toBe("0.2cm");
    expect(paragraphs[1]?.style.lineHeight).toBe("120%");
  });
});


describe("import ODT — listes structurées", () => {
  it("préserve les listes numérotées et leurs sous-listes comme éléments éditables", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("mimetype", "application/vnd.oasis.opendocument.text");
    zip.file("content.xml", '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:text><text:list text:style-name="Numbered"><text:list-item><text:p>Premier élément</text:p><text:list text:style-name="Bullets"><text:list-item><text:p>Sous-élément</text:p></text:list-item></text:list></text:list-item><text:list-item><text:p>Deuxième élément</text:p></text:list-item></text:list></office:text></office:body></office:document-content>');
    zip.file("styles.xml", '<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:styles><text:list-style style:name="Numbered"><text:list-level-style-number text:level="1" style:num-format="1"/></text:list-style><text:list-style style:name="Bullets"><text:list-level-style-bullet text:level="1" text:bullet-char="•"/></text:list-style></office:styles></office:document-styles>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const file = { name: "listes-structurees.odt", size: buffer.byteLength, type: "application/vnd.oasis.opendocument.text", arrayBuffer: async () => buffer } as File;
    const imported = await importDocumentFile(file);
    const parsed = new DOMParser().parseFromString(imported.html, "text/html");
    expect(parsed.querySelector("ol > li")?.textContent).toContain("Premier élément");
    expect(parsed.querySelector("ol > li > ul > li")?.textContent).toBe("Sous-élément");
    expect(parsed.querySelector("ol")?.children).toHaveLength(2);
  });
});


describe("import ODT — erreurs de structure", () => {
  it("importe le contenu même si le XML facultatif des styles de page est illisible", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("mimetype", "application/vnd.oasis.opendocument.text");
    zip.file("content.xml", '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:text><text:p>Contenu présent</text:p></office:text></office:body></office:document-content>');
    zip.file("styles.xml", '<office:document-styles><office:styles>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const file = { name: "styles-corrompus.odt", size: buffer.byteLength, type: "application/vnd.oasis.opendocument.text", arrayBuffer: async () => buffer } as File;
    const imported = await importDocumentFile(file);
    expect(imported.html).toContain("Contenu présent");
    expect(imported.layout).toBeUndefined();
    expect(imported.warnings).toContain("Géométrie des pages et marges ODT non restaurée");
  });
});


describe("import ODT — images intégrées", () => {
  it("intègre les images du paquet dans le contenu éditable au lieu de perdre leur référence", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("mimetype", "application/vnd.oasis.opendocument.text");
    zip.file("Pictures/photo.png", new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0]));
    zip.file("content.xml", '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"><office:body><office:text><text:p>Avant <draw:frame><draw:image xlink:href="Pictures/photo.png"/></draw:frame> après</text:p></office:text></office:body></office:document-content>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const file = { name: "image-integree.odt", size: buffer.byteLength, type: "application/vnd.oasis.opendocument.text", arrayBuffer: async () => buffer } as File;
    const imported = await importDocumentFile(file);
    const parsed = new DOMParser().parseFromString(imported.html, "text/html");
    const image = parsed.querySelector("img");
    expect(image?.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
    expect(parsed.body.textContent).toContain("Avant");
    expect(parsed.body.textContent).toContain("après");
  });
});


describe("import RTF — mise en forme des paragraphes", () => {
  it("préserve alignement, retraits et espacements dans les paragraphes RTF", () => {
    const html = decodeRtfToHtml('{\\rtf1\\ansi\\qc\\li720\\fi360\\sb240\\sa120\\sl360 Texte centré\\par\\qj Texte justifié\\par}');
    const paragraphs = Array.from(new DOMParser().parseFromString(html, "text/html").querySelectorAll("p"));
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]?.style.textAlign).toBe("center");
    expect(paragraphs[0]?.style.marginLeft).toBe("36pt");
    expect(paragraphs[0]?.style.textIndent).toBe("18pt");
    expect(paragraphs[0]?.style.marginTop).toBe("12pt");
    expect(paragraphs[0]?.style.marginBottom).toBe("6pt");
    expect(paragraphs[0]?.style.lineHeight).toBe("18pt");
    expect(paragraphs[1]?.style.textAlign).toBe("justify");
  });
});


describe("import PDF — texte typographié", () => {
  it("conserve les tailles, familles de police et emphases disponibles dans PDF.js", () => {
    const html = pdfTextItemsToHtml([
      { str: "Titre", fontName: "g_d0_f1", height: 18, hasEOL: true },
      { str: "Texte", fontName: "g_d0_f2", height: 12, hasEOL: true },
    ], { "g_d0_f1": { fontFamily: "Times New Roman Bold" }, "g_d0_f2": { fontFamily: "Arial-Italic" } });
    const paragraphs = Array.from(new DOMParser().parseFromString(html, "text/html").querySelectorAll("p"));
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]?.querySelector("span")?.style.fontSize).toBe("13.5pt");
    expect(paragraphs[0]?.querySelector("span")?.style.fontFamily).toContain("Times New Roman Bold");
    expect(paragraphs[0]?.querySelector("span")?.style.fontWeight).toBe("700");
    expect(paragraphs[1]?.querySelector("span")?.style.fontStyle).toBe("italic");
  });

  it("conserve le HTML PDF éditable sans afficher les balises et garde chaque frontière de page", () => {
    const html = pdfPagesToWriterHtml([
      pdfTextItemsToHtml([{ str: "Première feuille", fontName: "f1", height: 16, hasEOL: true }], { f1: { fontFamily: "Arial" } }),
      pdfTextItemsToHtml([{ str: "Deuxième feuille", fontName: "f2", height: 12, hasEOL: true }], { f2: { fontFamily: "Calibri" } }),
    ]);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    expect(parsed.body.querySelectorAll("p")).toHaveLength(2);
    expect(parsed.body.querySelectorAll("span")).toHaveLength(2);
    expect(parsed.body.querySelectorAll(".page-break")).toHaveLength(1);
    expect(parsed.body.textContent).toContain("Première feuille");
    expect(parsed.body.textContent).not.toContain("<span");
  });

  it("conserve les dimensions distinctes et le numéro source de chaque page PDF", () => {
    const html = pdfPagesToWriterHtml(
      ["<p>Page A4 portrait</p>", "<p>Page A3 paysage</p>"],
      [{ width: 595.28, height: 841.89 }, { width: 1190.55, height: 841.89 }],
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const pages = Array.from(parsed.body.querySelectorAll<HTMLElement>("section[data-writer-page]"));
    expect(pages).toHaveLength(2);
    expect(pages.map(page => page.dataset["sourcePageNumber"])).toEqual(["1", "2"]);
    expect(pages.map(page => page.dataset["sourcePageCount"])).toEqual(["2", "2"]);
    const first = JSON.parse(pages[0]!.dataset["pageSettings"] || "{}");
    const second = JSON.parse(pages[1]!.dataset["pageSettings"] || "{}");
    expect(first.pageWidthPx).not.toBe(second.pageWidthPx);
    expect(first.pageWidthPx).toBeLessThan(first.pageHeightPx);
    expect(second.pageWidthPx).toBeGreaterThan(second.pageHeightPx);
    expect(pages[0]?.textContent).toContain("Page A4 portrait");
    expect(pages[1]?.textContent).toContain("Page A3 paysage");
  });
});


describe("import ODT — sauts de page", () => {
  it("convertit les règles de saut de page des styles en frontières Writer", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("mimetype", "application/vnd.oasis.opendocument.text");
    zip.file("content.xml", '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:text><text:p>Page une</text:p><text:p text:style-name="NewPage">Page deux</text:p></office:text></office:body></office:document-content>');
    zip.file("styles.xml", '<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"><office:styles><style:style style:name="NewPage" style:family="paragraph"><style:paragraph-properties fo:break-before="page"/></style:style></office:styles></office:document-styles>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const file = { name: "saut-page.odt", size: buffer.byteLength, type: "application/vnd.oasis.opendocument.text", arrayBuffer: async () => buffer } as File;
    const imported = await importDocumentFile(file);
    const parsed = new DOMParser().parseFromString(imported.html, "text/html");
    const marker = parsed.querySelector(".page-break");
    expect(marker).not.toBeNull();
    expect(marker?.nextElementSibling?.textContent).toContain("Page deux");
  });
});


describe("import ODT — en-tête et pied de page", () => {
  it("récupère les textes d'en-tête et de pied depuis le style maître de page", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("mimetype", "application/vnd.oasis.opendocument.text");
    zip.file("content.xml", '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:text><text:p>Corps du document</text:p></office:text></office:body></office:document-content>');
    zip.file("styles.xml", '<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="Layout1"><style:header><text:p>En-tête source</text:p></style:header><style:footer><text:p>Pied source</text:p></style:footer></style:master-page></office:master-styles><office:automatic-styles><style:page-layout style:name="Layout1"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-left="2cm" fo:margin-right="2cm" fo:margin-top="2cm" fo:margin-bottom="2cm"/></style:page-layout></office:automatic-styles></office:document-styles>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const file = { name: "entete-pied.odt", size: buffer.byteLength, type: "application/vnd.oasis.opendocument.text", arrayBuffer: async () => buffer } as File;
    const imported = await importDocumentFile(file);
    expect(imported.layout?.headerText).toBe("En-tête source");
    expect(imported.layout?.footerText).toBe("Pied source");
  });
});


describe("import ODT — tableaux imbriqués et cellules fusionnées", () => {
  it("ne duplique pas les lignes des tableaux imbriqués et garde les fusions", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("mimetype", "application/vnd.oasis.opendocument.text");
    zip.file("content.xml", '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"><office:body><office:text><table:table><table:table-row><table:table-cell table:number-columns-spanned="2" table:number-rows-spanned="2"><text:p>Fusion</text:p><table:table><table:table-row><table:table-cell><text:p>Imbriqué</text:p></table:table-cell></table:table-row></table:table></table:table-cell><table:covered-table-cell/><table:table-cell><text:p>Autre</text:p></table:table-cell></table:table-row></table:table></office:text></office:body></office:document-content>');
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const file = { name: "tableaux.odt", size: buffer.byteLength, type: "application/vnd.oasis.opendocument.text", arrayBuffer: async () => buffer } as File;
    const imported = await importDocumentFile(file);
    const parsed = new DOMParser().parseFromString(imported.html, "text/html");
    const tables = Array.from(parsed.querySelectorAll("table"));
    expect(tables).toHaveLength(2);
    expect(tables[0]?.querySelectorAll(":scope > tbody > tr")).toHaveLength(1);
    expect(tables[0]?.querySelector("td")?.getAttribute("colspan")).toBe("2");
    expect(tables[0]?.querySelector("td")?.getAttribute("rowspan")).toBe("2");
    expect(tables[1]?.textContent).toContain("Imbriqué");
  });
});


describe("import HTML — sauts de page CSS", () => {
  it("convertit les règles de saut avant/après, en ligne et par classe, en marqueurs Writer", () => {
    const source = '<style>.nouvelle-page { page-break-before: always; } p.fin { break-after: page; }</style>' +
      '<p>Page une</p><p class="nouvelle-page">Page deux</p><p class="fin">Page trois</p>' +
      '<br style="page-break-before:always"><p>Page quatre</p>';
    const html = htmlPageBreaksToWriterHtml(source);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    expect(parsed.body.querySelectorAll(".page-break")).toHaveLength(2);
    expect(parsed.body.textContent).toContain("Page une");
    expect(parsed.body.textContent).toContain("Page quatre");
    expect(parsed.body.querySelectorAll("br[style*='page-break']")).toHaveLength(0);
    const normalized = normalizeWriterDocumentHtml(sanitizeDocumentHtml(html));
    expect(new DOMParser().parseFromString(normalized, "text/html").body.querySelectorAll("section[data-writer-page]")).toHaveLength(3);
  });
});


describe("import DOCX — sauts de page hérités des styles", () => {
  it("résout pageBreakBefore via basedOn et respecte une désactivation directe", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>Première page</w:t></w:r></w:p>
          <w:p><w:pPr><w:pStyle w:val="BreakByInheritance"/></w:pPr><w:r><w:t>Deuxième page</w:t></w:r></w:p>
          <w:p><w:pPr><w:pStyle w:val="NoBreakOverride"/><w:pageBreakBefore w:val="0"/></w:pPr><w:r><w:t>Suite de la deuxième page</w:t></w:r></w:p>
        </w:body>
      </w:document>`);
    zip.file("word/styles.xml", `<?xml version="1.0"?>
      <w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:style w:type="paragraph" w:styleId="Normal" w:default="1"/>
        <w:style w:type="paragraph" w:styleId="BreakBase"><w:pPr><w:pageBreakBefore/></w:pPr></w:style>
        <w:style w:type="paragraph" w:styleId="BreakByInheritance"><w:basedOn w:val="BreakBase"/></w:style>
        <w:style w:type="paragraph" w:styleId="NoBreakOverride"><w:basedOn w:val="BreakBase"/></w:style>
      </w:styles>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const html = await restoreDocxPageBreaks(
      "<p>Première page</p><p>Deuxième page</p><p>Suite de la deuxième page</p>",
      buffer,
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const breaks = Array.from(parsed.querySelectorAll(".page-break"));
    expect(breaks).toHaveLength(1);
    expect(breaks[0]?.nextElementSibling?.textContent).toContain("Deuxième page");
    expect(breaks[0]?.nextElementSibling?.nextElementSibling?.textContent).toContain("Suite de la deuxième page");
  });
});


describe("révisions Word supprimées pendant la restauration du formatage", () => {
  it("n'applique pas le style d'un run supprimé au texte visible homonyme", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p>
          <w:r><w:t xml:space="preserve">Avant </w:t></w:r>
          <w:del w:id="1"><w:r><w:rPr><w:i/></w:rPr><w:t>mot</w:t></w:r></w:del>
          <w:moveFrom w:id="2"><w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>mot</w:t></w:r></w:moveFrom>
          <w:r><w:rPr><w:b/></w:rPr><w:t>mot</w:t></w:r>
        </w:p><w:sectPr/></w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting("<p>Avant mot</p>", buffer);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const visibleRun = Array.from(parsed.querySelectorAll<HTMLSpanElement>("span[data-word-run]"))
      .find(span => span.textContent === "mot");
    expect(parsed.body.textContent).toBe("Avant mot");
    expect(visibleRun?.style.fontWeight).toBe("700");
    expect(visibleRun?.style.fontStyle).toBe("");
    expect(visibleRun?.style.textDecorationLine).toBe("");
  });
});


describe("import DOCX — arrêts de tabulation Word", () => {
  it("restitue une grille régulière de tabulations en longueur physique", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p>
          <w:pPr><w:tabs>
            <w:tab w:val="left" w:pos="916"/>
            <w:tab w:val="left" w:pos="1832"/>
            <w:tab w:val="left" w:pos="2748"/>
            <w:tab w:val="left" w:pos="3664"/>
          </w:tabs></w:pPr>
          <w:r><w:t>Début</w:t></w:r>
          <w:r><w:tab/></w:r>
          <w:r><w:t>Suite</w:t></w:r>
        </w:p><w:sectPr/></w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting("<p>Début\tSuite</p>", buffer);
    const paragraph = new DOMParser().parseFromString(restored, "text/html").querySelector("p");
    expect(paragraph?.getAttribute("style")).toMatch(/tab-size:\s*45\.8pt/);
  });

  it("isole les tabulations initiales du calcul de justification", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p><w:pPr><w:jc w:val="both"/><w:tabs><w:tab w:val="left" w:pos="720"/><w:tab w:val="left" w:pos="1440"/></w:tabs></w:pPr>
          <w:r><w:tab/></w:r><w:r><w:t>Début du paragraphe justifié</w:t></w:r>
        </w:p></w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting("<p>\tDébut du paragraphe justifié</p>", buffer);
    const parsed = new DOMParser().parseFromString(restored, "text/html");
    const paragraph = parsed.querySelector("p");
    expect(paragraph?.style.textAlign).toBe("justify");
    expect(paragraph?.querySelector('[data-word-leading-tab="true"]')?.getAttribute("style")).toMatch(/width:\s*36pt/);
    expect(paragraph?.textContent).toBe("Début du paragraphe justifié");
  });

  it("n'impose pas une grille régulière à des arrêts de tabulation irréguliers", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body><w:p>
          <w:pPr><w:tabs>
            <w:tab w:val="left" w:pos="900"/>
            <w:tab w:val="left" w:pos="1800"/>
            <w:tab w:val="left" w:pos="2800"/>
          </w:tabs></w:pPr>
          <w:r><w:t>Début</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>Suite</w:t></w:r>
        </w:p><w:sectPr/></w:body>
      </w:document>`);
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const restored = await restoreDocxDirectFormatting("<p>Début\tSuite</p>", buffer);
    const paragraph = new DOMParser().parseFromString(restored, "text/html").querySelector("p");
    expect(paragraph?.getAttribute("style") || "").not.toContain("tab-size:");
  });
});

describe("import DOCX — métadonnées OOXML illisibles", () => {
  it("conserve le texte et signale les réglages Word corrompus au lieu de les considérer comme valides", async () => {
    const zip = await import("jszip");
    const source = buildDocxBytes({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Texte Word conservé" }] }],
    });
    const archive = await zip.default.loadAsync(source);
    archive.file("word/settings.xml", '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:compat>');
    const buffer = await archive.generateAsync({ type: "arraybuffer" });
    const file = {
      name: "parametres-corrompus.docx",
      size: buffer.byteLength,
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      arrayBuffer: async () => buffer,
    } as File;
    const imported = await importDocumentFile(file);
    expect(imported.html).toContain("Texte Word conservé");
    expect(imported.warnings).toContain("Réglages globaux Word illisibles (word/settings.xml) ; paramètres de section conservés");
    expect(imported.html).toContain("Texte Word conservé");
  });
});

describe("conversion OCR des PDF numérisés", () => {
  it("produit des paragraphes sûrs et modifiables", () => {
    expect(pdfOcrTextToHtml("Première ligne\nDeuxième <ligne>\n\nTroisième ligne")).toBe(
      "<p>Première ligne</p><p>Deuxième &lt;ligne&gt;</p><p>Troisième ligne</p>",
    );
    expect(pdfOcrTextToHtml(" \n\t ")).toBe("");
  });
});
