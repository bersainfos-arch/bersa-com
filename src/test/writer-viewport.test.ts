import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { writerTextFit, writerPageSize, writerPaperLayoutWidth, writerRulerCentimeterCount, scaleToDisplayZoom, displayZoomToScale, writerLineSpacing, writerPageGeometry, writerPageMarkerScrollTop, resetWriterViewportToFirstPage, writerViewportFit, writerMinimumDisplayZoom, WRITER_PAPER_FORMATS, WRITER_PAPER_DIMENSIONS_MM, WRITER_PAPER_DIMENSIONS_TWIPS, writerPaperLabel } from "@/lib/writer-viewport";

it.each([360, 390, 430])("fits the complete paper at 100% display zoom on %ipx", width => {
  const fit = writerTextFit(width, "Portrait", "Normales");
  expect(fit.pageWidth * fit.scale).toBeCloseTo(width - 16);
  expect(fit.scrollLeft).toBe(0);
  expect(scaleToDisplayZoom(fit.scale, fit.scale)).toBe(100);
  expect(displayZoomToScale(100, fit.scale)).toBeCloseTo(fit.scale);
});
it.each(["Normales", "Étroites", "Larges"] as const)("fits landscape paper with %s margins without modifying them", margin => {
  const fit = writerTextFit(430, "Paysage", margin);
  expect(fit.pageWidth).toBeCloseTo(297 * 96 / 25.4);
  expect(fit.pageWidth * fit.scale).toBeCloseTo(414);
  expect(fit.scrollLeft).toBe(0);
});

import { writerTextFit as fit55 } from "@/lib/writer-viewport";
test("téléphone large : lecture agrandie sans modifier le papier", () => {
  expect(fit55(480, "Portrait", "Normales").pageWidth).toBeCloseTo(210 * 96 / 25.4);
  expect(fit55(480, "Portrait", "Normales").scale).toBeGreaterThan(0.55);
});
test("téléphone 360 px : le texte reste entièrement visible", () => {
  const fit = fit55(360, "Portrait", "Normales");
  expect((210 * 96 / 25.4) * fit.scale).toBeCloseTo(344);
  expect(fit.scrollLeft).toBe(0);
});
it.each([1, 1.15, 1.5, 2, 3])("preserves the actual Word line spacing %s", value => expect(writerLineSpacing(value)).toBe(value));

it("calcule la largeur commune à partir de toutes les feuilles importées", () => {
  expect(writerPaperLayoutWidth([559, 794, 612])).toBe(794);
  expect(writerPaperLayoutWidth([559, 559])).toBe(559);
  expect(writerPaperLayoutWidth([Number.NaN, -1])).toBe(794);
});
it("relie le conteneur du texte à la largeur commune des surfaces de page", () => {
  const css = readFileSync("src/styles.css", "utf8");
  expect(css).toContain("width: var(--writer-paper-layout-width, var(--writer-page-width, 794px)) !important;");
  expect(css).toContain("flex: 0 0 var(--writer-paper-layout-width, var(--writer-page-width, 794px)) !important;");
});
it.each(WRITER_PAPER_FORMATS.map(format => [format, WRITER_PAPER_DIMENSIONS_MM[format][0] * 96 / 25.4, WRITER_PAPER_DIMENSIONS_MM[format][1] * 96 / 25.4] as const))("uses the real %s paper dimensions", (format, width, height) => {
  expect(writerPageSize(format, "Portrait")).toEqual({ width, height });
  expect(writerPageSize(format, "Paysage")).toEqual({ width: height, height: width });
});
it("fits non-A4 paper without changing the physical margins", () => {
  const fit = writerTextFit(390, "Portrait", "Normales", "A5");
  expect(fit.pageWidth).toBeCloseTo(148 * 96 / 25.4);
  expect(fit.padding).toBeCloseTo(794 * 0.1189);
});
it.each(WRITER_PAPER_FORMATS)("derives one fixed content geometry for %s", format => {
  const geometry = writerPageGeometry(format, "Portrait", { top: 80, right: 60, bottom: 90, left: 60 });
  const paper = writerPageSize(format, "Portrait");
  expect(paper.width).toBeCloseTo(paper.height * (WRITER_PAPER_DIMENSIONS_MM[format][0] / WRITER_PAPER_DIMENSIONS_MM[format][1]));
  expect(geometry).toMatchObject({
    width: paper.width, height: paper.height, top: 80, right: 60, bottom: 90, left: 60,
    contentWidth: paper.width - 120, contentHeight: paper.height - 170,
  });
});
it("does not invent a text area when physical margins consume the whole sheet", () => {
  const geometry = writerPageGeometry("A6", "Portrait", {
    top: 900, right: 500, bottom: 900, left: 500,
  });
  expect(geometry.contentWidth).toBe(0);
  expect(geometry.contentHeight).toBe(0);
  expect(geometry.top).toBe(900);
  expect(geometry.right).toBe(500);
  expect(geometry.bottom).toBe(900);
  expect(geometry.left).toBe(500);
});

