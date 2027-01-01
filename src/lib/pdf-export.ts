import { WRITER_PAPER_DIMENSIONS_MM, type WriterPaperFormat } from "./writer-viewport";
import { parseWriterCrop, normalizeWriterRotation, writerCropBounds, writerImageFlipScale, writerImageCanvasEffects } from "./writer-image-model";
import { distanceToPixels, formatPageNumber, writerPageReserves, writerInkForColor, shouldMoveKeptGroup, writerMarginPixels, normalizeWriterPageSettings } from "./writer-layout";
import { resolveWriterPageFrame } from "./writer-page-frame";
export { distanceToPixels } from "./writer-layout";

/** Keep the printable text area clear of the header, footer and footnotes. */
export function pageContentReserves(marginPx: number, headerDistance = "1.25cm", footerDistance = "1.25cm", headerExtraPx = 30, footerExtraPx = 30) {
  return writerPageReserves(marginPx, headerDistance, footerDistance, headerExtraPx, footerExtraPx);
}

export function footerPageNumberSharesLine(
  footerTextLines: number,
  pageNumbers: boolean | undefined,
  footerAlign: "left" | "center" | "right" | undefined,
  pageNumberAlign: "left" | "center" | "right" | undefined,
  pageNumberPosition: "header" | "footer" | undefined = "footer",
): boolean {
  return footerTextLines > 0 && pageNumbers === true && pageNumberPosition !== "header"
    && footerAlign === "left" && pageNumberAlign === "right";
}

export function headerPageNumberSharesLine(
  headerTextLines: number,
  pageNumbers: boolean | undefined,
  headerAlign: "left" | "center" | "right" | undefined,
  pageNumberAlign: "left" | "center" | "right" | undefined,
  pageNumberPosition: "header" | "footer" | undefined,
): boolean {
  return headerTextLines === 1 && pageNumbers === true && pageNumberPosition === "header"
    && headerAlign === "left" && pageNumberAlign === "right";
}



export function splitParagraphAtOffset(paragraph: HTMLElement, requestedOffset: number): [HTMLElement, HTMLElement] | null {
  const doc = paragraph.ownerDocument;
  const walker = doc.createTreeWalker(paragraph, 4);
  const textNodes: Text[] = [];
  let total = 0;
  while (walker.nextNode()) { const node = walker.currentNode as Text; textNodes.push(node); total += node.data.length; }
  const offset = Math.max(1, Math.min(total - 1, Math.floor(requestedOffset)));
  if (total < 2 || offset < 1 || offset >= total) return null;
  let consumed = 0;
  let splitNode: Text | null = null;
  let localOffset = 0;
  for (const node of textNodes) {
    if (offset <= consumed + node.data.length) { splitNode = node; localOffset = offset - consumed; break; }
    consumed += node.data.length;
  }
  if (!splitNode) return null;
  const before = doc.createRange(); before.setStart(paragraph, 0); before.setEnd(splitNode, localOffset);
  const after = doc.createRange(); after.setStart(splitNode, localOffset); after.setEnd(paragraph, paragraph.childNodes.length);
  const first = paragraph.cloneNode(false) as HTMLElement;
  const second = paragraph.cloneNode(false) as HTMLElement;
  first.appendChild(before.cloneContents()); second.appendChild(after.cloneContents());
  return [first, second];
}

/** Retourne l'offset après le dernier espace avant une coupure, jamais au milieu d'un mot. */
export function findPdfWordBoundary(text: string, candidateOffset: number): number | null {
  if (!text || !Number.isFinite(candidateOffset)) return null;
  let offset = Math.max(0, Math.min(text.length, Math.floor(candidateOffset)));
  while (offset > 0 && !/\s/u.test(text[offset - 1] || "")) offset -= 1;
  return offset > 0 ? offset : null;
}

function splitParagraphToFit(paragraph: HTMLElement, maxHeight: number, width: number): [HTMLElement, HTMLElement] | null {
  const fullText = paragraph.textContent || "";
  if (fullText.length < 2 || maxHeight <= 0 || width <= 0) return null;
  const computed = getComputedStyle(paragraph);
  const probe = paragraph.ownerDocument.createElement("div");
  probe.style.cssText = `position:fixed;left:-10000px;top:0;display:flow-root;visibility:hidden;width:${width}px;box-sizing:border-box;font-family:${computed.fontFamily};font-size:${computed.fontSize};font-weight:${computed.fontWeight};font-style:${computed.fontStyle};line-height:${computed.lineHeight};letter-spacing:${computed.letterSpacing};overflow-wrap:anywhere;`;
  document.body.appendChild(probe);
  let low = 1, high = fullText.length - 1, best = 0;
  try {
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      const parts = splitParagraphAtOffset(paragraph, middle);
      if (!parts) break;
      probe.replaceChildren(parts[0]);
      if (probe.getBoundingClientRect().height <= maxHeight) { best = middle; low = middle + 1; }
      else high = middle - 1;
    }
  } finally { probe.remove(); }
  if (!best) return null;
  // Ne jamais couper au milieu d'un mot pour remplir artificiellement une page.
  // Si aucun espace ne précède la position mesurée, le paragraphe sera déplacé
  // entier plutôt que de produire un mot tronqué entre deux feuilles.
  const splitAt = findPdfWordBoundary(fullText, best);
  if (splitAt === null || splitAt >= fullText.length) return null;
  return splitParagraphAtOffset(paragraph, splitAt);
}

/** Mesures des colonnes PDF, alignées sur les colonnes du papier Writer. */
export function pdfColumnGeometry(pageWidth: number, marginPx: number, columns = 1, columnGap = 24) {
  const count = Math.max(1, Math.min(12, Math.floor(Number(columns) || 1)));
  const gap = count === 1 ? 24 : Math.max(8, Math.min(72, Number.isFinite(Number(columnGap)) ? Number(columnGap) : 24));
  const usableWidth = Math.max(0, pageWidth - Math.max(0, marginPx) * 2 - gap * (count - 1));
  return { count, gap, width: Math.max(0, usableWidth / count) };
}

/** Réglages physiques d'une section Writer, résolus sans dépendre du DOM. */
export type PdfSectionPageLayout = {
  format: WriterPaperFormat;
  orientation: "Portrait" | "Paysage";
  widthMm: number;
  heightMm: number;
  widthPx: number;
  heightPx: number;
  marginPx: number;
  pageInsetsPx: { top: number; right: number; bottom: number; left: number };
  columns: number;
  columnGap: number;
  pageColor: string;
  pageBorder: boolean;
  pageBorderColor: string;
  headerDistance: string;
  footerDistance: string;
  headerText?: string | undefined;
  footerText?: string | undefined;
  firstHeaderText?: string | undefined;
  firstFooterText?: string | undefined;
  evenHeaderText?: string | undefined;
  evenFooterText?: string | undefined;
  differentFirstPage?: boolean | undefined;
  differentOddEvenPages?: boolean | undefined;
  headerAlign?: "left" | "center" | "right" | undefined;
  footerAlign?: "left" | "center" | "right" | undefined;
  fontFamily: string;
  fontSize: string;
  lineSpacing: string;
};

const WRITER_MARGIN_PRESETS = new Set(["Normales", "Étroites", "Larges"]);
const WRITER_FORMATS = new Set(Object.keys(WRITER_PAPER_DIMENSIONS_MM));

export function pdfSectionPageLayout(
  rawSettings: unknown,
  defaults: { format?: WriterPaperFormat; landscape?: boolean; marginPx: number; pageInsets?: { top?: number; right?: number; bottom?: number; left?: number } | null | undefined; columns?: number | undefined; columnGap?: number | undefined; pageColor?: string | undefined; pageBorder?: boolean | undefined; pageBorderColor?: string | undefined; headerDistance?: string | undefined; footerDistance?: string | undefined; fontFamily?: string | undefined; fontSize?: string | undefined; lineSpacing?: number | string | undefined; differentFirstPage?: boolean | undefined; differentOddEvenPages?: boolean | undefined },
): PdfSectionPageLayout {
  const settings = normalizeWriterPageSettings(rawSettings, {
    format: defaults.format ?? "A4",
    orientation: defaults.landscape ? "Paysage" : "Portrait",
    margin: defaults.marginPx,
    pageInsets: defaults.pageInsets,
    columns: defaults.columns ?? 1,
    columnGap: defaults.columnGap ?? 24,
    pageColor: defaults.pageColor || "#ffffff",
    pageBorder: defaults.pageBorder === true,
    pageBorderColor: defaults.pageBorderColor || "#cbd5e1",
    headerDistance: defaults.headerDistance || "1.25cm",
    footerDistance: defaults.footerDistance || "1.25cm",
    fontFamily: defaults.fontFamily || "Aptos",
    fontSize: defaults.fontSize || "11pt",
    lineSpacing: defaults.lineSpacing ?? 1.15,
    differentFirstPage: defaults.differentFirstPage,
    differentOddEvenPages: defaults.differentOddEvenPages,
  });
  const requestedFormat = settings["format"] as WriterPaperFormat;
  const orientation = settings["orientation"] as "Portrait" | "Paysage";
  const [portraitWidthMm, portraitHeightMm] = WRITER_PAPER_DIMENSIONS_MM[requestedFormat];
  const customWidthPx = Number(settings["pageWidthPx"]);
  const customHeightPx = Number(settings["pageHeightPx"]);
  const hasCustomDimensions = Number.isFinite(customWidthPx) && customWidthPx > 0
    && Number.isFinite(customHeightPx) && customHeightPx > 0;
  // Les dimensions OOXML importées priment sur le nom de preset (A4 de repli).
  const widthMm = hasCustomDimensions ? customWidthPx * 25.4 / 96
    : orientation === "Paysage" ? portraitHeightMm : portraitWidthMm;
  const heightMm = hasCustomDimensions ? customHeightPx * 25.4 / 96
    : orientation === "Paysage" ? portraitWidthMm : portraitHeightMm;
  const widthPx = hasCustomDimensions ? customWidthPx : widthMm * 96 / 25.4;
  const heightPx = hasCustomDimensions ? customHeightPx : heightMm * 96 / 25.4;
  const marginValue = settings["margin"];
  const marginPx = typeof marginValue === "string" && WRITER_MARGIN_PRESETS.has(marginValue)
    ? writerMarginPixels(marginValue as "Normales" | "Étroites" | "Larges")
    : Math.max(0, Number.isFinite(defaults.marginPx) ? defaults.marginPx : 0);
  const rawInsets = settings["pageInsets"] && typeof settings["pageInsets"] === "object"
    ? settings["pageInsets"] as Record<string, unknown> : {};
  const readInset = (key: "top" | "right" | "bottom" | "left") => {
    const raw = rawInsets[key];
    const value = raw === undefined || raw === null || raw === "" ? marginPx : Number(raw);
    return Number.isFinite(value) ? Math.max(0, value) : marginPx;
  };
  // Les quatre marges sont physiques et restent inchangées à l'export.
  // Si elles consomment la feuille, la zone imprimable est nulle.
  const pageInsetsPx = {
    top: readInset("top"),
    right: readInset("right"),
    bottom: readInset("bottom"),
    left: readInset("left"),
  };
  const columns = Number(settings["columns"]) || 1;
  const columnGap = Number(settings["columnGap"]) || 24;
  const pageColor = String(settings["pageColor"] || "#ffffff");
  const pageBorder = settings["pageBorder"] === true;
  const pageBorderColor = String(settings["pageBorderColor"] || "#cbd5e1");
  const headerDistance = String(settings["headerDistance"] ?? "1.27cm");
  const footerDistance = String(settings["footerDistance"] ?? "1.27cm");
  // Distinguer une propriété réellement absente d'un champ explicitement vide.
  // La normalisation ajoute des valeurs par défaut ; sans cette vérification,
  // une section qui ne définit pas d'en-tête écrase l'en-tête global avec "".
  let rawSettingsRecord: Record<string, unknown> = {};
  if (typeof rawSettings === "string") {
    try {
      const parsed: unknown = JSON.parse(rawSettings);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        rawSettingsRecord = parsed as Record<string, unknown>;
      }
    } catch { /* Les réglages invalides utilisent les valeurs générales. */ }
  } else if (rawSettings && typeof rawSettings === "object" && !Array.isArray(rawSettings)) {
    rawSettingsRecord = rawSettings as Record<string, unknown>;
  }
  const readText = (key: string, fallback?: string) => {
    if (!Object.prototype.hasOwnProperty.call(rawSettingsRecord, key)) return fallback;
    return typeof settings[key] === "string" ? settings[key] as string : fallback;
  };
  const readAlign = (key: string): "left" | "center" | "right" | undefined => settings[key] === "left" || settings[key] === "center" || settings[key] === "right" ? settings[key] : undefined;
  const fontFamily = String(settings["fontFamily"] || "Aptos");
  const fontSize = String(settings["fontSize"] || "11pt");
  const lineSpacing = String(settings["lineSpacing"] ?? 1.15);
  return { format: requestedFormat, orientation, widthMm, heightMm, widthPx, heightPx, marginPx, pageInsetsPx, columns, columnGap, pageColor, pageBorder, pageBorderColor, headerDistance, footerDistance, headerText: readText("headerText"), footerText: readText("footerText"), firstHeaderText: readText("firstHeaderText"), firstFooterText: readText("firstFooterText"), evenHeaderText: readText("evenHeaderText"), evenFooterText: readText("evenFooterText"), differentFirstPage: typeof settings["differentFirstPage"] === "boolean" ? settings["differentFirstPage"] : undefined, differentOddEvenPages: typeof settings["differentOddEvenPages"] === "boolean" ? settings["differentOddEvenPages"] : undefined, headerAlign: readAlign("headerAlign"), footerAlign: readAlign("footerAlign"), fontFamily, fontSize, lineSpacing };
}

