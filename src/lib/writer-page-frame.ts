/**
 * Géométrie canonique d'une feuille BERSA Writer.
 *
 * Ce module est volontairement pur : il calcule les zones physiques du papier
 * sans lire le DOM, sans connaître le zoom et sans modifier le document.
 * Les rendus écran, PDF et impression devront consommer le même résultat.
 */

export type WriterPageInsets = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

export type WriterPageFrameInput = {
  width: number;
  height: number;
  insets: WriterPageInsets;
  headerDistance: number;
  footerDistance: number;
  headerHeight: number;
  footerHeight: number;
  footnoteHeight?: number;
  zoneGap?: number;
  columns?: number;
  columnGap?: number;
  /** Réserve physiquement les bandes d'en-tête et de pied dans la zone de corps (écran/PDF). */
  reserveMarginBands?: boolean;
};

export type WriterRect = { x: number; y: number; width: number; height: number };

export type WriterPageFrame = {
  page: WriterRect;
  body: WriterRect;
  header: WriterRect;
  footer: WriterRect;
  footnotes: WriterRect;
  columns: WriterRect[];
  valid: boolean;
  errors: string[];
};

const finiteNonNegative = (value: number): number =>
  Number.isFinite(value) ? Math.max(0, value) : 0;

/**
 * Calcule toutes les zones dans le repère physique non zoomé de la feuille.
 * Les marges demandées ne sont jamais réduites pour forcer artificiellement
 * une zone de texte. En cas d'impossibilité, valid=false et aucun chevauchement
 * n'est masqué par un ajustement automatique.
 */
