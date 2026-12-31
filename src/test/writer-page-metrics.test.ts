import { describe, expect, it } from "vitest";
import {
  resolveWriterOoxmlPageMetrics,
  writerCssPixelsToTwips,
  writerTwipsToCssPixels,
} from "@/lib/writer-page-metrics";

describe("métriques physiques OOXML réutilisables", () => {
  it("convertit les twips en pixels CSS sans approximation intermédiaire", () => {
    expect(writerTwipsToCssPixels(1440)).toBe(96);
    expect(writerTwipsToCssPixels(11906)).toBeCloseTo(793.7333333333);
    expect(writerCssPixelsToTwips(96)).toBe(1440);
    expect(writerCssPixelsToTwips(793.7333333333)).toBe(11906);
  });

  it("conserve les marges Word explicites et ajoute la reliure à gauche", () => {
    expect(resolveWriterOoxmlPageMetrics({
      widthTwips: 11906,
      heightTwips: 16838,
      leftTwips: 1440,
      rightTwips: 1080,
      topTwips: 720,
      bottomTwips: 900,
      gutterTwips: 180,
    })).toEqual({
      widthPx: 11906 / 15,
      heightPx: 16838 / 15,
      pageInsets: { top: 48, right: 72, bottom: 60, left: 108 },
      contentWidth: 11906 / 15 - 180,
      contentHeight: 16838 / 15 - 108,
    });
  });

  it("distingue les marges absentes des marges explicitement nulles", () => {
    expect(resolveWriterOoxmlPageMetrics({
      widthTwips: 12240,
      heightTwips: 15840,
      leftTwips: 0,
      rightTwips: 0,
      topTwips: 0,
      bottomTwips: 0,
    })?.pageInsets).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    expect(resolveWriterOoxmlPageMetrics({
      widthTwips: 12240,
      heightTwips: 15840,
    })?.pageInsets).toEqual({ top: 96, right: 96, bottom: 96, left: 96 });
  });

  it("ne crée jamais une zone de texte négative ou des dimensions pour une page invalide", () => {
    expect(resolveWriterOoxmlPageMetrics({
      widthTwips: 1000,
      heightTwips: 1000,
      leftTwips: 900,
      rightTwips: 900,
      topTwips: 900,
      bottomTwips: 900,
    })).toMatchObject({ contentWidth: 0, contentHeight: 0 });
    expect(resolveWriterOoxmlPageMetrics({ widthTwips: 0, heightTwips: 1000 })).toBeNull();
  });

  it("neutralise les valeurs non finies sans contaminer les métriques", () => {
    const metrics = resolveWriterOoxmlPageMetrics({
      widthTwips: 11906,
      heightTwips: 16838,
      leftTwips: Number.NaN,
      rightTwips: Number.POSITIVE_INFINITY,
      topTwips: -1,
      bottomTwips: 0,
    });
    expect(metrics?.pageInsets).toEqual({ top: 96, right: 96, bottom: 0, left: 96 });
  });
});
