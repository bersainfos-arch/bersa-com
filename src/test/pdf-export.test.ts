import { describe, expect, it } from "vitest";
import { pdfFontFamily, pdfFontStyle, pdfTextCodePointSegments, pdfPositionedTextRuns, pdfVisibleBackgroundColor, distanceToPixels, extractWriterDocumentHtml, flattenWriterPageNodes, pageContentReserves, footerPageNumberSharesLine, headerPageNumberSharesLine, splitParagraphAtOffset, splitTableByRows, pdfColumnGeometry, pdfPageBorderGeometry, splitListByItems, paginateFootnoteLines, pdfEndnoteContentRuns, pdfEndnoteFontSize, pdfEndnoteContentText, appendPdfFootnoteRuns, wrapPdfEndnoteRuns, pdfNoteAlignmentOffset, pdfNoteReferenceText, collectPdfEndnotes, writerPdfMarginText, pdfFootnotePageLineLimits, findPdfWordBoundary, isPdfContinuousSectionBreak, pdfSectionPageLayout, pdfMarginBaseline, pdfSectionMarginTextLines } from "@/lib/pdf-export";
import { parseWriterCrop, normalizeWriterRotation, writerCropBounds, writerImageFlipScale, writerImageCanvasEffects } from "@/lib/writer-image-model";
import { WRITER_PAPER_DIMENSIONS_MM, WRITER_PAPER_FORMATS } from "@/lib/writer-viewport";

