/** Screen fit changes only presentation, never the saved page margins. */
export const MOBILE_BASE_SCALE = 0.435;

/** The fitted text width is the 100% reference for this screen. */
/** Convertit un multiplicateur réel en zoom affiché, borné aux commandes Writer. */
export function scaleToDisplayZoom(scale: number, baseScale = MOBILE_BASE_SCALE): number {
  const reference = Number.isFinite(baseScale) && baseScale > 0 ? baseScale : MOBILE_BASE_SCALE;
  const actual = Number.isFinite(scale) && scale > 0 ? scale : reference;
  return Math.min(400, Math.max(20, Math.round((actual / reference) * 100)));
}

/** Convertit le pourcentage affiché en multiplicateur réel, sans changer la géométrie du papier. */
export function displayZoomToScale(displayPercent: number, baseScale = MOBILE_BASE_SCALE): number {
  const reference = Number.isFinite(baseScale) && baseScale > 0 ? baseScale : MOBILE_BASE_SCALE;
  const percent = Number.isFinite(displayPercent) ? Math.min(400, Math.max(20, displayPercent)) : 100;
  return reference * percent / 100;
}

/**
 * Calcul d'adaptation de la feuille à l'écran.
 * Conserve la compatibilité avec l'architecture A4 et les tests.
 */
export type WriterPaperFormat = "A4" | "A5" | "A6" | "A3" | "B4" | "B5" | "B4ISO" | "Letter" | "Legal" | "Executive" | "Statement" | "Tabloid" | "Folio" | "Quarto" | "10x14";
// Dimensions normalisées depuis les dimensions physiques ISO/US, converties
// en pixels CSS à 96 dpi. On conserve les fractions de pixel : arrondir chaque
// format indépendamment déforme légèrement son rapport largeur/hauteur.
const CSS_PX_PER_INCH = 96;
const MM_PER_INCH = 25.4;
const mmToCssPixels = (millimeters: number) => millimeters * CSS_PX_PER_INCH / MM_PER_INCH;
export const WRITER_PAPER_DIMENSIONS_MM: Record<WriterPaperFormat, [number, number]> = {
  A4: [210, 297],
  A5: [148, 210],
  A6: [105, 148],
  A3: [297, 420],
  B4: [257, 364],
  B5: [182, 257],
  B4ISO: [250, 353],
  Letter: [215.9, 279.4],
  Legal: [215.9, 355.6],
  Executive: [184.15, 266.7],
  Statement: [139.7, 215.9],
  Tabloid: [279.4, 431.8],
  Folio: [215.9, 330.2],
  Quarto: [215, 275],
  "10x14": [254, 355.6],
};
// Dimensions Word Open XML en twips (1/1440 pouce), arrondies à l'entier Word le plus proche.
export const WRITER_PAPER_DIMENSIONS_TWIPS: Record<WriterPaperFormat, [number, number]> = {
  A4: [11906, 16838], A5: [8391, 11906], A6: [5953, 8391], A3: [16838, 23811],
  B4: [14570, 20636], B5: [10318, 14570], B4ISO: [14173, 20013],
  Letter: [12240, 15840], Legal: [12240, 20160],
  Executive: [10440, 15120], Statement: [7920, 12240],
  Tabloid: [15840, 24480], Folio: [12240, 18720],
  Quarto: [12189, 15591], "10x14": [14400, 20160],
};
export const WRITER_PAPER_FORMATS = Object.keys(WRITER_PAPER_DIMENSIONS_MM) as WriterPaperFormat[];
export function writerPaperLabel(format: WriterPaperFormat): string {
  const [width, height] = WRITER_PAPER_DIMENSIONS_MM[format];
  const mm = (value: number) => String(value).replace(".", ",");
  const names: Record<WriterPaperFormat, string> = {
    A4: "A4", A5: "A5", A6: "A6", A3: "A3", B4: "B4 JIS", B5: "B5 JIS", B4ISO: "B4 ISO",
    Letter: "Lettre US", Legal: "Légal US", Executive: "Exécutif US",
    Statement: "Relevé US", Tabloid: "Tabloïd US",
    Folio: "Folio US", Quarto: "Quarto", "10x14": "10 × 14 pouces",
  };
  const name = names[format];
  return `${name} (${mm(width)} × ${mm(height)} mm)`;
}
const PAPER_PIXELS: Record<WriterPaperFormat, [number, number]> = Object.fromEntries(
  Object.entries(WRITER_PAPER_DIMENSIONS_MM).map(([format, [width, height]]) => [
    format, [mmToCssPixels(width), mmToCssPixels(height)],
  ]),
) as Record<WriterPaperFormat, [number, number]>;

/** Largeur commune de l'hôte, calculée depuis les feuilles réellement présentes. */
export function writerPaperLayoutWidth(pageWidths: readonly number[], fallbackWidth = 794): number {
  let maximum = 0;
  for (const width of pageWidths) {
    if (Number.isFinite(width) && width > maximum) maximum = width;
  }
  return maximum > 0 ? maximum : Number.isFinite(fallbackWidth) && fallbackWidth > 0 ? fallbackWidth : 794;
}
export type WriterPageInsets = { top: number; right: number; bottom: number; left: number };
export type WriterPageGeometry = {
  width: number; height: number; top: number; right: number; bottom: number; left: number;
  contentWidth: number; contentHeight: number;
};

export function writerPageSize(format: WriterPaperFormat = "A4", orientation: "Portrait" | "Paysage" = "Portrait") {
  const [portraitWidth, portraitHeight] = PAPER_PIXELS[format] ?? PAPER_PIXELS.A4;
  return orientation === "Paysage"
    ? { width: portraitHeight, height: portraitWidth }
    : { width: portraitWidth, height: portraitHeight };
}

