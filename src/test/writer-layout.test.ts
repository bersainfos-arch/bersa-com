import { describe, it, expect, afterEach } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { WriterLayout, Bookmark, collectBookmarks, findBookmarkRange, setParagraphLayout, changeCase, pageGeometry, formatPageNumber, formatWordSectionPageNumber, normalizeLegacyLineSpacing, attachLayout, extractLayout, distanceToPixels, writerMarginPixels, writerPageReserves, distanceToTwips, buildWriterSectionLayout, writerInkForColor, shouldMoveKeptGroup, normalizeWriterPageSettings, removeLeadingParagraphWhitespace, insertBlankParagraphAfter, removeTopLevelBlankParagraphs, findPreviousSiblingOrderedList } from "@/lib/writer-layout";
import { Footnote, insertFootnote, collectFootnotes, deleteFootnote } from "@/lib/footnotes";
import { calculateTableRowBreaks, shouldStartNewPageBeforeBlock } from "@/lib/editor-pagination";
import { fitImageToPage, hasContentAfterPageBreak } from "@/lib/pdf-export";
import { writerPageSize } from "@/lib/writer-viewport";

let editor: Editor | undefined;
afterEach(() => editor?.destroy());
const make = () => editor = new Editor({ extensions: [StarterKit, WriterLayout, Bookmark, Footnote], content: "<p>Bonjour Bersa</p>" });


  it("valide séparément la couleur globale de bordure sans altérer la couleur du papier", () => {
    const normalized = normalizeWriterPageSettings({ pageColor: "#fef3c7", pageBorderColor: "#2563eb" }, { format: "A4", orientation: "Portrait" });
    expect(normalized["pageColor"]).toBe("#fef3c7");
    expect(normalized["pageBorderColor"]).toBe("#2563eb");
    const invalid = normalizeWriterPageSettings({ pageBorderColor: "url(javascript:alert(1))" }, { format: "A4", orientation: "Portrait" });
    expect(invalid["pageBorderColor"]).toBeUndefined();
  });

describe("numérotation Word par section", () => {
  it("redémarre à la valeur demandée et respecte les formats romains, alphabétiques et décimaux", () => {
    expect(formatWordSectionPageNumber(1, "lowerRoman", 1)).toBe("i");
    expect(formatWordSectionPageNumber(2, "lowerRoman", 1)).toBe("ii");
    expect(formatWordSectionPageNumber(1, "upperRoman", 4)).toBe("IV");
    expect(formatWordSectionPageNumber(2, "decimal", 7)).toBe("8");
    expect(formatWordSectionPageNumber(1, "lowerLetter", 1)).toBe("a");
    expect(formatWordSectionPageNumber(27, "lowerLetter", 1)).toBe("aa");
    expect(formatWordSectionPageNumber(1, "decimalZero", 3)).toBe("03");
    expect(formatWordSectionPageNumber(1, "decimal", 0)).toBe("1");
  });
});

describe("signets du document", () => {
  it("collecte les noms depuis le document, sans dépendre du DOM rendu", () => {
    const instance = make();
    instance.commands.setContent('<p><span data-bookmark="Introduction">Début</span> et <span data-bookmark="Conclusion">fin</span></p>');
    expect(collectBookmarks(instance)).toEqual(["Introduction", "Conclusion"]);
  });

  it("retrouve tout un signet réparti sur plusieurs fragments formatés", () => {
    const instance = make();
    instance.commands.setContent('<p><span data-bookmark="Chapitre">Début<strong> du titre</strong> fin</span></p>');
    const range = findBookmarkRange(instance, "Chapitre");
    expect(range).not.toBeNull();
    expect(instance.state.doc.textBetween(range!.from, range!.to)).toBe("Début du titre fin");
  });

  it("ne fusionne pas deux passages séparés portant le même nom", () => {
    const instance = make();
    instance.commands.setContent('<p><span data-bookmark="Repère">Premier</span> sans signet <span data-bookmark="Repère">Second</span></p>');
    const range = findBookmarkRange(instance, "Repère");
    expect(range).not.toBeNull();
    expect(instance.state.doc.textBetween(range!.from, range!.to)).toBe("Premier");
  });

  it("ignore les noms vides et déduplique les occurrences", () => {
    const instance = make();
    instance.commands.setContent('<p><span data-bookmark="Sommaire">A</span><span data-bookmark="Sommaire">B</span><span data-bookmark="">C</span></p>');
    expect(collectBookmarks(instance)).toEqual(["Sommaire"]);
  });
});