export function resolveWriterPageFrame(input: WriterPageFrameInput): WriterPageFrame {
  const errors: string[] = [];
  const width = Number.isFinite(input.width) ? Math.max(0, input.width) : 0;
  const height = Number.isFinite(input.height) ? Math.max(0, input.height) : 0;
  const insets = {
    top: finiteNonNegative(input.insets?.top),
    right: finiteNonNegative(input.insets?.right),
    bottom: finiteNonNegative(input.insets?.bottom),
    left: finiteNonNegative(input.insets?.left),
  };
  const headerDistance = finiteNonNegative(input.headerDistance);
  const footerDistance = finiteNonNegative(input.footerDistance);
  const headerHeight = finiteNonNegative(input.headerHeight);
  const footerHeight = finiteNonNegative(input.footerHeight);
  const footnoteHeight = finiteNonNegative(input.footnoteHeight ?? 0);
  const gap = finiteNonNegative(input.zoneGap ?? 6);
  const requestedColumns = Number.isFinite(input.columns) ? Math.floor(input.columns as number) : 1;
  const columnsCount = Math.max(1, Math.min(12, requestedColumns));
  const columnGap = finiteNonNegative(input.columnGap ?? 24);

  if (width <= 0 || height <= 0) errors.push("invalid-page-size");
  if (insets.left + insets.right >= width) errors.push("no-horizontal-body-area");
  if (insets.top + insets.bottom >= height) errors.push("no-vertical-body-area");
  if (headerDistance + headerHeight > height) errors.push("header-outside-page");
  if (footerDistance + footerHeight > height) errors.push("footer-outside-page");

  const bodyLeft = insets.left;
  const bodyRight = Math.max(bodyLeft, width - insets.right);
  // Les marges importées restent un minimum physique, jamais une valeur à
  // réduire. Si un en-tête ou un pied est plus haut que sa bande, le corps est
  // repoussé vers l'intérieur afin qu'aucun texte ne puisse le chevaucher.
  // Une bande qui sort de la feuille réduit donc la zone utile à zéro au lieu
  // de laisser le contenu se dessiner hors papier.
  const requestedBodyTop = Math.min(height, insets.top);
  const requestedBodyBottom = Math.min(height, Math.max(0, height - insets.bottom));
  const headerEnd = headerDistance + headerHeight + (headerHeight > 0 ? gap : 0);
  const footerStart = height - footerDistance - footerHeight - (footerHeight > 0 ? gap : 0);
  if (headerHeight > 0 && headerEnd > requestedBodyTop) errors.push("header-overlaps-body-margin");
  if (footerHeight > 0 && footerStart < requestedBodyBottom) errors.push("footer-overlaps-body-margin");
  const reserveMarginBands = input.reserveMarginBands === true;
  const bodyTop = reserveMarginBands
    ? Math.min(height, Math.max(requestedBodyTop, headerHeight > 0 ? headerEnd : 0))
    : requestedBodyTop;
  const bodyBottom = reserveMarginBands
    ? Math.max(0, Math.min(requestedBodyBottom, footerHeight > 0 ? footerStart : height))
    : requestedBodyBottom;
  const footnotesTop = Math.max(bodyTop, bodyBottom - footnoteHeight);
  const bodyEnd = Math.max(bodyTop, footnotesTop - (footnoteHeight > 0 ? gap : 0));
  const bodyWidth = Math.max(0, bodyRight - bodyLeft);
  const bodyHeight = Math.max(0, bodyEnd - bodyTop);
  if (bodyWidth <= 0) errors.push("empty-body-width");
  if (bodyHeight <= 0) errors.push("empty-body-height");
  if (columnsCount > 1 && (bodyWidth - columnGap * (columnsCount - 1)) / columnsCount <= 0) {
    errors.push("columns-do-not-fit");
  }

  const columns: WriterRect[] = [];
  const columnWidth = columnsCount > 1
    ? Math.max(0, (bodyWidth - columnGap * (columnsCount - 1)) / columnsCount)
    : bodyWidth;
  for (let index = 0; index < columnsCount; index += 1) {
    columns.push({
      x: bodyLeft + index * (columnWidth + columnGap),
      y: bodyTop,
      width: columnWidth,
      height: bodyHeight,
    });
  }

  return {
    page: { x: 0, y: 0, width, height },
    body: { x: bodyLeft, y: bodyTop, width: bodyWidth, height: bodyHeight },
    header: {
      x: bodyLeft,
      y: Math.min(height, headerDistance),
      width: bodyWidth,
      height: Math.min(headerHeight, Math.max(0, height - Math.min(height, headerDistance))),
    },
    footer: {
      x: bodyLeft,
      y: Math.min(height, Math.max(0, height - footerDistance - footerHeight)),
      width: bodyWidth,
      height: Math.min(footerHeight, height - Math.min(height, Math.max(0, height - footerDistance - footerHeight))),
    },
    footnotes: {
      x: bodyLeft,
      y: footnotesTop,
      width: bodyWidth,
      height: Math.max(0, bodyBottom - footnotesTop),
    },
    columns,
    valid: errors.length === 0,
    errors,
  };
}


export type WriterMarginBandRect = { top: number; bottom: number };

/**
 * Mesure l'étendue réelle des contenus d'en-tête et de pied dans le repère
 * physique de la page. Plusieurs lignes/champs doivent être cumulés par leur
 * enveloppe, pas par la hauteur du plus grand champ isolé.
 */
export function resolveWriterMarginBandHeights(input: {
  pageHeight: number;
  headerDistance: number;
  footerDistance: number;
  headers?: WriterMarginBandRect[];
  footers?: WriterMarginBandRect[];
}): { headerHeight: number; footerHeight: number } {
  const pageHeight = finiteNonNegative(input.pageHeight);
  const headerDistance = finiteNonNegative(input.headerDistance);
  const footerDistance = finiteNonNegative(input.footerDistance);
  const headers = (input.headers ?? []).filter(rect => Number.isFinite(rect.top) && Number.isFinite(rect.bottom) && rect.bottom >= rect.top);
  const footers = (input.footers ?? []).filter(rect => Number.isFinite(rect.top) && Number.isFinite(rect.bottom) && rect.bottom >= rect.top);
  const headerEnd = headers.length ? Math.max(...headers.map(rect => rect.bottom)) : headerDistance;
  const footerStart = footers.length ? Math.min(...footers.map(rect => rect.top)) : pageHeight - footerDistance;
  return {
    headerHeight: Math.max(0, headerEnd - headerDistance),
    footerHeight: Math.max(0, pageHeight - footerDistance - footerStart),
  };
}