/** Nombre de graduations entières d'un centimètre dans la zone de texte réelle. */
export function writerRulerCentimeterCount(pageWidth: number, marginPx: number): number {
  const width = Number.isFinite(pageWidth) ? Math.max(0, pageWidth) : 0;
  const margin = Number.isFinite(marginPx) ? Math.max(0, marginPx) : 0;
  const contentWidth = Math.max(0, width - margin * 2);
  return Math.floor(contentWidth / (96 / 2.54));
}


/** Géométrie logique commune à la pagination, à l'aperçu et à l'export. */
export function writerPageGeometry(
  format: WriterPaperFormat = "A4",
  orientation: "Portrait" | "Paysage" = "Portrait",
  insets: WriterPageInsets = { top: 96, right: 72, bottom: 96, left: 72 },
): WriterPageGeometry {
  const { width, height } = writerPageSize(format, orientation);
  const top = Math.max(0, Number.isFinite(insets.top) ? insets.top : 0);
  const right = Math.max(0, Number.isFinite(insets.right) ? insets.right : 0);
  const bottom = Math.max(0, Number.isFinite(insets.bottom) ? insets.bottom : 0);
  const left = Math.max(0, Number.isFinite(insets.left) ? insets.left : 0);
  return {
    width, height, top, right, bottom, left,
    // Une zone de rédaction impossible doit rester nulle, jamais être
    // artificiellement gonflée à 1px au-delà des marges physiques.
    contentWidth: Math.max(0, width - left - right),
    contentHeight: Math.max(0, height - top - bottom),
  };
}

/** Minimum zoom qui garde la largeur visuelle de la feuille au moins égale à la zone du téléphone. */
export function writerMinimumDisplayZoom(viewportWidth: number, orientation: "Portrait" | "Paysage", format: WriterPaperFormat = "A4", baseScale = MOBILE_BASE_SCALE, horizontalPadding = 16, fitMode: "auto" | "page" | "width" = "auto"): number {
  // Le mode « page » calcule déjà une référence qui tient entre les barres
  // supérieure et principale. Cette référence devient le minimum : l'utilisateur
  // peut agrandir la feuille, mais jamais la réduire sous sa présentation écran.
  if (fitMode === "page") return 100;
  const reference = Number.isFinite(baseScale) && baseScale > 0 ? baseScale : MOBILE_BASE_SCALE;
  const paperWidth = writerPageSize(format, orientation).width;
  const availableWidth = Math.max(240, (Number.isFinite(viewportWidth) ? viewportWidth : 240) - horizontalPadding);
  return Math.min(400, Math.max(20, Math.ceil((availableWidth / paperWidth / reference) * 100)));
}

export type WriterFitMode = "auto" | "page" | "width";

/** Réinitialise la zone de lecture lorsqu'un nouveau document remplace le précédent. */
export function resetWriterViewportToFirstPage(desk: Pick<HTMLElement, "scrollTop" | "scrollLeft"> | null | undefined): void {
  if (!desk) return;
  desk.scrollTop = 0;
  desk.scrollLeft = 0;
}

/** Calcule le scroll pour placer le haut de la page cible après son espace de pagination. */
export function writerPageMarkerScrollTop(currentScrollTop: number, markerBottom: number, containerTop = 0): number {
  const current = Number.isFinite(currentScrollTop) ? currentScrollTop : 0;
  const bottom = Number.isFinite(markerBottom) ? markerBottom : 0;
  const top = Number.isFinite(containerTop) ? containerTop : 0;
  return Math.max(0, current + bottom - top);
}

/** Calcule un ajustement reproductible sans modifier le format ni les marges du papier. */
export function writerViewportFit(
  width: number,
  height: number,
  orientation: "Portrait" | "Paysage",
  format: WriterPaperFormat = "A4",
  mode: WriterFitMode = "auto",
) {
  const paper = writerPageSize(format, orientation);
  const availableWidth = Math.max(240, (Number.isFinite(width) ? width : 240) - 16);
  const availableHeight = Math.max(240, (Number.isFinite(height) ? height : 240) - (mode === "page" ? 8 : 24));
  const widthScale = availableWidth / paper.width;
  const heightScale = availableHeight / paper.height;
  // Auto conserve le comportement historique (page adaptée à la largeur).
  // Page tient compte des deux dimensions ; Largeur privilégie la largeur,
  // y compris sur les grands écrans, dans la plage de zoom Writer.
  const rawScale = mode === "page" ? Math.min(widthScale, heightScale)
    : mode === "width" ? widthScale
    : Math.min(1, widthScale);
  const scale = Math.min(4, Math.max(0.05, rawScale));
  return { scale, scrollLeft: 0, pageWidth: paper.width, pageHeight: paper.height, availableWidth, availableHeight };
}

export function writerTextFit(
  width: number,
  orientation: "Portrait" | "Paysage",
  margin: "Normales" | "Étroites" | "Larges",
  format: WriterPaperFormat = "A4"
) {
  const fit = writerViewportFit(width, Number.POSITIVE_INFINITY, orientation, format, "auto");
  const multiplier = margin === "Étroites" ? 0.5 : margin === "Larges" ? 1.4 : 1;
  const padding = 794 * 0.1189 * multiplier;
  return { scale: fit.scale, scrollLeft: 0, pageWidth: fit.pageWidth, padding };
}

/** Displayed line spacing is calibrated to the requested reading reference. */
export const writerLineSpacing = (display: number) => display;
