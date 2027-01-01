import { WRITER_PAPER_FORMATS } from "./writer-viewport";
import { Extension } from "@tiptap/core";
import { Fragment, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { pageGeometry, shouldMoveKeptGroup, normalizeWriterPageSettings } from "./writer-layout";
import { findWriterTableRowBlockBoundaries, splitWriterTableRowAtCellBlockBoundaries } from "./writer-table";

/** Reconnaît Entrée depuis un clavier physique ou un clavier virtuel mobile. */
export function isWriterParagraphBreakInput(key: string, inputType: string): boolean {
  return key === "Enter" || inputType === "insertParagraph" || inputType === "insertLineBreak";
}

/** Après Entrée, les séparateurs visuels doivent être recalculés sur les nouvelles positions ProseMirror.
 * Les conserver pendant le délai de frappe peut les rattacher à l'ancien offset et
 * faire réapparaître visuellement le texte sur la feuille précédente. */
export function shouldImmediatelyReflowWriterAfterEnter(documentChanged: boolean, enterPressed: boolean): boolean {
  return documentChanged && enterPressed;
}

/** Identifie une limite de section Word continue, qui ne doit pas créer de nouvelle feuille. */
export function isContinuousWriterSectionBreak(sectionBreak: boolean, sectionLayout: unknown): boolean {
  if (!sectionBreak || typeof sectionLayout !== "string" || !sectionLayout) return false;
  try {
    const parsed: unknown = JSON.parse(sectionLayout);
    return Boolean(parsed && typeof parsed === "object" && !Array.isArray(parsed)
      && (parsed as Record<string, unknown>)["type"] === "continuous");
  } catch {
    return false;
  }
}

/** Calcule la position exacte de la bande de bureau entre deux surfaces papier. */
/** Décide si un bloc lié doit être déplacé et conserve sa hauteur dans la page d'arrivée. */
export function resolveWriterKeptBlockPlacement(
  usedHeight: number,
  blockHeight: number,
  usableHeight: number,
  options: { keepWithNext?: boolean; hasNext?: boolean; nextBlockHeight?: number | undefined; keepTogether?: boolean } = {},
): { moveToNextPage: boolean; usedAfter: number } {
  const safe = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;
  const used = safe(usedHeight);
  const block = safe(blockHeight);
  const usable = safe(usableHeight);
  const moveWithNext = Boolean(options.keepWithNext && options.hasNext)
    && shouldMoveKeptGroup(used, block + safe(options.nextBlockHeight ?? 0), usable);
  const moveTogether = !moveWithNext && Boolean(options.keepTogether)
    && shouldMoveKeptGroup(used, block, usable);
  const moveToNextPage = moveWithNext || moveTogether;
  // Le bloc courant est déjà placé sur la nouvelle page : son espace doit être
  // compté avant d'examiner le bloc suivant dans le même flux.
  return { moveToNextPage, usedAfter: moveToNextPage ? block : used + block };
}

/**
 * Calcule l'offset des notes sous le texte par rapport au conteneur de pied
 * de page. Ce conteneur est ancré à footerDistance du bas de la feuille ;
 * la note doit remonter jusqu'à la limite basse de la zone de texte.
 */
export function resolveWriterFootnoteBottomOffset(pageBottomInset: number, footerDistance: number): number {
  const safe = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;
  return Math.max(0, safe(pageBottomInset) - safe(footerDistance));
}

export const WRITER_PAGE_SEPARATOR_GAP = 16;

export function calculatePageGapGeometry(rest: number, paddingTop: number, paddingBottom: number, separator = WRITER_PAGE_SEPARATOR_GAP, reservedFootnotes = 0) {
  const safe = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;
  const remaining = safe(rest);
  const top = safe(paddingTop);
  const bottom = safe(paddingBottom);
  const notes = safe(reservedFootnotes);
  const gap = safe(separator);
  // La réserve des notes appartient à la page précédente : elle doit être
  // incluse dans le saut pour que la feuille suivante commence à sa vraie origine.
  const separatorStart = remaining + bottom + notes;
  return {
    height: separatorStart + gap + top,
    separatorStart,
    separatorEnd: separatorStart + gap,
  };
}

/** Lit les réserves physiques mesurées sur le papier avant de calculer la zone imprimable. */
export function resolveWriterVerticalPageReserves(
  reservedTop: string,
  reservedBottom: string,
  computedTop = "96px",
  computedBottom = "96px",
) {
  const read = (value: string, fallback: string) => {
    const parsed = Number.parseFloat(value);
    const safeFallback = Number.parseFloat(fallback);
    const physicalPadding = Number.isFinite(safeFallback) && safeFallback >= 0 ? safeFallback : 96;
    // La réserve calculée ne peut jamais être inférieure au padding réellement
    // présent sur la feuille : sinon la pagination autoriserait le texte dans
    // la zone physique occupée par le pied ou l'en-tête.
    return Number.isFinite(parsed) && parsed >= 0
      ? Math.max(parsed, physicalPadding)
      : physicalPadding;
  };
  return {
    top: read(reservedTop, computedTop),
    bottom: read(reservedBottom, computedBottom),
  };
}

/** Convertit les rectangles de texte en hauteur de lignes sans compter deux fois les fragments inline. */
export function calculateWriterTextLinesHeight(
  rects: Array<{ top: number; height: number }>,
  lineHeight: number,
  visualScale = 1,
): number {
  const safeLineHeight = Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 20;
  const scale = Number.isFinite(visualScale) && visualScale > 0 ? visualScale : 1;
  // Indexer les lignes par bandes de 1,5 px évite de comparer chaque
  // fragment à toutes les lignes déjà vues : les longs paragraphes avec de
  // nombreux fragments inline restent ainsi proches d'un parcours linéaire.
  const lineBuckets = new Map<number, number[]>();
  let lineCount = 0;
  let rectHeight = 0;
  for (const rect of rects) {
    if (!Number.isFinite(rect.top) || !Number.isFinite(rect.height) || rect.height <= 0) continue;
    // getClientRects() returns screen-space pixels, while offsetHeight and the
    // page's usable height are expressed in unzoomed CSS pixels. Normalize
    // before comparing line positions/heights so zoom never changes pagination.
    const top = rect.top / scale;
    const height = rect.height / scale;
    rectHeight = Math.max(rectHeight, height);
    const bucket = Math.floor(top / 1.5);
    let alreadyCounted = false;
    // Two positions at most 1,5 px apart can only occupy adjacent buckets.
    for (let nearby = bucket - 1; nearby <= bucket + 1 && !alreadyCounted; nearby += 1) {
      const positions = lineBuckets.get(nearby);
      alreadyCounted = Boolean(positions?.some(existing => Math.abs(existing - top) <= 1.5));
    }
    if (alreadyCounted) continue;
    const positions = lineBuckets.get(bucket);
    if (positions) positions.push(top);
    else lineBuckets.set(bucket, [top]);
    lineCount += 1;
  }
  return Math.max(rectHeight, lineCount * safeLineHeight);
}

/**
 * Mesure le contenu réel d'un paragraphe flexible de fin de feuille.
 * Son offsetHeight inclut l'espace vide absorbé par flex-grow ; utiliser cette
 * hauteur de boîte ferait croire à AutoPages que le texte occupe toute la réserve.
 */
export function calculateWriterBlockHeight(boxHeight: number, contentHeight: number, lineHeight: number, flexibleEnd = false): number {
  const safe = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;
  const box = safe(boxHeight);
  if (!flexibleEnd || safe(contentHeight) <= 0) return box;
  return Math.max(safe(lineHeight), safe(contentHeight));
}

/** Convertit la boîte DOM et ses marges en hauteur logique du papier.
 * offsetHeight et les marges calculées sont déjà exprimés en pixels CSS non
 * transformés ; contrairement aux rectangles écran, ils ne doivent pas être
 * multipliés par le facteur de zoom visuel.
 */
export function calculateWriterLogicalDomHeight(
  boxHeight: number,
  marginTop = 0,
  marginBottom = 0,
): number {
  const safe = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;
  return safe(boxHeight) + safe(marginTop) + safe(marginBottom);
}

/** Reproduit la fusion CSS des marges verticales entre deux blocs frères. */
export function calculateWriterCollapsedVerticalMargin(previousBottom: number, currentTop: number): number {
  const previous = Number.isFinite(previousBottom) ? previousBottom : 0;
  const current = Number.isFinite(currentTop) ? currentTop : 0;
  return Math.max(0, previous, current) + Math.min(0, previous, current);
}

/** Convertit une mesure DOM non transformée dans l'échelle logique du papier. */
export function scaleWriterDomMeasurement(value: number, scale: number): number {
  const safeValue = Number.isFinite(value) ? Math.max(0, value) : 0;
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return safeValue * safeScale;
}

/** Borne de sécurité fondée sur la taille réelle du bloc, jamais sur un nombre fixe de pages. */
export function writerTextPaginationIterationLimit(contentSize: number): number {
  return Math.max(1, Math.floor(Number.isFinite(contentSize) ? contentSize : 0) + 2);
}

/** Reconnaît un appui dans le blanc final du corps, sous le dernier bloc rédigé. */
export function isWriterTrailingBlankAreaClick(
  clickY: number,
  previousBlockBottom: number | null,
  contentBounds?: { left: number; right: number; top: number; bottom: number },
  clickX?: number,
): boolean {
  if (!Number.isFinite(clickY)) return false;
  if (contentBounds) {
    const { left, right, top, bottom } = contentBounds;
    if (![left, right, top, bottom].every(Number.isFinite)) return false;
    if (clickY < top - 1 || clickY > bottom + 1) return false;
    if (!Number.isFinite(clickX) || (clickX as number) < left - 1 || (clickX as number) > right + 1) return false;
  }
  return previousBlockBottom === null || !Number.isFinite(previousBlockBottom) || clickY >= previousBlockBottom - 1;
}

/** Convertit la position réelle d'un appel de note en numéro de feuille visuelle.
 * Les pages structurelles peuvent contenir plusieurs coupures automatiques :
 * on mesure donc l'ancre par rapport au premier papier, pas seulement son ancêtre DOM.
 * Les coordonnées écran sont ramenées à l'échelle physique du papier pour supporter le zoom.
 */
/** Détermine la page visuelle à partir des vrais marqueurs de coupure DOM.
 * Les numéros data-next-page sont produits par le moteur de pagination lui-même ;
 * ils restent exacts même si les marges, le zoom ou les espaces varient.
 */
export function resolveWriterPageIndexFromBreaks(
  structuralPageIndex: number,
  precedingBreakPageNumbers: number[],
  localBreakPageNumbers: number[],
  pageCount: number,
): number {
  if (![structuralPageIndex, pageCount].every(Number.isFinite) || pageCount < 1) return 0;
  let pageNumber = Math.max(1, Math.floor(structuralPageIndex) + 1);
  // Le numéro du marqueur est celui de la page suivante : l'index de page
  // est donc obtenu en ajoutant une unité avant de le comparer à la feuille.
  for (const value of precedingBreakPageNumbers) {
    if (Number.isFinite(value) && value >= 1) pageNumber = Math.max(pageNumber, Math.floor(value) + 1);
  }
  for (const value of localBreakPageNumbers) {
    if (Number.isFinite(value) && value >= 1) pageNumber = Math.max(pageNumber, Math.floor(value));
  }
  return Math.min(Math.max(0, pageNumber - 1), Math.ceil(pageCount) - 1);
}

export type WriterFootnotePageOrderEntry =
  | { kind: "page" }
  | { kind: "break"; page: number }
  | { kind: "footnote"; id?: string; number: number; inPage?: boolean };

/** Résout les pages de notes en un seul parcours de l'ordre DOM. */
/** Associe chaque feuille structurelle à son premier numéro de page visuelle.
 * Les coupures automatiques à l'intérieur d'une feuille sont prises en compte :
 * la feuille structurelle suivante reprend après la dernière coupure rencontrée.
 */
export function resolveWriterStructuralPageIndicesInOrder(
  entries: readonly WriterFootnotePageOrderEntry[],
  pageCount: number,
): Map<number, number> {
  if (!Number.isFinite(pageCount) || pageCount < 1) return new Map();
  const lastPageIndex = Math.ceil(pageCount) - 1;
  const result = new Map<number, number>();
  let structuralPageIndex = -1;
  let precedingBreakMax = 0;
  let pendingBreakMax = 0;
  let pageBase = 0;
  for (const entry of entries) {
    if (entry.kind === "page") {
      structuralPageIndex += 1;
      precedingBreakMax = Math.max(precedingBreakMax, pendingBreakMax);
      pageBase = Math.max(structuralPageIndex + 1, precedingBreakMax + 1);
      result.set(structuralPageIndex, Math.min(lastPageIndex, Math.max(0, pageBase - 1)));
      pendingBreakMax = 0;
      continue;
    }
    if (entry.kind === "break" && Number.isFinite(entry.page) && entry.page >= 1) {
      pendingBreakMax = Math.max(pendingBreakMax, Math.floor(entry.page));
    }
  }
  return result;
}

/** Associe une note à la feuille physique qui contient réellement son appel.
 * Les sections DOCX et les coupures automatiques peuvent imbriquer plusieurs
 * niveaux structurels : la position mesurée du marqueur est alors plus fiable
 * que le seul ordre des nœuds. Les coordonnées sont ramenées à l'échelle papier.
 */
export function resolveWriterFootnotePageIndexFromGeometry(
  anchorCenterTop: number,
  hostTop: number,
  scale: number,
  pages: readonly { top: number; height: number }[],
): number | null {
  if (!pages.length || ![anchorCenterTop, hostTop, scale].every(Number.isFinite) || scale <= 0) return null;
  const paperTop = (anchorCenterTop - hostTop) / scale;
  if (!Number.isFinite(paperTop)) return null;
  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index];
    if (!page || !Number.isFinite(page.top) || !Number.isFinite(page.height) || page.height <= 0) continue;
    const bottom = page.top + page.height;
    // Une ancre située dans l'interstice, avant la première page ou après la
    // dernière ne doit jamais être affectée arbitrairement à une feuille voisine.
    // Le résolveur structurel peut alors fournir le repli stable du document.
    if (paperTop >= page.top && paperTop <= bottom) return index;
  }
  return null;
}