it("keeps page geometry identical when the display is rotated to landscape", () => {
  const portrait = writerPageGeometry("A4", "Portrait");
  const landscape = writerPageGeometry("A4", "Paysage");
  expect(landscape.width).toBe(portrait.height);
  expect(landscape.height).toBe(portrait.width);
});

it("uses the same 25.4 mm default margins as the editable Writer paper and PDF export", () => {
  const geometry = writerPageGeometry("A4", "Portrait");
  const margin = 96;
  expect(geometry).toMatchObject({ top: margin, right: margin, bottom: margin, left: margin });
  expect(geometry.contentWidth).toBeCloseTo(210 * 96 / 25.4 - margin * 2);
  expect(geometry.contentHeight).toBeCloseTo(297 * 96 / 25.4 - margin * 2);
});


describe("graduations de la règle selon la zone de texte réelle", () => {
  it.each([
    ["A4 normal", 794, 96, 15],
    ["A4 étroit", 794, 48, 18],
    ["A4 large", 794, 132.288, 14],
    ["A5 normal", 559, 96, 9],
    ["A4 paysage normal", 1123, 96, 24],
  ] as const)("mesure les centimètres utiles pour %s", (_label, width, margin, expected) => {
    expect(writerRulerCentimeterCount(width, margin)).toBe(expected);
  });
});


describe("zoom papier protégé", () => {
  it("borne le zoom tactile à la même plage 20–400 % que les commandes", () => {
    expect(scaleToDisplayZoom(0.435 * 0.1, 0.435)).toBe(20);
    expect(scaleToDisplayZoom(0.435 * 8, 0.435)).toBe(400);
    expect(displayZoomToScale(20, 0.435)).toBeCloseTo(0.087);
    expect(displayZoomToScale(400, 0.435)).toBeCloseTo(1.74);
  });

  it("ignore les valeurs de zoom non numériques ou non positives", () => {
    expect(scaleToDisplayZoom(Number.NaN, 0.435)).toBe(100);
    expect(displayZoomToScale(Number.NaN, 0.435)).toBeCloseTo(0.435);
    expect(displayZoomToScale(900, 0.435)).toBeCloseTo(1.74);
  });

  it("conserve les dimensions physiques de chaque format quel que soit le zoom", () => {
    for (const format of WRITER_PAPER_FORMATS) {
      const before = writerPageSize(format, "Portrait");
      for (const percent of [20, 50, 100, 200, 400]) {
        displayZoomToScale(percent, 0.435);
        expect(writerPageSize(format, "Portrait")).toEqual(before);
      }
    }
  });
});

describe("zoom minimum adapté à la largeur du téléphone", () => {
  it.each([320, 360, 390, 430])("empêche une feuille A4 portrait de devenir plus étroite que la zone écran sur %ipx", width => {
    const fit = writerViewportFit(width, 700, "Portrait", "A4", "page");
    const minimum = writerMinimumDisplayZoom(width, "Portrait", "A4", fit.scale);
    const actualScale = displayZoomToScale(minimum, fit.scale);
    expect(writerPageSize("A4", "Portrait").width * actualScale).toBeGreaterThanOrEqual(width - 16);
  });
  it("adapte le minimum au format et à l’orientation", () => {
    expect(writerMinimumDisplayZoom(390, "Portrait", "A4", 0.3)).toBeGreaterThan(writerMinimumDisplayZoom(390, "Paysage", "A4", 0.3));
  });
});