describe("commandes de nettoyage des paragraphes", () => {
  it("supprime les espaces initiaux répartis entre plusieurs fragments formatés", () => {
    const e = new Editor({ extensions: [StarterKit, WriterLayout], content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "  " }, { type: "text", text: "  Bonjour", marks: [{ type: "bold" }] }] }] } });
    try {
      e.commands.setTextSelection(1);
      expect(removeLeadingParagraphWhitespace(e)).toBe(true);
      expect(e.state.doc.textContent).toBe("Bonjour");
      expect(e.state.doc.firstChild?.firstChild?.marks.map(mark => mark.type.name)).toContain("bold");
    } finally { e.destroy(); }
  });

  it("ne modifie pas un paragraphe sans espace initial", () => {
    const e = new Editor({ extensions: [StarterKit, WriterLayout], content: "<p>Bonjour</p>" });
    try {
      e.commands.setTextSelection(1);
      expect(removeLeadingParagraphWhitespace(e)).toBe(false);
      expect(e.state.doc.textContent).toBe("Bonjour");
    } finally { e.destroy(); }
  });

  it("ajoute un vrai paragraphe vide après le bloc courant", () => {
    const e = new Editor({ extensions: [StarterKit, WriterLayout], content: "<p>Premier</p>" });
    try {
      e.commands.setTextSelection(2);
      expect(insertBlankParagraphAfter(e)).toBe(true);
      expect(e.state.doc.childCount).toBe(2);
      expect(e.state.doc.child(1).type.name).toBe("paragraph");
      expect(e.state.doc.child(1).content.size).toBe(0);
    } finally { e.destroy(); }
  });

  it("supprime les paragraphes vides du document sans toucher aux textes", () => {
    const e = new Editor({ extensions: [StarterKit, WriterLayout], content: "<p>Un</p><p></p><p>Deux</p><p> </p>" });
    try {
      expect(removeTopLevelBlankParagraphs(e)).toBe(2);
      expect(e.state.doc.childCount).toBe(2);
      expect(e.state.doc.textContent).toBe("UnDeux");
    } finally { e.destroy(); }
  });

  it("conserve un paragraphe si le document ne contient que des lignes vides", () => {
    const e = new Editor({ extensions: [StarterKit, WriterLayout], content: "<p></p><p> </p>" });
    try {
      expect(removeTopLevelBlankParagraphs(e)).toBe(1);
      expect(e.state.doc.childCount).toBe(1);
      expect(e.state.doc.firstChild?.type.name).toBe("paragraph");
    } finally { e.destroy(); }
  });
});

describe("reprise de numérotation au même niveau", () => {
  it("ignore une liste imbriquée plus proche et reprend la liste sœur précédente", () => {
    const e = new Editor({
      extensions: [StarterKit, WriterLayout],
      content: '<ol><li><p>Un</p></li></ol><ol><li><p>Deux</p><ol start="7"><li><p>Sous-liste</p></li></ol></li></ol><ol><li><p>Trois</p></li></ol>',
    });
    try {
      let textPosition = -1;
      e.state.doc.descendants((node, pos) => {
        if (node.isText && node.text === "Trois") textPosition = pos;
      });
      expect(textPosition).toBeGreaterThan(0);
      e.commands.setTextSelection(textPosition);
      expect(findPreviousSiblingOrderedList(e)).toEqual({ start: 1, count: 1 });
    } finally { e.destroy(); }
  });

  it("ne reprend pas une liste située dans un autre parent", () => {
    const e = new Editor({
      extensions: [StarterKit, WriterLayout],
      content: '<blockquote><ol><li><p>Interne</p></li></ol></blockquote><ol><li><p>Externe</p></li></ol>',
    });
    try {
      let textPosition = -1;
      e.state.doc.descendants((node, pos) => {
        if (node.isText && node.text === "Externe") textPosition = pos;
      });
      e.commands.setTextSelection(textPosition);
      expect(findPreviousSiblingOrderedList(e)).toBeNull();
    } finally { e.destroy(); }
  });
});