/** Géométrie de la bordure intérieure appliquée aux pages PDF de continuation. */
export function pdfPageBorderGeometry(widthMm: number, heightMm: number, insetPx = 28) {
  const inset = Math.max(0, Number.isFinite(insetPx) ? insetPx : 28) * 25.4 / 96;
  return {
    x: inset,
    y: inset,
    width: Math.max(0, widthMm - inset * 2),
    height: Math.max(0, heightMm - inset * 2),
  };
}

/** Fit an image inside one printable page while preserving its aspect ratio. */
export function fitImageToPage(width: number, height: number, maxWidth: number, maxHeight: number) {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 1;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 1;
  const boundsWidth = Number.isFinite(maxWidth) && maxWidth > 0 ? maxWidth : safeWidth;
  const boundsHeight = Number.isFinite(maxHeight) && maxHeight > 0 ? maxHeight : safeHeight;
  const scale = Math.min(1, boundsWidth / safeWidth, boundsHeight / safeHeight);
  return { width: Math.max(1, safeWidth * scale), height: Math.max(1, safeHeight * scale) };
}
/**
 * Les pages structurelles Writer sont des conteneurs, pas des blocs imprimables.
 * Aplatir leurs enfants permet au moteur PDF de recomposer les blocs sur le
 * papier cible au lieu de traiter chaque feuille entière comme un seul bloc.
 */
export function flattenWriterPageNodes(source: HTMLElement): ChildNode[] {
  const result: ChildNode[] = [];
  let sawPage = false;
  let previousPageEndedWithBreak = false;
  let previousPageBoundary: HTMLElement | null = null;
  for (const node of Array.from(source.childNodes)) {
    if (!(node instanceof HTMLElement) || !node.matches("section[data-writer-page]")) {
      result.push(node);
      continue;
    }
    // Réutiliser le saut manuel existant au lieu d'en créer un second.
    // Les réglages de la page suivante doivent aussi être attachés à ce saut :
    // sinon l'export perd le format/marges/colonnes propres à cette section.
    let boundary: HTMLElement | null = null;
    if (sawPage && previousPageEndedWithBreak && previousPageBoundary) {
      boundary = previousPageBoundary;
    } else if (sawPage) {
      boundary = source.ownerDocument.createElement("div");
      boundary.className = "page-break";
      result.push(boundary);
    }
    if (boundary) {
      boundary.dataset["writerPageBoundary"] = "true";
      const pageSettings = node.getAttribute("data-page-settings");
      const pageId = node.getAttribute("data-page-id");
      if (pageSettings) boundary.dataset["pageSettings"] = pageSettings;
      if (pageId) boundary.dataset["pageId"] = pageId;
    }
    const children = Array.from(node.childNodes);
    result.push(...children);
    const lastMeaningful = [...children].reverse().find(child => {
      if (child.nodeType === Node.TEXT_NODE) return Boolean(child.textContent?.trim());
      if (!(child instanceof HTMLElement)) return true;
      if (child.tagName === "P" && !child.textContent?.trim() && !child.querySelector("img,table,svg,canvas,video")) return false;
      return true;
    });
    previousPageEndedWithBreak = lastMeaningful instanceof HTMLElement &&
      (lastMeaningful.classList.contains("page-break") || lastMeaningful.dataset["type"] === "page-break");
    previousPageBoundary = previousPageEndedWithBreak && lastMeaningful instanceof HTMLElement ? lastMeaningful : null;
    sawPage = true;
  }
  return result;
}

/** A continuous Word section changes layout metadata but must not start a new PDF page. */
export function isPdfContinuousSectionBreak(sectionBreak: boolean, sectionLayout: unknown): boolean {
  if (!sectionBreak || typeof sectionLayout !== "string" || !sectionLayout) return false;
  try {
    const parsed: unknown = JSON.parse(sectionLayout);
    return Boolean(parsed && typeof parsed === "object" && !Array.isArray(parsed)
      && (parsed as Record<string, unknown>)["type"] === "continuous");
  } catch {
    return false;
  }
}

/** Avoid creating an extra blank PDF page for a trailing manual page break. */
export function hasContentAfterPageBreak(nodes: readonly ChildNode[], index: number) {
  for (let i = index + 1; i < nodes.length; i++) {
    const node = nodes[i];
    if (!node) continue;
    if (node.nodeType === Node.TEXT_NODE && !(node.textContent || "").trim()) continue;
    if (node.nodeType === Node.ELEMENT_NODE) {
      const element = node as HTMLElement;
      if (element.classList.contains("page-break") || element.dataset["type"] === "page-break") continue;
      if (!element.textContent?.trim() && !element.querySelector("img,table,svg,canvas,video")) continue;
    }
    return true;
  }
  return false;
}
/** Coupe un grand tableau en feuilles sans perdre ni réordonner ses lignes.
 * Les lignes d'en-tête sont répétées ; le pied de tableau reste sur la dernière feuille.
 */
export function splitTableByRows(
  table: HTMLTableElement,
  rowHeights: number[],
  maxHeight: number,
  headerHeight = 0,
  footerHeight = 0,
  tableChrome = 0,
): HTMLTableElement[] {
  const doc = table.ownerDocument;
  const bodyRows = Array.from(table.tBodies).flatMap(body => Array.from(body.rows));
  const inferredHeader = !table.tHead && bodyRows[0]?.querySelector("th") ? bodyRows.shift() ?? null : null;
  const dataRows = bodyRows;
  if (dataRows.length < 2 || rowHeights.length !== dataRows.length || maxHeight <= 0) return [table];

  const safeHeight = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;
  const repeatedHeight = safeHeight(headerHeight) + safeHeight(tableChrome);
  const lastPageFooterHeight = safeHeight(footerHeight);
  const groups: HTMLTableRowElement[][] = [];
  let group: HTMLTableRowElement[] = [];
  let used = repeatedHeight;
  dataRows.forEach((row, index) => {
    const height = safeHeight(rowHeights[index] ?? 0);
    // Le pied de tableau n'existe que sur le dernier fragment. Le réserver sur
    // chaque fragment intermédiaire gaspille de la place et peut créer des pages.
    const footerOnThisRow = index === dataRows.length - 1 ? lastPageFooterHeight : 0;
    if (group.length && used + height + footerOnThisRow > maxHeight) {
      groups.push(group);
      group = [];
      used = repeatedHeight;
    }
    group.push(row);
    used += height;
  });
  if (group.length) groups.push(group);
  if (groups.length <= 1) return [table];

  return groups.map((rows, index) => {
    const chunk = table.cloneNode(false) as HTMLTableElement;
    // Un identifiant DOM ne doit exister qu'une fois dans le document exporté.
    // Les fragments suivants gardent les classes/styles/attributs du tableau,
    // mais pas son id, afin d'éviter les collisions entre feuilles PDF.
    if (index > 0) chunk.removeAttribute("id");
    if (index === 0 && table.caption) chunk.appendChild(table.caption.cloneNode(true));
    table.querySelectorAll(":scope > colgroup").forEach(colgroup => chunk.appendChild(colgroup.cloneNode(true)));
    if (table.tHead) chunk.appendChild(table.tHead.cloneNode(true));
    if (inferredHeader) {
      const headerBody = doc.createElement("tbody");
      headerBody.appendChild(inferredHeader.cloneNode(true));
      chunk.appendChild(headerBody);
    }
    const includedRows = new Set(rows);
    // Préserver chaque groupe tbody, son ordre et ses attributs. Certains DOCX
    // utilisent plusieurs groupes pour séparer des sections de tableau.
    Array.from(table.tBodies).forEach(originalBody => {
      const selectedRows = Array.from(originalBody.rows).filter(row => includedRows.has(row));
      if (!selectedRows.length) return;
      const body = doc.createElement("tbody");
      Array.from(originalBody.attributes).forEach(attribute => body.setAttribute(attribute.name, attribute.value));
      selectedRows.forEach(row => body.appendChild(row.cloneNode(true)));
      chunk.appendChild(body);
    });
    if (index === groups.length - 1 && table.tFoot) chunk.appendChild(table.tFoot.cloneNode(true));
    return chunk;
  });
}