it("interdit de réduire le papier sous sa taille ajustée entre les barres fixes", () => {
  expect(writerMinimumDisplayZoom(390, "Portrait", "A4", 0.3, 16, "page")).toBe(100);
  expect(writerMinimumDisplayZoom(390, "Portrait", "A4", 0.3, 16, "auto")).toBeGreaterThanOrEqual(20);
});

describe("modes d'ajustement de la feuille", () => {
  it("ajuste la page sur les deux axes sans dépasser la zone visible", async () => {
    const { writerViewportFit } = await import("@/lib/writer-viewport");
    const fit = writerViewportFit(390, 500, "Portrait", "A4", "page");
    expect(fit.scale).toBeCloseTo(Math.min(374 / fit.pageWidth, 492 / fit.pageHeight));
    expect(fit.pageWidth * fit.scale).toBeLessThanOrEqual(374);
    expect(fit.pageHeight * fit.scale).toBeLessThanOrEqual(492);
  });
  it("ajuste la largeur sans être limité par la hauteur visible", async () => {
    const { writerViewportFit } = await import("@/lib/writer-viewport");
    const fit = writerViewportFit(390, 500, "Portrait", "A4", "width");
    expect(fit.scale).toBeCloseTo(374 / fit.pageWidth);
    expect(fit.scale).toBeGreaterThan(writerViewportFit(390, 500, "Portrait", "A4", "page").scale);
  });
  it("conserve le mode auto historique sur téléphone", async () => {
    const { writerViewportFit } = await import("@/lib/writer-viewport");
    const fit = writerViewportFit(390, 500, "Portrait", "A4", "auto");
    expect(fit.scale).toBeCloseTo(374 / fit.pageWidth);
  });
});


describe("navigation réelle entre les pages", () => {
  it("place le haut de la page suivante après le marqueur de pagination dans le bureau", () => {
    expect(writerPageMarkerScrollTop(420, 610, 80)).toBe(950);
  });
  it("calcule le défilement de la fenêtre sans conteneur interne", () => {
    expect(writerPageMarkerScrollTop(300, 740)).toBe(1040);
  });
  it("neutralise les mesures non numériques sans produire de défilement négatif", () => {
    expect(writerPageMarkerScrollTop(Number.NaN, Number.NaN, Number.NaN)).toBe(0);
    expect(writerPageMarkerScrollTop(10, 20, 100)).toBe(0);
  });
});

describe("ajustement du papier sur les formats et orientations", () => {
  it.each(WRITER_PAPER_FORMATS)(
    "Ajuster à la page respecte largeur et hauteur en portrait pour %s", format => {
      const fit = writerViewportFit(360, 640, "Portrait", format, "page");
      expect(fit.pageWidth * fit.scale).toBeLessThanOrEqual(fit.availableWidth + 0.001);
      expect(fit.pageHeight * fit.scale).toBeLessThanOrEqual(fit.availableHeight + 0.001);
    },
  );
  it.each(["A4", "A5", "B5", "Letter", "A3", "Legal"] as const)(
    "Ajuster à la page respecte largeur et hauteur en paysage pour %s", format => {
      const fit = writerViewportFit(360, 640, "Paysage", format, "page");
      expect(fit.pageWidth * fit.scale).toBeLessThanOrEqual(fit.availableWidth + 0.001);
      expect(fit.pageHeight * fit.scale).toBeLessThanOrEqual(fit.availableHeight + 0.001);
    },
  );
  it("Ajuster largeur privilégie la largeur sur une zone large", () => {
    const fit = writerViewportFit(1440, 900, "Portrait", "A4", "width");
    expect(fit.pageWidth * fit.scale).toBeCloseTo(fit.availableWidth);
    expect(fit.scale).toBeGreaterThan(1);
  });
});