describe("casse du texte inspirée de Word", () => {
  it("applique la casse de titre en respectant les accents", () => {
    const e = new Editor({ extensions: [StarterKit], content: "<p>ÉCOLE DE L’ART</p>" });
    try {
      e.commands.setTextSelection({ from: 1, to: e.state.doc.content.size - 1 });
      expect(changeCase(e, "title")).toBe(true);
      expect(e.state.doc.textContent).toBe("École De L’Art");
    } finally { e.destroy(); }
  });
  it("inverse la casse caractère par caractère sans perdre les caractères Unicode", () => {
    const e = new Editor({ extensions: [StarterKit], content: "<p>École Lingála</p>" });
    try {
      e.commands.setTextSelection({ from: 1, to: e.state.doc.content.size - 1 });
      expect(changeCase(e, "toggle")).toBe(true);
      expect(e.state.doc.textContent).toBe("éCOLE lINGÁLA");
    } finally { e.destroy(); }
  });
});
describe("zoom mobile du papier Writer", () => {
  it("ajuste toute la feuille à la largeur disponible à 100 %, marges comprises", async () => {
    const { writerTextFit, writerPageSize, displayZoomToScale } = await import("@/lib/writer-viewport");
    const fit = writerTextFit(360, "Portrait", "Normales", "A4");
    expect(fit.scale).toBeCloseTo(344 / writerPageSize("A4", "Portrait").width, 5);
    expect(fit.scrollLeft).toBe(0);
    expect(writerPageSize("A4", "Portrait").width * displayZoomToScale(100, fit.scale)).toBeCloseTo(344, 5);
  });
  it("conserve l'échelle naturelle sur écran assez large", async () => {
    const { writerTextFit } = await import("@/lib/writer-viewport");
    const fit = writerTextFit(1200, "Portrait", "Normales", "A4");
    expect(fit.scale).toBe(1);
    expect(fit.scrollLeft).toBe(0);
  });
  it("ajuste aussi le format paysage sans couper les bords", async () => {
    const { writerTextFit, writerPageSize } = await import("@/lib/writer-viewport");
    const fit = writerTextFit(360, "Paysage", "Normales", "A4");
    expect(fit.scale).toBeCloseTo(344 / writerPageSize("A4", "Paysage").width, 5);
    expect(fit.scrollLeft).toBe(0);
  });
});

describe("sauts de page PDF Writer", () => {
  it("n’ajoute pas de page vide après un saut final", () => {
    const root = document.createElement("div");
    root.innerHTML = "<p>Texte</p><div class='page-break'></div>  ";
    expect(hasContentAfterPageBreak(Array.from(root.childNodes), 1)).toBe(false);
  });
  it("conserve un saut manuel lorsqu’un contenu suit", () => {
    const root = document.createElement("div");
    root.innerHTML = "<p>Texte</p><div class='page-break'></div><p>Suite</p>";
    expect(hasContentAfterPageBreak(Array.from(root.childNodes), 1)).toBe(true);
  });
  it("ignore les sauts consécutifs finaux sans fabriquer de pages blanches", () => {
    const root = document.createElement("div");
    root.innerHTML = "<p>Texte</p><div class='page-break'></div><div data-type='page-break'></div>";
    expect(hasContentAfterPageBreak(Array.from(root.childNodes), 1)).toBe(false);
    expect(hasContentAfterPageBreak(Array.from(root.childNodes), 2)).toBe(false);
  });
});

describe("images dans les pages PDF Writer", () => {
  it("conserve le ratio et réduit une image trop haute à la zone imprimable", () => {
    const fitted = fitImageToPage(1200, 2400, 600, 900);
    expect(fitted.width).toBe(450);
    expect(fitted.height).toBe(900);
  });
  it("réduit une image trop large sans l'agrandir", () => {
    expect(fitImageToPage(1600, 800, 800, 1000)).toEqual({ width: 800, height: 400 });
    expect(fitImageToPage(320, 160, 800, 1000)).toEqual({ width: 320, height: 160 });
  });
  it("protège les dimensions invalides et les zones imprimables", () => {
    const fitted = fitImageToPage(0, Number.NaN, 0, -1);
    expect(fitted.width).toBeGreaterThan(0);
    expect(fitted.height).toBeGreaterThan(0);
  });
});