describe("notes de fin dans le PDF", () => {
  it("récupère le contenu structuré et déduplique les références répétées", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <p>Texte<sup class="endnote-ref" data-en-num="4"
        data-en-note="Texte simple"
        data-en-content='[{"type":"paragraph","content":[{"type":"text","text":"Première partie."}]},{"type":"paragraph","content":[{"type":"text","text":"Deuxième partie."}]}]'><a href="#endnote-4">4</a></sup></p>
      <p>Encore<sup class="endnote-ref" data-en-num="4" data-en-note="Texte simple"><a href="#endnote-4">4</a></sup></p>
      <section data-writer-endnotes><ol><li data-word-endnote-id="4">Texte de secours</li><li data-word-endnote-id="5">Note de fin cinq</li></ol></section>`;
    const notes = collectPdfEndnotes(root);
    expect(notes.map(({ number, note }) => ({ number, note }))).toEqual([
      { number: "4", note: "Première partie.\nDeuxième partie." },
      { number: "5", note: "Note de fin cinq" },
    ]);
    expect(notes[0]?.runs?.map(run => run.text).join("")).toBe("Première partie.\nDeuxième partie.");
  });

  it("recalcule la capacité des notes selon la hauteur physique de chaque section", () => {
    const a4 = pdfFootnotePageLineLimits(1123, 96, 96);
    const shortSection = pdfFootnotePageLineLimits(794, 70, 70);
    expect(a4.firstPage).toBeGreaterThan(shortSection.firstPage);
    expect(a4.continuation).toBeGreaterThan(shortSection.continuation);
    expect(pdfFootnotePageLineLimits(100, 1000, 1000)).toEqual({ firstPage: 1, continuation: 1 });
  });

  it("positionne les notes selon l'alignement Word du paragraphe", () => {
    expect(pdfNoteAlignmentOffset("left", 100, 40)).toBe(0);
    expect(pdfNoteAlignmentOffset("center", 100, 40, 10)).toBe(25);
    expect(pdfNoteAlignmentOffset("right", 100, 40, 10)).toBe(50);
    expect(pdfNoteAlignmentOffset("right", 100, 120)).toBe(0);
  });

  it("enveloppe les notes de bas de page en conservant les styles de chaque segment", () => {
    const runs = pdfEndnoteContentRuns([{
      type: "paragraph",
      attrs: { textAlign: "right" },
      content: [
        { type: "text", text: "Mot normal " },
        { type: "text", text: "mot gras", marks: [{ type: "bold" }] },
      ],
    }]);
    const lines = wrapPdfEndnoteRuns(runs, 9, value => value.length);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.flat().map(run => run.text).join("")).toBe("Mot normal mot gras");
    expect(lines.flat().some(run => run.bold && run.text.includes("gras"))).toBe(true);
    expect(lines.flat().every(run => run.align === "right")).toBe(true);
  });

  it("préfère le contenu structuré d'une note au texte de secours", () => {
    expect(pdfNoteReferenceText(
      '[{"type":"paragraph","content":[{"type":"text","text":"Note structurée."}]}]',
      "Texte plat",
    )).toBe("Note structurée.");
    expect(pdfNoteReferenceText("contenu invalide", "Texte plat")).toBe("Texte plat");
    expect(pdfNoteReferenceText(undefined, "Texte plat")).toBe("Texte plat");
  });

  it("conserve les styles de texte riches pour le rendu PDF", () => {
    const runs = pdfEndnoteContentRuns([
      { type: "paragraph", content: [
        { type: "text", text: "Normal " },
        { type: "text", text: "gras", marks: [{ type: "bold" }] },
        { type: "text", text: " italique", marks: [{ type: "italic" }] },
        { type: "text", text: " souligné", marks: [{ type: "underline" }] },
      ] },
    ]);
    expect(runs).toEqual([
      { text: "Normal ", bold: false, italic: false, underline: false, strike: false },
      { text: "gras", bold: true, italic: false, underline: false, strike: false },
      { text: " italique", bold: false, italic: true, underline: false, strike: false },
      { text: " souligné", bold: false, italic: false, underline: true, strike: false },
    ]);
  });

  it("préserve aussi la police, la taille et la couleur des segments Word", () => {
    const runs = pdfEndnoteContentRuns([{ type: "paragraph", content: [{
      type: "text", text: "Référence colorée", marks: [{ type: "textStyle", attrs: { fontFamily: "Cambria", fontSize: "12pt", color: "336699" } }],
    }] }]);
    expect(runs).toEqual([{ text: "Référence colorée", bold: false, italic: false, underline: false, strike: false, fontFamily: "Cambria", fontSize: "12pt", color: "#336699" }]);
  });

  it("rend les notes de bas de page avec styles, police, couleur et alignement", () => {
    const root = document.createElement("div");
    appendPdfFootnoteRuns(root, "3", [
      { text: "Note importante", bold: true, italic: false, underline: false, strike: false, fontFamily: "Cambria", fontSize: "12pt", color: "#336699", align: "right" },
      { text: "\nSuite soulignée", bold: false, italic: true, underline: true, strike: false, align: "center" },
    ]);
    const paragraphs = Array.from(root.querySelectorAll<HTMLParagraphElement>("p"));
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]?.textContent).toBe("3. Note importante");
    expect(paragraphs[0]?.style.textAlign).toBe("right");
    const firstRun = paragraphs[0]?.querySelector<HTMLSpanElement>("span:not(:first-child)");
    expect(firstRun?.style.fontWeight).toBe("bold");
    expect(firstRun?.style.fontFamily).toContain("Cambria");
    expect(firstRun?.style.fontSize).toBe("12pt");
    expect(firstRun?.style.color).toBe("rgb(51, 102, 153)");
    expect(paragraphs[1]?.textContent).toBe("Suite soulignée");
    expect(paragraphs[1]?.style.textAlign).toBe("center");
    expect(paragraphs[1]?.querySelector<HTMLSpanElement>("span")?.style.fontStyle).toBe("italic");
    expect(paragraphs[1]?.querySelector("span")?.style.textDecoration).toContain("underline");
  });

  it("préserve l’alignement des paragraphes de notes Word", () => {
    const runs = pdfEndnoteContentRuns([
      { type: "paragraph", attrs: { textAlign: "right" }, content: [{ type: "text", text: "Note alignée à droite" }] },
      { type: "paragraph", attrs: { textAlign: "center" }, content: [{ type: "text", text: "Note centrée" }] },
    ]);
    expect(runs.filter(run => run.text.trim()).map(run => [run.text.trim(), run.align])).toEqual([
      ["Note alignée à droite", "right"],
      ["Note centrée", "center"],
    ]);
  });

  it("convertit les tailles de police des notes en points PDF", () => {
    expect(pdfEndnoteFontSize("12pt")).toBe(12);
    expect(pdfEndnoteFontSize("16px")).toBe(12);
    expect(pdfEndnoteFontSize("1.5em")).toBe(13.5);
    expect(pdfEndnoteFontSize("valeur invalide")).toBe(9);
    expect(pdfEndnoteFontSize("120pt")).toBe(72);
  });

  it("conserve les sauts et les listes dans le texte structuré des notes", () => {
    expect(pdfEndnoteContentText([
      { type: "paragraph", content: [{ type: "text", text: "Ligne un" }, { type: "hardBreak" }, { type: "text", text: "Ligne deux" }] },
      { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Élément" }] }] }] },
    ])).toBe("Ligne un\nLigne deux\n• Élément");
  });
});

describe("Unicode et couleurs du rendu PDF", () => {
  it("ne sépare pas les paires UTF-16 et conserve les offsets des caractères", () => {
    expect(pdfTextCodePointSegments("A😀é")).toEqual([
      { text: "A", start: 0, end: 1 },
      { text: "😀", start: 1, end: 3 },
      { text: "é", start: 3, end: 4 },
    ]);
  });

  it("conserve les positions horizontales variables des mots dans un paragraphe justifié", () => {
    const runs = pdfPositionedTextRuns([
      { text: "Un", x: 10, y: 20 },
      { text: " ", x: 18, y: 20 },
      { text: "mot", x: 31, y: 20 },
      { text: " ", x: 43, y: 20 },
      { text: "justifié", x: 58, y: 20 },
      { text: "Ligne", x: 10, y: 35 },
      { text: " ", x: 32, y: 35 },
      { text: "suivante", x: 38, y: 35 },
    ]);
    expect(runs).toEqual([
      { text: "Un", x: 10, y: 20 },
      { text: "mot", x: 31, y: 20 },
      { text: "justifié", x: 58, y: 20 },
      { text: "Ligne", x: 10, y: 35 },
      { text: "suivante", x: 38, y: 35 },
    ]);
  });

  it("ignore les fonds transparents y compris rgba avec alpha décimal", () => {
    expect(pdfVisibleBackgroundColor("transparent")).toBeNull();
    expect(pdfVisibleBackgroundColor("rgba(0, 0, 0, 0)")).toBeNull();
    expect(pdfVisibleBackgroundColor("rgba(0, 0, 0, 0.0)")).toBeNull();
    expect(pdfVisibleBackgroundColor("rgb(0 0 0 / 0)")).toBeNull();
    expect(pdfVisibleBackgroundColor("rgb(0 0 0 / 0%)")).toBeNull();
    expect(pdfVisibleBackgroundColor("hsl(0 0% 0% / 0)")).toBeNull();
    expect(pdfVisibleBackgroundColor("rgb(0 0 0 / 0.5)")).toBe("rgb(0 0 0 / 0.5)");
    expect(pdfVisibleBackgroundColor("rgb(240, 240, 240)")).toBe("rgb(240, 240, 240)");
  });
});

describe("rendu du texte PDF", () => {
  it("choisit la famille PDF standard la plus proche des polices Writer courantes", () => {
    expect(pdfFontFamily("Garamond")).toBe("times");
    expect(pdfFontFamily("Palatino Linotype")).toBe("times");
    expect(pdfFontFamily("Cambria, Georgia, serif")).toBe("times");
    expect(pdfFontFamily("Consolas")).toBe("courier");
    expect(pdfFontFamily("Courier New")).toBe("courier");
    expect(pdfFontFamily("Aptos")).toBe("helvetica");
    expect(pdfFontFamily("Arial")).toBe("helvetica");
  });

  it("conserve les variantes normales, grasses et italiques en texte PDF", () => {
    expect(pdfFontStyle("400", "normal")).toBe("normal");
    expect(pdfFontStyle("700", "normal")).toBe("bold");
    expect(pdfFontStyle("400", "italic")).toBe("italic");
    expect(pdfFontStyle("700", "italic")).toBe("bolditalic");
  });
});

describe("en-têtes et pieds alternés dans les exports PDF", () => {
  const options = {
    headerText: "En-tête impair",
    footerText: "Pied impair",
    firstHeaderText: "Couverture",
    firstFooterText: "Pied couverture",
    evenHeaderText: "En-tête pair",
    evenFooterText: "Pied pair",
    differentFirstPage: true,
    differentOddEvenPages: true,
  };

  it("choisit la couverture, les pages paires et les pages impaires sans décalage", () => {
    expect(writerPdfMarginText(1, "header", options)).toBe("Couverture");
    expect(writerPdfMarginText(1, "footer", options)).toBe("Pied couverture");
    expect(writerPdfMarginText(2, "header", options)).toBe("En-tête pair");
    expect(writerPdfMarginText(2, "footer", options)).toBe("Pied pair");
    expect(writerPdfMarginText(3, "header", options)).toBe("En-tête impair");
    expect(writerPdfMarginText(3, "footer", options)).toBe("Pied impair");
  });

  it("retombe sur les textes standards quand aucun texte pair distinct n'est défini", () => {
    expect(writerPdfMarginText(2, "header", { ...options, evenHeaderText: undefined })).toBe("En-tête impair");
    expect(writerPdfMarginText(2, "footer", { ...options, evenFooterText: undefined })).toBe("Pied impair");
  });
});

describe("couleurs du papier propres à chaque section en PDF", () => {
  it("préserve le fond et la bordure définis par la section importée", () => {
    const layout = pdfSectionPageLayout(
      { pageColor: "#eff6ff", pageBorderColor: "#ef4444", pageBorder: true },
      { format: "A4", marginPx: 72, pageColor: "#f8fafc", pageBorderColor: "#2563eb", pageBorder: true },
    );
    expect(layout.pageColor).toBe("#eff6ff");
    expect(layout.pageBorder).toBe(true);
    expect(layout.pageBorderColor).toBe("#ef4444");
  });

  it("respecte la désactivation explicite de la bordure malgré le réglage global", () => {
    const layout = pdfSectionPageLayout(
      { pageBorder: false, pageBorderColor: "#ef4444" },
      { format: "A4", marginPx: 72, pageBorder: true, pageBorderColor: "#2563eb" },
    );
    expect(layout.pageBorder).toBe(false);
    expect(layout.pageBorderColor).toBe("#ef4444");
  });
});

describe("isolation du contenu lors de l'export PDF", () => {
  it("exclut le tableau de bord et les commandes pour ne garder que les feuilles du document", () => {
    const html = `
      <div class="writer-dashboard"><button>Tableau de bord</button><nav>Accueil Menu</nav></div>
      <div class="ProseMirror">
        <section data-writer-page="" data-page-settings='{"format":"A4"}'>
          <div class="writer-page-node-content">
            <h1>Titre du document</h1><p>Texte à exporter</p>
            <div class="writer-page-margins">Commandes de marge</div>
            <div class="writer-floating-toolbar">Couper Copier</div>
          </div>
        </section>
        <div class="writer-floating-toolbar">Barre flottante</div>
      </div>`;
    const exported = extractWriterDocumentHtml(html);
    const parsed = new DOMParser().parseFromString(exported, "text/html");
    expect(parsed.body.textContent).toContain("Titre du document");
    expect(parsed.body.textContent).toContain("Texte à exporter");
    expect(parsed.body.textContent).not.toContain("Tableau de bord");
    expect(parsed.body.textContent).not.toContain("Accueil Menu");
    expect(parsed.body.textContent).not.toContain("Commandes de marge");
    expect(parsed.body.textContent).not.toContain("Couper Copier");
    expect(parsed.body.querySelectorAll("section[data-writer-page]")).toHaveLength(1);
    expect(parsed.body.querySelector("section[data-writer-page]")?.getAttribute("data-page-settings")).toBe('{"format":"A4"}');
  });

  it("préserve les documents historiques sans feuilles structurelles", () => {
    expect(extractWriterDocumentHtml("<p>Ancien document</p>")).toBe("<p>Ancien document</p>");
  });
});

// Vérifie les réglages physiques et typographiques de chaque section Writer.
describe("marges personnalisées PDF", () => {
  it("conserve les quatre marges asymétriques même lorsqu’elles dépassent la feuille", () => {
    const layout = pdfSectionPageLayout(
      { format: "A5", pageInsets: { top: 42, right: 28, bottom: 54, left: 36 } },
      { format: "A4", marginPx: 96 },
    );
    expect(layout.pageInsetsPx).toEqual({ top: 42, right: 28, bottom: 54, left: 36 });
    expect(layout.widthMm).toBe(148);
    expect(layout.heightMm).toBe(210);
    const exceedsSheet = pdfSectionPageLayout(
      { format: "A5", pageInsets: { top: 900, right: 700, bottom: 950, left: 800 } },
      { format: "A4", marginPx: 96 },
    );
    expect(exceedsSheet.pageInsetsPx).toEqual({ top: 900, right: 700, bottom: 950, left: 800 });
  });

  it("retombe sur les marges du réglage de secours quand les marges importées sont absentes", () => {
    const layout = pdfSectionPageLayout({}, { marginPx: 72 });
    expect(layout.pageInsetsPx).toEqual({ top: 72, right: 72, bottom: 72, left: 72 });
  });
});

describe("géométrie PDF par section", () => {
  it("conserve exactement les dimensions physiques de tous les formats papier Writer en portrait et paysage", () => {
    for (const format of WRITER_PAPER_FORMATS) {
      const [portraitWidth, portraitHeight] = WRITER_PAPER_DIMENSIONS_MM[format];
      const portrait = pdfSectionPageLayout({ format, orientation: "Portrait" }, { format: "A4", marginPx: 0 });
      const landscape = pdfSectionPageLayout({ format, orientation: "Paysage" }, { format: "A4", marginPx: 0 });
      expect(portrait.widthMm, `${format} portrait width`).toBe(portraitWidth);
      expect(portrait.heightMm, `${format} portrait height`).toBe(portraitHeight);
      expect(landscape.widthMm, `${format} landscape width`).toBe(portraitHeight);
      expect(landscape.heightMm, `${format} landscape height`).toBe(portraitWidth);
      expect(portrait.widthPx).toBeCloseTo(portraitWidth * 96 / 25.4, 8);
      expect(portrait.heightPx).toBeCloseTo(portraitHeight * 96 / 25.4, 8);
    }
  });

  it("conserve les dimensions physiques exactes d'un papier Word personnalisé", () => {
    const layout = pdfSectionPageLayout(
      { format: "A4", orientation: "Portrait", pageWidthPx: 13000 / 15, pageHeightPx: 19000 / 15 },
      { format: "A4", marginPx: 72 },
    );
    expect(layout.widthPx).toBeCloseTo(13000 / 15);
    expect(layout.heightPx).toBeCloseTo(19000 / 15);
    expect(layout.widthMm).toBeCloseTo((13000 / 15) * 25.4 / 96);
    expect(layout.heightMm).toBeCloseTo((19000 / 15) * 25.4 / 96);
  });

  it("résout le format Letter paysage et les colonnes de la section suivante", () => {
    const layout = pdfSectionPageLayout(
      JSON.stringify({ format: "Letter", orientation: "Paysage", margin: "Étroites", columns: 2, columnGap: 18, pageColor: "#f5f0e6", pageBorder: true, headerDistance: "2cm", footerDistance: "2.5cm" }),
      { format: "A4", marginPx: 96, columns: 1, columnGap: 24, pageColor: "#f5f0e6" },
    );
    expect(layout.format).toBe("Letter");
    expect(layout.orientation).toBe("Paysage");
    expect(layout.widthMm).toBe(279.4);
    expect(layout.heightMm).toBe(215.9);
    expect(layout.widthPx).toBeCloseTo(279.4 * 96 / 25.4);
    expect(layout.marginPx).toBe(48);
    expect(layout.columns).toBe(2);
    expect(layout.columnGap).toBe(18);
    expect(layout.pageColor).toBe("#f5f0e6");
    expect(layout.pageBorder).toBe(true);
    expect(layout.headerDistance).toBe("2cm");
    expect(layout.footerDistance).toBe("2.5cm");
  });

  it("applique la typographie propre à chaque section et sécurise les valeurs CSS", () => {
    const layout = pdfSectionPageLayout(
      { format: "A4", fontFamily: "Garamond", fontSize: "12pt", lineSpacing: "1.5" },
      { format: "A4", marginPx: 96, fontFamily: "Aptos", fontSize: "11pt", lineSpacing: 1.15 },
    );
    expect(layout.fontFamily).toBe("Garamond");
    expect(layout.fontSize).toBe("12pt");
    expect(layout.lineSpacing).toBe("1.5");
    const safe = pdfSectionPageLayout(
      { fontFamily: "Garamond;position:fixed", fontSize: "expression(alert(1))", lineSpacing: "normal" },
      { marginPx: 96, fontFamily: "Aptos", fontSize: "11pt", lineSpacing: 1.15 },
    );
    expect(safe.fontFamily).toBe("Aptos");
    expect(safe.fontSize).toBe("11pt");
    expect(safe.lineSpacing).toBe("1.15");
  });

  it("retombe sur les dimensions globales si les métadonnées de section sont absentes ou invalides", () => {
    const layout = pdfSectionPageLayout(
      { format: "format-inconnu", orientation: "inconnue", columns: 0 },
      { format: "A5", landscape: true, marginPx: 72, columns: 3, columnGap: 30, pageColor: "#ffffff", pageBorder: false, headerDistance: "1cm", footerDistance: "1cm" },
    );
    expect(layout.format).toBe("A5");
    expect(layout.orientation).toBe("Paysage");
    expect(layout.widthMm).toBe(210);
    expect(layout.heightMm).toBe(148);
    expect(layout.marginPx).toBe(72);
    expect(layout.columns).toBe(1);
    expect(layout.pageColor).toBe("#ffffff");
    expect(layout.pageBorder).toBe(false);
    expect(layout.headerDistance).toBe("1cm");
    expect(layout.footerDistance).toBe("1cm");
  });
});

describe("positions des marges PDF par section", () => {
  it("hérite des options globales d’en-têtes alternés quand la section ne les redéfinit pas", () => {
    const inherited = pdfSectionPageLayout({ headerText: "En-tête global" }, {
      marginPx: 96, differentFirstPage: true, differentOddEvenPages: true,
    });
    expect(inherited.differentFirstPage).toBe(true);
    expect(inherited.differentOddEvenPages).toBe(true);

    const overridden = pdfSectionPageLayout({
      differentFirstPage: false, differentOddEvenPages: false,
    }, { marginPx: 96, differentFirstPage: true, differentOddEvenPages: true });
    expect(overridden.differentFirstPage).toBe(false);
    expect(overridden.differentOddEvenPages).toBe(false);
  });

  it("conserve les en-têtes, pieds et alignements propres à chaque section importée", () => {
    const layout = pdfSectionPageLayout({
      format: "A4", orientation: "Portrait",
      pageInsets: { top: 96, right: 72, bottom: 96, left: 72 },
      headerDistance: "0cm", footerDistance: "0cm",
      headerText: "En-tête de section", footerText: "Pied de section",
      firstHeaderText: "Première page", evenFooterText: "Pied pair",
      differentFirstPage: true, differentOddEvenPages: true,
      headerAlign: "left", footerAlign: "right",
    }, { marginPx: 96 });
    expect(layout).toMatchObject({
      headerDistance: "0cm", footerDistance: "0cm",
      headerText: "En-tête de section", footerText: "Pied de section",
      firstHeaderText: "Première page", evenFooterText: "Pied pair",
      differentFirstPage: true, differentOddEvenPages: true,
      headerAlign: "left", footerAlign: "right",
    });
  });

  it("place l’en-tête et le pied avec les distances physiques de la section active", () => {
    expect(pdfMarginBaseline("header", 297, "2cm")).toBeCloseTo(20, 1);
    expect(pdfMarginBaseline("footer", 297, "2.5cm")).toBeCloseTo(272, 1);
    expect(pdfMarginBaseline("header", 297, "1cm")).toBeCloseTo(10, 1);
  });

  it("réserve la hauteur des en-têtes et pieds propres à la section importée", () => {
    const lines = pdfSectionMarginTextLines({
      headerText: "En-tête importé\\nLigne 2",
      footerText: "Pied importé",
      firstHeaderText: "Couverture\\nSous-titre\\nRéférence",
      firstFooterText: undefined,
      evenHeaderText: undefined,
      evenFooterText: "Pied pair\\nLigne 2",
    }, {
      headerText: "En-tête global",
      footerText: "Pied global\\nLigne 2",
      firstHeaderText: undefined,
      firstFooterText: "Pied de couverture global",
      evenHeaderText: "En-tête pair global",
      evenFooterText: undefined,
    }, value => value.split("\\n"));
    expect(lines).toEqual({ header: 3, footer: 2 });
  });
});

describe("sections continues dans le PDF", () => {
  it("ne transforme pas une section continue en saut de page", () => {
    expect(isPdfContinuousSectionBreak(true, JSON.stringify({ type: "continuous", columns: 2 }))).toBe(true);
  });

  it("conserve les vrais sauts de section et neutralise les métadonnées invalides", () => {
    expect(isPdfContinuousSectionBreak(true, JSON.stringify({ type: "nextPage" }))).toBe(false);
    expect(isPdfContinuousSectionBreak(false, JSON.stringify({ type: "continuous" }))).toBe(false);
    expect(isPdfContinuousSectionBreak(true, "{invalid")).toBe(false);
    expect(isPdfContinuousSectionBreak(true, null)).toBe(false);
  });
});

describe("préparation PDF des pages Writer", () => {
  it("aplatit les conteneurs de pages sans perdre l'ordre ni les sauts manuels", () => {
    const source = document.createElement("div");
    source.innerHTML = [
      "<section data-writer-page=\"\" data-page-id=\"page-1\" data-page-settings='{&quot;format&quot;:&quot;A4&quot;}'><h1>Première feuille</h1><p>Texte un</p></section>",
      "<section data-writer-page=\"\" data-page-id=\"page-2\" data-page-settings='{&quot;format&quot;:&quot;Letter&quot;,&quot;orientation&quot;:&quot;Paysage&quot;}'><p>Texte deux</p><div class=\"page-break\"></div><p>Texte trois</p></section>",
    ].join("");
    const nodes = flattenWriterPageNodes(source);
    expect(nodes.map(node => (node as HTMLElement).textContent?.trim())).toEqual([
      "Première feuille", "Texte un", "", "Texte deux", "", "Texte trois",
    ]);
    expect((nodes[2] as HTMLElement).dataset["writerPageBoundary"]).toBe("true");
    expect((nodes[2] as HTMLElement).dataset["pageId"]).toBe("page-2");
    expect((nodes[2] as HTMLElement).dataset["pageSettings"]).toBe('{"format":"Letter","orientation":"Paysage"}');
    expect((nodes[4] as HTMLElement).classList.contains("page-break")).toBe(true);
    expect(nodes.some(node => (node as HTMLElement).matches?.("section[data-writer-page]"))).toBe(false);
  });

  it("attache les réglages de la page suivante au saut manuel déjà présent à la fin de la page précédente", () => {
    const source = document.createElement("div");
    source.innerHTML = [
      '<section data-writer-page="" data-page-id="page-1"><p>Page un</p><div class="page-break"></div></section>',
      '<section data-writer-page="" data-page-id="page-2" data-page-settings=\'{&quot;format&quot;:&quot;Letter&quot;,&quot;orientation&quot;:&quot;Paysage&quot;}\'><p>Page deux</p></section>',
    ].join("");
    const nodes = flattenWriterPageNodes(source);
    const breaks = nodes.filter(node => node instanceof HTMLElement && node.classList.contains("page-break")) as HTMLElement[];
    expect(breaks).toHaveLength(1);
    expect(breaks[0]?.dataset["writerPageBoundary"]).toBe("true");
    expect(breaks[0]?.dataset["pageId"]).toBe("page-2");
    expect(breaks[0]?.dataset["pageSettings"]).toBe('{"format":"Letter","orientation":"Paysage"}');
  });

  it("ne crée pas une page PDF vide si un saut explicite est suivi d'un paragraphe technique vide", () => {
    const source = document.createElement("div");
    source.innerHTML = [
      '<section data-writer-page=""><p>Page un</p><div class="page-break"></div><p></p></section>',
      '<section data-writer-page=""><p>Page deux</p></section>',
    ].join("");
    const nodes = flattenWriterPageNodes(source);
    const boundaries = nodes.filter(node => node instanceof HTMLElement && node.dataset["writerPageBoundary"] === "true");
    // La frontière réutilise le saut manuel existant : elle ne crée pas un
    // deuxième saut et ne peut donc pas introduire une page PDF vide.
    expect(boundaries).toHaveLength(1);
    expect(nodes.filter(node => node instanceof HTMLElement && node.classList.contains("page-break"))).toHaveLength(1);
  });

  it("conserve les blocs historiques qui ne sont pas dans un conteneur Writer", () => {
    const source = document.createElement("div");
    source.innerHTML = "<p>Ancien document</p>";
    const nodes = flattenWriterPageNodes(source);
    expect(nodes).toHaveLength(1);
    expect((nodes[0] as HTMLElement).textContent).toBe("Ancien document");
  });
});

describe("héritage des en-têtes et pieds de page PDF", () => {
  it("hérite des textes généraux quand une section ne définit que son format", () => {
    const layout = pdfSectionPageLayout({ format: "Letter" }, {
      marginPx: 96,
    });
    expect(layout.headerText).toBeUndefined();
    expect(layout.footerText).toBeUndefined();
    expect(layout.firstHeaderText).toBeUndefined();
    expect(layout.evenFooterText).toBeUndefined();
  });

  it("respecte un en-tête ou pied explicitement vide dans une section", () => {
    const layout = pdfSectionPageLayout({ headerText: "", footerText: "" }, {
      marginPx: 96,
    });
    expect(layout.headerText).toBe("");
    expect(layout.footerText).toBe("");
  });
});

describe("alignements propres aux sections PDF", () => {
  it("conserve l’alignement importé de la section pour la pagination", () => {
    const section = pdfSectionPageLayout({
      headerAlign: "left", footerAlign: "right",
    }, { marginPx: 96 });
    expect(section.headerAlign).toBe("left");
    expect(section.footerAlign).toBe("right");
    expect(headerPageNumberSharesLine(1, true, section.headerAlign, "right", "header")).toBe(true);
    expect(footerPageNumberSharesLine(1, true, section.footerAlign, "left")).toBe(false);
  });
});

describe("alignement de l'en-tête PDF", () => {
  it("réserve et place le numéro à droite de l'en-tête sur une ligne partagée", () => {
    expect(headerPageNumberSharesLine(1, true, "left", "right", "header")).toBe(true);
    expect(headerPageNumberSharesLine(2, true, "left", "right", "header")).toBe(false);
    expect(headerPageNumberSharesLine(0, true, "left", "right", "header")).toBe(false);
  });
  it("n'active pas la règle si la pagination reste au pied", () => {
    expect(headerPageNumberSharesLine(1, true, "left", "right", "footer")).toBe(false);
  });
});

describe("alignement du pied de page PDF", () => {
  it("place l'auteur à gauche et la pagination à droite sur la même ligne", () => {
    expect(footerPageNumberSharesLine(1, true, "left", "right")).toBe(true);
    expect(footerPageNumberSharesLine(2, true, "left", "right")).toBe(true);
  });
  it("conserve une ligne séparée si le pied est centré, si la pagination est désactivée ou si le texte manque", () => {
    expect(footerPageNumberSharesLine(1, true, "center", "right")).toBe(false);
    expect(footerPageNumberSharesLine(1, false, "left", "right")).toBe(false);
    expect(footerPageNumberSharesLine(0, true, "left", "right")).toBe(false);
  });
});

describe("retour à la ligne des en-têtes et pieds PDF", () => {
  it("découpe les lignes trop longues en conservant les retours manuels", async () => {
    const { splitMarginTextLines } = await import("@/lib/pdf-export");
    const lines = splitMarginTextLines("ABCDEFGHIJ\nPied", 5, (value, width) => value.length > width ? [value.slice(0, width), value.slice(width)] : [value]);
    expect(lines).toEqual(["ABCDE", "FGHIJ", "Pied"]);
  });
  it("conserve les lignes vides et les textes absents", async () => {
    const { splitMarginTextLines } = await import("@/lib/pdf-export");
    expect(splitMarginTextLines("Première\n\nTroisième", 40, value => [value])).toEqual(["Première", "", "Troisième"]);
    expect(splitMarginTextLines(undefined, 40, value => [value])).toEqual([]);
  });
});

describe("géométrie et texte des pages PDF Writer", () => {
  it("convertit les distances d'en-tête et de pied en pixels physiques", () => {
    expect(distanceToPixels("1.25cm")).toBeCloseTo(47.24, 1);
    expect(distanceToPixels("12.5mm")).toBeCloseTo(47.24, 1);
    expect(distanceToPixels("0.5in")).toBe(48);
  });

  it("réserve les zones d'en-tête et de pied sans réduire les marges normales", () => {
    expect(pageContentReserves(94, "1.25cm", "1.25cm")).toEqual({ top: 94, bottom: 94 });
    expect(pageContentReserves(48, "1.25cm", "1.5cm")).toEqual({ top: 77.24409448818898, bottom: 86.69291338582677 });
    expect(pageContentReserves(48, "1.25cm", "1.25cm", 44, 44).top).toBeCloseTo(91.24, 1);
  });

  it("découpe un paragraphe en conservant le texte et les marques inline", () => {
    const paragraph = document.createElement("p");
    paragraph.innerHTML = 'Avant <strong>texte important</strong> et fin.';
    const parts = splitParagraphAtOffset(paragraph, 13);
    expect(parts).not.toBeNull();
    expect(parts?.[0].textContent).toBe("Avant texte i");
    expect(parts?.[1].textContent).toBe("mportant et fin.");
    expect(parts?.[0].querySelector("strong")?.textContent).toBe("texte i");
    expect(parts?.[1].querySelector("strong")?.textContent).toBe("mportant");
  });
});


describe("pagination des grands tableaux PDF", () => {
  it("répartit les lignes sur plusieurs feuilles et répète l'en-tête sans perte", () => {
    const table = document.createElement("table");
    table.innerHTML = "<thead><tr><th>Colonne</th></tr></thead><tbody><tr><td>Ligne A</td></tr><tr><td>Ligne B</td></tr><tr><td>Ligne C</td></tr></tbody><tfoot><tr><td>Total</td></tr></tfoot>";
    const chunks = splitTableByRows(table, [40, 40, 40], 90, 20, 10, 0);
    expect(chunks).toHaveLength(3);
    expect(chunks.every(chunk => chunk.tHead?.textContent === "Colonne")).toBe(true);
    expect(chunks.slice(0, 2).every(chunk => !chunk.tFoot)).toBe(true);
    expect(chunks[2]?.tFoot?.textContent).toBe("Total");
    expect(chunks.map(chunk => Array.from(chunk.tBodies).flatMap(body => Array.from(body.rows)).map(row => row.textContent).join("")).join("")).toBe("Ligne ALigne BLigne C");
  });

  it("ne fractionne pas un tableau qui tient sur une feuille", () => {
    const table = document.createElement("table");
    table.innerHTML = "<tbody><tr><td>A</td></tr><tr><td>B</td></tr></tbody>";
    expect(splitTableByRows(table, [20, 20], 100)[0]).toBe(table);
  });

  it("ne duplique pas l'identifiant DOM du tableau entre ses fragments", () => {
    const table = document.createElement("table");
    table.id = "tableau-principal";
    table.className = "tableau-rapport";
    table.innerHTML = "<tbody><tr><td>A</td></tr><tr><td>B</td></tr></tbody>";
    const chunks = splitTableByRows(table, [60, 60], 80);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]?.id).toBe("tableau-principal");
    expect(chunks[1]?.hasAttribute("id")).toBe(false);
    expect(chunks.every(chunk => chunk.classList.contains("tableau-rapport"))).toBe(true);
  });

  it("ne réserve le pied de tableau que sur la dernière page", () => {
    const table = document.createElement("table");
    table.innerHTML = "<thead><tr><th>En-tête</th></tr></thead><tbody>"
      + Array.from({ length: 7 }, (_, index) => `<tr><td>Ligne ${index + 1}</td></tr>`).join("")
      + "</tbody><tfoot><tr><td>Total</td></tr></tfoot>";
    const chunks = splitTableByRows(table, [20, 20, 20, 20, 20, 20, 20], 100, 10, 20, 0);
    expect(chunks).toHaveLength(2);
    expect(chunks.map(chunk => chunk.tBodies[0]?.rows.length)).toEqual([4, 3]);
    expect(chunks[0]?.tFoot).toBeNull();
    expect(chunks[1]?.tFoot?.textContent).toBe("Total");
  });

  it("préserve plusieurs groupes tbody et leurs attributs dans les fragments", () => {
    const table = document.createElement("table");
    table.innerHTML = '<tbody class="groupe-a" data-section="a"><tr><td>A1</td></tr><tr><td>A2</td></tr></tbody>'
      + '<tbody class="groupe-b" data-section="b"><tr><td>B1</td></tr><tr><td>B2</td></tr></tbody>';
    const chunks = splitTableByRows(table, [30, 30, 30, 30], 90);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]?.tBodies).toHaveLength(2);
    expect(chunks[1]?.tBodies).toHaveLength(1);
    expect(Array.from(chunks[0]!.tBodies).map(body => body.getAttribute("data-section"))).toEqual(["a", "b"]);
    expect(Array.from(chunks[1]!.tBodies).map(body => body.className)).toEqual(["groupe-b"]);
    expect(chunks.map(chunk => Array.from(chunk.tBodies).flatMap(body => Array.from(body.rows)).map(row => row.textContent).join("")).join("")).toBe("A1A2B1B2");
  });
});


describe("pagination des grands tableaux PDF", () => {
  it("répartit les lignes sur plusieurs feuilles et répète l'en-tête sans perte", () => {
    const table = document.createElement("table");
    table.innerHTML = "<thead><tr><th>Colonne</th></tr></thead><tbody><tr><td>Ligne A</td></tr><tr><td>Ligne B</td></tr><tr><td>Ligne C</td></tr></tbody><tfoot><tr><td>Total</td></tr></tfoot>";
    const chunks = splitTableByRows(table, [40, 40, 40], 90, 20, 10, 0);
    expect(chunks).toHaveLength(3);
    expect(chunks.every(chunk => chunk.tHead?.textContent === "Colonne")).toBe(true);
    expect(chunks.slice(0, 2).every(chunk => !chunk.tFoot)).toBe(true);
    expect(chunks[2]?.tFoot?.textContent).toBe("Total");
    expect(chunks.map(chunk => Array.from(chunk.tBodies).flatMap(body => Array.from(body.rows)).map(row => row.textContent).join("")).join("")).toBe("Ligne ALigne BLigne C");
  });

  it("ne fractionne pas un tableau qui tient sur une feuille", () => {
    const table = document.createElement("table");
    table.innerHTML = "<tbody><tr><td>A</td></tr><tr><td>B</td></tr></tbody>";
    expect(splitTableByRows(table, [20, 20], 100)[0]).toBe(table);
  });
});

describe("bordure des pages PDF de continuation", () => {
  it("reproduit le retrait intérieur du cadre de la feuille Writer", () => {
    const border = pdfPageBorderGeometry(210, 297);
    expect(border.x).toBeCloseTo(7.408, 3);
    expect(border.y).toBeCloseTo(7.408, 3);
    expect(border.width).toBeCloseTo(195.183, 3);
    expect(border.height).toBeCloseTo(282.183, 3);
  });
});

describe("mesures des colonnes PDF Writer", () => {
  it("respecte les colonnes simples, doubles et triples du papier", () => {
    expect(pdfColumnGeometry(794, 96, 1)).toEqual({ count: 1, gap: 24, width: 602 });
    expect(pdfColumnGeometry(794, 96, 2)).toEqual({ count: 2, gap: 24, width: 289 });
    expect(pdfColumnGeometry(794, 96, 3).width).toBeCloseTo(184.667, 3);
    expect(pdfColumnGeometry(794, 500, 1).width).toBe(0);
  });
  it("prend en charge jusqu'à douze colonnes et borne leur espacement", () => {
    expect(pdfColumnGeometry(794, 96, 8, 32).count).toBe(8);
    expect(pdfColumnGeometry(794, 96, 8, 32).gap).toBe(32);
    expect(pdfColumnGeometry(794, 96, 12, 2).gap).toBe(8);
    expect(pdfColumnGeometry(794, 96, 99, 100).count).toBe(12);
    expect(pdfColumnGeometry(794, 96, 12, 100).gap).toBe(72);
  });
});


describe("pagination des listes PDF", () => {
  it("découpe une liste numérotée en conservant la suite des numéros", () => {
    const list = document.createElement("ol");
    list.start = 4;
    list.innerHTML = "<li>Premier</li><li>Deuxième</li><li>Troisième</li>";
    const chunks = splitListByItems(list, [40, 40, 40], 75);
    expect(chunks).toHaveLength(3);
    expect(chunks.map(chunk => chunk.start)).toEqual([4, 5, 6]);
    expect(chunks.map(chunk => chunk.textContent).join("")).toBe("PremierDeuxièmeTroisième");
  });

  it("continue la numérotation d'une liste ordonnée sans départ personnalisé", () => {
    const list = document.createElement("ol");
    list.innerHTML = "<li>Un</li><li>Deux</li><li>Trois</li><li>Quatre</li>";
    const chunks = splitListByItems(list, [40, 40, 40, 40], 75);
    expect(chunks).toHaveLength(4);
    expect(chunks.map(chunk => chunk.start)).toEqual([1, 2, 3, 4]);
  });

  it("conserve le compte descendant d'une liste inversée", () => {
    const list = document.createElement("ol");
    list.reversed = true;
    list.innerHTML = "<li>Trois</li><li>Deux</li><li>Un</li>";
    const chunks = splitListByItems(list, [40, 40, 40], 75);
    expect(chunks.map(chunk => chunk.start)).toEqual([3, 2, 1]);
  });
});


describe("pagination des notes de bas de page PDF", () => {
  it("répartit une note très longue sur plusieurs pages sans perdre ni réordonner les lignes", () => {
    const lines = Array.from({ length: 17 }, (_, index) => `Ligne de note ${index + 1}`);
    const pages = paginateFootnoteLines(lines, 4, 6);
    expect(pages.map(page => page.length)).toEqual([4, 6, 6, 1]);
    expect(pages.flat()).toEqual(lines);
  });

  it("gère les notes absentes et sécurise les capacités nulles ou négatives", () => {
    expect(paginateFootnoteLines([], 4, 6)).toEqual([]);
    expect(paginateFootnoteLines(["A", "B", "C"], 0, -2)).toEqual([["A"], ["B"], ["C"]]);
  });
});

describe("frontières de mots dans la pagination PDF", () => {
  it("conserve le mot entier lorsqu'une page se termine au milieu", () => {
    expect(findPdfWordBoundary("Premier mot suivant", 10)).toBe(8);
  });

  it("refuse une coupure au milieu du premier mot", () => {
    expect(findPdfWordBoundary("Anticonstitutionnellement", 12)).toBeNull();
  });

  it("accepte une position déjà située après un espace", () => {
    expect(findPdfWordBoundary("Un mot suivant", 3)).toBe(3);
  });
});

describe("fidélité des images dans l'export PDF", () => {
  it("applique les pourcentages de rognage à la source sans réduire le cadre deux fois", () => {
    const crop = parseWriterCrop("10,20,5,15");
    expect(writerCropBounds(400, 200, crop)).toEqual({ x: 60, y: 20, width: 260, height: 170 });
  });

  it("normalise la rotation des images sur les quarts de tour", () => {
    expect(normalizeWriterRotation(90)).toBe(90);
    expect(normalizeWriterRotation(180)).toBe(180);
    expect(normalizeWriterRotation(270)).toBe(270);
    expect(normalizeWriterRotation(44)).toBe(0);
    expect(normalizeWriterRotation(450)).toBe(90);
    expect(writerImageFlipScale(true, false)).toEqual([-1, 1]);
    expect(writerImageFlipScale(false, true)).toEqual([1, -1]);
    expect(writerImageFlipScale(true, true)).toEqual([-1, -1]);
  });

  it("conserve les filtres CSS et borne l'opacité pour le canvas PDF", () => {
    expect(writerImageCanvasEffects("grayscale(1) contrast(1.2)", "0.45")).toEqual({
      filter: "grayscale(1) contrast(1.2)",
      alpha: 0.45,
    });
    expect(writerImageCanvasEffects("none", 0)).toEqual({ filter: "none", alpha: 0 });
    expect(writerImageCanvasEffects("", 1.5)).toEqual({ filter: "none", alpha: 1 });
    expect(writerImageCanvasEffects(null, "invalid")).toEqual({ filter: "none", alpha: 1 });
  });
});


describe("marges physiques globales PDF", () => {
  it("reprend les quatre marges asymétriques lorsque les pages n'ont pas de réglages locaux", () => {
    const layout = pdfSectionPageLayout(null, {
      format: "A4", marginPx: 96,
      pageInsets: { top: 60, right: 80, bottom: 100, left: 40 },
    });
    expect(layout.pageInsetsPx).toEqual({ top: 60, right: 80, bottom: 100, left: 40 });
  });
});
