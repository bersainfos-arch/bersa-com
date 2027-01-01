import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { buildDocxBytes } from "./docx-export";

const sample = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Document BERSA de contrôle" }] }] };

describe("export DOCX BERSA", () => {
  it("écrit explicitement les quatre alignements pour ne pas hériter d'un style centré", async () => {
    const alignments = [
      { textAlign: "left", label: "Gauche" },
      { textAlign: "center", label: "Centre" },
      { textAlign: "right", label: "Droite" },
      { textAlign: "justify", label: "Justifié" },
    ] as const;
    const document = {
      type: "doc",
      content: alignments.map(({ textAlign, label }) => ({
        type: "paragraph",
        attrs: { textAlign, styleId: "StyleCentre" },
        content: [{ type: "text", text: label }],
      })),
    };
    const archive = await JSZip.loadAsync(buildDocxBytes(document));
    const xml = await archive.file("word/document.xml")!.async("string");
    const paragraphs = Array.from(xml.matchAll(/<w:p>([\s\S]*?)<\/w:p>/g), match => match[1] || "");
    expect(paragraphs).toHaveLength(4);
    for (const [index, alignment] of ["left", "center", "right", "both"].entries()) {
      expect(paragraphs[index]).toContain(`<w:jc w:val="${alignment}"/>`);
    }
  });

  it("réexporte REF, NOTEREF et PAGEREF comme champs Word actualisables", async () => {
    const document = {
      type: "doc",
      content: [
        { type: "paragraph", content: [
          { type: "text", text: "Chapitre cible", marks: [{ type: "bookmark", attrs: { name: "ChapitreCible" } }] },
        ] },
        { type: "paragraph", content: [
          { type: "text", text: "Voir chapitre", marks: [{ type: "link", attrs: { href: "#ChapitreCible", writerCrossReference: "REF ChapitreCible" } }] },
          { type: "text", text: " ; note 2", marks: [{ type: "link", attrs: { href: "#NoteCible", writerCrossReference: "NOTEREF NoteCible" } }] },
          { type: "text", text: " ; page 8", marks: [{ type: "link", attrs: { href: "#PageCible", writerCrossReference: "PAGEREF PageCible" } }] },
        ] },
      ],
    };
    const archive = await JSZip.loadAsync(buildDocxBytes(document));
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:fldSimple w:instr="REF ChapitreCible \\h">');
    expect(xml).toContain('<w:fldSimple w:instr="NOTEREF NoteCible \\h">');
    expect(xml).toContain('<w:fldSimple w:instr="PAGEREF PageCible \\h">');
    expect(xml).toContain('<w:bookmarkStart w:id="1" w:name="ChapitreCible"/>');
  });

  it("demande à Word d’actualiser les champs à l’ouverture du document", async () => {
    const archive = await JSZip.loadAsync(buildDocxBytes(sample));
    const settings = await archive.file("word/settings.xml")!.async("string");
    const types = await archive.file("[Content_Types].xml")!.async("string");
    const rels = await archive.file("word/_rels/document.xml.rels")!.async("string");
    expect(settings).toContain('<w:updateFields w:val="true"/>');
    expect(types).toContain('PartName="/word/settings.xml"');
    expect(rels).toContain('Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"');
  });

  it("préserve la langue et le sens de lecture détectés sur les paragraphes à l’exportation", async () => {
    const localized = {
      type: "doc",
      content: [{
        type: "paragraph",
        attrs: { lang: "ar", dir: "rtl", textAlign: "right" },
        content: [{ type: "text", text: "نص عربي للاختبار" }],
      }],
    };
    const archive = await JSZip.loadAsync(buildDocxBytes(localized, { language: "ar", direction: "rtl" }));
    const xml = await archive.file("word/document.xml")!.async("string");
    const styles = await archive.file("word/styles.xml")!.async("string");
    expect(xml).toContain("<w:bidi/>");
    expect(xml).toContain('<w:lang w:val="ar" w:eastAsia="ar" w:bidi="ar"/>');
    expect(xml).toContain('<w:jc w:val="right"/>');
    expect(styles).toContain('<w:lang w:val="ar" w:eastAsia="ar" w:bidi="ar"/>');
  });

  it("transmet langue et direction des éléments de liste et des formes vers Word", async () => {
    const localized = {
      type: "doc",
      content: [
        { type: "bulletList", content: [{
          type: "listItem", attrs: { lang: "ar", dir: "rtl" },
          content: [{ type: "paragraph", content: [{ type: "text", text: "عنصر قائمة باللغة العربية" }] }],
        }] },
        { type: "writerShape", attrs: { shape: "Rectangle", width: 180, height: 100, text: "عنوان الشكل", lang: "ar" } },
      ],
    };
    const xml = new TextDecoder().decode(buildDocxBytes(localized));
    expect(xml).toContain("<w:bidi/>");
    expect(xml).toContain('<w:lang w:val="ar" w:eastAsia="ar" w:bidi="ar"/>');
    expect(xml).toContain('<a:rPr lang="ar"');
    expect(xml).toContain('<a:endParaRPr lang="ar"/>');
  });

  it("préserve la position, les décalages, l’habillage et le calque des images flottantes", async () => {
    const document = {
      type: "doc",
      content: [{
        type: "image",
        attrs: { src: "image-source", width: 120, height: 80, writerPosition: "right", writerWrap: "square", writerOffsetX: 24, writerOffsetY: 36, writerLayer: "back" },
      }],
    };
    const bytes = buildDocxBytes(document, {}, [{ id: "rIdImg1", name: "image-source", data: new Uint8Array([1, 2, 3]), ext: "png", w: 120, h: 80 }]);
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain("<wp:anchor");
    expect(xml).toContain('<wp:positionH relativeFrom="rightMargin">');
    expect(xml).toContain("<wp:wrapSquare wrap=\"both\"/>");
    expect(xml).toContain("behindDoc=\"1\"");
    expect(xml).toContain("<wp:posOffset>228600</wp:posOffset>");
    expect(xml).toContain("<wp:posOffset>342900</wp:posOffset>");
  });
  it("préserve les coordonnées des formes vectorielles déplacées", async () => {
    const bytes = buildDocxBytes({ type: "doc", content: [{ type: "writerShape", attrs: { shape: "Rectangle", width: 180, height: 90, align: "right", offsetX: 17, offsetY: 21 } }] });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain("<wp:anchor");
    expect(xml).toContain('<wp:positionH relativeFrom="rightMargin">');
    expect(xml).toContain("<wp:posOffset>161925</wp:posOffset>");
    expect(xml).toContain("<wp:posOffset>200025</wp:posOffset>");
  });
  it("préserve les hyperliens cliquables et rejette les protocoles dangereux", async () => {
    const linked = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Site BERSA", marks: [{ type: "link", attrs: { href: "https://bersa.comai.workers.dev" } }] }] }] };
    const archive = await JSZip.loadAsync(buildDocxBytes(linked));
    const xml = await archive.file("word/document.xml")!.async("string");
    const rels = await archive.file("word/_rels/document.xml.rels")!.async("string");
    expect(xml).toContain('<w:hyperlink r:id="rIdLink1"');
    expect(rels).toContain('Target="https://bersa.comai.workers.dev" TargetMode="External"');
    const unsafe = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Danger", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] }] };
    const unsafeArchive = await JSZip.loadAsync(buildDocxBytes(unsafe));
    const unsafeXml = await unsafeArchive.file("word/document.xml")!.async("string");
    const unsafeRels = await unsafeArchive.file("word/_rels/document.xml.rels")!.async("string");
    expect(unsafeXml).not.toContain("<w:hyperlink");
    expect(unsafeRels).not.toContain("javascript:");
  });
  it.each([
    ["A4", 11906, 16838], ["A5", 8391, 11906], ["A6", 5953, 8391], ["A3", 16838, 23811],
    ["B4", 14570, 20636], ["B5", 10318, 14570], ["B4ISO", 14173, 20013],
    ["Letter", 12240, 15840], ["Legal", 12240, 20160], ["Executive", 10440, 15120], ["Statement", 7920, 12240],
    ["Tabloid", 15840, 24480], ["Folio", 12240, 18720], ["Quarto", 12189, 15591], ["10x14", 14400, 20160],
  ] as const)("respecte les dimensions Word du papier %s", async (format, width, height) => {
    const bytes = buildDocxBytes(sample, { format });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain(`<w:pgSz w:w="${width}" w:h="${height}"`);
    expect(xml).toContain("Document BERSA de contrôle");
  });

  it("exporte les options de pagination des paragraphes dans Word", async () => {
    const styled = { type: "doc", content: [{ type: "paragraph", attrs: { keepTogether: true, keepWithNext: true }, content: [{ type: "text", text: "Titre lié à son contenu" }] }] };
    const archive = await JSZip.loadAsync(buildDocxBytes(styled));
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain("<w:keepLines/>");
    expect(xml).toContain("<w:keepNext/>");
  });
  it("préserve les lettrines, les zones de texte et les bordures de paragraphe", async () => {
    const styled = { type: "doc", content: [{ type: "paragraph", attrs: { dropCap: true, paragraphBorder: true, textBox: true }, content: [{ type: "text", text: "Texte encadré" }] }] };
    const archive = await JSZip.loadAsync(buildDocxBytes(styled));
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:framePr w:dropCap="drop" w:lines="3"/>');
    expect(xml).toContain("<w:pBdr>");
    expect(xml).toContain('<w:shd w:fill="F8FAFC"/>');
  });
  it("exporte le filigrane dans le document Word", async () => {
    const archive = await JSZip.loadAsync(buildDocxBytes(sample, { watermark: "CONFIDENTIEL" }));
    const header = await archive.file("word/header1.xml")!.async("string");
    expect(header).toContain("PowerPlusWaterMarkObject");
    expect(header).toContain("CONFIDENTIEL");
  });
  it("exporte des en-têtes et pieds distincts sur la première page", async () => {
    const bytes = buildDocxBytes(sample, { headerText: "En-tête courant", footerText: "Pied courant", firstHeaderText: "Couverture", firstFooterText: "Pied couverture", differentFirstPage: true, pageNumbers: true, headerDistance: "2cm", footerDistance: "1.5cm" });
    const archive = await JSZip.loadAsync(bytes);
    const section = await archive.file("word/document.xml")!.async("string");
    const firstHeader = await archive.file("word/headerFirst.xml")!.async("string");
    const firstFooter = await archive.file("word/footerFirst.xml")!.async("string");
    expect(section).toContain("<w:titlePg/>");
    expect(section).toContain('w:header="1134" w:footer="851"');
    expect(firstHeader).toContain("Couverture");
    expect(firstFooter).toContain("Pied couverture");
    const rels = await archive.file("word/_rels/document.xml.rels")!.async("string");
    expect(rels).toContain('Target="headerFirst.xml"');
    expect(rels).toContain('Target="footerFirst.xml"');
  });
  it("exporte les en-têtes et pieds distincts des pages paires dans Word", async () => {
    const bytes = buildDocxBytes(sample, {
      headerText: "En-tête impair",
      footerText: "Pied impair",
      evenHeaderText: "En-tête pair",
      evenFooterText: "Pied pair",
      differentOddEvenPages: true,
    });
    const archive = await JSZip.loadAsync(bytes);
    const section = await archive.file("word/document.xml")!.async("string");
    const evenHeader = await archive.file("word/headerEven.xml")!.async("string");
    const evenFooter = await archive.file("word/footerEven.xml")!.async("string");
    const settings = await archive.file("word/settings.xml")!.async("string");
    expect(section).toContain('<w:headerReference w:type="even" r:id="rIdEvenHeader"/>');
    expect(section).toContain('<w:footerReference w:type="even" r:id="rIdEvenFooter"/>');
    expect(evenHeader).toContain("En-tête pair");
    expect(evenFooter).toContain("Pied pair");
    expect(settings).toContain("<w:evenAndOddHeaders/>");
  });
  it("exporte les paragraphes riches des notes avec marques et liens", async () => {
    const structured = {
      type: "doc",
      content: [{
        type: "paragraph",
        content: [{
          type: "footnote",
          attrs: {
            number: 1,
            note: "Compatibilité texte",
            noteContent: [
              { type: "paragraph", attrs: { styleId: "Notedebasdepage", lang: "fr-FR", fontFamily: "Times New Roman", fontSize: "10pt", textAlign: "center" }, content: [
                { type: "text", text: "Gras", marks: [{ type: "bold" }] },
                { type: "text", text: " et italique", marks: [{ type: "italic" }] },
                { type: "text", text: "source", marks: [{ type: "link", attrs: { href: "https://example.org/source" } }] },
              ] },
              { type: "paragraph", attrs: { textAlign: "right" }, content: [{ type: "text", text: "Deuxième\tparagraphe" }] },
            ],
          },
        }],
      }],
    };
    const archive = await JSZip.loadAsync(buildDocxBytes(structured));
    const footnotes = await archive.file("word/footnotes.xml")!.async("string");
    const rels = await archive.file("word/_rels/footnotes.xml.rels")?.async("string") ?? "";
    const noteXml = footnotes.match(/<w:footnote w:id="1">([\s\S]*?)<\/w:footnote>/)?.[1] ?? "";
    expect(noteXml.match(/<w:p>/g)).toHaveLength(2);
    expect(noteXml).toContain("<w:b/>");
    expect(noteXml).toContain('<w:pStyle w:val="Notedebasdepage"/>');
    expect(noteXml).toContain('<w:jc w:val="center"/>');
    expect(noteXml).toContain('<w:jc w:val="right"/>');
    expect(noteXml).toContain('<w:lang w:val="fr-FR"/>');
    expect(noteXml).toContain('<w:sz w:val="20"/>');
    expect(noteXml).toContain("<w:i/>");
    expect(noteXml).toContain("Deuxième");
    expect(noteXml).toContain("<w:tab/>");
    expect(noteXml).toContain("paragraphe");
    expect(noteXml).toContain("<w:hyperlink");
    expect(rels).toContain("https://example.org/source");
  });

  it("préserve les retours à la ligne des en-têtes, pieds et notes Word", async () => {
    const note = "Note première ligne\nNote deuxième ligne";
    const bytes = buildDocxBytes({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Corps" }, { type: "footnote", attrs: { number: 1, note } }] }] }, { headerText: "En-tête ligne 1\nEn-tête ligne 2", footerText: "Pied ligne 1\nPied ligne 2" });
    const archive = await JSZip.loadAsync(bytes);
    const header = await archive.file("word/header1.xml")!.async("string");
    const footer = await archive.file("word/footer1.xml")!.async("string");
    const footnotes = await archive.file("word/footnotes.xml")!.async("string");
    expect(header.match(/<w:br\/>/g)).toHaveLength(1);
    expect(footer.match(/<w:br\/>/g)).toHaveLength(1);
    const noteXml = footnotes.match(/<w:footnote w:id="1">([\s\S]*?)<\/w:footnote>/)?.[1] ?? "";
    expect(noteXml.match(/<w:p>/g)).toHaveLength(2);
    expect(noteXml).toContain("<w:footnoteRef/>");
    expect(noteXml).toContain("Note première ligne");
    expect(noteXml).toContain("Note deuxième ligne");
    expect(header).toContain("En-tête ligne 2");
    expect(footer).toContain("Pied ligne 2");
    expect(footnotes).toContain("Note deuxième ligne");
  });
  it("exporte les retraits de paragraphe et l'espacement avant", async () => {
    const styled = { type: "doc", content: [{ type: "paragraph", attrs: { indent: 1, firstLineIndent: -0.5, rightIndent: 0.75, paragraphBefore: "12pt", paragraphSpacing: "8pt", paragraphLine: "18pt" }, content: [{ type: "text", text: "Paragraphe avec retraits" }] }] };
    const archive = await JSZip.loadAsync(buildDocxBytes(styled));
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('w:left="709"');
    expect(xml).toContain('w:hanging="284"');
    expect(xml).toContain('w:right="425"');
    expect(xml).toContain('w:before="240"');
    expect(xml).toContain('w:after="160"');
    expect(xml).toContain('w:line="360" w:lineRule="exact"');
  });
  it("exporte la numérotation réelle des lignes dans Word", async () => {
    const bytes = buildDocxBytes(sample, { lineNumbers: true });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:lnNumType w:countBy="1" w:restart="continuous"');
  });
  it("exporte les colonnes et la bordure de page au lieu de les laisser en simple aperçu", async () => {
    const bytes = buildDocxBytes(sample, { columns: 2, pageBorder: true, pageColor: "#FFF3CD" });
    const archive = await JSZip.loadAsync(bytes);
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:cols w:num="2" w:space="360"');
    expect(xml).toContain("<w:pgBorders");
    expect(xml).toContain('<w:background w:color="FFF3CD"/>');
  });
  it("répète la ligne d’en-tête et autorise Word à répartir les lignes trop hautes", async () => {
    const table = { type: "doc", content: [{ type: "table", content: [
      { type: "tableRow", content: [{ type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Colonne" }] }] }] },
      { type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Valeur" }] }] }] },
    ] }] };
    const archive = await JSZip.loadAsync(buildDocxBytes(table));
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:tblHeader w:val="true"/>');
    // Sans w:cantSplit, Word peut répartir une ligne qui dépasse la zone imprimable.
    expect(xml).not.toContain("<w:cantSplit/>");
  });

  it("préserve les cellules fusionnées horizontalement dans les tableaux Word", async () => {
    const table = { type: "doc", content: [{ type: "table", content: [
      { type: "tableRow", content: [
        { type: "tableHeader", attrs: { colspan: 2 }, content: [{ type: "paragraph", content: [{ type: "text", text: "Titre fusionné" }] }] },
        { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Autre colonne" }] }] },
      ] },
      { type: "tableRow", content: [0, 1, 2].map(value => ({ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: String(value) }] }] })) },
    ] }] };
    const archive = await JSZip.loadAsync(buildDocxBytes(table));
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:gridSpan w:val="2"/>');
    const tableWidth = Number(xml.match(/<w:tblW w:w="(\d+)" w:type="dxa"\/>/)?.[1]);
    const gridWidths = [...xml.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map(match => Number(match[1]));
    expect(tableWidth).toBeGreaterThan(0);
    expect(gridWidths).toHaveLength(3);
    expect(gridWidths.reduce((sum, width) => sum + width, 0)).toBe(tableWidth);
    expect(xml).toContain("Titre fusionné");
  });

  it("préserve les accents et échappe le XML sans conserver les caractères de contrôle interdits", async () => {
    const unsafeText = "École & recherche <BERSA> \u0001 texte";
    const archive = await JSZip.loadAsync(buildDocxBytes({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: unsafeText }] }] }));
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain("École &amp; recherche &lt;BERSA&gt;  texte");
    expect(xml).not.toContain("\u0001");
  });

  it("préserve les cellules fusionnées verticalement dans les tableaux Word", async () => {
    const table = { type: "doc", content: [{ type: "table", content: [
      { type: "tableRow", content: [
        { type: "tableCell", attrs: { rowspan: 2 }, content: [{ type: "paragraph", content: [{ type: "text", text: "Cellule sur deux lignes" }] }] },
        { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Ligne 1" }] }] },
      ] },
      { type: "tableRow", content: [
        { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Ligne 2" }] }] },
      ] },
    ] }] };
    const archive = await JSZip.loadAsync(buildDocxBytes(table));
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:vMerge w:val="restart"/>');
    expect(xml).toContain('<w:vMerge w:val="continue"/>');
    expect(xml).toContain("Cellule sur deux lignes");
    expect(xml).toContain("Ligne 2");
  });
  it("gère une fusion verticale et horizontale combinée sans décaler les cellules suivantes", async () => {
    const table = { type: "doc", content: [{ type: "table", content: [
      { type: "tableRow", content: [
        { type: "tableCell", attrs: { rowspan: 3, colspan: 2 }, content: [{ type: "paragraph", content: [{ type: "text", text: "Bloc fusionné" }] }] },
        { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Colonne A" }] }] },
      ] },
      { type: "tableRow", content: [
        { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Colonne B" }] }] },
      ] },
      { type: "tableRow", content: [
        { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Colonne C" }] }] },
      ] },
    ] }] };
    const archive = await JSZip.loadAsync(buildDocxBytes(table));
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:gridSpan w:val="2"/>');
    expect(xml.match(/<w:vMerge w:val="restart"\/>/g)).toHaveLength(1);
    expect(xml.match(/<w:vMerge w:val="continue"\/>/g)).toHaveLength(2);
    expect(xml.indexOf("Colonne A")).toBeLessThan(xml.indexOf("Colonne B"));
    expect(xml.indexOf("Colonne B")).toBeLessThan(xml.indexOf("Colonne C"));
    expect(xml).toContain("Bloc fusionné");
  });


  it("exporte les réglages complets du panneau Paragraphe vers le papier Word", async () => {
    const styled = {
      type: "doc",
      content: [{
        type: "paragraph",
        attrs: {
          textAlign: "justify",
          paragraphDirection: "rtl",
          paragraphTabSize: "2.5cm",
          widowControl: false,
          pageBreakBefore: true,
          paragraphBorder: true,
          paragraphBorderColor: "#2457C5",
          paragraphBorderWidth: "2pt",
          paragraphBorderStyle: "dashed",
          paragraphBackground: "#FFF2CC",
          paragraphBefore: "12pt",
          paragraphSpacing: "8pt",
          paragraphLine: "1.5",
          indent: 1,
          firstLineIndent: 0.5,
          rightIndent: 0.75,
        },
        content: [{ type: "text", text: "Contrôle complet du paragraphe" }],
      }],
    };
    const archive = await JSZip.loadAsync(buildDocxBytes(styled));
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:jc w:val="both"/>');
    expect(xml).toContain("<w:bidi/>");
    expect(xml).toContain('<w:tab w:val="left" w:pos="1418"/>');
    expect(xml).toContain('<w:widowControl w:val="0"/>');
    expect(xml).toContain("<w:pageBreakBefore/>");
    expect(xml).toContain('<w:pBdr>');
    expect(xml).toContain('w:val="dashed" w:sz="16" w:space="4" w:color="2457C5"');
    expect(xml).toContain('w:fill="FFF2CC"');
    expect(xml).toContain('w:before="240"');
    expect(xml).toContain('w:after="160"');
    expect(xml).toContain('w:line="360" w:lineRule="auto"');
    expect(xml).toContain('w:left="709"');
    expect(xml).toContain('w:firstLine="284"');
    expect(xml).toContain('w:right="425"');
    expect(xml).toContain("Contrôle complet du paragraphe");
  });

  it("préserve le format et le point de départ de numérotation de chaque section Word", async () => {
    const doc = {
      type: "doc",
      content: [
        { type: "writerPage", attrs: { pageSettings: { format: "A4", orientation: "Portrait", pageInsets: { top: 40, right: 40, bottom: 40, left: 40 }, pageNumberFormatWord: "lowerRoman", pageNumberStart: 3 } }, content: [{ type: "paragraph", content: [{ type: "text", text: "Préliminaires" }] }] },
        { type: "writerPage", attrs: { pageSettings: { format: "A4", orientation: "Portrait", pageInsets: { top: 40, right: 40, bottom: 40, left: 40 }, pageNumberFormatWord: "decimal", pageNumberStart: 1 } }, content: [{ type: "paragraph", content: [{ type: "text", text: "Texte principal" }] }] },
      ],
    };
    const archive = await JSZip.loadAsync(buildDocxBytes(doc));
    const xml = await archive.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:pgNumType w:fmt="lowerRoman" w:start="3"/>');
    expect(xml).toContain('<w:pgNumType w:fmt="decimal" w:start="1"/>');
  });

});