describe("pagination des tableaux Writer", () => {
  it("déplace une ligne entière quand elle ne tient plus dans la page", () => {
    const result = calculateTableRowBreaks([20, 10, 25], 100, 70);
    expect(result.breaks).toEqual([{ index: 2, usedBefore: 100 }]);
    expect(result.used).toBe(25);
  });
  it("garde une ligne trop haute entière et commence la suivante sur une nouvelle page", () => {
    const result = calculateTableRowBreaks([120, 20], 100);
    expect(result.breaks).toEqual([{ index: 1, usedBefore: 120 }]);
    expect(result.used).toBe(20);
  });
  it("ignore les hauteurs invalides et protège les limites de page", () => {
    const result = calculateTableRowBreaks([Number.NaN, 40, 40], 100);
    expect(result.breaks).toEqual([]);
    expect(result.used).toBe(80);
  });
});

describe("saut de page avant un paragraphe", () => {
  it("crée une nouvelle page uniquement si le paragraphe n’est pas déjà en haut", () => {
    expect(shouldStartNewPageBeforeBlock(180, true)).toBe(true);
    expect(shouldStartNewPageBeforeBlock(0, true)).toBe(false);
    expect(shouldStartNewPageBeforeBlock(180, false)).toBe(false);
  });
});

describe("commandes Writer persistantes", () => {
  it("enregistre l’interligne et l’espacement sur le paragraphe sélectionné", () => {
    const e = make(); e.commands.setTextSelection(3);
    setParagraphLayout(e, { paragraphLine: "2", paragraphSpacing: "12pt" });
    expect(e.getJSON().content?.[0]?.attrs?.["paragraphLine"]).toBe("2");
    expect(e.getHTML()).toContain("margin-bottom: 12pt");
  });
  it("enregistre et restaure la liaison avec le paragraphe suivant", () => {
    const e = make(); e.commands.setTextSelection(3);
    expect(setParagraphLayout(e, { keepWithNext: true })).toBe(true);
    expect(e.getJSON().content?.[0]?.attrs?.["keepWithNext"]).toBe(true);
    expect(e.getHTML()).toContain('data-keep-next="true"');
    e.commands.setContent(e.getHTML());
    expect(e.getJSON().content?.[0]?.attrs?.["keepWithNext"]).toBe(true);
  });
  it("conserve les tabulations, le contrôle veuves/orphelines et le saut avant", () => {
    const e = make(); e.commands.setTextSelection(3);
    expect(setParagraphLayout(e, { paragraphTabSize: "2.5cm", widowControl: false, pageBreakBefore: true })).toBe(true);
    const attrs = e.getJSON().content?.[0]?.attrs;
    expect(attrs?.["paragraphTabSize"]).toBe("2.5cm");
    expect(attrs?.["widowControl"]).toBe(false);
    expect(attrs?.["pageBreakBefore"]).toBe(true);
    const html = e.getHTML();
    expect(html).toContain("data-tab-size=\"2.5cm\"");
    expect(html).toContain("data-widow-control=\"false\"");
    expect(html).toContain("data-page-break-before=\"true\"");
    e.commands.setContent(html);
    const restored = e.getJSON().content?.[0]?.attrs;
    expect(restored?.["paragraphTabSize"]).toBe("2.5cm");
    expect(restored?.["widowControl"]).toBe(false);
    expect(restored?.["pageBreakBefore"]).toBe(true);
  });

  it("ne signale pas un espacement déjà identique comme une nouvelle modification", () => {
    const e = make(); e.commands.setTextSelection(3);
    expect(setParagraphLayout(e, { paragraphSpacing: "8pt" })).toBe(true);
    expect(setParagraphLayout(e, { paragraphSpacing: "8pt" })).toBe(false);
    expect(setParagraphLayout(e, { paragraphSpacing: "0pt" })).toBe(true);
    expect(e.getJSON().content?.[0]?.attrs?.["paragraphSpacing"]).toBe("0pt");
  });
  it("ne change la casse que de la sélection", () => {
    const e = make(); e.commands.setTextSelection({ from: 1, to: 8 });
    changeCase(e, "upper"); expect(e.getText()).toBe("BONJOUR Bersa");
  });
  it("numérote les notes 1, 2, 3 et renumérote après suppression", () => {
    const e = make(); e.commands.focus("end");
    insertFootnote(e, "A"); insertFootnote(e, "B"); insertFootnote(e, "C");
    expect(collectFootnotes(e).map(x => x.number)).toEqual([1, 2, 3]);
    const first = collectFootnotes(e)[0]; if (!first) throw new Error("Note absente");
    deleteFootnote(e, first.pos);
    expect(collectFootnotes(e).map(x => [x.number, x.note])).toEqual([[1, "B"], [2, "C"]]);
  });
  it("convertit les anciens interlignes BERSA en valeurs Word réelles", () => {
    expect(normalizeLegacyLineSpacing("1.5")).toBe("1");
    expect(normalizeLegacyLineSpacing("2.25")).toBe("1.5");
    expect(normalizeLegacyLineSpacing("3")).toBe("2");
    expect(normalizeLegacyLineSpacing("1.2")).toBe("1.15");
  });
  it("calcule la pagination et le déplacement de page pour les formats A5, Legal et paysage", () => {
    expect(pageGeometry(559, false, "A5").height).toBeCloseTo(559 * 210 / 148, 3);
    expect(pageGeometry(816, false, "Legal").height).toBeCloseTo(1344, 0);
    expect(pageGeometry(794, false, "A4").stride).toBeCloseTo(1138.9, 0);
    expect(pageGeometry(794, false, "A5").stride).toBeCloseTo(794 * 210 / 148 + 16, 3);
    expect(pageGeometry(1123, true, "A4").stride).toBeCloseTo(794 + 16, 0);
  });
  it("respecte les dimensions physiques des quinze formats en portrait et paysage", () => {
    const formats = ([
      ["A4", 210, 297], ["A5", 148, 210], ["A6", 105, 148], ["A3", 297, 420],
      ["B4", 257, 364], ["B5", 182, 257], ["B4ISO", 250, 353],
      ["Letter", 215.9, 279.4], ["Legal", 215.9, 355.6], ["Executive", 184.15, 266.7],
      ["Statement", 139.7, 215.9], ["Tabloid", 279.4, 431.8], ["Folio", 215.9, 330.2],
      ["Quarto", 215, 275], ["10x14", 254, 355.6],
    ] as const).map(([format, widthMm, heightMm]) => [format, widthMm * 96 / 25.4, heightMm * 96 / 25.4] as const);
    for (const [format, width, height] of formats) {
      expect(pageGeometry(width, false, format).height).toBeCloseTo(height, 0);
      expect(pageGeometry(height, true, format).height).toBeCloseTo(width, 0);
      expect(pageGeometry(width, false, format).stride).toBeCloseTo(height + 16, 0);
    }
  });
  it("conserve la langue de correction dans les paramètres du document", () => {
    const saved = attachLayout("<p>Bonjour</p>", { version: 2, spellcheck: true, spellcheckLanguage: "ln" });
    const restored = extractLayout(saved);
    expect(restored.html).toBe("<p>Bonjour</p>");
    expect(restored.layout?.spellcheckLanguage).toBe("ln");
  });
  it("conserve les variantes de colonnes dans les métadonnées du document", () => {
    const saved = attachLayout("<p>Texte</p>", {
      version: 2,
      columns: 8,
      columnGap: 32,
      columnSeparator: true,
    });
    const restored = extractLayout(saved);
    expect(restored.layout).toMatchObject({
      columns: 8,
      columnGap: 32,
      columnSeparator: true,
    });
  });
  it("conserve les en-têtes et pieds des pages paires dans les métadonnées", () => {
    const saved = attachLayout("<p>Bonjour</p>", {
      version: 2,
      differentOddEvenPages: true,
      evenHeaderText: "En-tête pair",
      evenFooterText: "Pied pair",
    });
    const restored = extractLayout(saved);
    expect(restored.layout).toMatchObject({
      differentOddEvenPages: true,
      evenHeaderText: "En-tête pair",
      evenFooterText: "Pied pair",
    });
  });
  it("conserve le signet dans la structure sauvegardée", () => {
    const e = make(); e.commands.setTextSelection({ from: 1, to: 8 }); e.commands.setMark("bookmark", { name: "Début" });
    expect(e.getHTML()).toContain('data-bookmark="Début"');
  });
  it("restaure le texte et le numéro des notes depuis un document sauvegardé", () => {
    const e = make(); insertFootnote(e, "Source conservée");
    const html = e.getHTML(); e.commands.setContent(html);
    expect(collectFootnotes(e).map(item => [item.number, item.note])).toEqual([[1, "Source conservée"]]);
  });
  it("utilise la même hauteur et un intercalaire de 16px pour chaque page mobile", () => {
    expect(pageGeometry(360).height).toBeCloseTo(509.14, 1);
    expect(pageGeometry(794).height).toBeCloseTo(1122.9, 0);
    expect(pageGeometry(1123, true).height).toBeCloseTo(794, 0);
    expect(formatPageNumber(4, "roman")).toBe("iv");
    expect(formatPageNumber(14, "roman")).toBe("xiv");
    expect(formatPageNumber(7, "arabic")).toBe("7");
  });
});