export function resolveWriterFootnotePageIndicesInOrder(
  entries: readonly WriterFootnotePageOrderEntry[],
  pageCount: number,
): Map<string | number, number> {
  if (!Number.isFinite(pageCount) || pageCount < 1) return new Map();
  const lastPageIndex = Math.ceil(pageCount) - 1;
  const result = new Map<string | number, number>();
  let structuralPageIndex = -1;
  let precedingBreakMax = 0;
  let pendingBreakMax = 0;
  let pageBase = 0;
  let localBreakMax = 0;

  for (const entry of entries) {
    if (entry.kind === "page") {
      structuralPageIndex += 1;
      precedingBreakMax = Math.max(precedingBreakMax, pendingBreakMax);
      pageBase = Math.max(structuralPageIndex + 1, precedingBreakMax + 1);
      pendingBreakMax = 0;
      localBreakMax = 0;
      continue;
    }
    if (entry.kind === "break") {
      if (Number.isFinite(entry.page) && entry.page >= 1) {
        const page = Math.floor(entry.page);
        localBreakMax = Math.max(localBreakMax, page);
        pendingBreakMax = Math.max(pendingBreakMax, page);
      }
      continue;
    }
    if (!Number.isFinite(entry.number)) continue;
    // Un appel hors d'une feuille structurelle n'est pas nécessairement sur
    // la première page : les marqueurs de coupure précédents restent la source
    // de vérité pour les continuations d'une feuille ou les imports sans wrapper.
    const pageNumber = Math.max(1, pageBase, localBreakMax);
    result.set(entry.id || entry.number, Math.min(lastPageIndex, Math.max(0, pageNumber - 1)));
  }
  return result;
}

