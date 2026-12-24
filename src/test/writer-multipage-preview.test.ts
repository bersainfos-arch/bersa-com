import { describe, expect, it } from "vitest";
import { resolveWriterPreviewStarts, resolveWriterPreviewVisibleRange } from "@/components/WriterMultipagePreview";

describe("limites de l’aperçu multipage Writer", () => {
  it("combine les coupures automatiques et les feuilles structurelles dans l’ordre réel", () => {
    expect(resolveWriterPreviewStarts(
      3,
      [{ page: 2, offset: 1080 }],
      [
        { index: 0, offset: 0, precedingMarkerPage: 0 },
        { index: 1, offset: 2196, precedingMarkerPage: 2 },
      ],
    )).toEqual([0, 1080, 2196]);
  });

  it("reconnaît plusieurs feuilles structurelles sans coupure automatique", () => {
    expect(resolveWriterPreviewStarts(
      2,
      [],
      [
        { index: 0, offset: 0, precedingMarkerPage: 0 },
        { index: 1, offset: 1139, precedingMarkerPage: 0 },
      ],
    )).toEqual([0, 1139]);
  });

  it("refuse un aperçu si une limite de page manque", () => {
    expect(resolveWriterPreviewStarts(3, [{ page: 2, offset: 1100 }], [])).toBeNull();
  });

  it("refuse les offsets non croissants ou invalides", () => {
    expect(resolveWriterPreviewStarts(
      2,
      [{ page: 2, offset: 0 }],
      [],
    )).toBeNull();
    expect(resolveWriterPreviewStarts(
      2,
      [{ page: 2, offset: Number.NaN }],
      [],
    )).toBeNull();
  });

  it("ignore les marqueurs hors plage et borne le document à une feuille au minimum", () => {
    expect(resolveWriterPreviewStarts(0, [{ page: 0, offset: 10 }], [])).toEqual([0]);
  });
});

describe("fenêtre de miniatures visible", () => {
  it("ne clone que les pages proches de la zone visible", () => {
    expect(resolveWriterPreviewVisibleRange(100, 0, 500, 200)).toEqual({
      firstIndex: 0,
      lastIndex: 7,
    });
    expect(resolveWriterPreviewVisibleRange(100, 500, 500, 200)).toEqual({
      firstIndex: 2,
      lastIndex: 11,
    });
  });

  it("borne la fenêtre aux limites du document même après un grand défilement", () => {
    expect(resolveWriterPreviewVisibleRange(5, 50000, 600, 200)).toEqual({
      firstIndex: 4,
      lastIndex: 4,
    });
  });

  it("gère les dimensions invalides sans créer d’index hors plage", () => {
    expect(resolveWriterPreviewVisibleRange(3, Number.NaN, 0, 0)).toEqual({
      firstIndex: 0,
      lastIndex: 2,
    });
    expect(resolveWriterPreviewVisibleRange(0, 0, 100, 200)).toEqual({
      firstIndex: 0,
      lastIndex: -1,
    });
  });
});