describe("distances d'en-tête et de pied Writer", () => {
  it("convertit correctement les unités physiques dans une géométrie commune", () => {
    expect(distanceToPixels("1.25cm")).toBeCloseTo(47.24, 1);
    expect(distanceToPixels("12.5mm")).toBeCloseTo(47.24, 1);
    expect(distanceToPixels("0.5in")).toBe(48);
    expect(distanceToPixels("48px")).toBe(48);
  });
});


describe("marges physiques communes à toutes les sorties Writer", () => {
  it("utilise les mêmes mesures pour l'écran, le PDF et Word", () => {
    expect(writerMarginPixels("Normales")).toBe(96);
    expect(writerMarginPixels("Étroites")).toBe(48);
    expect(writerMarginPixels("Larges")).toBeCloseTo(132.288, 3);
  });
});


describe("réservation des zones d'en-tête et de pied", () => {
  it("libère la zone basse jusqu'au dégagement réel du pied sans chevauchement", () => {
    const normal = writerPageReserves(96, "1.25cm", "1.25cm");
    expect(normal.top).toBe(96);
    expect(normal.bottom).toBe(96);
    const close = writerPageReserves(96, "2.5cm", "2cm");
    expect(close.top).toBeCloseTo(124.488, 2);
    expect(close.bottom).toBeCloseTo(105.591, 2);
  });
  it("ne réduit jamais la marge basse quand le pied est proche du bord", () => {
    expect(writerPageReserves(96, "1.25cm", "0.5cm", 30, 30).bottom).toBe(96);
    expect(writerPageReserves(48, "1.25cm", "0.5cm", 30, 30).bottom).toBeCloseTo(48.898, 2);
  });
  it("augmente la réserve uniquement si le pied exige plus que la marge", () => {
    expect(writerPageReserves(96, "1.25cm", "2.5cm", 30, 60).bottom).toBeCloseTo(154.488, 2);
  });
  it("garde des réserves finies si la mesure de hauteur d'un en-tête ou pied est invalide", () => {
    const reserves = writerPageReserves(48, "1.25cm", "1.25cm", Number.NaN, Number.POSITIVE_INFINITY);
    expect(Number.isFinite(reserves.top)).toBe(true);
    expect(Number.isFinite(reserves.bottom)).toBe(true);
    expect(reserves.top).toBeCloseTo(77.244, 2);
    expect(reserves.bottom).toBeCloseTo(77.244, 2);
  });
  it("convertit les distances en unités Word", () => {
    expect(distanceToTwips("2cm")).toBe(1134);
    expect(distanceToTwips("1.5cm")).toBe(851);
    expect(distanceToTwips("0.5in")).toBe(720);
  });
  it("normalise les formats et valeurs de colonnes invalides sans casser l'export", () => {
    const section = JSON.parse(buildWriterSectionLayout({
      format: "toString",
      orientation: "Portrait",
      columns: Number.POSITIVE_INFINITY,
      columnGap: 0,
    }));
    expect(section).toMatchObject({
      width: 11906,
      height: 16838,
      columns: 1,
      columnSpace: 120,
    });
  });

  it("conserve les dimensions exactes d'un papier Word personnalisé à l'export", () => {
    const section = JSON.parse(buildWriterSectionLayout({
      format: "A4",
      orientation: "Portrait",
      pageWidthPx: 13000 / 15,
      pageHeightPx: 19000 / 15,
    }));
    expect(section).toMatchObject({ width: 13000, height: 19000, orientation: "portrait" });
  });

  it("transmet les quatre marges asymétriques au format Word en twips", () => {
    const section = JSON.parse(buildWriterSectionLayout({
      format: "A4",
      orientation: "Portrait",
      pageInsets: { top: 48, right: 24, bottom: 72, left: 36 },
    }));
    expect(section).toMatchObject({ top: 720, right: 360, bottom: 1080, left: 540 });
  });

  it("borne le nombre de colonnes aux limites prises en charge", () => {
    const section = JSON.parse(buildWriterSectionLayout({
      format: "A4",
      columns: 99,
      columnGap: 500,
    }));
    expect(section.columns).toBe(12);
    expect(section.columnSpace).toBe(1080);
  });

  it("fige les dimensions, marges et colonnes courantes dans un saut de section", () => {
    const section = JSON.parse(buildWriterSectionLayout({
      format: "A4",
      orientation: "Paysage",
      margin: "Étroites",
      columns: 3,
      columnGap: 20,
      columnSeparator: true,
      headerDistance: "0.5in",
      footerDistance: "1cm",
      differentFirstPage: true,
    }));
    expect(section).toMatchObject({
      type: "nextPage",
      width: 16838,
      height: 11906,
      orientation: "landscape",
      top: 720,
      right: 720,
      bottom: 720,
      left: 720,
      header: 720,
      footer: 567,
      columns: 3,
      columnSpace: 300,
      columnSeparator: "1",
      columnEqualWidth: "1",
      titlePage: true,
    });
  });
});