export function resolveWriterVisualPageIndex(
  anchorTop: number,
  firstPageTop: number,
  pageHeight: number,
  pageGap: number,
  scale: number,
  pageCount: number,
): number {
  if (![anchorTop, firstPageTop, pageHeight, pageGap, scale, pageCount].every(Number.isFinite)
    || pageHeight <= 0 || pageGap < 0 || scale <= 0 || pageCount < 1) return 0;
  const stride = (pageHeight + pageGap) * scale;
  if (stride <= 0) return 0;
  const relativeTop = Math.max(0, anchorTop - firstPageTop);
  return Math.min(Math.max(0, Math.floor(relativeTop / stride)), Math.ceil(pageCount) - 1);
}

/** Réserve uniquement la partie des notes qui empiète sur le corps éditable.
 * Les notes déjà entièrement dans la marge basse ne doivent pas réduire la zone de texte.
 * scale convertit les coordonnées visuelles (getBoundingClientRect) en pixels papier.
 */
/** Calcule la limite basse réelle d'une page visuelle avant son séparateur.
 * Les marqueurs AutoPages portent la page suivante et le blanc restant en pixels papier.
 * Cette mesure évite de confondre une feuille structurelle multi-pages avec une page visuelle.
 */
export function resolveWriterVisualPageContentBottom(
  fallbackBottom: number,
  markers: Array<{ nextPage: number; top: number; remaining: number; scale: number }>,
  nextPageNumber: number,
): number {
  if (!Number.isFinite(fallbackBottom) || !Number.isFinite(nextPageNumber) || nextPageNumber < 2) return 0;
  const marker = markers.find(item => item.nextPage === nextPageNumber
    && [item.top, item.remaining, item.scale].every(Number.isFinite)
    && item.remaining >= 0 && item.scale > 0);
  return marker ? marker.top + marker.remaining * marker.scale : fallbackBottom;
}

/** Calcule la limite basse de rédaction à partir du rectangle physique de la feuille.
 * bottomInset est exprimé en pixels papier ; scale convertit les pixels écran en pixels papier.
 */
export function resolveWriterPageContentBottomFromSurface(
  surfaceBottom: number,
  bottomInset: number,
  scale = 1,
): number {
  if (![surfaceBottom, bottomInset, scale].every(Number.isFinite) || scale <= 0) return 0;
  return surfaceBottom - Math.max(0, bottomInset) / scale;
}

export function calculateWriterNoteOverlapReserve(
  contentBottom: number,
  noteTop: number,
  scale = 1,
  safetyGap = 10,
): number {
  if (![contentBottom, noteTop, scale, safetyGap].every(Number.isFinite) || scale <= 0) return 0;
  const overlap = Math.max(0, contentBottom - noteTop) * scale;
  return overlap > 0 ? Math.ceil(overlap + Math.max(0, safetyGap)) : 0;
}

/** Détermine la hauteur de rédaction à partir de la vraie boîte du papier.
 * Le DOM calculé prévaut sur la soustraction théorique des marges : les règles
 * CSS finales, bordures et arrondis du navigateur sont ainsi réellement pris en compte.
 */
export function resolveWriterUsableHeight(
  pageHeight: number,
  paddingTop: number,
  paddingBottom: number,
  measuredContentHeight = 0,
): number {
  const safe = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;
  const measured = safe(measuredContentHeight);
  // Si le DOM a fourni une mesure réelle, elle est l'autorité : ne jamais
  // inventer 120 px de zone de texte quand l'en-tête, le pied ou les notes
  // ont réellement réduit l'espace disponible. Cette marge fictive faisait
  // déborder le dernier texte vers la zone des notes / le bas du papier.
  const physicalUsable = Math.max(0, safe(pageHeight) - safe(paddingTop) - safe(paddingBottom));
  // contentDOM peut grandir avec son texte : sa hauteur mesurée n'est pas
  // une autorisation d'agrandir la feuille. La pagination reste bornée par
  // la hauteur physique du papier, tout en respectant une zone mesurée plus courte.
  if (measured > 0) return Math.min(measured, physicalUsable);
  return physicalUsable;
}

/** Ramène une coupure automatique à une frontière de mot, sans modifier le document ProseMirror. */
export function findWriterWordBoundary(node: ProseMirrorNode, candidateOffset: number): number | null {
  if (!Number.isFinite(candidateOffset)) return null;
  const limit = Math.max(0, Math.floor(candidateOffset));
  let boundary: number | null = null;
  // Parcourir les vrais nœuds texte conserve les positions ProseMirror même
  // lorsque le paragraphe contient plusieurs marques ou des nœuds inline.
  node.descendants((child, childPosition) => {
    if (child.isText && child.text) {
      for (let index = 0; index < child.text.length; index += 1) {
        const afterCharacter = childPosition + index + 1;
        if (afterCharacter > limit) break;
        if (/\s/u.test(child.text[index] || "")) boundary = afterCharacter;
      }
      return;
    }
    // Un saut de ligne explicite ou un objet inline atomique est une frontière
    // structurelle sûre : ne jamais tenter de placer une coupure à l'intérieur.
    if ((child.type.name === "hardBreak" || (child.isInline && child.isAtom))
      && childPosition + child.nodeSize <= limit) {
      boundary = childPosition + child.nodeSize;
    }
  });
  return boundary;
}

/** Trouve une coupure de mot ; si un jeton unique remplit plusieurs pages,
 * utilise le dernier début/fin de graphème mesuré pour éviter le débordement.
 * La position reste relative au contenu ProseMirror et ne modifie pas le texte. */
export function findWriterTextBoundary(node: ProseMirrorNode, candidateOffset: number): number | null {
  const wordBoundary = findWriterWordBoundary(node, candidateOffset);
  if (wordBoundary !== null) return wordBoundary;
  if (!Number.isFinite(candidateOffset)) return null;
  const limit = Math.max(0, Math.floor(candidateOffset));
  let fallback: number | null = null;
  const Segmenter = (Intl as unknown as {
    Segmenter?: new (locales?: string | string[], options?: { granularity: "grapheme" }) => {
      segment(input: string): Iterable<{ segment: string; index: number }>;
    };
  }).Segmenter;
  node.descendants((child, childPosition) => {
    if (child.isText && child.text) {
      if (Segmenter) {
        const segmenter = new Segmenter(undefined, { granularity: "grapheme" });
        for (const part of segmenter.segment(child.text)) {
          const end = childPosition + part.index + part.segment.length;
          if (end > limit) break;
          fallback = end;
        }
      } else {
        let offset = 0;
        for (const character of child.text) {
          offset += character.length;
          const end = childPosition + offset;
          if (end > limit) break;
          fallback = end;
        }
      }
      return;
    }
    if ((child.type.name === "hardBreak" || (child.isInline && child.isAtom))
      && childPosition + child.nodeSize <= limit) {
      fallback = childPosition + child.nodeSize;
    }
  });
  return fallback;
}

/** Retrouve la dernière position de texte réellement située dans la zone disponible.
 * posAtCoords peut tomber dans la marge située après le dernier glyphe et renvoyer
 * la fin du paragraphe : on remonte alors progressivement dans la dernière ligne
 * au lieu de déplacer tout le paragraphe et de laisser un blanc inutile.
 */
export function findWriterTextSplitPosition(
  boundaryY: number,
  maxProbe: number,
  findPositionAtY: (y: number) => number | null,
  isInsideTextblock: (position: number) => boolean,
): number | null {
  if (!Number.isFinite(boundaryY) || !Number.isFinite(maxProbe) || maxProbe < 0) return null;
  const steps = Math.ceil(Math.min(maxProbe, 80));
  for (let offset = 0; offset <= steps; offset += 1) {
    const position = findPositionAtY(boundaryY - offset);
    if (position !== null && Number.isFinite(position) && isInsideTextblock(position)) return position;
  }
  return null;
}