/** Découpe une liste longue entre ses éléments sans perdre l'ordre ni la numérotation. */
export function splitListByItems<T extends HTMLUListElement | HTMLOListElement>(
  list: T,
  itemHeights: number[],
  maxHeight: number,
): T[] {
  const items = Array.from(list.children).filter((child): child is HTMLLIElement => child instanceof HTMLLIElement);
  if (items.length < 2 || itemHeights.length !== items.length || maxHeight <= 0) return [list];
  const safeHeight = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;
  const groups: Array<{ items: HTMLLIElement[]; startIndex: number }> = [];
  let group: HTMLLIElement[] = [];
  let startIndex = 0;
  let used = 0;
  items.forEach((item, index) => {
    const height = safeHeight(itemHeights[index] ?? 0);
    if (group.length && used + height > maxHeight) {
      groups.push({ items: group, startIndex });
      startIndex = index;
      group = [];
      used = 0;
    }
    group.push(item);
    used += height;
  });
  if (group.length) groups.push({ items: group, startIndex });
  if (groups.length <= 1) return [list];
  return groups.map((entry, index) => {
    const chunk = list.cloneNode(false) as T;
    if (chunk instanceof HTMLOListElement && list instanceof HTMLOListElement) {
      const baseStart = list.hasAttribute("start") ? list.start : list.reversed ? items.length : 1;
      chunk.start = list.reversed ? baseStart - entry.startIndex : baseStart + entry.startIndex;
    }
    if (index > 0) chunk.removeAttribute("id");
    entry.items.forEach(item => chunk.appendChild(item.cloneNode(true)));
    return chunk;
  });
}

/** Wrap page-margin text to the printable width before drawing it into a PDF. */
export function splitMarginTextLines(value: string | undefined, maxWidth: number, splitText: (text: string, width: number) => string[]): string[] {
  if (!value) return [];
  return value.split(/\r?\n/).flatMap(line => line ? splitText(line, maxWidth) : [""]);
}

export interface PdfEndnoteRun { text: string; bold: boolean; italic: boolean; underline: boolean; strike: boolean; fontFamily?: string; fontSize?: string; color?: string; align?: "left" | "center" | "right" | "justify" }
export interface PdfEndnoteItem { number: string; note: string; runs?: PdfEndnoteRun[] }

/** Normalise une taille de note vers des points PDF, sans accepter de valeur CSS arbitraire. */
export function pdfEndnoteFontSize(value: unknown, fallback = 9): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.min(72, Math.max(5, value));
  if (typeof value !== "string") return fallback;
  const match = value.trim().match(/^(\d+(?:\.\d+)?)(pt|px|em|rem)?$/i);
  if (!match) return fallback;
  const amount = Number(match[1]);
  const unit = (match[2] || "pt").toLowerCase();
  const points = unit === "px" ? amount * 0.75 : unit === "em" || unit === "rem" ? amount * fallback : amount;
  return Number.isFinite(points) ? Math.min(72, Math.max(5, points)) : fallback;
}