describe("contraste du papier Writer", () => {
  it("choisit une encre lisible pour les couleurs claires et foncées", () => {
    expect(writerInkForColor("#ffffff")).toBe("#111827");
    expect(writerInkForColor("#1f2937")).toBe("#f8fafc");
    expect(writerInkForColor("#9ca3af")).toBe("#111827");
    expect(writerInkForColor("#abc")).toBe("#111827");
  });
});


describe("conservation des blocs typographiques", () => {
  it("déplace un titre ou un paragraphe lié quand le groupe tient sur la page suivante", () => {
    expect(shouldMoveKeptGroup(700, 250, 900)).toBe(true);
    expect(shouldMoveKeptGroup(700, 250, 800)).toBe(true);
    expect(shouldMoveKeptGroup(0, 250, 900)).toBe(false);
    expect(shouldMoveKeptGroup(700, 950, 900)).toBe(false);
  });
});


describe("comptabilisation des blocs déplacés entre pages", () => {
  it("compte le titre déplacé avant de mesurer son paragraphe suivant", async () => {
    const { resolveWriterKeptBlockPlacement } = await import("@/lib/editor-pagination");
    expect(resolveWriterKeptBlockPlacement(760, 90, 900, {
      keepWithNext: true, hasNext: true, nextBlockHeight: 140,
    })).toEqual({ moveToNextPage: true, usedAfter: 90 });
  });

  it("compte un bloc indivisible déplacé sur la page d'arrivée", async () => {
    const { resolveWriterKeptBlockPlacement } = await import("@/lib/editor-pagination");
    expect(resolveWriterKeptBlockPlacement(820, 160, 900, { keepTogether: true }))
      .toEqual({ moveToNextPage: true, usedAfter: 160 });
  });

  it("ne déplace pas un bloc qui tient dans l'espace restant", async () => {
    const { resolveWriterKeptBlockPlacement } = await import("@/lib/editor-pagination");
    expect(resolveWriterKeptBlockPlacement(100, 160, 900, { keepTogether: true }))
      .toEqual({ moveToNextPage: false, usedAfter: 260 });
  });

  it("garde le comportement de repli si le groupe lié entier ne tient pas sur une page vide", async () => {
    const { resolveWriterKeptBlockPlacement } = await import("@/lib/editor-pagination");
    expect(resolveWriterKeptBlockPlacement(820, 850, 900, {
      keepWithNext: true, hasNext: true, nextBlockHeight: 100, keepTogether: true,
    })).toEqual({ moveToNextPage: true, usedAfter: 850 });
  });
});