describe("formats de papier Office et dimensions canoniques", () => {
  it("expose les formats bureautiques avec dimensions physiques et Word exactes", () => {
    expect(WRITER_PAPER_FORMATS).toEqual(["A4", "A5", "A6", "A3", "B4", "B5", "B4ISO", "Letter", "Legal", "Executive", "Statement", "Tabloid", "Folio", "Quarto", "10x14"]);
    expect(WRITER_PAPER_DIMENSIONS_MM.A6).toEqual([105, 148]);
    expect(WRITER_PAPER_DIMENSIONS_MM.B4).toEqual([257, 364]);
    expect(WRITER_PAPER_DIMENSIONS_MM.B5).toEqual([182, 257]);
    expect(WRITER_PAPER_DIMENSIONS_MM.B4ISO).toEqual([250, 353]);
    expect(WRITER_PAPER_DIMENSIONS_MM.Folio).toEqual([215.9, 330.2]);
    expect(WRITER_PAPER_DIMENSIONS_MM.Quarto).toEqual([215, 275]);
    expect(WRITER_PAPER_DIMENSIONS_MM["10x14"]).toEqual([254, 355.6]);
    expect(WRITER_PAPER_DIMENSIONS_TWIPS.Executive).toEqual([10440, 15120]);
    expect(WRITER_PAPER_DIMENSIONS_TWIPS.Tabloid).toEqual([15840, 24480]);
  });
  it("affiche les dimensions physiques exactes en millimètres et les noms français", () => {
    expect(writerPaperLabel("A4")).toBe("A4 (210 × 297 mm)");
    expect(writerPaperLabel("B4")).toBe("B4 JIS (257 × 364 mm)");
    expect(writerPaperLabel("B5")).toBe("B5 JIS (182 × 257 mm)");
    expect(writerPaperLabel("B4ISO")).toBe("B4 ISO (250 × 353 mm)");
    expect(writerPaperLabel("Folio")).toBe("Folio US (215,9 × 330,2 mm)");
    expect(writerPaperLabel("Letter")).toBe("Lettre US (215,9 × 279,4 mm)");
    expect(writerPaperLabel("Legal")).toBe("Légal US (215,9 × 355,6 mm)");
    expect(writerPaperLabel("Tabloid")).toBe("Tabloïd US (279,4 × 431,8 mm)");
    for (const format of WRITER_PAPER_FORMATS) {
      const [widthMm, heightMm] = WRITER_PAPER_DIMENSIONS_MM[format];
      const [widthTwips, heightTwips] = WRITER_PAPER_DIMENSIONS_TWIPS[format];
      expect(widthTwips * 25.4 / 1440).toBeCloseTo(widthMm, 1);
      expect(heightTwips * 25.4 / 1440).toBeCloseTo(heightMm, 1);
    }
  });
});


describe("règles d’impression des formats papier Writer", () => {
  it("déclare une page CSS portrait et paysage pour chaque format proposé", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    const formats = ["A4", "A5", "A6", "A3", "B4", "B5", "B4ISO", "Letter", "Legal", "Executive", "Statement", "Tabloid", "Folio", "Quarto", "10x14"];
    for (const format of formats) {
      const slug = format.toLowerCase();
      expect(styles).toContain(`.format-${format}.orientation-Portrait`);
      expect(styles).toContain(`.format-${format}.orientation-Paysage`);
      expect(styles).toContain(`@page bersa-${slug}-portrait`);
      expect(styles).toContain(`@page bersa-${slug}-landscape`);
    }
  });
});

it("restarts a newly loaded document at the first page", () => {
  const desk = { scrollTop: 1840, scrollLeft: 96 };
  resetWriterViewportToFirstPage(desk);
  expect(desk).toEqual({ scrollTop: 0, scrollLeft: 0 });
  expect(() => resetWriterViewportToFirstPage(null)).not.toThrow();
});