/** Extrait les segments de texte et leurs styles OOXML/ProseMirror pour le rendu PDF. */
export function pdfEndnoteContentRuns(value: unknown): PdfEndnoteRun[] {
  const output: PdfEndnoteRun[] = [];
  const push = (text: string, style: Omit<PdfEndnoteRun, "text">) => {
    if (!text) return;
    const previous = output[output.length - 1];
    const sameStyle = previous && previous.bold === style.bold && previous.italic === style.italic
      && previous.underline === style.underline && previous.strike === style.strike
      && previous.fontFamily === style.fontFamily && previous.fontSize === style.fontSize && previous.color === style.color && previous.align === style.align;
    if (sameStyle) previous.text += text;
    else output.push({ text, ...style });
  };
  const visit = (node: any, inherited: Omit<PdfEndnoteRun, "text"> = { bold: false, italic: false, underline: false, strike: false }) => {
    if (node == null) return;
    if (typeof node === "string") { push(node, inherited); return; }
    if (Array.isArray(node)) { node.forEach(child => visit(child, inherited)); return; }
    if (typeof node !== "object") return;
    if (node.type === "text") {
      const style = { ...inherited };
      for (const mark of Array.isArray(node.marks) ? node.marks : []) {
        const name = mark?.type;
        const attrs = mark?.attrs && typeof mark.attrs === "object" ? mark.attrs : {};
        if (name === "bold" || name === "strong") style.bold = true;
        if (name === "italic" || name === "em") style.italic = true;
        if (name === "underline") style.underline = true;
        if (name === "strike" || name === "strikethrough") style.strike = true;
        if (name === "textStyle") {
          if (typeof attrs.fontFamily === "string" && /^[\w ,'-]{1,80}$/.test(attrs.fontFamily)) style.fontFamily = attrs.fontFamily;
          if (typeof attrs.fontSize === "string" && /^\d+(?:\.\d+)?(?:pt|px|em|rem)?$/i.test(attrs.fontSize)) style.fontSize = attrs.fontSize;
          if (typeof attrs.color === "string" && /^#?[0-9a-f]{6}$/i.test(attrs.color)) style.color = attrs.color.startsWith("#") ? attrs.color : "#" + attrs.color;
        }
      }
      push(String(node.text || ""), style);
      return;
    }
    if (node.type === "hardBreak") { push("\n", inherited); return; }
    if (node.type === "paragraph" || node.type === "heading") {
      const alignment = node.attrs?.textAlign;
      const paragraphStyle = alignment === "left" || alignment === "center" || alignment === "right" || alignment === "justify"
        ? { ...inherited, align: alignment as "left" | "center" | "right" | "justify" }
        : inherited;
      if (Array.isArray(node.content)) node.content.forEach((child: unknown) => visit(child, paragraphStyle));
      push("\n", paragraphStyle);
      return;
    }
    if (node.type === "listItem") push("• ", inherited);
    if (Array.isArray(node.content)) node.content.forEach((child: unknown) => visit(child, inherited));
    if (node.type === "listItem") push("\n", inherited);
  };
  visit(value);
  while (output.length) {
    const last = output[output.length - 1];
    if (!last) break;
    const trimmed = last.text.replace(/\s+$/u, "");
    if (trimmed) { last.text = trimmed; break; }
    output.pop();
  }
  return output;
}
/** Calcule le décalage horizontal des notes selon l'alignement du paragraphe. */
export function pdfNoteAlignmentOffset(
  alignment: PdfEndnoteRun["align"],
  availableWidth: number,
  contentWidth: number,
  prefixWidth = 0,
): number {
  const remaining = Math.max(0, availableWidth - contentWidth - prefixWidth);
  if (alignment === "center") return remaining / 2;
  if (alignment === "right") return remaining;
  return 0;
}

/** Découpe des segments typographiques en lignes PDF sans aplatir leurs styles. */
export function wrapPdfEndnoteRuns(
  runs: PdfEndnoteRun[],
  maxWidth: number,
  measure: (text: string, run: PdfEndnoteRun) => number,
): PdfEndnoteRun[][] {
  const lines: PdfEndnoteRun[][] = [[]];
  let lineWidth = 0;
  const nextLine = () => { lines.push([]); lineWidth = 0; };
  for (const run of runs) {
    const tokens = run.text.match(/\\n|[^\\S\\n]+|[^\\s]+/gu) || [];
    for (const token of tokens) {
      if (token === "\\n") { nextLine(); continue; }
      if (!lineWidth && /^\s+$/u.test(token)) continue;
      const width = measure(token, run);
      if (lineWidth > 0 && lineWidth + width > maxWidth) {
        nextLine();
        if (/^\\s+$/u.test(token)) continue;
      }
      const current = lines[lines.length - 1];
      const previous = current?.[current.length - 1];
      const sameStyle = previous && previous.bold === run.bold && previous.italic === run.italic
        && previous.underline === run.underline && previous.strike === run.strike
        && previous.fontFamily === run.fontFamily && previous.fontSize === run.fontSize
        && previous.color === run.color && previous.align === run.align;
      if (sameStyle) previous.text += token;
      else current?.push({ ...run, text: token });
      lineWidth += width;
    }
  }
  while (lines.length && !lines[lines.length - 1]?.length) lines.pop();
  return lines;
}

/** Convertit le contenu ProseMirror riche d'une note de fin en texte PDF sans perdre les paragraphes. */
export function pdfEndnoteContentText(value: unknown): string {
  return pdfEndnoteContentRuns(value).map(run => run.text).join("")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Lit le contenu structuré d'une note et utilise le texte plat uniquement en secours. */
export function appendPdfFootnoteRuns(noteRoot: HTMLElement, number: string, runs: PdfEndnoteRun[]): void {
  let paragraph = document.createElement("p");
  paragraph.style.cssText = "margin:2px 0;white-space:pre-wrap;overflow-wrap:anywhere;";
  const prefix = document.createElement("span");
  prefix.textContent = number + ". ";
  prefix.style.fontWeight = "bold";
  paragraph.appendChild(prefix);
  noteRoot.appendChild(paragraph);
  for (const run of runs) {
    const pieces = run.text.split("\n");
    pieces.forEach((piece, pieceIndex) => {
      if (piece) {
        const span = document.createElement("span");
        span.textContent = piece;
        span.style.fontWeight = run.bold ? "bold" : "normal";
        span.style.fontStyle = run.italic ? "italic" : "normal";
        if (run.underline || run.strike) span.style.textDecoration = [run.underline ? "underline" : "", run.strike ? "line-through" : ""].filter(Boolean).join(" ");
        if (run.fontFamily) span.style.fontFamily = run.fontFamily;
        if (run.fontSize) span.style.fontSize = run.fontSize;
        if (run.color) span.style.color = run.color;
        paragraph.appendChild(span);
      }
      if (pieceIndex < pieces.length - 1) {
        paragraph = document.createElement("p");
        paragraph.style.cssText = "margin:2px 0;white-space:pre-wrap;overflow-wrap:anywhere;";
        noteRoot.appendChild(paragraph);
      }
    });
    paragraph.style.textAlign = run.align || paragraph.style.textAlign || "left";
  }
}

export function pdfNoteReferenceText(rawContent: string | undefined, fallback: string | undefined): string {
  if (rawContent) {
    try {
      const structured = pdfEndnoteContentText(JSON.parse(rawContent));
      if (structured) return structured;
    } catch { /* Utiliser le texte de secours. */ }
  }
  return fallback || "";
}

/** Collecte les notes et leurs segments enrichis, sans dupliquer les références répétées. */
export function collectPdfEndnotes(root: ParentNode): PdfEndnoteItem[] {
  const notes = new Map<string, PdfEndnoteItem>();
  const add = (number: string, note: string, runs?: PdfEndnoteRun[]) => {
    const key = String(number || "").trim();
    if (!key) return;
    const existing = notes.get(key);
    if (!existing || note.length > existing.note.length) notes.set(key, { number: key, note, ...(runs?.length ? { runs } : {}) });
  };
  root.querySelectorAll<HTMLElement>("sup.endnote-ref[data-en-num]").forEach(reference => {
    const number = reference.dataset["enNum"] || "";
    const raw = reference.dataset["enContent"];
    let runs: PdfEndnoteRun[] = [];
    if (raw) { try { runs = pdfEndnoteContentRuns(JSON.parse(raw)); } catch { /* texte de secours */ } }
    const note = runs.map(run => run.text).join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim()
      || reference.dataset["enNote"] || "";
    add(number, note, runs);
  });
  root.querySelectorAll<HTMLElement>("[data-writer-endnotes] li[data-word-endnote-id]").forEach(item => {
    const number = item.dataset["wordEndnoteId"] || "";
    if (!notes.has(number)) add(number, item.innerText || item.textContent || "");
  });
  return Array.from(notes.values()).filter(item => item.note.trim().length > 0);
}

/** Répartit toutes les lignes de notes sur des feuilles sans en supprimer. */
export function paginateFootnoteLines(lines: string[], firstPageLimit: number, continuationLimit: number): string[][] {
  if (!lines.length) return [];
  const firstLimit = Math.max(1, Math.floor(firstPageLimit));
  const nextLimit = Math.max(1, Math.floor(continuationLimit));
  const groups: string[][] = [];
  let offset = 0;
  let limit = firstLimit;
  while (offset < lines.length) {
    groups.push(lines.slice(offset, offset + limit));
    offset += limit;
    limit = nextLimit;
  }
  return groups;
}

/** Calcule les capacités de notes pour la géométrie physique de chaque feuille PDF. */
export function pdfFootnotePageLineLimits(
  pageHeightPx: number,
  topReservePx: number,
  bottomReservePx: number,
  mmPerPx = 25.4 / 96,
): { firstPage: number; continuation: number } {
  const printableHeightMm = Math.max(0, pageHeightPx - topReservePx - bottomReservePx) * mmPerPx;
  return {
    firstPage: Math.max(1, Math.floor((printableHeightMm * 0.35 - 4) / 4.2)),
    continuation: Math.max(1, Math.floor((printableHeightMm - 30) / 4.2)),
  };
}

/** Choisit le texte de marge selon la page de garde et l'alternance pair/impair. */
/** Découpe le texte par points de code Unicode sans séparer les paires UTF-16. */
export function pdfTextCodePointSegments(value: string): Array<{ text: string; start: number; end: number }> {
  const segments: Array<{ text: string; start: number; end: number }> = [];
  let offset = 0;
  for (const text of value) {
    const end = offset + text.length;
    segments.push({ text, start: offset, end });
    offset = end;
  }
  return segments;
}

/**
 * Recompose le texte PDF à partir des positions réellement calculées par le navigateur.
 * Les paragraphes justifiés distribuent des espaces de largeur variable : concaténer
 * toute la ligne puis la redessiner à partir du premier x détruit cette géométrie.
 * On émet donc chaque mot à son abscisse mesurée, sans recopier les espaces CSS.
 */
export function pdfPositionedTextRuns(
  segments: readonly { text: string; x: number; y: number }[],
): Array<{ x: number; y: number; text: string }> {
  const runs: Array<{ x: number; y: number; text: string }> = [];
  let current: { x: number; y: number; text: string } | null = null;
  const flush = () => {
    if (current?.text) runs.push(current);
    current = null;
  };
  for (const segment of segments) {
    if (!segment.text) continue;
    const line = Math.round(segment.y);
    // Range peut renvoyer un fragment contenant à la fois du texte et des espaces.
    // Découper en conservant les séparateurs évite de réintroduire les blancs CSS
    // dans le texte PDF, tout en gardant l'abscisse mesurée de chaque mot.
    for (const token of segment.text.split(/(\s+)/u)) {
      if (!token) continue;
      if (/^\s+$/u.test(token)) {
        flush();
        continue;
      }
      if (current && Math.round(current.y) !== line) flush();
      if (!current) current = { x: segment.x, y: segment.y, text: token };
      else current.text += token;
    }
  }
  flush();
  return runs;
}

/** Ignore les fonds réellement transparents au lieu de les peindre en noir. */
export function pdfVisibleBackgroundColor(value: string): string | null {
  const color = value.trim();
  if (!color || color.toLowerCase() === "transparent") return null;

  // CSS Color 4 accepte les syntaxes à virgules et à barre oblique.
  // Les deux formes doivent conserver leur transparence à l'export PDF.
  const functionMatch = color.match(/^[a-z][a-z0-9-]*\((.*)\)$/i);
  if (!functionMatch) return value;
  const body = functionMatch[1] ?? "";
  const slash = body.lastIndexOf("/");
  const alphaToken = slash >= 0
    ? body.slice(slash + 1).trim()
    : body.includes(",") ? body.split(",").at(-1)?.trim() ?? "" : "";
  if (alphaToken) {
    const alpha = alphaToken.endsWith("%")
      ? Number.parseFloat(alphaToken) / 100
      : Number.parseFloat(alphaToken);
    if (Number.isFinite(alpha) && alpha <= 0) return null;
  }
  return value;
}

/** Mappe les polices Writer vers les familles PDF standard les plus proches. */
export function pdfFontFamily(fontFamily: string): "helvetica" | "times" | "courier" {
  const family = fontFamily.toLowerCase().replace(/["']/g, " ");
  if (/mono|consolas|courier/.test(family)) return "courier";
  if (/times|cambria|georgia|garamond|palatino|book antiqua|serif/.test(family)) return "times";
  return "helvetica";
}

export function pdfFontStyle(fontWeight: string, fontStyle: string): "normal" | "bold" | "italic" | "bolditalic" {
  const bold = Number.parseInt(fontWeight, 10) >= 600 || fontWeight === "bold";
  const italic = fontStyle === "italic" || fontStyle === "oblique";
  return bold ? (italic ? "bolditalic" : "bold") : (italic ? "italic" : "normal");
}

/** Nombre de lignes réservées aux bandes de marge de la section PDF active. */
export function pdfSectionMarginTextLines(
  layout: Pick<PdfSectionPageLayout, "headerText" | "footerText" | "firstHeaderText" | "firstFooterText" | "evenHeaderText" | "evenFooterText">,
  fallback: Pick<PdfSectionPageLayout, "headerText" | "footerText" | "firstHeaderText" | "firstFooterText" | "evenHeaderText" | "evenFooterText">,
  wrap: (value: string) => string[],
) {
  const count = (...values: Array<string | undefined>) => Math.max(
    0,
    ...values.filter((value): value is string => typeof value === "string" && value.length > 0)
      .map(value => wrap(value).length),
  );
  return {
    header: count(layout.headerText ?? fallback.headerText, layout.firstHeaderText ?? fallback.firstHeaderText, layout.evenHeaderText ?? fallback.evenHeaderText),
    footer: count(layout.footerText ?? fallback.footerText, layout.firstFooterText ?? fallback.firstFooterText, layout.evenFooterText ?? fallback.evenFooterText),
  };
}

/** Position de référence d'un en-tête/pied PDF à partir de la distance propre à sa section. */
export function pdfMarginBaseline(kind: "header" | "footer", pageHeightMm: number, distance: string): number {
  const distanceMm = distanceToPixels(distance) * 25.4 / 96;
  return kind === "header"
    ? Math.max(5, distanceMm)
    : pageHeightMm - Math.max(5, distanceMm);
}

export function writerPdfMarginText(
  pageNumber: number,
  kind: "header" | "footer",
  options: { headerText?: string | undefined; footerText?: string | undefined; firstHeaderText?: string | undefined; firstFooterText?: string | undefined; evenHeaderText?: string | undefined; evenFooterText?: string | undefined; differentFirstPage?: boolean | undefined; differentOddEvenPages?: boolean | undefined },
): string | undefined {
  const firstPage = pageNumber === 1 && options.differentFirstPage;
  if (firstPage) return kind === "header" ? options.firstHeaderText : options.firstFooterText;
  if (options.differentOddEvenPages && pageNumber % 2 === 0) {
    return kind === "header" ? (options.evenHeaderText ?? options.headerText) : (options.evenFooterText ?? options.footerText);
  }
  return kind === "header" ? options.headerText : options.footerText;
}

/**
 * Ne conserve que l'arbre du document avant de préparer un PDF.
 * L'export reçoit normalement editor.getHTML(), mais cette extraction protège
 * aussi contre un HTML d'éditeur complet contenant le tableau de bord ou ses
 * commandes : seules les feuilles Writer et leurs blocs éditables sont exportés.
 */
export function extractWriterDocumentHtml(html: string): string {
  if (typeof DOMParser === "undefined") return html;
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const editorRoot = parsed.body.querySelector<HTMLElement>(".ProseMirror") ?? parsed.body;
  const pages = Array.from(editorRoot.querySelectorAll<HTMLElement>(":scope > section[data-writer-page]"));
  const output = parsed.createElement("div");
  const removeEditorOnlyElements = (root: ParentNode) => {
    root.querySelectorAll(
      "[data-writer-ui], .writer-page-margins, .auto-page-gap, .writer-explicit-gap, " +
      ".ProseMirror-gapcursor, .ProseMirror-trailingBreak, .writer-selection-overlay, " +
      ".writer-floating-toolbar, .writer-image-toolbar, .writer-resize-handles",
    ).forEach(element => element.remove());
  };

  if (pages.length) {
    for (const page of pages) {
      const content = page.querySelector<HTMLElement>(":scope > .writer-page-node-content") ?? page;
      const cleanPage = parsed.createElement("section");
      cleanPage.setAttribute("data-writer-page", "");
      // Les réglages natifs appartiennent à la feuille, pas à ses blocs :
      // les conserver ici évite de perdre le format, les marges et les colonnes
      // avant même que le composeur PDF puisse les appliquer.
      for (const attribute of ["data-page-id", "data-page-settings"]) {
        const value = page.getAttribute(attribute);
        if (value) cleanPage.setAttribute(attribute, value);
      }
      for (const child of Array.from(content.childNodes)) cleanPage.appendChild(child.cloneNode(true));
      removeEditorOnlyElements(cleanPage);
      output.appendChild(cleanPage);
    }
    return output.innerHTML;
  }

  const legacyContent = editorRoot.cloneNode(true) as HTMLElement;
  removeEditorOnlyElements(legacyContent);
  return legacyContent.innerHTML;
}

/** Paginate exported blocks and keep each note with its reference page. */
export async function buildPdf(html: string, opts: { title?: string; marginPx: number; lineSpacing: number; headerText?: string; footerText?: string; firstHeaderText?: string | undefined; firstFooterText?: string | undefined; evenHeaderText?: string | undefined; evenFooterText?: string | undefined; differentOddEvenPages?: boolean | undefined; headerAlign?: "left" | "center" | "right" | undefined; footerAlign?: "left" | "center" | "right" | undefined; headerDistance?: string | undefined; footerDistance?: string | undefined; differentFirstPage?: boolean | undefined; pageInsets?: { top?: number; right?: number; bottom?: number; left?: number } | null | undefined; pageNumbers?: boolean; pageNumberAlign?: "left" | "center" | "right" | undefined; pageNumberPosition?: "header" | "footer" | undefined; pageNumberFormat?: "arabic" | "roman" | undefined; fontFamily?: string; fontSize?: string; columns?: number | undefined; columnGap?: number | undefined; columnSeparator?: boolean | undefined; landscape?: boolean; format?: WriterPaperFormat; pageBorder?: boolean | undefined; pageColor?: string | undefined; pageBorderColor?: string | undefined; watermark?: string | undefined; language?: string | undefined; direction?: "ltr" | "rtl" | undefined }) {
  // Le PDF est composé avec des objets texte/vectoriels. Aucune capture de feuille complète en PNG.
  const { jsPDF } = await import("jspdf");
  const source = document.createElement("div"); source.innerHTML = extractWriterDocumentHtml(html);
  const endnotes = collectPdfEndnotes(source);
  source.querySelectorAll("[data-writer-endnotes]").forEach(section => section.remove());
  const firstWriterPage = source.querySelector<HTMLElement>("section[data-writer-page]");
  const initialLayout = pdfSectionPageLayout(firstWriterPage?.getAttribute("data-page-settings") ?? null, opts);
  let activeLayout = initialLayout;
  // Une section continue ne coupe pas la feuille en cours ; ses réglages
  // s'appliquent à la prochaine feuille créée par la pagination automatique.
  let pendingLayout: PdfSectionPageLayout | null = null;
  let width = initialLayout.widthPx;
  let pageH = initialLayout.heightPx;
  let columns = pdfColumnGeometry(Math.max(0, width - initialLayout.pageInsetsPx.left - initialLayout.pageInsetsPx.right), 0, initialLayout.columns, initialLayout.columnGap);
  let wmm = initialLayout.widthMm;
  let hmm = initialLayout.heightMm;
  let leftMarginMm = initialLayout.pageInsetsPx.left * 25.4 / 96;
  let rightMarginMm = initialLayout.pageInsetsPx.right * 25.4 / 96;
  let printableMarginWidth = Math.max(0, wmm - leftMarginMm - rightMarginMm);
  let reserves = pageContentReserves(initialLayout.marginPx, initialLayout.headerDistance, initialLayout.footerDistance, 30, 30);
  let pageInk = writerInkForColor(initialLayout.pageColor).replace("#", "");
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;color:${writerInkForColor(opts.pageColor || "#ffffff")};font-family:'${(opts.fontFamily || "Aptos").replace(/[';]/g, "")}',Arial,sans-serif;font-size:${opts.fontSize || "11pt"};line-height:${opts.lineSpacing || 1.15};`;
  host.className = "bersa-pdf-export";
  const exportLanguage = String(opts.language || "fr-FR").trim();
  host.lang = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(exportLanguage) ? exportLanguage : "fr-FR";
  host.dir = opts.direction === "rtl" ? "rtl" : "ltr";
  const exportStyle = document.createElement("style");
  exportStyle.textContent = [
    ".bersa-pdf-export h1{font-size:18pt;line-height:1.2;font-weight:700;margin:0 0 10pt}",
    ".bersa-pdf-export h2{font-size:15pt;line-height:1.25;font-weight:700;margin:12pt 0 7pt}",
    ".bersa-pdf-export h3{font-size:13.5pt;line-height:1.3;font-weight:700;margin:10pt 0 6pt}",
    ".bersa-pdf-export h4{font-size:12pt;line-height:1.3;font-weight:700;margin:9pt 0 5pt}",
    ".bersa-pdf-export h5{font-size:11pt;line-height:1.3;font-weight:700;margin:8pt 0 4pt}",
    ".bersa-pdf-export h6{font-size:10pt;line-height:1.3;font-weight:700;font-style:italic;margin:7pt 0 4pt}",
    ".bersa-pdf-export [data-keep-next=true]{break-after:avoid}",
    ".bersa-pdf-export [data-keep=true],.bersa-pdf-export li{break-inside:avoid}",
    ".bersa-pdf-export p{margin:0 0 8pt}",
    ".bersa-pdf-export ul,.bersa-pdf-export ol{margin:0 0 8pt;padding-left:1.27cm}",
    ".bersa-pdf-export blockquote{margin:8pt 0;padding-left:10px;border-left:3px solid #94a3b8;color:inherit}",
    ".bersa-pdf-export pre,.bersa-pdf-export code{font-family:Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}",
    ".bersa-pdf-export pre{padding:8px;background:#f1f5f9}",
    ".bersa-pdf-export table{width:100%;max-width:100%;border-collapse:collapse;table-layout:fixed}",
    ".bersa-pdf-export th,.bersa-pdf-export td{border:1px solid #cbd5e1;padding:4px 6px;vertical-align:top;overflow-wrap:anywhere}",
    ".bersa-pdf-export p[data-text-box=true]{border:1px solid #64748b;background:#f8fafc;padding:8px;min-height:45px}",
    ".bersa-pdf-export p[data-border=true]{border:1px solid #64748b;padding:6px}",
    ".bersa-pdf-export p[data-drop-cap=true]::first-letter{float:left;font-size:3em;line-height:1;margin-right:.12em}",
    ".bersa-pdf-export img{max-width:100%;height:auto;object-fit:contain}",
    ".bersa-pdf-export hr{border:0;border-top:1px solid #94a3b8;margin:8pt 0}"
  ].join("\n");
  host.appendChild(exportStyle);
  document.body.appendChild(host);
  // Attendre les fontes web avant la capture des feuilles pour éviter les substitutions visuelles.
  if (document.fonts?.ready) await document.fonts.ready;
  const pages: { sheet: HTMLDivElement; body: HTMLDivElement; notes: HTMLDivElement; footnotes: PdfEndnoteItem[]; layout: PdfSectionPageLayout }[] = [];
  const pdf = new jsPDF({ unit: "mm", format: [wmm, hmm], orientation: initialLayout.orientation === "Paysage" ? "landscape" : "portrait" });
  pdf.setProperties({ title: opts.title?.trim() || "Document BERSA", author: "BERSA", creator: "BERSA Writer" });
  pdf.setFontSize(9);
  const wrapMarginText = (value?: string, maxWidth = printableMarginWidth) =>
    maxWidth > 0 ? splitMarginTextLines(value, maxWidth, (line, lineWidth) => pdf.splitTextToSize(line, lineWidth)) : [];
  const activateLayout = (layout: PdfSectionPageLayout) => {
    activeLayout = layout;
    width = layout.widthPx;
    pageH = layout.heightPx;
    wmm = layout.widthMm;
    hmm = layout.heightMm;
    columns = pdfColumnGeometry(Math.max(0, width - layout.pageInsetsPx.left - layout.pageInsetsPx.right), 0, layout.columns, layout.columnGap);
    leftMarginMm = layout.pageInsetsPx.left * 25.4 / 96;
    rightMarginMm = layout.pageInsetsPx.right * 25.4 / 96;
    printableMarginWidth = Math.max(10, wmm - leftMarginMm - rightMarginMm);
    const marginTextLines = pdfSectionMarginTextLines(layout, opts, value => wrapMarginText(value, printableMarginWidth));
    const headerTextLines = marginTextLines.header;
    const footerTextLines = marginTextLines.footer;
    const headerShares = headerPageNumberSharesLine(headerTextLines, opts.pageNumbers, activeLayout.headerAlign || opts.headerAlign, opts.pageNumberAlign, opts.pageNumberPosition);
    const footerShares = footerPageNumberSharesLine(footerTextLines, opts.pageNumbers, activeLayout.footerAlign || opts.footerAlign, opts.pageNumberAlign, opts.pageNumberPosition);
    const headerLines = Math.max(1, headerTextLines + (opts.pageNumbers && opts.pageNumberPosition === "header" && headerTextLines > 0 && !headerShares ? 1 : 0));
    const footerLines = Math.max(1, footerTextLines + (opts.pageNumbers && opts.pageNumberPosition !== "header" && footerTextLines > 0 && !footerShares ? 1 : 0));
    const frame = resolveWriterPageFrame({
      width: layout.widthPx,
      height: layout.heightPx,
      insets: layout.pageInsetsPx,
      headerDistance: distanceToPixels(layout.headerDistance),
      footerDistance: distanceToPixels(layout.footerDistance),
      headerHeight: Math.max(30, headerLines * 14.4 + 14.7),
      footerHeight: Math.max(30, footerLines * 14.4 + 14.7),
      reserveMarginBands: true,
    });
    // Le PDF consomme le même cadre physique que la feuille éditable.
    // Les marges asymétriques importées restent intactes ; si elles rendent
    // la zone impossible, le moteur renvoie une zone de corps nulle.
    reserves = {
      top: frame.body.y,
      bottom: Math.max(0, layout.heightPx - frame.body.y - frame.body.height),
    };
    pageInk = writerInkForColor(layout.pageColor).replace("#", "");
    host.style.width = `${Math.max(width, host.offsetWidth)}px`;
  };
  const makePage = (layout: PdfSectionPageLayout = pendingLayout || activeLayout) => {
    pendingLayout = null;
    activateLayout(layout);
    const sheet = document.createElement("div");
    sheet.style.cssText = `position:relative;width:${width}px;height:${pageH}px;background:${layout.pageColor};color:${writerInkForColor(layout.pageColor)};padding:${reserves.top}px ${layout.pageInsetsPx.right}px ${reserves.bottom}px ${layout.pageInsetsPx.left}px;box-sizing:border-box;${layout.pageBorder ? `outline:2px solid ${layout.pageBorderColor};outline-offset:-28px;` : ""}`;
    const body = document.createElement("div");
    body.style.cssText = `font-family:'${layout.fontFamily.replace(/[';]/g, "")}',Arial,sans-serif;font-size:${layout.fontSize};line-height:${layout.lineSpacing};overflow-wrap:anywhere;column-count:${columns.count};column-gap:${columns.gap}px;column-fill:balance;${opts.columnSeparator ? 'column-rule:1px solid #cbd5e1;' : ''}`;
    const notes = document.createElement("div");
    notes.style.cssText = `position:absolute;bottom:${reserves.bottom}px;left:${layout.pageInsetsPx.left}px;right:${layout.pageInsetsPx.right}px;overflow:visible;font-size:9pt;line-height:1.2;overflow-wrap:anywhere;word-break:normal;max-width:100%;`;
    sheet.append(body, notes); host.appendChild(sheet);
    const page = { sheet, body, notes, footnotes: [] as PdfEndnoteItem[], layout }; pages.push(page); return page;
  };
  const refreshNotes = (page: typeof pages[number]) => {
    page.notes.replaceChildren();
    const refs = Array.from(page.body.querySelectorAll<HTMLElement>("sup.footnote-ref"));
    page.footnotes = refs.map(ref => {
      const number = ref.dataset["fnNum"] || "";
      const raw = ref.dataset["noteContent"];
      let runs: PdfEndnoteRun[] = [];
      if (raw) {
        try { runs = pdfEndnoteContentRuns(JSON.parse(raw)); } catch { /* texte de secours */ }
      }
      const note = runs.map(run => run.text).join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim()
        || ref.dataset["note"] || "";
      return { number, note, ...(runs.length ? { runs } : {}) };
    });
    if (!refs.length) return;
    const rule = document.createElement("hr");
    rule.style.cssText = "width:30%;margin:0 0 8px;border:0;border-top:1px solid currentColor;";
    page.notes.appendChild(rule);
    refs.forEach(ref => {
      const noteNumber = ref.dataset["fnNum"] || "";
      const noteRoot = document.createElement("div");
      noteRoot.style.cssText = "margin:2px 0;white-space:normal;overflow-wrap:anywhere;";
      let runs: PdfEndnoteRun[] = [];
      const raw = ref.dataset["noteContent"];
      if (raw) {
        try { runs = pdfEndnoteContentRuns(JSON.parse(raw)); } catch { /* texte de secours */ }
      }
      if (runs.length) {
        appendPdfFootnoteRuns(noteRoot, noteNumber, runs);
      } else {
        const paragraph = document.createElement("p");
        paragraph.style.cssText = "margin:2px 0;white-space:pre-wrap;overflow-wrap:anywhere;";
        const prefix = document.createElement("span");
        prefix.textContent = noteNumber + ". ";
        prefix.style.fontWeight = "bold";
        paragraph.appendChild(prefix);
        const fallback = document.createElement("span");
        fallback.textContent = ref.dataset["note"] || "";
        paragraph.appendChild(fallback);
        noteRoot.appendChild(paragraph);
      }
      page.notes.appendChild(noteRoot);
    });
  };
  try {
    let page = makePage();
    const sourceNodes = flattenWriterPageNodes(source);
    for (const [nodeIndex, node] of sourceNodes.entries()) {
      if (node instanceof HTMLElement && (node.classList.contains("page-break") || node.dataset["type"] === "page-break")) {
        const continuousSection = isPdfContinuousSectionBreak(
          node.dataset["sectionBreak"] === "true",
          node.dataset["sectionLayout"],
        );
        const sectionLayout = node.dataset["sectionLayout"];
        if (continuousSection && sectionLayout) {
          // La section continue ne force aucun saut : on mémorise sa géométrie
          // pour la prochaine feuille créée naturellement par la pagination.
          pendingLayout = pdfSectionPageLayout(sectionLayout, opts);
        }
        const nextLayout = node.dataset["writerPageBoundary"] === "true" && node.dataset["pageSettings"]
          ? pdfSectionPageLayout(node.dataset["pageSettings"], opts)
          : pendingLayout || activeLayout;
        if (!continuousSection && hasContentAfterPageBreak(sourceNodes, nodeIndex)) page = makePage(nextLayout);
        continue;
      }
      const previousBodyHeight = page.body.getBoundingClientRect().height;
      page.body.appendChild(node);
      if (node instanceof HTMLElement) {
        const printableWidth = columns.width;
        const printableHeight = Math.max(0, pageH - reserves.top - reserves.bottom - 64);
        const images = Array.from(node.querySelectorAll("img"));
        await Promise.all(images.map(img => img.decode().catch(() => undefined)));
        if (node.tagName === "P") {
          if (!node.style.marginTop) node.style.marginTop = "0";
          if (!node.style.marginBottom) node.style.marginBottom = "8pt";
        }
        images.forEach(img => {
          if (printableWidth <= 0 || printableHeight <= 0) {
            // Une feuille sans zone imprimable ne doit pas réintroduire une
            // dimension intrinsèque qui ferait déborder l'image.
            img.style.width = "0px";
            img.style.height = "0px";
            img.style.maxWidth = "0px";
            img.style.maxHeight = "0px";
            return;
          }
          const fitted = fitImageToPage(img.naturalWidth || img.width, img.naturalHeight || img.height, printableWidth, printableHeight);
          img.style.width = `${fitted.width}px`;
          img.style.height = `${fitted.height}px`;
          img.style.maxWidth = "100%";
          img.style.maxHeight = `${printableHeight}px`;
          img.style.objectFit = "contain";
          img.style.display = "block";
        });
      }
      refreshNotes(page);
      let capacity = pageH - reserves.top - reserves.bottom - page.notes.offsetHeight;
      if (node instanceof HTMLElement && columns.count === 1
        && node.dataset["keepNext"] === "true") {
        let nextIndex = nodeIndex + 1;
        while (nextIndex < sourceNodes.length && sourceNodes[nextIndex] instanceof Text && !sourceNodes[nextIndex]!.textContent?.trim()) nextIndex++;
        const nextNode = sourceNodes[nextIndex];
        const isPageBreak = nextNode instanceof HTMLElement && (nextNode.classList.contains("page-break") || nextNode.dataset["type"] === "page-break");
        if (nextNode instanceof HTMLElement && !isPageBreak && nextNode !== node) {
          page.body.appendChild(nextNode);
          await Promise.all(Array.from(nextNode.querySelectorAll("img")).map(img => img.decode().catch(() => undefined)));
          refreshNotes(page);
          capacity = pageH - reserves.top - reserves.bottom - page.notes.offsetHeight;
          const measureBlock = (element: HTMLElement) => {
            const style = getComputedStyle(element);
            return element.getBoundingClientRect().height + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
          };
          if (shouldMoveKeptGroup(previousBodyHeight, measureBlock(node) + measureBlock(nextNode), capacity)) {
            nextNode.remove();
            node.remove();
            refreshNotes(page);
            page = makePage();
            page.body.appendChild(node);
            refreshNotes(page);
            capacity = pageH - reserves.top - reserves.bottom - page.notes.offsetHeight;
          } else {
            nextNode.remove();
            refreshNotes(page);
            capacity = pageH - reserves.top - reserves.bottom - page.notes.offsetHeight;
          }
        }
      }
      const canSplitParagraph = node instanceof HTMLElement && node.tagName === "P" && columns.count === 1;
      if (page.body.getBoundingClientRect().height > capacity && page.body.childNodes.length > 1 && !canSplitParagraph) {
        node.remove(); refreshNotes(page); page = makePage(); page.body.appendChild(node); refreshNotes(page);
        capacity = pageH - reserves.top - reserves.bottom - page.notes.offsetHeight;
      }
      if (node instanceof HTMLTableElement && page.body.childNodes.length === 1 && page.body.getBoundingClientRect().height > capacity) {
        const allRows = Array.from(node.rows);
        const headerRows = node.tHead ? Array.from(node.tHead.rows) : [];
        const inferredHeader = !headerRows.length && allRows[0]?.querySelector("th") ? [allRows[0]!] : [];
        const footerRows = node.tFoot ? Array.from(node.tFoot.rows) : [];
        const excluded = new Set([...headerRows, ...inferredHeader, ...footerRows]);
        const dataRows = allRows.filter(row => !excluded.has(row));
        const heights = dataRows.map(row => row.getBoundingClientRect().height);
        const headerHeight = headerRows.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0)
          + inferredHeader.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0);
        const footerHeight = footerRows.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0);
        const allRowsHeight = allRows.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0);
        const tableChrome = Math.max(0, node.getBoundingClientRect().height - allRowsHeight);
        const chunks = splitTableByRows(node, heights, capacity, headerHeight, footerHeight, tableChrome);
        if (chunks.length > 1) {
          node.replaceWith(chunks[0]!);
          refreshNotes(page);
          for (const chunk of chunks.slice(1)) {
            page = makePage();
            page.body.appendChild(chunk);
            refreshNotes(page);
          }
        }
      }
      if ((node instanceof HTMLUListElement || node instanceof HTMLOListElement) && columns.count === 1
        && page.body.childNodes.length === 1 && page.body.getBoundingClientRect().height > capacity) {
        const items = Array.from(node.children).filter((child): child is HTMLLIElement => child instanceof HTMLLIElement);
        const itemHeights = items.map(item => item.getBoundingClientRect().height);
        const chunks = splitListByItems(node, itemHeights, capacity);
        if (chunks.length > 1) {
          node.replaceWith(chunks[0]!);
          refreshNotes(page);
          for (const chunk of chunks.slice(1)) {
            page = makePage();
            page.body.appendChild(chunk);
            refreshNotes(page);
          }
        }
      }
      if (node instanceof HTMLElement && node.tagName === "P" && columns.count === 1 && page.body.getBoundingClientRect().height > capacity) {
        let availableHeight = Math.max(0, capacity - previousBodyHeight);
        let parts = splitParagraphToFit(node, availableHeight, columns.width);
        // Si aucun fragment complet ne tient après les blocs précédents,
        // déplacer le paragraphe, puis tenter à nouveau sur une feuille vide.
        if (!parts && previousBodyHeight > 0) {
          node.remove();
          refreshNotes(page);
          page = makePage();
          page.body.appendChild(node);
          refreshNotes(page);
          capacity = pageH - reserves.top - reserves.bottom - page.notes.offsetHeight;
          availableHeight = capacity;
          parts = splitParagraphToFit(node, availableHeight, columns.width);
        }
        if (parts) {
          node.replaceWith(parts[0]);
          refreshNotes(page);
          let remainder = parts[1];
          while (remainder.textContent?.trim()) {
            page = makePage();
            page.body.appendChild(remainder);
            refreshNotes(page);
            const nextCapacity = pageH - reserves.top - reserves.bottom - page.notes.offsetHeight;
            if (page.body.getBoundingClientRect().height <= nextCapacity) break;
            const nextParts = splitParagraphToFit(remainder, nextCapacity, columns.width);
            if (!nextParts) break;
            remainder.replaceWith(nextParts[0]);
            remainder = nextParts[1];
          }
        }
      }
    }
    const mmPerPx = 25.4 / 96;
    const drawPageMargins = (pageNumber: number) => {
      pdf.setTextColor(parseInt(pageInk.slice(0, 2), 16), parseInt(pageInk.slice(2, 4), 16), parseInt(pageInk.slice(4, 6), 16));
      pdf.setFontSize(9);
      const marginOptions = {
        ...opts,
        headerText: activeLayout.headerText ?? opts.headerText,
        footerText: activeLayout.footerText ?? opts.footerText,
        firstHeaderText: activeLayout.firstHeaderText ?? opts.firstHeaderText,
        firstFooterText: activeLayout.firstFooterText ?? opts.firstFooterText,
        evenHeaderText: activeLayout.evenHeaderText ?? opts.evenHeaderText,
        evenFooterText: activeLayout.evenFooterText ?? opts.evenFooterText,
        differentFirstPage: activeLayout.differentFirstPage ?? opts.differentFirstPage,
        differentOddEvenPages: activeLayout.differentOddEvenPages ?? opts.differentOddEvenPages,
      };
      const headerText = writerPdfMarginText(pageNumber, "header", marginOptions);
      const footerText = writerPdfMarginText(pageNumber, "footer", marginOptions);
      const headerAlign = activeLayout.headerAlign || opts.headerAlign || "center";
      const footerAlign = activeLayout.footerAlign || opts.footerAlign || "center";
      const headerX = headerAlign === "left" ? leftMarginMm : headerAlign === "right" ? wmm - rightMarginMm : wmm / 2;
      const footerX = footerAlign === "left" ? leftMarginMm : footerAlign === "right" ? wmm - rightMarginMm : wmm / 2;
      // Chaque page peut appartenir à une section Word différente : ne jamais
      // reprendre ici la distance globale de l'interface, qui écraserait celle
      // enregistrée dans data-page-settings lors de l'import.
      const headerY = pdfMarginBaseline("header", hmm, activeLayout.headerDistance);
      const footerY = pdfMarginBaseline("footer", hmm, activeLayout.footerDistance);
      const headerTextLines = wrapMarginText(headerText);
      const footerTextLinesForPage = wrapMarginText(footerText);
      const headerSharesLineForPage = headerPageNumberSharesLine(
        headerTextLines.length, opts.pageNumbers, activeLayout.headerAlign || opts.headerAlign, opts.pageNumberAlign, opts.pageNumberPosition,
      );
      const footerSharesLineForPage = footerPageNumberSharesLine(
        footerTextLinesForPage.length, opts.pageNumbers, activeLayout.footerAlign || opts.footerAlign, opts.pageNumberAlign, opts.pageNumberPosition,
      );
      if (headerTextLines.length) pdf.text(headerTextLines, headerX, headerY, { align: headerAlign });
      if (footerTextLinesForPage.length) {
        const footerStartY = footerY - (footerTextLinesForPage.length - 1) * 4.5;
        pdf.text(footerTextLinesForPage, footerX, footerStartY, { align: footerAlign });
      }
      if (opts.pageNumbers) {
        const align = opts.pageNumberAlign || "center";
        const x = align === "left" ? leftMarginMm : align === "right" ? wmm - rightMarginMm : wmm / 2;
        if (opts.pageNumberPosition === "header") {
          const y = headerTextLines.length
            ? (headerSharesLineForPage ? headerY : headerY + headerTextLines.length * 4.5)
            : headerY;
          pdf.text(formatPageNumber(pageNumber, opts.pageNumberFormat), x, y, { align });
        } else {
          const y = footerTextLinesForPage.length
            ? (footerSharesLineForPage ? footerY : Math.max(5, footerY - footerTextLinesForPage.length * 4.5))
            : footerY;
          pdf.text(formatPageNumber(pageNumber, opts.pageNumberFormat), x, y, { align });
        }
      }
    };
    const drawWatermark = () => {
      if (!opts.watermark?.trim()) return;
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(Math.min(52, Math.max(24, wmm * 0.18)));
      pdf.setTextColor(175, 175, 175);
      pdf.text(opts.watermark.trim(), wmm / 2, hmm / 2, { align: "center", angle: 315 });
    };
    const renderVectorPageContent = (sheet: HTMLDivElement, body: HTMLDivElement) => {
      const sheetRect = sheet.getBoundingClientRect();
      const toMm = (px: number) => px * mmPerPx;
      const colorParts = (value: string): [number, number, number] => {
        const rgb = value.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
        if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
        const hex = value.match(/^#?([0-9a-f]{6})$/i)?.[1];
        if (hex) return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
        return [0, 0, 0];
      };
      const rectFor = (element: Element) => {
        const rect = element.getBoundingClientRect();
        return {
          x: toMm(rect.left - sheetRect.left),
          y: toMm(rect.top - sheetRect.top),
          width: toMm(rect.width),
          height: toMm(rect.height),
        };
      };

      // Fond de feuille, puis fonds des blocs et cellules.
      const paper = colorParts(page.layout.pageColor);
      pdf.setFillColor(...paper);
      pdf.rect(0, 0, wmm, hmm, "F");
      const allElements = [body, ...Array.from(body.querySelectorAll<HTMLElement>("*"))];
      for (const element of allElements) {
        const style = getComputedStyle(element);
        const background = style.backgroundColor;
        const visibleBackground = pdfVisibleBackgroundColor(background);
        if (visibleBackground) {
          const [r, g, b] = colorParts(visibleBackground);
          const rect = rectFor(element);
          if (rect.width > 0 && rect.height > 0) {
            pdf.setFillColor(r, g, b);
            pdf.rect(rect.x, rect.y, rect.width, rect.height, "F");
          }
        }
      }

      // Les images restent des images autonomes dans le PDF ; le texte n'est jamais aplati.
      for (const img of Array.from(body.querySelectorAll<HTMLImageElement>("img"))) {
        if (!img.complete || !(img.naturalWidth || img.width) || !(img.naturalHeight || img.height)) continue;
        try {
          const canvas = document.createElement("canvas");
          const sourceWidth = img.naturalWidth || img.width;
          const sourceHeight = img.naturalHeight || img.height;
          const crop = parseWriterCrop(img.getAttribute("data-writer-crop"));
          const source = writerCropBounds(sourceWidth, sourceHeight, crop);
          const rotation = normalizeWriterRotation(Number(img.getAttribute("data-writer-rotation")) || 0);
          const quarterTurn = rotation === 90 || rotation === 270;
          const croppedWidth = Math.max(1, Math.round(source.width));
          const croppedHeight = Math.max(1, Math.round(source.height));
          canvas.width = quarterTurn ? croppedHeight : croppedWidth;
          canvas.height = quarterTurn ? croppedWidth : croppedHeight;
          const context = canvas.getContext("2d");
          if (!context) continue;
          // Réutiliser les filtres et l'opacité calculés par le navigateur pour
          // conserver le rendu Writer lors du raster de l'image dans le PDF.
          const imageStyle = getComputedStyle(img);
          const effects = writerImageCanvasEffects(imageStyle.filter, imageStyle.opacity);
          context.filter = effects.filter;
          context.globalAlpha = effects.alpha;
          // Appliquer le rognage à la source avant la rotation, comme dans Writer.
          context.translate(canvas.width / 2, canvas.height / 2);
          context.rotate(rotation * Math.PI / 180);
          const [flipScaleX, flipScaleY] = writerImageFlipScale(
            img.getAttribute("data-writer-flip-h") === "true",
            img.getAttribute("data-writer-flip-v") === "true",
          );
          context.scale(flipScaleX, flipScaleY);
          context.drawImage(
            img,
            source.x, source.y, source.width, source.height,
            -croppedWidth / 2, -croppedHeight / 2, croppedWidth, croppedHeight,
          );
          const rect = rectFor(img);
          pdf.addImage(canvas.toDataURL("image/png"), "PNG", rect.x, rect.y, rect.width, rect.height);
        } catch {
          // Une image distante non autorisée par CORS ne doit pas bloquer l'export du texte.
        }
      }

      // Bordures des tableaux, cellules, zones de texte et séparateurs.
      for (const element of Array.from(body.querySelectorAll<HTMLElement>("table,td,th,hr,[data-border=true],p[data-text-box=true]"))) {
        const rect = rectFor(element);
        if (rect.width <= 0 || rect.height <= 0) continue;
        const style = getComputedStyle(element);
        const borderColor = colorParts(style.borderTopColor || "#64748b");
        const borderWidth = Math.max(0.15, parseFloat(style.borderTopWidth) || (element.tagName === "HR" ? 0.2 : 0));
        if (borderWidth > 0 || element.tagName === "HR") {
          pdf.setDrawColor(...borderColor);
          pdf.setLineWidth(borderWidth * mmPerPx);
          if (element.tagName === "HR") pdf.line(rect.x, rect.y, rect.x + rect.width, rect.y);
          else pdf.rect(rect.x, rect.y, rect.width, rect.height);
        }
      }

      // Chaque fragment de texte est placé à partir de ses coordonnées réelles dans le DOM.
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      let current: Node | null;
      while ((current = walker.nextNode())) {
        const textNode = current as Text;
        if (!textNode.data) continue;
        const parent = textNode.parentElement;
        if (!parent || parent.closest("script,style,noscript,svg,canvas,[hidden]")) continue;
        const style = getComputedStyle(parent);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const fontSizePx = Math.max(5, parseFloat(style.fontSize) || 14.67);
        const family = pdfFontFamily(style.fontFamily);
        const fontStyle = pdfFontStyle(style.fontWeight, style.fontStyle);
        const [red, green, blue] = colorParts(style.color || "#000000");
        const positionedSegments: Array<{ text: string; x: number; y: number }> = [];
        const range = document.createRange();
        for (const segment of pdfTextCodePointSegments(textNode.data)) {
          range.setStart(textNode, segment.start);
          range.setEnd(textNode, segment.end);
          const rect = range.getBoundingClientRect();
          if (!rect.width && !rect.height) {
            // Les accents combinés et sélecteurs Unicode restent attachés au mot précédent.
            const previous = positionedSegments[positionedSegments.length - 1];
            if (previous && Math.round(previous.y) === Math.round(rect.top - sheetRect.top)) previous.text += segment.text;
            continue;
          }
          positionedSegments.push({
            text: segment.text,
            x: toMm(rect.left - sheetRect.left),
            y: toMm(rect.bottom - sheetRect.top),
          });
        }
        for (const run of pdfPositionedTextRuns(positionedSegments)) {
          pdf.setFont(family, fontStyle);
          pdf.setFontSize(fontSizePx * 0.75);
          pdf.setTextColor(red, green, blue);
          pdf.text(run.text, run.x, run.y);
          if (style.textDecorationLine.includes("underline") || style.textDecoration.includes("underline")) {
            const widthMm = pdf.getTextWidth(run.text) * 25.4 / 72;
            pdf.setDrawColor(red, green, blue);
            pdf.setLineWidth(0.15);
            pdf.line(run.x, run.y + 0.35, run.x + widthMm, run.y + 0.35);
          }
          if (style.textDecorationLine.includes("line-through") || style.textDecoration.includes("line-through")) {
            const widthMm = pdf.getTextWidth(run.text) * 25.4 / 72;
            pdf.setDrawColor(red, green, blue);
            pdf.setLineWidth(0.15);
            pdf.line(run.x, run.y - fontSizePx * 0.75 * 0.12, run.x + widthMm, run.y - fontSizePx * 0.75 * 0.12);
          }
        }
        range.detach?.();
      }
      if (page.layout.pageBorder) {
        const border = pdfPageBorderGeometry(wmm, hmm);
        pdf.setDrawColor(...colorParts(page.layout.pageBorderColor));
        pdf.setLineWidth(0.53);
        pdf.rect(border.x, border.y, border.width, border.height);
      }
    };

    let renderedPageNumber = 0;
    for (const page of pages) {
      activateLayout(page.layout);
      // Chaque section peut avoir une hauteur et des marges différentes :
      // les capacités de notes doivent être recalculées pour cette feuille.
      const footnoteLimits = pdfFootnotePageLineLimits(pageH, reserves.top, reserves.bottom, mmPerPx);
      if (renderedPageNumber) {
        pdf.addPage([wmm, hmm], page.layout.orientation === "Paysage" ? "landscape" : "portrait");
      }
      renderedPageNumber++;
      page.notes.style.display = "none";
      drawWatermark();
      renderVectorPageContent(page.sheet, page.body);

      const footnoteLines = page.footnotes.flatMap(item => {
        const runs = item.runs?.length ? item.runs : [{
          text: item.note || "", bold: false, italic: false, underline: false, strike: false,
          fontFamily: page.layout.fontFamily, fontSize: "8pt",
        }];
        return wrapPdfEndnoteRuns(runs, printableMarginWidth, (value, run) => {
          pdf.setFont(pdfFontFamily(run.fontFamily || page.layout.fontFamily || opts.fontFamily || "Aptos"),
            run.bold && run.italic ? "bolditalic" : run.bold ? "bold" : run.italic ? "italic" : "normal");
          pdf.setFontSize(pdfEndnoteFontSize(run.fontSize, 8));
          return pdf.getTextWidth(value);
        }).map((line, index) => ({ number: index === 0 ? item.number : "", runs: line }));
      });
      const footnoteGroups = paginateFootnoteLines(footnoteLines.map((_, index) => String(index)), footnoteLimits.firstPage, footnoteLimits.continuation);
      const drawFootnoteGroup = (lineIndexes: string[]) => {
        if (!lineIndexes.length) return;
        const bottomY = hmm - reserves.bottom * mmPerPx;
        const startY = bottomY - (lineIndexes.length - 1) * 4.2;
        pdf.setDrawColor(148, 163, 184);
        pdf.setLineWidth(0.2);
        pdf.line(leftMarginMm, startY - 2.2, Math.min(wmm - rightMarginMm, leftMarginMm + printableMarginWidth * 0.3), startY - 2.2);
        lineIndexes.forEach((lineIndex, rowIndex) => {
          const line = footnoteLines[Number(lineIndex)];
          if (!line) return;
          const y = startY + rowIndex * 4.2;
          const alignment = line.runs.find(run => run.align)?.align || "left";
          const contentWidth = line.runs.reduce((total, run) => {
            pdf.setFont(pdfFontFamily(run.fontFamily || page.layout.fontFamily || opts.fontFamily || "Aptos"),
              run.bold && run.italic ? "bolditalic" : run.bold ? "bold" : run.italic ? "italic" : "normal");
            pdf.setFontSize(pdfEndnoteFontSize(run.fontSize, 8));
            return total + pdf.getTextWidth(run.text);
          }, 0);
          let prefix = "";
          let prefixWidth = 0;
          if (line.number) {
            prefix = line.number + ". ";
            pdf.setFont(pdfFontFamily(page.layout.fontFamily || opts.fontFamily || "Aptos"), "bold");
            pdf.setFontSize(8);
            prefixWidth = pdf.getTextWidth(prefix);
          }
          const alignmentOffset = pdfNoteAlignmentOffset(alignment, printableMarginWidth, contentWidth, prefixWidth);
          let x = leftMarginMm + alignmentOffset;
          if (line.number) {
            pdf.setFont(pdfFontFamily(page.layout.fontFamily || opts.fontFamily || "Aptos"), "bold");
            pdf.setFontSize(8);
            pdf.setTextColor(parseInt(pageInk.slice(0, 2), 16), parseInt(pageInk.slice(2, 4), 16), parseInt(pageInk.slice(4, 6), 16));
            pdf.text(prefix, x, y);
            x += prefixWidth;
          } else {
            x += 3;
          }
          for (const run of line.runs) {
            const family = pdfFontFamily(run.fontFamily || page.layout.fontFamily || opts.fontFamily || "Aptos");
            const style = run.bold && run.italic ? "bolditalic" : run.bold ? "bold" : run.italic ? "italic" : "normal";
            pdf.setFont(family, style);
            pdf.setFontSize(pdfEndnoteFontSize(run.fontSize, 8));
            const color = typeof run.color === "string" && /^#?[0-9a-f]{6}$/i.test(run.color) ? run.color.replace("#", "") : pageInk;
            pdf.setTextColor(parseInt(color.slice(0, 2), 16), parseInt(color.slice(2, 4), 16), parseInt(color.slice(4, 6), 16));
            const width = pdf.getTextWidth(run.text);
            pdf.text(run.text, x, y);
            if (run.underline || run.strike) {
              pdf.setDrawColor(parseInt(color.slice(0, 2), 16), parseInt(color.slice(2, 4), 16), parseInt(color.slice(4, 6), 16));
              pdf.setLineWidth(0.12);
              if (run.underline) pdf.line(x, y + 0.55, x + width, y + 0.55);
              if (run.strike) pdf.line(x, y - 1.05, x + width, y - 1.05);
            }
            x += width;
          }
        });
      };
      drawFootnoteGroup(footnoteGroups[0] || []);
      drawPageMargins(renderedPageNumber);
      for (const continuation of footnoteGroups.slice(1)) {
        pdf.addPage([wmm, hmm], page.layout.orientation === "Paysage" ? "landscape" : "portrait");
        renderedPageNumber++;
        const paperHex = page.layout.pageColor.replace("#", "");
        if (/^[0-9a-f]{6}$/i.test(paperHex)) {
          pdf.setFillColor(parseInt(paperHex.slice(0, 2), 16), parseInt(paperHex.slice(2, 4), 16), parseInt(paperHex.slice(4, 6), 16));
          pdf.rect(0, 0, wmm, hmm, "F");
        }
        if (page.layout.pageBorder) {
          const border = pdfPageBorderGeometry(wmm, hmm);
          const borderHex = page.layout.pageBorderColor.replace("#", "");
          pdf.setDrawColor(parseInt(borderHex.slice(0, 2), 16), parseInt(borderHex.slice(2, 4), 16), parseInt(borderHex.slice(4, 6), 16));
          pdf.setLineWidth(0.53);
          pdf.rect(border.x, border.y, border.width, border.height);
        }
        drawWatermark();
        drawFootnoteGroup(continuation);
        drawPageMargins(renderedPageNumber);
      }
    }
    if (endnotes.length) {
      const endnoteLayout = pages.at(-1)?.layout || initialLayout;
      activateLayout(endnoteLayout);
      const mmPerPx = 25.4 / 96;
      const endnoteLeft = leftMarginMm;
      const endnoteWidth = Math.max(10, wmm - leftMarginMm - rightMarginMm);
      const baseLineHeight = 4.2;
      // Les notes de fin héritent de la famille typographique de la section Word,
      // tout en conservant leur corps de note compact (9 pt).
      const endnoteFontFamily = pdfFontFamily(endnoteLayout.fontFamily || opts.fontFamily || "Aptos");
      const topY = Math.max(12, reserves.top * mmPerPx + 5);
      const bottomY = hmm - reserves.bottom * mmPerPx - 4;
      const drawEndnotePage = (withHeading: boolean) => {
        pdf.addPage([wmm, hmm], endnoteLayout.orientation === "Paysage" ? "landscape" : "portrait");
        renderedPageNumber++;
        const paperHex = endnoteLayout.pageColor.replace("#", "");
        if (/^[0-9a-f]{6}$/i.test(paperHex)) {
          pdf.setFillColor(parseInt(paperHex.slice(0, 2), 16), parseInt(paperHex.slice(2, 4), 16), parseInt(paperHex.slice(4, 6), 16));
          pdf.rect(0, 0, wmm, hmm, "F");
        }
        if (endnoteLayout.pageBorder) {
          const border = pdfPageBorderGeometry(wmm, hmm);
          const borderHex = endnoteLayout.pageBorderColor.replace("#", "");
          pdf.setDrawColor(parseInt(borderHex.slice(0, 2), 16), parseInt(borderHex.slice(2, 4), 16), parseInt(borderHex.slice(4, 6), 16));
          pdf.setLineWidth(0.53);
          pdf.rect(border.x, border.y, border.width, border.height);
        }
        drawWatermark();
        drawPageMargins(renderedPageNumber);
        let y = topY;
        if (withHeading) {
          pdf.setFont(endnoteFontFamily, "bold");
          pdf.setFontSize(13);
          pdf.setTextColor(parseInt(pageInk.slice(0, 2), 16), parseInt(pageInk.slice(2, 4), 16), parseInt(pageInk.slice(4, 6), 16));
          pdf.text("Notes de fin", endnoteLeft, y);
          y += 9;
        }
        return { y };
      };
      let state = drawEndnotePage(true);
      for (const item of endnotes) {
        if (!item.note.trim()) continue;
        pdf.setFontSize(9);
        pdf.setTextColor(parseInt(pageInk.slice(0, 2), 16), parseInt(pageInk.slice(2, 4), 16), parseInt(pageInk.slice(4, 6), 16));
        const sourceRuns = item.runs?.length ? item.runs : [{ text: item.note, bold: false, italic: false, underline: false, strike: false }];
        const lines: Array<PdfEndnoteRun[]> = [[]];
        let lineWidth = 0;
        const availableWidth = endnoteWidth - 9;
        const fontStyle = (run: { bold: boolean; italic: boolean }) => run.bold && run.italic ? "bolditalic" : run.bold ? "bold" : run.italic ? "italic" : "normal";
        const runFamily = (run: { fontFamily?: string | undefined }) => pdfFontFamily(run.fontFamily || endnoteLayout.fontFamily || opts.fontFamily || "Aptos");
        const runSize = (run: { fontSize?: string | undefined }) => pdfEndnoteFontSize(run.fontSize, 9);
        const measure = (text: string, run: { bold: boolean; italic: boolean; fontFamily?: string; fontSize?: string }) => {
          pdf.setFont(runFamily(run), fontStyle(run));
          pdf.setFontSize(runSize(run));
          return pdf.getTextWidth(text);
        };
        const nextLine = () => { lines.push([]); lineWidth = 0; };
        for (const run of sourceRuns) {
          const tokens = run.text.match(/\n|[^\S\n]+|[^\s]+/gu) || [];
          for (const token of tokens) {
            if (token === "\n") { nextLine(); continue; }
            if (!lineWidth && /^\s+$/.test(token)) continue;
            const width = measure(token, run);
            if (lineWidth > 0 && lineWidth + width > availableWidth) {
              nextLine();
              if (/^\s+$/.test(token)) continue;
            }
            lines[lines.length - 1]?.push({ text: token, bold: run.bold, italic: run.italic, underline: run.underline, strike: run.strike, ...(run.fontFamily ? { fontFamily: run.fontFamily } : {}), ...(run.fontSize ? { fontSize: run.fontSize } : {}), ...(run.color ? { color: run.color } : {}) });
            lineWidth += measure(token, run);
          }
        }
        if (lines.length && !lines[lines.length - 1]?.length) lines.pop();
        for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
          const line = lines[lineIndex] || [];
          const lineHeight = Math.max(baseLineHeight, ...line.map(run => runSize(run) * 0.3528 * 1.2));
          if (state.y + lineHeight > bottomY) state = drawEndnotePage(false);
          const indent = lineIndex === 0 ? 0 : 3;
          const contentWidth = line.reduce((width, run) => width + measure(run.text, run), 0);
          let prefixWidth = 0;
          if (lineIndex === 0) {
            pdf.setFont(endnoteFontFamily, "bold");
            pdf.setFontSize(9);
            prefixWidth = pdf.getTextWidth(String(item.number) + ". ");
          }
          const alignment = line.find(run => run.align)?.align || "left";
          const alignmentOffset = alignment === "center" ? Math.max(0, (availableWidth - contentWidth - prefixWidth) / 2)
            : alignment === "right" ? Math.max(0, availableWidth - contentWidth - prefixWidth) : 0;
          let x = endnoteLeft + indent + alignmentOffset;
          if (lineIndex === 0) {
            const prefix = String(item.number) + ". ";
            pdf.setFont(endnoteFontFamily, "bold");
            pdf.setFontSize(9);
            pdf.setTextColor(parseInt(pageInk.slice(0, 2), 16), parseInt(pageInk.slice(2, 4), 16), parseInt(pageInk.slice(4, 6), 16));
            pdf.text(prefix, x, state.y);
            x += prefixWidth;
          }
          for (const run of line) {
            pdf.setFont(runFamily(run), fontStyle(run));
            pdf.setFontSize(runSize(run));
            const runColor = typeof run.color === "string" && /^#?[0-9a-f]{6}$/i.test(run.color) ? run.color.replace("#", "") : pageInk;
            pdf.setTextColor(parseInt(runColor.slice(0, 2), 16), parseInt(runColor.slice(2, 4), 16), parseInt(runColor.slice(4, 6), 16));
            const width = pdf.getTextWidth(run.text);
            pdf.text(run.text, x, state.y);
            if (run.underline || run.strike) {
              pdf.setLineWidth(0.15);
              if (run.underline) pdf.line(x, state.y + 0.6, x + width, state.y + 0.6);
              if (run.strike) pdf.line(x, state.y - 1.1, x + width, state.y - 1.1);
            }
            x += width;
          }
          state.y += lineHeight;
        }
        state.y += 2;
      }
    }
    return pdf.output("blob");
  } finally { host.remove(); }
}