describe("paramètres de page unifiés", () => {
  it("normalise les dimensions et les paramètres importés sans perdre les métadonnées inconnues", () => {
    const settings = normalizeWriterPageSettings({
      format: "A5", orientation: "landscape", columns: 99, columnGap: 500,
      pageInsets: { top: 48, right: 36, bottom: 48, left: 36 },
      pageColor: "#fff", pageBorder: true, unknownOfficeFlag: "preserved",
    }, { format: "A4", orientation: "Portrait" });
    expect(settings).toMatchObject({
      format: "A5", orientation: "Paysage", columns: 12, columnGap: 72,
      pageInsets: { top: 48, right: 36, bottom: 48, left: 36 },
      pageColor: "#fff", pageBorder: true, unknownOfficeFlag: "preserved",
    });
  });

  it("neutralise les valeurs dangereuses ou incohérentes sans casser les autres réglages", () => {
    const settings = normalizeWriterPageSettings({
      format: "A0-injected", orientation: "sideways", columns: "NaN", columnGap: -10,
      pageInsets: { top: -50, right: 30, bottom: 30, left: 30 },
      fontFamily: "url(javascript:alert(1))", fontSize: "calc(100% + 1px)",
      headerDistance: "expression(alert(1))", pageColor: "url(http://bad)",
      pageBorder: true,
    });
    expect(settings).toMatchObject({ format: "A4", orientation: "Portrait", columns: 1, columnGap: 24, pageBorder: true });
    expect(settings).toMatchObject({ pageInsets: { top: 0, right: 30, bottom: 30, left: 30 } });
    expect(settings).not.toHaveProperty("fontFamily");
    expect(settings).not.toHaveProperty("fontSize");
    expect(settings).not.toHaveProperty("headerDistance");
    expect(settings).not.toHaveProperty("pageColor");
  });

  it("préserve exactement les marges importées même si elles ne laissent aucune zone utile", () => {
    const requested = { top: 2000, right: 1800, bottom: 1900, left: 1700 };
    const portrait = normalizeWriterPageSettings({
      format: "A6", orientation: "Portrait", pageInsets: requested,
    });
    const landscape = normalizeWriterPageSettings({
      format: "A6", orientation: "Paysage", pageInsets: requested,
    });
    expect(portrait["pageInsets"]).toEqual(requested);
    expect(landscape["pageInsets"]).toEqual(requested);
  });

  it("exporte sans réduction les marges dont la somme dépasse la zone imprimable", () => {
    const requested = { top: 1800, right: 1400, bottom: 1700, left: 1300 };
    const section = JSON.parse(buildWriterSectionLayout({
      format: "A6", orientation: "Portrait", pageInsets: requested,
    }));
    expect(section).toMatchObject({
      top: 27000, right: 21000, bottom: 25500, left: 19500,
    });
  });

  it("ne plafonne pas les marges physiques importées au-delà de 2000 px", () => {
    const requested = { top: 2400, right: 2200, bottom: 2600, left: 2100 };
    const settings = normalizeWriterPageSettings({
      format: "A4", orientation: "Portrait", pageInsets: requested,
    });
    expect(settings["pageInsets"]).toEqual(requested);
  });

  it("préserve une marge asymétrique supérieure à 40 % sans la rabattre", () => {
    const settings = normalizeWriterPageSettings({
      format: "A4", orientation: "Portrait",
      pageInsets: { top: 48, right: 24, bottom: 72, left: 400 },
    });
    expect(settings["pageInsets"]).toMatchObject({ top: 48, right: 24, bottom: 72, left: 400 });
    const section = JSON.parse(buildWriterSectionLayout({
      format: "A4", orientation: "Portrait",
      pageInsets: settings["pageInsets"] as { top: number; right: number; bottom: number; left: number },
    }));
    expect(section.left).toBe(6000);
    expect(section.right).toBe(360);
  });

  it("utilise les réglages propres à chaque section avant les valeurs de secours", () => {
    const settings = normalizeWriterPageSettings(
      { format: "Letter", orientation: "Paysage", columns: 2, pageColor: "#fefefe" },
      { format: "A4", orientation: "Portrait", columns: 1, pageColor: "#ffffff" },
    );
    expect(settings).toMatchObject({ format: "Letter", orientation: "Paysage", columns: 2, pageColor: "#fefefe" });
  });
});
