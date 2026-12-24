import { expect, it } from "vitest";
import { writerTextFit, writerPageSize, writerRulerCentimeterCount, scaleToDisplayZoom, displayZoomToScale, writerLineSpacing, writerPageGeometry } from "@/lib/writer-viewport";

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

it.each([
  ["A4", 210 * 96 / 25.4, 297 * 96 / 25.4], ["A5", 148 * 96 / 25.4, 210 * 96 / 25.4], ["B5", 176 * 96 / 25.4, 250 * 96 / 25.4], ["Letter", 8.5 * 96, 11 * 96], ["A3", 297 * 96 / 25.4, 420 * 96 / 25.4], ["Legal", 8.5 * 96, 14 * 96],
] as const)("uses the real %s paper dimensions", (format, width, height) => {
  expect(writerPageSize(format, "Portrait")).toEqual({ width, height });
  expect(writerPageSize(format, "Paysage")).toEqual({ width: height, height: width });
});
it("fits non-A4 paper without changing the physical margins", () => {
  const fit = writerTextFit(390, "Portrait", "Normales", "A5");
  expect(fit.pageWidth).toBeCloseTo(148 * 96 / 25.4);
  expect(fit.padding).toBeCloseTo(794 * 0.1189);
});
it.each(["A4", "A5", "B5", "Letter", "A3", "Legal"] as const)("derives one fixed content geometry for %s", format => {
  const geometry = writerPageGeometry(format, "Portrait", { top: 80, right: 60, bottom: 90, left: 60 });
  const paper = writerPageSize(format, "Portrait");
  expect(paper.width).toBeCloseTo(paper.height * ({ A4: 210 / 297, A5: 148 / 210, B5: 176 / 250, Letter: 8.5 / 11, A3: 297 / 420, Legal: 8.5 / 14 }[format]));
  expect(geometry).toMatchObject({
    width: paper.width, height: paper.height, top: 80, right: 60, bottom: 90, left: 60,
    contentWidth: paper.width - 120, contentHeight: paper.height - 170,
  });
});
it("keeps page geometry identical when the display is rotated to landscape", () => {
  const portrait = writerPageGeometry("A4", "Portrait");
  const landscape = writerPageGeometry("A4", "Paysage");
  expect(landscape.width).toBe(portrait.height);
  expect(landscape.height).toBe(portrait.width);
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
    for (const format of ["A4", "A5", "B5", "Letter", "A3", "Legal"] as const) {
      const before = writerPageSize(format, "Portrait");
      for (const percent of [20, 50, 100, 200, 400]) {
        displayZoomToScale(percent, 0.435);
        expect(writerPageSize(format, "Portrait")).toEqual(before);
      }
    }
  });
});

describe("modes d'ajustement de la feuille", () => {
  it("ajuste la page sur les deux axes sans dépasser la zone visible", async () => {
    const { writerViewportFit } = await import("@/lib/writer-viewport");
    const fit = writerViewportFit(390, 500, "Portrait", "A4", "page");
    expect(fit.scale).toBeCloseTo(Math.min(374 / fit.pageWidth, 476 / fit.pageHeight));
    expect(fit.pageWidth * fit.scale).toBeLessThanOrEqual(374);
    expect(fit.pageHeight * fit.scale).toBeLessThanOrEqual(476);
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
