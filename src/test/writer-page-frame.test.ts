import { describe, expect, it } from "vitest";
import { resolveWriterPageFrame } from "@/lib/writer-page-frame";

const base = {
  width: 794,
  height: 1123,
  insets: { top: 96, right: 72, bottom: 96, left: 72 },
  headerDistance: 24,
  footerDistance: 24,
  headerHeight: 24,
  footerHeight: 24,
};

describe("géométrie canonique des feuilles", () => {
  it("réserve le corps sous l'en-tête et au-dessus du pied de page", () => {
    const frame = resolveWriterPageFrame(base);
    expect(frame.valid).toBe(true);
    expect(frame.header.y + frame.header.height).toBeLessThanOrEqual(frame.body.y);
    expect(frame.body.y + frame.body.height).toBeLessThanOrEqual(frame.footer.y);
    expect(frame.body.x).toBe(72);
    expect(frame.body.width).toBe(650);
  });

  it("ne déplace pas le corps lorsque l'en-tête tient déjà dans la marge importée", () => {
    const frame = resolveWriterPageFrame({
      ...base,
      insets: { top: 120, right: 72, bottom: 140, left: 72 },
      headerDistance: 24,
      headerHeight: 30,
      footerDistance: 24,
      footerHeight: 30,
      reserveMarginBands: true,
    });
    expect(frame.valid).toBe(true);
    expect(frame.body.y).toBe(120);
    expect(frame.body.height).toBe(1123 - 120 - 140);
  });

  it("signale un en-tête qui dépasse la marge sans agrandir celle-ci", () => {
    const frame = resolveWriterPageFrame({
      ...base,
      insets: { top: 60, right: 72, bottom: 96, left: 72 },
      headerDistance: 40,
      headerHeight: 30,
      reserveMarginBands: true,
    });
    expect(frame.valid).toBe(false);
    expect(frame.errors).toContain("header-overlaps-body-margin");
    expect(frame.body.y).toBe(40 + 30 + 6);
  });

  it("signale un pied de page qui empiète sur la marge du corps", () => {
    const frame = resolveWriterPageFrame({
      ...base,
      insets: { top: 96, right: 72, bottom: 60, left: 72 },
      footerDistance: 40,
      footerHeight: 30,
      reserveMarginBands: true,
    });
    expect(frame.valid).toBe(false);
    expect(frame.errors).toContain("footer-overlaps-body-margin");
    expect(frame.body.y + frame.body.height).toBe(1123 - 40 - 30 - 6);
  });

  it("réserve la hauteur des notes avant de fixer la limite du corps", () => {
    const withoutNotes = resolveWriterPageFrame(base);
    const withNotes = resolveWriterPageFrame({ ...base, footnoteHeight: 80 });
    expect(withNotes.valid).toBe(true);
    expect(withNotes.footnotes.height).toBe(80);
    expect(withNotes.body.height).toBeLessThan(withoutNotes.body.height);
    expect(withNotes.body.y + withNotes.body.height).toBeLessThan(withNotes.footnotes.y);
  });

  it("ne réduit jamais les marges impossibles pour fabriquer une zone de texte", () => {
    const frame = resolveWriterPageFrame({
      ...base,
      insets: { top: 600, right: 72, bottom: 600, left: 72 },
    });
    expect(frame.valid).toBe(false);
    expect(frame.errors).toContain("no-vertical-body-area");
    expect(frame.body.height).toBe(0);
  });

  it("borne les zones d'en-tête et de pied aux limites physiques de la feuille", () => {
    const frame = resolveWriterPageFrame({
      ...base,
      headerDistance: 1200,
      headerHeight: 300,
      footerDistance: 1200,
      footerHeight: 300,
      reserveMarginBands: true,
    });
    expect(frame.valid).toBe(false);
    expect(frame.header.y + frame.header.height).toBeLessThanOrEqual(frame.page.height);
    expect(frame.footer.y + frame.footer.height).toBeLessThanOrEqual(frame.page.height);
    expect(frame.body.y).toBeLessThanOrEqual(frame.page.height);
    // Les bandes hors feuille sont signalées et la zone de rédaction reste nulle.
    expect(frame.body.y).toBe(1123);
    expect(frame.body.height).toBe(0);
  });

  it("détecte les colonnes qui ne tiennent pas dans la largeur imprimable", () => {
    const frame = resolveWriterPageFrame({ ...base, columns: 3, columnGap: 500 });
    expect(frame.valid).toBe(false);
    expect(frame.errors).toContain("columns-do-not-fit");
  });

  it("produit des colonnes égales dans le même repère physique", () => {
    const frame = resolveWriterPageFrame({ ...base, columns: 2, columnGap: 24 });
    expect(frame.valid).toBe(true);
    expect(frame.columns).toHaveLength(2);
    expect(frame.columns[0]!.width).toBe(frame.columns[1]!.width);
    expect(frame.columns[1]!.x).toBe(frame.columns[0]!.x + frame.columns[0]!.width + 24);
  });
});


describe("mesure des bandes d'en-tête et de pied", () => {
  it("additionne implicitement les lignes empilées au lieu de retenir le champ le plus haut", async () => {
    const { resolveWriterMarginBandHeights } = await import("@/lib/writer-page-frame");
    const bands = resolveWriterMarginBandHeights({
      pageHeight: 1123,
      headerDistance: 24,
      footerDistance: 24,
      headers: [{ top: 24, bottom: 44 }, { top: 48, bottom: 70 }],
      footers: [{ top: 1030, bottom: 1050 }, { top: 1054, bottom: 1075 }],
    });
    expect(bands.headerHeight).toBe(46);
    expect(bands.footerHeight).toBe(69);
  });

  it("retourne des bandes nulles quand aucun champ n'est rendu", async () => {
    const { resolveWriterMarginBandHeights } = await import("@/lib/writer-page-frame");
    expect(resolveWriterMarginBandHeights({
      pageHeight: 1123, headerDistance: 24, footerDistance: 24,
    })).toEqual({ headerHeight: 0, footerHeight: 0 });
  });
});
