/**
 * Géométrie physique OOXML partagée par l'import, la pagination et les exports.
 * Word exprime les dimensions de page et marges en twips (1/1440 pouce).
 * À 96 dpi, un twip vaut exactement 1/15 de pixel CSS.
 */
export const WRITER_TWIPS_PER_INCH = 1440;
export const WRITER_CSS_PIXELS_PER_INCH = 96;
export const WRITER_CSS_PIXELS_PER_TWIP = WRITER_CSS_PIXELS_PER_INCH / WRITER_TWIPS_PER_INCH;

export function writerTwipsToCssPixels(value: number): number {
  return Number.isFinite(value) ? value * WRITER_CSS_PIXELS_PER_TWIP : 0;
}

export function writerCssPixelsToTwips(value: number): number {
  return Number.isFinite(value) ? Math.round(value / WRITER_CSS_PIXELS_PER_TWIP) : 0;
}

export type WriterOoxmlPageMetricsInput = {
  widthTwips: number;
  heightTwips: number;
  leftTwips?: number | undefined;
  rightTwips?: number | undefined;
  topTwips?: number | undefined;
  bottomTwips?: number | undefined;
  gutterTwips?: number | undefined;
  defaultMarginTwips?: number | undefined;
};

export type WriterOoxmlPageMetrics = {
  widthPx: number;
  heightPx: number;
  pageInsets: { top: number; right: number; bottom: number; left: number };
  contentWidth: number;
  contentHeight: number;
};

function nonNegative(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/**
 * Convertit une section Word en mesures CSS sans arrondir les dimensions.
 * Les marges absentes prennent le défaut Word d'un pouce ; les marges explicites
 * à zéro restent à zéro. La reliure s'ajoute au côté gauche en LTR.
 */
export function resolveWriterOoxmlPageMetrics(input: WriterOoxmlPageMetricsInput): WriterOoxmlPageMetrics | null {
  const width = nonNegative(input.widthTwips, 0);
  const height = nonNegative(input.heightTwips, 0);
  if (width <= 0 || height <= 0) return null;

  const defaultMargin = nonNegative(input.defaultMarginTwips, WRITER_TWIPS_PER_INCH);
  const leftTwips = nonNegative(input.leftTwips, defaultMargin) + nonNegative(input.gutterTwips, 0);
  const rightTwips = nonNegative(input.rightTwips, defaultMargin);
  const topTwips = nonNegative(input.topTwips, defaultMargin);
  const bottomTwips = nonNegative(input.bottomTwips, defaultMargin);
  const pageWidthPx = writerTwipsToCssPixels(width);
  const pageHeightPx = writerTwipsToCssPixels(height);
  const pageInsets = {
    top: writerTwipsToCssPixels(topTwips),
    right: writerTwipsToCssPixels(rightTwips),
    bottom: writerTwipsToCssPixels(bottomTwips),
    left: writerTwipsToCssPixels(leftTwips),
  };

  return {
    widthPx: pageWidthPx,
    heightPx: pageHeightPx,
    pageInsets,
    contentWidth: Math.max(0, pageWidthPx - pageInsets.left - pageInsets.right),
    contentHeight: Math.max(0, pageHeightPx - pageInsets.top - pageInsets.bottom),
  };
}
