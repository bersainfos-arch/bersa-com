import { expect, it } from "vitest";
import { writerTextFit, writerPageSize, writerRulerCentimeterCount, scaleToDisplayZoom, displayZoomToScale, writerLineSpacing, writerPageGeometry } from "@/lib/writer-viewport";

it.each([360, 390, 430])("fits the complete paper at 100% display zoom on %ipx", width => {
  const fit = writerTextFit(width, "Portrait", "Normales");
  expect(fit.pageWidth * fit.scale).toBeCloseTo(width - 16);
  expect(fit.scrollLeft).toBe(0);
  expect(scaleToDisplayZoom(fit.scale, fit.scale)).toBe(100);
  expect(displayZoomToScale(100, fit.scale)).toBe(fit.scale);
});
it.each(["Normales", "Étroites", "Larges"] as const)("fits landscape paper with %s margins without modifying them", margin => {
  const fit = writerTextFit(430, "Paysage", margin);
  expect(fit.pageWidth).toBe(1123);
  expect(fit.pageWidth * fit.scale).toBeCloseTo(414);
  expect(fit.scrollLeft).toBe(0);
});

import { writerTextFit as fit55 } from "@/lib/writer-viewport";
test("téléphone large : lecture agrandie sans modifier le papier", () => {
  expect(fit55(480, "Portrait", "Normales").pageWidth).toBe(794);
  expect(fit55(480, "Portrait", "Normales").scale).toBeGreaterThan(0.55);
});
test("téléphone 360 px : le texte reste entièrement visible", () => {
  const fit = fit55(360, "Portrait", "Normales");
  expect(794 * fit.scale).toBeCloseTo(344);
  expect(fit.scrollLeft).toBe(0);
});
it.each([1, 1.15, 1.5, 2, 3])("preserves the actual Word line spacing %s", value => expect(writerLineSpacing(value)).toBe(value));

it.each([
  ["A4", 794, 1123], ["A5", 559, 559 * 210 / 148], ["B5", 665, 945], ["Letter", 816, 1056], ["A3", 1123, 1123 * 420 / 297], ["Legal", 816, 1344],
] as const)("uses the real %s paper dimensions", (format, width, height) => {
  expect(writerPageSize(format, "Portrait")).toEqual({ width, height });
  expect(writerPageSize(format, "Paysage")).toEqual({ width: height, height: width });
});
it("fits non-A4 paper without changing the physical margins", () => {
  const fit = writerTextFit(390, "Portrait", "Normales", "A5");
  expect(fit.pageWidth).toBe(559);
  expect(fit.padding).toBeCloseTo(794 * 0.1189);
});
it.each(["A4", "A5", "B5", "Letter", "A3", "Legal"] as const)("derives one fixed content geometry for %s", format => {
  const geometry = writerPageGeometry(format, "Portrait", { top: 80, right: 60, bottom: 90, left: 60 });
  const paper = writerPageSize(format, "Portrait");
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
