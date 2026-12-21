/** Screen fit changes only presentation, never the saved page margins. */
export const MOBILE_BASE_SCALE = 0.435;

/** The fitted text width is the 100% reference for this screen. */
export function scaleToDisplayZoom(scale: number, baseScale = MOBILE_BASE_SCALE): number {
  return Math.round((scale / baseScale) * 100);
}

/** Convertit le pourcentage affiché en multiplicateur réel. */
export function displayZoomToScale(displayPercent: number, baseScale = MOBILE_BASE_SCALE): number {
  return Math.max(0.2, (displayPercent / 100) * baseScale);
}

/**
 * Calcul d'adaptation de la feuille à l'écran.
 * Conserve la compatibilité avec l'architecture A4 et les tests.
 */
export type WriterPaperFormat = "A4" | "A5" | "B5" | "Letter" | "A3" | "Legal";
const PAPER_PIXELS: Record<WriterPaperFormat, [number, number]> = {
  A4: [794, 1123],
  A5: [559, 559 * 210 / 148],
  B5: [665, 945],
  Letter: [816, 1056],
  A3: [1123, 1123 * 420 / 297],
  Legal: [816, 1344],
};

export function writerPageSize(format: WriterPaperFormat = "A4", orientation: "Portrait" | "Paysage" = "Portrait") {
  const [portraitWidth, portraitHeight] = PAPER_PIXELS[format] ?? PAPER_PIXELS.A4;
  return orientation === "Paysage"
    ? { width: portraitHeight, height: portraitWidth }
    : { width: portraitWidth, height: portraitHeight };
}

export function writerTextFit(
  width: number,
  orientation: "Portrait" | "Paysage",
  margin: "Normales" | "Étroites" | "Larges",
  format: WriterPaperFormat = "A4"
) {
  const pageWidth = writerPageSize(format, orientation).width;
  const multiplier = margin === "Étroites" ? 0.5 : margin === "Larges" ? 1.4 : 1;
  const padding = 794 * 0.1189 * multiplier;
  // Sur téléphone, 100 % signifie « page entière ajustée à la largeur »,
  // comme l'affichage Page entière de WPS. Les marges restent à l'intérieur
  // de la feuille et ne sont pas retirées du calcul de largeur.
  const availableWidth = Math.max(240, width - 16);
  const scale = Math.min(1, availableWidth / pageWidth);
  return { scale, scrollLeft: 0, pageWidth, padding };
}

/** Displayed line spacing is calibrated to the requested reading reference. */
export const writerLineSpacing = (display: number) => display;