/** Cherche une position de texte sur plusieurs abscisses de la ligne.
 * Les documents DOCX peuvent avoir des retraits de première ligne, des alignements
 * centrés ou à droite : sonder uniquement le bord gauche peut tomber dans le blanc
 * du retrait et empêcher AutoPages de trouver le dernier mot qui tient sur la feuille.
 */
export function findWriterTextPositionAcrossLine(
  left: number,
  width: number,
  y: number,
  findPositionAtCoords: (x: number, y: number) => number | null,
  isValidTextPosition: (position: number) => boolean,
): number | null {
  if (![left, width, y].every(Number.isFinite) || width <= 0) return null;
  // Du bord droit vers le gauche : utile pour les paragraphes alignés à droite,
  // centrés ou indentés, tout en retombant sur les paragraphes classiques.
  for (const fraction of [0.92, 0.72, 0.5, 0.28, 0.08]) {
    const position = findPositionAtCoords(left + width * fraction, y);
    if (position !== null && Number.isFinite(position) && isValidTextPosition(position)) return position;
  }
  return null;
}

/** Recherche une position ProseMirror par sa coordonnée verticale lorsque posAtCoords échoue.
 * Les positions d'un textblock suivent l'ordre visuel des lignes ; cette recherche
 * dichotomique évite de laisser un paragraphe entier déborder lorsqu'un point de
 * sondage tombe dans une marge, un retrait ou un fragment inline.
 */
export function findWriterTextPositionByVerticalBoundary(
  contentSize: number,
  startPosition: number,
  boundaryY: number,
  getTopAtPosition: (position: number) => number | null,
  isValidPosition: (position: number) => boolean,
): number | null {
  if (!Number.isFinite(contentSize) || !Number.isFinite(startPosition)
    || !Number.isFinite(boundaryY) || contentSize < 2) return null;
  let low = 1;
  let high = Math.floor(contentSize) - 1;
  let best: number | null = null;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const position = startPosition + middle;
    const top = getTopAtPosition(position);
    if (top === null || !Number.isFinite(top)) {
      // Une position non mesurable ne doit jamais devenir une coupure.
      high = middle - 1;
      continue;
    }
    if (top <= boundaryY) {
      best = position;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  // Un offset situé dans un atome ou une frontière non éditable ne doit pas
  // empêcher de retrouver le caractère éditable immédiatement précédent.
  while (best !== null && best > startPosition && !isValidPosition(best)) best -= 1;
  return best !== null && isValidPosition(best) ? best : null;
}

/** Calcule les coupures entre lignes sans jamais couper une ligne de tableau. */
export function calculateTableRowBreaks(rowHeights: number[], usableHeight: number, initialUsed = 0) {
  const limit = Number.isFinite(usableHeight) && usableHeight > 0 ? usableHeight : 1;
  let used = Number.isFinite(initialUsed) ? Math.max(0, initialUsed) : 0;
  const breaks: Array<{ index: number; usedBefore: number }> = [];
  rowHeights.forEach((rawHeight, index) => {
    const height = Number.isFinite(rawHeight) ? Math.max(0, rawHeight) : 0;
    if (used > 0 && used + height > limit) {
      breaks.push({ index, usedBefore: used });
      used = 0;
    }
    used += height;
  });
  return { breaks, used };
}

/** Calcule les coupures d’un tableau ou d’une liste avec une réserve de notes différente pour chaque page. */
export function calculateTableRowBreaksWithPageReserves(
  rowHeights: number[],
  baseUsableHeight: number,
  initialUsed: number,
  initialPage: number,
  reserveForPage: (page: number) => number,
) {
  const base = Number.isFinite(baseUsableHeight) ? Math.max(0, baseUsableHeight) : 0;
  let page = Math.max(1, Math.floor(Number.isFinite(initialPage) ? initialPage : 1));
  let used = Number.isFinite(initialUsed) ? Math.max(0, initialUsed) : 0;
  const reserve = (pageNumber: number) => Math.max(0, Number(reserveForPage(pageNumber)) || 0);
  // Ne pas fabriquer une réserve minimale : elle ferait entrer tableaux et
  // listes dans les notes quand l'espace physique disponible est inférieur.
  const usable = (pageNumber: number) => Math.max(0, base - reserve(pageNumber));
  const breaks: Array<{ index: number; usedBefore: number; noteReserve: number }> = [];
  const overflowIndices: number[] = [];
  rowHeights.forEach((rawHeight, index) => {
    const height = Number.isFinite(rawHeight) ? Math.max(0, rawHeight) : 0;
    if (used > 0 && used + height > usable(page)) {
      breaks.push({ index, usedBefore: used, noteReserve: reserve(page) });
      page += 1;
      used = 0;
    }

    const firstPageCapacity = usable(page);
    // Les rangées/listes restent indivisibles dans le document ProseMirror,
    // mais leur hauteur physique peut couvrir plusieurs feuilles. Le compteur
    // doit donc avancer sur chaque feuille traversée, sinon Writer ne crée pas
    // les surfaces blanches correspondantes et sous-compte le document.
    if (height > firstPageCapacity) {
      overflowIndices.push(index);
      // Avant le premier vrai calcul de géométrie, base peut être nul.
      // Ne pas parcourir artificiellement des milliers de pages sans hauteur
      // imprimable : conserver le bloc comme débordement mesuré sur la page.
      if (base <= 0) {
        used += height;
        return;
      }
      let remaining = height;
      let capacity = firstPageCapacity;
      while (remaining > 0) {
        if (capacity <= 0) {
          // Une réserve de notes peut occuper entièrement plusieurs feuilles.
          // On avance jusqu'à la première feuille réellement imprimable, sans
          // plafond de pages : la pagination du document ne doit pas être limitée.
          page += 1;
          capacity = usable(page);
          continue;
        }
        if (remaining <= capacity) break;
        remaining -= capacity;
        page += 1;
        capacity = usable(page);
      }
      used = remaining;
    } else {
      used += height;
    }
  });
  return { breaks, used, pageNumber: page, overflowIndices };
}

/** Reconnaît un saut manuel à la fin d'une feuille structurelle.
 * Le plugin Writer ajoute parfois un paragraphe vide après ce saut pour garder
 * une position de saisie valide ; ce paragraphe technique ne doit pas compter
 * comme du contenu entre deux feuilles physiques.
 */
export function shouldStartNewPageBeforeBlock(pageUsed: number, pageBreakBefore: boolean): boolean {
  return pageBreakBefore && Number.isFinite(pageUsed) && pageUsed > 0;
}
export function writerPageEndsWithExplicitBreak(page: {
  childCount: number;
  child(index: number): { type: { name: string }; content: { size: number } };
}): boolean {
  for (let index = page.childCount - 1; index >= 0; index--) {
    const child = page.child(index);
    if (child.type.name === "paragraph" && child.content.size === 0) continue;
    return child.type.name === "pageBreak";
  }
  return false;
}

/** Une page structurelle suivante ne doit pas être comptée deux fois si le
 * saut explicite précédent a déjà avancé le compteur visuel AutoPages. */
export function shouldCountStructuralPageAfterPrevious(
  structuralPageIndex: number,
  previousPageEndedWithBreak: boolean,
): boolean {
  return Number.isFinite(structuralPageIndex)
    && structuralPageIndex > 0
    && !previousPageEndedWithBreak;
}

/** Indique si un saut de page est suivi d'un contenu réellement imprimable.
 * forceFollowingPage préserve aussi une page volontairement vide, notamment
 * après « Page vierge » ou un saut manuel placé en fin de document.
 */
export function hasWriterContentAfterPageBreak(
  doc: ProseMirrorNode,
  afterPosition: number,
  forceFollowingPage = false,
): boolean {
  if (forceFollowingPage) return true;
  const start = Math.max(0, Math.min(doc.content.size, Number.isFinite(afterPosition) ? afterPosition : 0));
  let found = false;
  doc.nodesBetween(start, doc.content.size, node => {
    if (node.isText && Boolean(node.text?.trim())) {
      found = true;
      return false;
    }
    if (node.type.name === "table" || node.type.name === "image" || (node.isAtom && node.type.name !== "pageBreak")) {
      found = true;
      return false;
    }
    return !found;
  });
  return found;
}

/** Exécute un recalcul sans laisser une exception bloquer les mesures suivantes. */
export function runWriterPaginationSafely(run: () => void, onError: (error: unknown) => void): boolean {
  try {
    run();
    return true;
  } catch (error) {
    onError(error);
    return false;
  }
}

export const AutoPages = Extension.create({
  name: "autoPages",
  addProseMirrorPlugins() {
    const key = new PluginKey<DecorationSet>("autoPages");
    return [
      new Plugin({
        key,
        state: {
          init: () => DecorationSet.empty,
          // Conserve les séparations existantes pendant la frappe au lieu de tout détruire
          apply: (tr, previous) => tr.getMeta(key) ?? previous.map(tr.mapping, tr.doc),
        },
        props: {
          decorations: (state) => key.getState(state),
          // Sur mobile, un appui dans le grand paragraphe vide de fin de feuille
          // doit toujours placer le curseur dans cette vraie zone ProseMirror.
          // Le calcul natif des coordonnées peut sinon viser le bloc précédent
          // lorsque le paragraphe vide est étiré sur toute la réserve basse.
          handleClick(view, _position, event) {
            const target = event.target;
            if (!(target instanceof HTMLElement)) return false;
            if (target.closest(".writer-internal-notes, .writer-footer-row, .writer-internal-header")) return false;
            const pageElement = target.closest<HTMLElement>(".writer-page-node, .a4-page");
            if (!pageElement) return false;

            let editableEndPosition: number | null = null;
            view.state.doc.descendants((node, position) => {
              if (node.type.name !== "writerPage") return true;
              if (view.nodeDOM(position) !== pageElement) return false;
              const last = node.lastChild;
              if (last?.type.name !== "paragraph" || last.content.size !== 0) return false;
              const lastPosition = position + node.nodeSize - last.nodeSize - 1;
              const lastElement = view.nodeDOM(lastPosition);
              const contentDOM = pageElement.querySelector<HTMLElement>(":scope > .writer-page-node-content");
              const clickedInsideEnd = lastElement instanceof HTMLElement
                && (lastElement === target || lastElement.contains(target));
              // Sur certains navigateurs tactiles, l'appui dans le blanc sous le
              // dernier bloc cible le contentDOM parent plutôt que le paragraphe
              // vide étiré par flex. Sans ce cas, ProseMirror replace le curseur
              // dans le paragraphe précédent et la frappe semble écraser le texte.
              const previousBlock = lastElement instanceof HTMLElement
                ? lastElement.previousElementSibling
                : null;
              const previousBottom = previousBlock instanceof HTMLElement
                ? previousBlock.getBoundingClientRect().bottom
                : null;
              const contentRect = contentDOM?.getBoundingClientRect();
              // Android peut remonter la feuille elle-même comme cible du toucher,
              // même lorsque l'appui se trouve dans le blanc éditable du contentDOM.
              // Vérifier les coordonnées dans la vraie boîte de contenu évite de
              // confondre ce blanc avec la marge du pied de page ou le bureau.
              const clickedTrailingBlank = (target === contentDOM || target === pageElement)
                && isWriterTrailingBlankAreaClick(
                  event.clientY,
                  previousBottom,
                  contentRect ? {
                    left: contentRect.left,
                    right: contentRect.right,
                    top: contentRect.top,
                    bottom: contentRect.bottom,
                  } : undefined,
                  event.clientX,
                );
              if (clickedInsideEnd || clickedTrailingBlank) {
                editableEndPosition = lastPosition + 1;
              }
              return false;
            });

            if (editableEndPosition === null) return false;
            const selection = TextSelection.near(view.state.doc.resolve(editableEndPosition));
            view.dispatch(view.state.tr.setSelection(selection).scrollIntoView());
            return true;
          },
        },
        view(view) {
          let timer: ReturnType<typeof setTimeout>;
          let immediateReflowRequested = false;
          const captureEnterForReflow = (event: Event) => {
            const key = event.type === "keydown" ? (event as KeyboardEvent).key : "";
            // Les claviers virtuels Android peuvent émettre beforeinput sans
            // produire un keydown Enter exploitable.
            const inputType = event.type === "beforeinput" ? (event as InputEvent).inputType : "";
            if (isWriterParagraphBreakInput(key, inputType)) immediateReflowRequested = true;
          };
          // Capture avant les gestionnaires ProseMirror et couvre les claviers
          // physiques comme les claviers virtuels Android.
          view.dom.addEventListener("keydown", captureEnterForReflow, true);
          view.dom.addEventListener("beforeinput", captureEnterForReflow, true);
          let frame: number | null = null;
          let running = false;

          const gapWidget = (pos: number, rest: number, page: number, inline: boolean, noteReserve: number, pagePaddingTop = paddingTop, pagePaddingBottom = paddingBottom, tableColumns?: number, listItem = false) => Decoration.widget(
            pos,
            () => {
              const el = tableColumns
                ? document.createElement("tr")
                : listItem ? document.createElement("li") : document.createElement(inline ? "span" : "div");
              el.className = tableColumns ? "auto-page-gap auto-table-page-gap" : listItem ? "auto-page-gap auto-list-page-gap" : "auto-page-gap";
              const gap = calculatePageGapGeometry(rest, pagePaddingTop, pagePaddingBottom, WRITER_PAGE_SEPARATOR_GAP, noteReserve);
              el.style.height = `${gap.height}px`;
              el.style.setProperty("--writer-gap-height", `${gap.height}px`);
              el.style.setProperty("--writer-gap-separator-start", `${gap.separatorStart}px`);
              el.style.setProperty("--writer-gap-separator-end", `${gap.separatorEnd}px`);
              el.style.setProperty("--gap-rest", `${rest}px`);
              if (listItem && el instanceof HTMLLIElement) {
                el.style.listStyleType = "none";
                el.style.counterIncrement = "none";
                el.style.display = "block";
                el.style.margin = "0";
                el.style.padding = "0";
              }
              if (tableColumns && el instanceof HTMLTableRowElement) {
                const cell = el.insertCell();
                cell.colSpan = tableColumns;
                cell.setAttribute("aria-hidden", "true");
                cell.style.height = `${gap.height}px`;
                cell.style.padding = "0";
                cell.style.border = "0";
                cell.style.fontSize = "0";
                cell.style.lineHeight = "0";
              }
              el.setAttribute("contenteditable", "false");
              el.dataset["nextPage"] = String(page);
              return el;
            },
            { side: -1, key: `page-break-${pos}-${Math.round(rest)}` }
          );
          let paddingTop = 96;
          let paddingBottom = 96;

          const measure = () => {
            if (running || view.isDestroyed) return;
            if (view.composing) { schedule(); return; }
            running = true;

            const completed = runWriterPaginationSafely(() => {
            const dom = view.dom;
            const desk = dom.closest<HTMLElement>(".writer-paper-desk");
            const scrollTop = desk?.scrollTop ?? 0;
            // Mesure sur la mise en page sans séparateurs, pour que les hauteurs restent exactes
            view.dispatch(view.state.tr.setMeta(key, DecorationSet.empty));
            const pageNode = dom.querySelector<HTMLElement>(".writer-page-node, .a4-page") ?? dom;
            const rootStyle = getComputedStyle(dom);
            const firstPageStyle = getComputedStyle(pageNode);
            const paper = dom.closest<HTMLElement>(".writer-paper-desk");
            const defaultFormat = WRITER_PAPER_FORMATS.find(value => paper?.classList.contains(`format-${value}`)) ?? "A4";
            const defaultLandscape = !!paper?.classList.contains("orientation-Paysage");
            const defaultWidth = parseFloat(rootStyle.getPropertyValue("--writer-page-width")) || pageNode.clientWidth || dom.clientWidth || 794;
            const pageHeight = parseFloat(rootStyle.getPropertyValue("--writer-page-height"))
              || pageGeometry(defaultWidth, defaultLandscape, defaultFormat).height;
            const lineHeight = parseFloat(firstPageStyle.lineHeight) || parseFloat(firstPageStyle.fontSize) * 1.4 || 20;
            let noteReserves: number[] = [];
            try {
              const parsed: unknown = JSON.parse(dom.dataset["noteReserves"] || "[]");
              if (Array.isArray(parsed)) noteReserves = parsed.map(value => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0);
            } catch { noteReserves = []; }
            const noteReserveForPage = (pageNumber: number) => noteReserves[Math.max(0, pageNumber - 1)] || 0;

            const decos: Decoration[] = [];
            let used = 0;
            let number = 1;

            let pageIndex = 0;
            let previousPageEndedWithBreak = false;
            const pendingTableSplit: { current: { pos: number; row: ProseMirrorNode; fragments: [ProseMirrorNode, ProseMirrorNode] } | null } = { current: null };
            view.state.doc.forEach((page, pagePos) => {
              if (pendingTableSplit.current || page.type.name !== "writerPage") return;
              if (pageIndex > 0) {
                // Une feuille structurelle suivante est déjà une nouvelle page.
                // Si la feuille précédente se terminait par un saut manuel, ce
                // saut a déjà incrémenté le compteur : ne pas compter deux fois.
                // Les séparateurs automatiques restent réservés aux coupures
                // à l'intérieur d'une même feuille.
                if (shouldCountStructuralPageAfterPrevious(pageIndex, previousPageEndedWithBreak)) number++;
                used = 0;
              }
              pageIndex++;
              const pageElement = view.nodeDOM(pagePos);
              const pageStyle = pageElement instanceof HTMLElement ? getComputedStyle(pageElement) : firstPageStyle;
              const rawPageSettings = pageElement instanceof HTMLElement ? pageElement.dataset["pageSettings"] || "{}" : "{}";
              const pageSettings = normalizeWriterPageSettings(rawPageSettings, {
                format: defaultFormat,
                orientation: defaultLandscape ? "Paysage" : "Portrait",
              });
              const pageFormat = WRITER_PAPER_FORMATS.find(value => value === pageSettings["format"]) ?? defaultFormat;
              const pageLandscape = pageSettings["orientation"] === "Paysage"
                ? true : pageSettings["orientation"] === "Portrait" ? false : defaultLandscape;
              const pageWidth = parseFloat(pageStyle.getPropertyValue("--writer-page-width"))
                || pageElement instanceof HTMLElement && pageElement.clientWidth
                || defaultWidth;
              const structuralPageHeight = parseFloat(pageStyle.getPropertyValue("--writer-page-height"))
                || pageGeometry(pageWidth, pageLandscape, pageFormat).height;
              const pageInsets = resolveWriterVerticalPageReserves(
                pageStyle.getPropertyValue("--writer-page-padding-top") || rootStyle.getPropertyValue("--writer-page-padding-top"),
                pageStyle.getPropertyValue("--writer-page-padding-bottom") || rootStyle.getPropertyValue("--writer-page-padding-bottom"),
                pageStyle.paddingTop,
                pageStyle.paddingBottom,
              );
              paddingTop = pageInsets.top;
              paddingBottom = pageInsets.bottom;
              const pageLineHeight = parseFloat(pageStyle.lineHeight) || parseFloat(pageStyle.fontSize) * 1.4 || lineHeight;
              const paperContent = pageElement instanceof HTMLElement
                ? pageElement.querySelector<HTMLElement>(":scope > .writer-page-node-content")
                : null;
              const baseUsable = resolveWriterUsableHeight(
                structuralPageHeight,
                paddingTop,
                paddingBottom,
                paperContent?.clientHeight ?? 0,
              );
              page.forEach((node, offset, index) => {
              if (pendingTableSplit.current) return;
              let noteReserve = noteReserveForPage(number);
              let usable = Math.max(0, baseUsable - noteReserve);
              const pos = pagePos + 1 + offset;
              const element = view.nodeDOM(pos);
              if (!(element instanceof HTMLElement)) return;
              // Le dernier paragraphe vide est une vraie zone de saisie qui remplit
              // le bas de la feuille. Sa hauteur visuelle ne doit pas être comptée
              // comme du texte, sinon AutoPages le repousserait sur la page suivante.
              if (index === page.childCount - 1 && node.type.name === "paragraph" && node.content.size === 0) return;
              const elementStyle = getComputedStyle(element);
              const marginTop = parseFloat(elementStyle.marginTop || "0") || 0;
              const marginBottom = parseFloat(elementStyle.marginBottom || "0") || 0;
              const previousNode = index > 0 ? page.child(index - 1) : null;
              let previousMarginBottom = 0;
              if (previousNode && previousNode.type.name !== "pageBreak") {
                const previousElement = view.nodeDOM(pos - previousNode.nodeSize);
                if (previousElement instanceof HTMLElement) {
                  previousMarginBottom = parseFloat(getComputedStyle(previousElement).marginBottom || "0") || 0;
                }
              }
              const collapsedMargin = previousNode
                ? calculateWriterCollapsedVerticalMargin(previousMarginBottom, marginTop)
                : marginTop;
              let marginAdjustment = collapsedMargin - previousMarginBottom;
              const isFlexibleEndParagraph = index === page.childCount - 1 && node.type.name === "paragraph";
              const elementRect = element.getBoundingClientRect();
              const elementScale = elementRect.width / (element.offsetWidth || 1) || 1;
              let contentHeight = 0;
              if (isFlexibleEndParagraph && node.content.size > 0) {
                // Le dernier paragraphe est étiré visuellement dans l'espace libre.
                // Une Range mesure seulement ses lignes réellement écrites, pas le blanc flex.
                const range = document.createRange();
                range.selectNodeContents(element);
                const actualLineHeight = parseFloat(elementStyle.lineHeight) || pageLineHeight;
                // Les rectangles de Range sont zoomés par le navigateur, contrairement
                // aux hauteurs offsetHeight utilisées par la pagination. Les ramener
                // à l'échelle CSS du papier évite de compter deux fois le zoom.
                contentHeight = calculateWriterTextLinesHeight(
                  Array.from(range.getClientRects()).map(rect => ({ top: rect.top, height: rect.height })),
                  actualLineHeight,
                  elementScale,
                );
                contentHeight = Math.max(contentHeight, range.getBoundingClientRect().height / elementScale);
                range.detach?.();
              }
              const blockContentHeight = calculateWriterBlockHeight(
                element.offsetHeight,
                contentHeight,
                parseFloat(elementStyle.lineHeight) || pageLineHeight,
                isFlexibleEndParagraph,
              );
              const heightOnCurrentPage = blockContentHeight + marginBottom + marginAdjustment;
              const heightOnFreshPage = blockContentHeight + marginTop + marginBottom;
              let height = heightOnCurrentPage;

              if (shouldStartNewPageBeforeBlock(used, Boolean(node.attrs["pageBreakBefore"]))) {
                number++;
                decos.push(gapWidget(pos, Math.max(0, usable - used), number, false, noteReserve, paddingTop, paddingBottom));
                used = 0;
                height = heightOnFreshPage;
                marginAdjustment = marginTop;
                noteReserve = noteReserveForPage(number);
                usable = Math.max(0, baseUsable - noteReserve);
              }

              const keepWithNext = Boolean(node.attrs["keepWithNext"]);
              let nextBlockHeight: number | undefined;
              let hasNextBlock = false;
              if (keepWithNext && index + 1 < page.childCount) {
                const nextNode = page.child(index + 1);
                const nextElement = nextNode.type.name === "pageBreak" ? null : view.nodeDOM(pos + node.nodeSize);
                if (nextElement instanceof HTMLElement) {
                  nextBlockHeight = nextElement.offsetHeight + parseFloat(getComputedStyle(nextElement).marginBottom || "0");
                  hasNextBlock = true;
                }
              }
              const keptPlacement = resolveWriterKeptBlockPlacement(used, height, usable, {
                keepWithNext,
                hasNext: hasNextBlock,
                nextBlockHeight,
                keepTogether: Boolean(node.attrs["keepTogether"]) || node.type.name === "image",
              });
              if (keptPlacement.moveToNextPage) {
                number++;
                decos.push(gapWidget(pos, Math.max(0, usable - used), number, false, noteReserve, paddingTop, paddingBottom));
                // Une fois déplacé, le bloc repart avec sa marge haute complète :
                // la marge basse du bloc précédent ne traverse pas la coupure.
                used = heightOnFreshPage;
                return;
              }

              if (node.type.name === "pageBreak") {
                if (isContinuousWriterSectionBreak(Boolean(node.attrs["sectionBreak"]), node.attrs["sectionLayout"])) {
                  // La frontière reste dans le document pour conserver les colonnes et
                  // la géométrie Word, mais elle ne consomme ni page ni espace vertical.
                  element.classList.remove("writer-explicit-gap");
                  delete element.dataset["nextPage"];
                  element.style.height = "0px";
                  element.style.setProperty("--writer-gap-height", "0px");
                  element.style.setProperty("--writer-gap-separator-start", "0px");
                  element.style.setProperty("--writer-gap-separator-end", "0px");
                  element.style.setProperty("--gap-rest", "0px");
                  return;
                }
                element.classList.add("writer-explicit-gap");
                if (hasWriterContentAfterPageBreak(view.state.doc, pos + node.nodeSize, Boolean(node.attrs["forceNextPage"]))) {
                  number++;
                  element.dataset["nextPage"] = String(number);
                  const rest = Math.max(0, usable - used);
                  const gap = calculatePageGapGeometry(rest, paddingTop, paddingBottom, WRITER_PAGE_SEPARATOR_GAP, noteReserve);
                  element.style.height = `${gap.height}px`;
                  element.style.setProperty("--writer-gap-height", `${gap.height}px`);
                  element.style.setProperty("--writer-gap-separator-start", `${gap.separatorStart}px`);
                  element.style.setProperty("--writer-gap-separator-end", `${gap.separatorEnd}px`);
                  element.style.setProperty("--gap-rest", `${rest}px`);
                  used = 0;
                } else {
                  delete element.dataset["nextPage"];
                  // Un saut final ne doit ni créer une feuille blanche ni gonfler le compteur.
                  element.style.height = "0px";
                  element.style.setProperty("--writer-gap-height", "0px");
                  element.style.setProperty("--writer-gap-separator-start", "0px");
                  element.style.setProperty("--writer-gap-separator-end", "0px");
                  element.style.setProperty("--gap-rest", "0px");
                }
                return;
              }

              if (node.type.name === "table") {
                const rowEntries: Array<{ pos: number; height: number; element: HTMLElement }> = [];
                const tableStyle = getComputedStyle(element);
                const marginTop = parseFloat(tableStyle.marginTop) || 0;
                const marginBottom = parseFloat(tableStyle.marginBottom) || 0;
                node.forEach((row, rowOffset, rowIndex) => {
                  const rowPos = pos + 1 + rowOffset;
                  const rowDom = view.nodeDOM(rowPos);
                  if (!(rowDom instanceof HTMLElement)) return;
                  // Si la rangée dépasse la place restante, tenter une vraie coupure
                  // ProseMirror entre blocs de cellules. Les rangées avec fusion
                  // verticale, hauteur Word fixe ou bloc indivisible restent intactes.
                  const availableForRow = Math.max(0, usable - used - (rowIndex === 0 ? marginAdjustment : 0));
                  if (!pendingTableSplit.current && rowDom.offsetHeight > availableForRow && row.childCount > 0) {
                    const cellElements = Array.from(rowDom.children).filter((child): child is HTMLElement =>
                      child instanceof HTMLElement && (child.tagName === "TD" || child.tagName === "TH"));
                    // Les frontières mesurées dans le DOM doivent correspondre
                    // exactement aux enfants ProseMirror de chaque cellule.
                    // Un wrapper NodeView, une décoration ou un bloc technique
                    // supplémentaire invalide la mesure : dans ce cas on refuse
                    // la coupure plutôt que de déplacer/perdre du contenu.
                    const cellBlocks = cellElements.map(cellElement => Array.from(cellElement.children));
                    const domMatchesModel = cellElements.length === row.childCount &&
                      cellBlocks.every((blocks, cellIndex) =>
                        blocks.length === row.child(cellIndex).childCount &&
                        blocks.every(block => block instanceof HTMLElement),
                      );
                    if (domMatchesModel) {
                      const heightsByCell = cellBlocks.map(blocks =>
                        blocks.map(block => {
                          const blockElement = block as HTMLElement;
                          const blockStyle = getComputedStyle(blockElement);
                          return calculateWriterLogicalDomHeight(
                            blockElement.offsetHeight,
                            parseFloat(blockStyle.marginTop) || 0,
                            parseFloat(blockStyle.marginBottom) || 0,
                          );
                        }),
                      );
                      const boundaries = findWriterTableRowBlockBoundaries(heightsByCell, availableForRow);
                      const fragments = boundaries ? splitWriterTableRowAtCellBlockBoundaries(row, boundaries) : null;
                      if (fragments) pendingTableSplit.current = { pos: rowPos, row, fragments };
                    }
                  }
                  const rowHeight = calculateWriterLogicalDomHeight(
                    rowDom.offsetHeight,
                    rowIndex === 0 ? marginAdjustment : 0,
                    rowIndex === node.childCount - 1 ? marginBottom : 0,
                  );
                  delete rowDom.dataset["paginationOverflow"];
                  rowEntries.push({ pos: rowPos, height: rowHeight, element: rowDom });
                });
                if (rowEntries.length === node.childCount) {
                  const rowLayout = calculateTableRowBreaksWithPageReserves(rowEntries.map(row => row.height), baseUsable, used, number, noteReserveForPage);
                  rowLayout.overflowIndices.forEach(index => {
                    const row = rowEntries[index];
                    if (row) row.element.dataset["paginationOverflow"] = "true";
                  });
                  const columns = Math.max(1, ...Array.from({ length: node.childCount }, (_, index) => {
                    const row = node.child(index);
                    let count = 0;
                    row.forEach(cell => { count += Math.max(1, Number(cell.attrs["colspan"]) || 1); });
                    return count;
                  }));
                  rowLayout.breaks.forEach(point => {
                    number++;
                    const row = rowEntries[point.index];
                    if (row) decos.push(gapWidget(row.pos, Math.max(0, baseUsable - point.noteReserve - point.usedBefore), number, false, point.noteReserve, paddingTop, paddingBottom, columns));
                  });
                  number = rowLayout.pageNumber;
                  used = rowLayout.used;
                  return;
                }
              }

              if (node.type.name === "bulletList" || node.type.name === "orderedList") {
                const itemEntries: Array<{ pos: number; height: number; element: HTMLElement }> = [];
                const listStyle = getComputedStyle(element);
                const marginTop = parseFloat(listStyle.marginTop) || 0;
                const marginBottom = parseFloat(listStyle.marginBottom) || 0;
                node.forEach((item, itemOffset, itemIndex) => {
                  const itemPos = pos + 1 + itemOffset;
                  const itemDom = view.nodeDOM(itemPos);
                  if (!(itemDom instanceof HTMLElement)) return;
                  const itemHeight = calculateWriterLogicalDomHeight(
                    itemDom.offsetHeight,
                    itemIndex === 0 ? marginAdjustment : 0,
                    itemIndex === node.childCount - 1 ? marginBottom : 0,
                  );
                  delete itemDom.dataset["paginationOverflow"];
                  itemEntries.push({ pos: itemPos, height: itemHeight, element: itemDom });
                });
                if (itemEntries.length === node.childCount) {
                  const itemLayout = calculateTableRowBreaksWithPageReserves(itemEntries.map(item => item.height), baseUsable, used, number, noteReserveForPage);
                  itemLayout.overflowIndices.forEach(index => {
                    const item = itemEntries[index];
                    if (item) item.element.dataset["paginationOverflow"] = "true";
                  });
                  itemLayout.breaks.forEach(point => {
                    number++;
                    const item = itemEntries[point.index];
                    if (item) decos.push(gapWidget(item.pos, Math.max(0, baseUsable - point.noteReserve - point.usedBefore), number, false, point.noteReserve, paddingTop, paddingBottom, undefined, true));
                  });
                  number = itemLayout.pageNumber;
                  used = itemLayout.used;
                }
                return;
              }

              const rect = elementRect;
              const scale = elementScale;
              let consumed = 0;
              let guard = 0;
              let lastSplitPosition = pos;
              const maxIterations = writerTextPaginationIterationLimit(node.content.size);
              // Le texte remplit chaque page jusqu'en bas. La borne suit la taille
              // réelle du bloc : un long paragraphe ne s'arrête plus après un quota
              // arbitraire de pages. Chaque coupure doit avancer dans le document.
              while (used + height - consumed > usable && guard++ < maxIterations) {
                const avail = usable - used;
                if (node.isTextblock && node.content.size > 0 && (avail >= pageLineHeight || consumed > 0)) {
                  const boundaryY = rect.top + (consumed + avail) * scale - 1;
                  const measuredSplitPosition = findWriterTextSplitPosition(
                    boundaryY,
                    Math.max(2, pageLineHeight * scale),
                    probeY => findWriterTextPositionAcrossLine(
                      rect.left,
                      rect.width,
                      probeY,
                      (probeX, y) => view.posAtCoords({ left: probeX, top: y })?.pos ?? null,
                      candidate => candidate > pos + 1 && candidate < pos + node.nodeSize - 1,
                    ),
                    candidate => candidate > pos + 1 && candidate < pos + node.nodeSize - 1,
                  );
                  const fallbackSplitPosition = measuredSplitPosition === null
                    ? findWriterTextPositionByVerticalBoundary(
                      node.content.size,
                      pos + 1,
                      boundaryY,
                      candidate => {
                        try { return view.coordsAtPos(candidate, 1).top; } catch { return null; }
                      },
                      candidate => candidate > pos + 1 && candidate < pos + node.nodeSize - 1,
                    )
                    : null;
                  const resolvedSplitPosition = measuredSplitPosition ?? fallbackSplitPosition;
                  // posAtCoords peut tomber au milieu du dernier mot visible.
                  // On recule au dernier espace réel pour garder le mot entier
                  // sélectionnable et modifiable sur la feuille suivante.
                  const textOffset = resolvedSplitPosition === null ? -1 : resolvedSplitPosition - pos - 1;
                  const wordBoundary = resolvedSplitPosition === null ? null
                    : findWriterTextBoundary(node, textOffset);
                  const splitPosition = wordBoundary === null ? null : pos + 1 + wordBoundary;
                  if (splitPosition !== null && splitPosition > lastSplitPosition) {
                    lastSplitPosition = splitPosition;
                    const lineTop = (view.coordsAtPos(splitPosition, 1).top - rect.top) / scale;
                    const placed = Math.max(0, lineTop - consumed);
                    if (placed > 0 || consumed > 0) {
                      const previousReserve = noteReserve;
                      number++;
                      decos.push(gapWidget(splitPosition, Math.max(0, usable - used - placed), number, true, previousReserve, paddingTop, paddingBottom));
                      consumed += placed;
                      used = 0;
                      noteReserve = noteReserveForPage(number);
                      usable = Math.max(0, baseUsable - noteReserve);
                      if (placed === 0) consumed += pageLineHeight;
                      continue;
                    }
                  }
                }
                if (used > 0 && consumed === 0) {
                  const previousReserve = noteReserve;
                  number++;
                  decos.push(gapWidget(pos, Math.max(0, usable - used), number, false, previousReserve, paddingTop, paddingBottom));
                  used = 0;
                  noteReserve = noteReserveForPage(number);
                  usable = Math.max(0, baseUsable - noteReserve);
                  continue;
                }
                break;
              }
              used += Math.max(0, height - consumed);
              });
              previousPageEndedWithBreak = writerPageEndsWithExplicitBreak(page);
              // La dernière page virtuelle d'une feuille structurelle doit
              // conserver sa hauteur papier même si le dernier paragraphe
              // s'arrête avant le bas de la feuille.
              const lastPageFill = previousPageEndedWithBreak
                ? 0
                : Math.max(0, baseUsable - noteReserveForPage(number) - used);
              paperContent?.style.setProperty("--writer-last-page-fill", `${lastPageFill}px`);
            });

            if (pendingTableSplit.current) {
              // La transaction modifie le vrai document, pas seulement le DOM.
              // Une seule rangée est divisée par mesure ; le recalcul suivant
              // traite le fragment restant avec les nouvelles positions stables.
              const { pos, row, fragments } = pendingTableSplit.current;
              const transaction = view.state.tr
                .replaceWith(pos, pos + row.nodeSize, Fragment.fromArray(fragments))
                .setMeta("addToHistory", false);
              if (transaction.docChanged) {
                if (desk) desk.scrollTop = scrollTop;
                running = false;
                view.dispatch(transaction);
                schedule(true);
                return;
              }
            }
            view.dispatch(view.state.tr.setMeta(key, DecorationSet.create(view.state.doc, decos)));
            if (desk) desk.scrollTop = scrollTop;
            dom.dataset["pages"] = String(number);
            dom.style.setProperty("min-height", `${pageHeight}px`);
            running = false;
            }, error => {
              running = false;
              if (!view.isDestroyed) {
                view.dom.dataset["paginationState"] = "error";
                view.dom.dispatchEvent(new CustomEvent("writer-pagination-error", {
                  detail: { message: error instanceof Error ? error.message : String(error) },
                }));
              }
            });
            if (completed && !view.isDestroyed) delete view.dom.dataset["paginationState"];
          };

          // Les changements de géométrie (premier affichage, marges, format
          // et redimensionnement) doivent être visibles dès la prochaine frame.
          // Seules les modifications successives du texte restent regroupées
          // sur 300 ms pour éviter de recalculer la pagination à chaque frappe.
          const schedule = (immediate = false) => {
            clearTimeout(timer);
            if (frame !== null) {
              cancelAnimationFrame(frame);
              frame = null;
            }
            if (immediate) {
              frame = requestAnimationFrame(() => {
                frame = null;
                measure();
              });
            } else {
              timer = setTimeout(measure, 300);
            }
          };
          const resizeChange = () => schedule(true);
          const layoutChange = () => schedule(true);

          window.addEventListener("resize", resizeChange);
          view.dom.addEventListener("writer-layout-change", layoutChange);
          schedule(true);

          return {
            update: (v, old) => {
              const documentChanged = !old.doc.eq(v.state.doc);
              if (documentChanged) {
                const immediate = shouldImmediatelyReflowWriterAfterEnter(documentChanged, immediateReflowRequested);
                immediateReflowRequested = false;
                schedule(immediate);
              } else if (immediateReflowRequested) {
                // Un gestionnaire peut consommer Entrée sans modifier le document.
                immediateReflowRequested = false;
              }
            },
            destroy: () => {
              view.dom.removeEventListener("keydown", captureEnterForReflow, true);
              view.dom.removeEventListener("beforeinput", captureEnterForReflow, true);
              clearTimeout(timer);
              if (frame !== null) cancelAnimationFrame(frame);
              window.removeEventListener("resize", resizeChange);
              view.dom.removeEventListener("writer-layout-change", layoutChange);
            },
          };
        },
      }),
    ];
  },
});
