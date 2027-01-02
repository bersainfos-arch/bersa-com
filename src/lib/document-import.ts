import { WRITER_PAPER_DIMENSIONS_TWIPS, WRITER_PAPER_FORMATS } from "./writer-viewport";
import { resolveWriterOoxmlPageMetrics } from "./writer-page-metrics";
// Un même DOCX est inspecté par plusieurs restaurateurs (styles, tableaux, notes,
// sections, images...). Mettre en cache l'archive décodée évite de décompresser
// jusqu'à treize fois le même fichier, particulièrement coûteux sur mobile.
const docxZipCache = new WeakMap<ArrayBuffer, Promise<any>>();
async function loadDocxZip(buffer: ArrayBuffer): Promise<any> {
  const cached = docxZipCache.get(buffer);
  if (cached) return cached;
  const pending = import("jszip").then(({ default: JSZip }) => JSZip.loadAsync(buffer));
  docxZipCache.set(buffer, pending);
  try {
    return await pending;
  } catch (error) {
    docxZipCache.delete(buffer);
    throw error;
  }
}

import { formatFootnoteNumber } from "@/lib/footnotes";
import { sanitizeDocumentHtml } from "./document-html-sanitizer";

/** Convertit les twips Word en centimètres sans perdre la précision à l'aller-retour. */
function formatDocxDistance(twips: number): string {
  if (twips === 0) return "0.00cm";
  const value = (twips / 1440 * 2.54).toFixed(5).replace(/0+$/, "").replace(/\.$/, "");
  return `${value}cm`;
}
export { sanitizeDocumentHtml } from "./document-html-sanitizer";
/** Lit les attributs OOXML par nom local, quel que soit le préfixe XML utilisé. */
function getAttributeByLocalName(element: Element | null | undefined, name: string): string | null {
  if (!element) return null;
  for (const attribute of Array.from(element.attributes)) {
    if (attribute.localName === name) return attribute.value;
  }
  return null;
}



/**
 * Registre canonique des formats réellement importables par Writer.
 * Le sélecteur, les contrôles d'extension et les tests dérivent tous de cette liste.
 * Les formats simplement classés dans la bibliothèque (RTF, EPUB, etc.) ne sont
 * pas automatiquement déclarés importables dans l'éditeur.
 */
export const WRITER_IMPORT_FORMATS = {
  openXmlWord: [".docx", ".docm", ".dotx", ".dotm"],
  openDocument: [".odt"],
  richText: [".rtf"],
  web: [".html", ".htm"],
  pdf: [".pdf"],
  spreadsheetText: [".csv"],
  markdown: [".md"],
  plainText: [".txt"],
  image: [".png", ".jpg", ".jpeg", ".jpe", ".gif", ".webp"],
} as const;

/** Détermine si deux fragments PDF sont séparés par un espace réel.
 * PDF.js découpe parfois un paragraphe en plusieurs fragments typographiques :
 * on utilise alors leur position horizontale au lieu d'ajouter aveuglément une
 * espace après chaque fragment (ce qui doublait les espaces en début de ligne).
 */
function pdfTextItemSeparator(previous: unknown, current: unknown): string {
  if (!previous || typeof previous !== "object" || !("str" in previous) || typeof previous.str !== "string") return "";
  if (!current || typeof current !== "object" || !("str" in current) || typeof current.str !== "string") return "";
  const before = previous.str;
  const after = current.str;
  if (!before || !after || /\s$/.test(before) || /^\s/.test(after)) return "";
  const readGeometry = (item: object) => {
    const value = item as { transform?: unknown; width?: unknown; height?: unknown };
    const transform = Array.isArray(value.transform) ? value.transform : [];
    const x = Number(transform[4]);
    const width = Number(value.width);
    const height = Number(value.height);
    return Number.isFinite(x) && Number.isFinite(width)
      ? { x, right: x + width, height: Number.isFinite(height) && height > 0 ? height : 10 }
      : null;
  };
  const left = readGeometry(previous);
  const right = readGeometry(current);
  // Les données PDF.js contiennent normalement transform et width. En leur
  // absence, conserver le séparateur historique pour ne pas coller les mots.
  if (!left || !right) return " ";
  const gap = right.x - left.right;
  const threshold = Math.max(1, Math.min(left.height, right.height) * 0.18);
  return gap > threshold ? " " : "";
}

/** Reconstruit le texte PDF sans doubler les espaces entre fragments PDF.js. */
export function pdfTextItemsToPlainText(items: readonly unknown[]): string {
  const output: string[] = [];
  let previous: unknown = null;
  let lastHadEol = true;
  for (const item of items) {
    if (!item || typeof item !== "object" || !("str" in item) || typeof item.str !== "string") continue;
    output.push(pdfTextItemSeparator(previous, item), item.str);
    lastHadEol = "hasEOL" in item && item.hasEOL === true;
    if (lastHadEol) {
      output.push("\n");
      previous = null;
    } else {
      previous = item;
    }
  }
  // Conserver la convention historique de fin de texte sans créer d'espaces
  // artificielles entre les fragments qui précèdent.
  if (output.length && !lastHadEol) output.push(" ");
  return output.join("");
}

/** Convertit le texte PDF en paragraphes éditables en conservant les principales
 * différences de police et de taille exposées par PDF.js. La géométrie précise
 * des glyphes reste approximative ; les limites de page sont gérées séparément.
 */
export function pdfTextItemsToHtml(
  items: readonly unknown[],
  styles: Record<string, { fontFamily?: string }> = {},
): string {
  const paragraphs: string[] = [];
  let paragraphLines: string[] = [];
  let line = "";
  let previousItem: unknown = null;
  let previousLineY: number | null = null;
  let previousLineHeight = 0;
  const finishLine = () => {
    const completed = line.trimEnd();
    if (completed) paragraphLines.push(completed);
    line = "";
    previousItem = null;
  };
  const finishParagraph = () => {
    finishLine();
    if (paragraphLines.length) paragraphs.push("<p>" + paragraphLines.join("<br>") + "</p>");
    paragraphLines = [];
  };
  for (const item of items) {
    if (!item || typeof item !== "object" || !("str" in item) || typeof item.str !== "string") continue;
    const value = item.str;
    if (!value) {
      if ("hasEOL" in item && item.hasEOL === true) finishLine();
      continue;
    }
    // hasEOL marque une ligne graphique. Un écart vertical supérieur à
    // l'interligne usuel signale plus sûrement un nouveau paragraphe.
    const transform = "transform" in item && Array.isArray(item.transform) ? item.transform : null;
    const y = transform && typeof transform[5] === "number" && Number.isFinite(transform[5]) ? transform[5] : null;
    const itemHeight = "height" in item && typeof item.height === "number" && Number.isFinite(item.height)
      ? Math.max(1, item.height) : 0;
    if (paragraphLines.length && y !== null && previousLineY !== null) {
      const verticalGap = Math.abs(previousLineY - y);
      if (verticalGap > Math.max(previousLineHeight, itemHeight, 1) * 1.45) finishParagraph();
    }
    line += pdfTextItemSeparator(previousItem, item);
    const fontName = "fontName" in item && typeof item.fontName === "string" ? item.fontName : "";
    const font = styles[fontName];
    const fontDescriptor = fontName + " " + (font?.fontFamily || "");
    const safeFamily = (font?.fontFamily || "").replace(/[^a-zA-Z0-9 _,-]/g, "").trim();
    const height = itemHeight ? Math.max(5, Math.min(96, itemHeight)) * 0.75 : 0;
    const declarations = [
      safeFamily ? "font-family:'" + safeFamily + "'" : "",
      height ? "font-size:" + String(Number(height.toFixed(2))) + "pt" : "",
      /bold|black|demi|semibold/i.test(fontDescriptor) ? "font-weight:700" : "",
      /italic|oblique/i.test(fontDescriptor) ? "font-style:italic" : "",
    ].filter(Boolean).join(";");
    const safeText = escapeHtml(value);
    line += declarations
      ? '<span style="' + escapeHtml(declarations) + '">' + safeText + "</span>"
      : safeText;
    if ("hasEOL" in item && item.hasEOL === true) {
      finishLine();
      if (y !== null) {
        previousLineY = y;
        previousLineHeight = itemHeight;
      } else {
        // Sans coordonnées PDF.js, impossible de distinguer une ligne
        // d'un nouveau paragraphe : conserver la séparation historique.
        finishParagraph();
        previousLineY = null;
        previousLineHeight = 0;
      }
    } else {
      previousItem = item;
    }
  }
  finishParagraph();
  return paragraphs.join("");
}

/** Convertit le résultat OCR d'une page PDF en paragraphes HTML sûrs et modifiables. */
export function pdfOcrTextToHtml(text: string): string {
  return text.split(/\r?\n/).map(line => line.trim())
    .filter(Boolean)
    .map(line => "<p>" + escapeHtml(line) + "</p>")
    .join("");
}

/** Assemble les pages PDF sans ré-échapper le HTML typographique produit ci-dessus.
 * Lorsque les dimensions sont fournies, chaque feuille reçoit ses propres
 * dimensions physiques et son index source : les PDF mixtes (A4, A3, paysage,
 * pages de garde, etc.) ne sont plus ramenés au format de la première page.
 */
export function pdfPagesToWriterHtml(
  pages: readonly string[],
  pageSizes?: readonly { width: number; height: number }[],
): string {
  const safePages = pages.map(page => sanitizeDocumentHtml(page));
  if (!pageSizes || pageSizes.length !== safePages.length) {
    return safePages.join('<div class="page-break" data-imported-page-break="true"></div>');
  }
  return safePages.map((page, index) => {
    const size = pageSizes[index];
    const pageLayout = size ? pdfPageSizesToWriterLayout([size]) : undefined;
    const pageSettings = pageLayout ? ' data-page-settings="' + escapeHtml(JSON.stringify(pageLayout)) + '"' : "";
    return '<section data-writer-page="" data-page-id="imported-pdf-page-' + (index + 1) +
      '" data-source-page-number="' + (index + 1) + '"' +
      ' data-source-page-count="' + safePages.length + '"' + pageSettings + '>' + page + '</section>';
  }).join("");
}

export const WRITER_IMPORT_EXTENSIONS = Object.values(WRITER_IMPORT_FORMATS).flat();
export const WRITER_IMPORT_ACCEPT = WRITER_IMPORT_EXTENSIONS.join(",");

function hasWriterImportExtension(fileName: string, extensions: readonly string[]): boolean {
  const normalizedName = fileName.toLowerCase();
  return extensions.some(extension => normalizedName.endsWith(extension));
}

/** Décode les fichiers texte courants sans remplacer silencieusement leurs caractères.
 * UTF-8 est prioritaire ; les BOM UTF-16 sont respectés ; les anciens fichiers
 * Windows sans BOM utilisent Windows-1252 lorsque l'UTF-8 strict est invalide.
 */
export function decodeDocumentText(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

async function readDocumentText(file: File): Promise<string> {
  return decodeDocumentText(new Uint8Array(await file.arrayBuffer()));
}

/**
 * Convertit le sous-ensemble documentaire courant du RTF en HTML éditable.
 * Les destinations binaires et métadonnées sont ignorées ; les groupes de mise
 * en forme sont empilés pour respecter la portée des accolades RTF.
 */
export function decodeRtfToHtml(source: string): string {
  if (!/^\s*\{\s*\\rtf/i.test(source)) throw new Error("Fichier RTF invalide.");
  const fontTableStart = source.search(/\{\\fonttbl\b/i);
  let fontTable = "";
  if (fontTableStart >= 0) {
    let depth = 0;
    for (let index = fontTableStart; index < source.length; index += 1) {
      const character = source[index]!;
      if (character === "\\") { index += 1; continue; }
      if (character === "{") depth += 1;
      else if (character === "}") {
        depth -= 1;
        if (depth === 0) { fontTable = source.slice(fontTableStart, index + 1); break; }
      }
    }
  }
  const fontFamilies = new Map<number, string>();
  for (const match of fontTable.matchAll(/\{\\f(\d+)([^{}]*)\}/gi)) {
    const family = (match[2] || "").replace(/\\[a-z]+-?\d* ?/gi, "").replace(/\\'[0-9a-f]{2}/gi, "").replace(/[;{}]/g, "").trim();
    if (family) fontFamilies.set(Number(match[1]), family);
  }
  const defaultFontId = Number(source.match(/\\deff(\d+)/i)?.[1] || 0);
  type RtfState = {
    skip: boolean; bold: boolean; italic: boolean; underline: boolean; strike: boolean; fontSize: number;
    fontId: number; fontFamily: string;
    align: "left" | "center" | "right" | "justify";
    leftIndent: number; rightIndent: number; firstLineIndent: number;
    spaceBefore: number; spaceAfter: number; lineSpacing: number;
  };
  const initial = (): RtfState => ({
    skip: false, bold: false, italic: false, underline: false, strike: false, fontSize: 24,
    fontId: defaultFontId, fontFamily: fontFamilies.get(defaultFontId) || "",
    align: "left", leftIndent: 0, rightIndent: 0, firstLineIndent: 0,
    spaceBefore: 0, spaceAfter: 0, lineSpacing: 0,
  });
  const stack: RtfState[] = [initial()];
  let state = stack[0]!;
  let paragraph = "";
  let run = "";
  let runStyle = "";
  const paragraphs: string[] = [];
  const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const styleOf = (s: RtfState) => [
    s.bold ? "font-weight:bold" : "",
    s.italic ? "font-style:italic" : "",
    s.underline ? "text-decoration:underline" : "",
    s.strike ? "text-decoration:line-through" : "",
    s.fontSize !== 24 ? "font-size:" + Math.max(6, Math.min(200, s.fontSize / 2)) + "pt" : "",
    s.fontFamily ? "font-family:'" + s.fontFamily.replace(/[^a-zA-Z0-9 _,-]/g, "") + "'" : "",
  ].filter(Boolean).join(";");
  const flushRun = () => {
    if (!run) return;
    paragraph += runStyle ? '<span style="' + runStyle + '">' + escape(run) + "</span>" : escape(run);
    run = "";
  };
  const emit = (value: string) => {
    if (state.skip || !value) return;
    const style = styleOf(state);
    if (run && style !== runStyle) flushRun();
    runStyle = style;
    run += value;
  };
  const flushParagraph = () => {
    flushRun();
    const paragraphStyles = [
      "text-align:" + state.align,
      state.leftIndent ? "margin-left:" + state.leftIndent / 20 + "pt" : "",
      state.rightIndent ? "margin-right:" + state.rightIndent / 20 + "pt" : "",
      state.firstLineIndent ? "text-indent:" + state.firstLineIndent / 20 + "pt" : "",
      state.spaceBefore ? "margin-top:" + state.spaceBefore / 20 + "pt" : "",
      state.spaceAfter ? "margin-bottom:" + state.spaceAfter / 20 + "pt" : "",
      state.lineSpacing > 0 ? "line-height:" + state.lineSpacing / 20 + "pt" : "",
    ].filter(Boolean).join(";");
    paragraphs.push("<p" + (paragraphStyles ? ' style="' + paragraphStyles + '"' : "") + ">" + paragraph + "</p>");
    paragraph = "";
    runStyle = "";
  };
  const destinations = new Set(["fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "header", "footer", "xmlnstbl", "datastore", "themedata", "colorschememapping"]);
  const bytes: number[] = [];
  const decodeHexBytes = () => {
    if (!bytes.length) return;
    emit(new TextDecoder("windows-1252").decode(new Uint8Array(bytes.splice(0))));
  };
  let ucSkip = 1;
  let fallbackSkip = 0;
  for (let i = 0; i < source.length;) {
    const ch = source[i]!;
    if (ch === "{") { decodeHexBytes(); stack.push({ ...state }); i++; continue; }
    if (ch === "}") {
      decodeHexBytes();
      // Termine le segment avant de restaurer l'état du groupe RTF :
      // un groupe fermé peut changer immédiatement le style du texte suivant.
      flushRun();
      if (stack.length > 1) stack.pop();
      state = stack[stack.length - 1]!;
      i++;
      continue;
    }
    if (ch !== "\\") {
      if (fallbackSkip > 0) { fallbackSkip--; i++; continue; }
      if (ch === "\r" || ch === "\n") { i++; continue; }
      // Les octets \\'hh doivent être émis avant le caractère ordinaire
      // suivant ; sinon un accent se retrouve après la lettre suivante.
      decodeHexBytes();
      emit(ch);
      i++;
      continue;
    }
    decodeHexBytes();
    i++;
    if (i >= source.length) break;
    const symbol = source[i]!;
    if (symbol === "'" && /^[0-9a-f]{2}$/i.test(source.slice(i + 1, i + 3))) {
      bytes.push(parseInt(source.slice(i + 1, i + 3), 16)); i += 3; continue;
    }
    if (symbol === "\\" || symbol === "{" || symbol === "}") { emit(symbol); i++; continue; }
    if (symbol === "~") { emit("\u00a0"); i++; continue; }
    if (symbol === "_") { emit("\u2011"); i++; continue; }
    if (symbol === "-") { emit("\u00ad"); i++; continue; }
    if (!/[a-z]/i.test(symbol)) {
      if (symbol === "*") state.skip = true;
      i++;
      continue;
    }
    const start = i;
    while (i < source.length && /[a-z]/i.test(source[i]!)) i++;
    const word = source.slice(start, i).toLowerCase();
    let sign = 1;
    if (source[i] === "-") { sign = -1; i++; }
    const numberStart = i;
    while (i < source.length && /\d/.test(source[i]!)) i++;
    const hasNumber = i > numberStart;
    const parameter = hasNumber ? sign * Number(source.slice(numberStart, i)) : undefined;
    if (source[i] === " ") i++;
    if (destinations.has(word)) state.skip = true;
    if (state.skip) continue;
    switch (word) {
      case "b": state.bold = parameter !== 0; break;
      case "i": state.italic = parameter !== 0; break;
      case "ul": case "ulw": state.underline = parameter !== 0; break;
      case "ulnone": state.underline = false; break;
      case "strike": state.strike = parameter !== 0; break;
      case "fs": if (parameter !== undefined) state.fontSize = parameter; break;
      case "f":
        if (parameter !== undefined) {
          state.fontId = parameter;
          state.fontFamily = fontFamilies.get(parameter) || "";
        }
        break;
      case "plain":
        state.bold = false; state.italic = false; state.underline = false; state.strike = false; state.fontSize = 24;
        state.fontId = defaultFontId; state.fontFamily = fontFamilies.get(defaultFontId) || "";
        break;
      case "pard":
        state.align = "left"; state.leftIndent = 0; state.rightIndent = 0; state.firstLineIndent = 0;
        state.spaceBefore = 0; state.spaceAfter = 0; state.lineSpacing = 0;
        break;
      case "ql": state.align = "left"; break;
      case "qc": state.align = "center"; break;
      case "qr": state.align = "right"; break;
      case "qj": state.align = "justify"; break;
      case "li": if (parameter !== undefined) state.leftIndent = parameter; break;
      case "ri": if (parameter !== undefined) state.rightIndent = parameter; break;
      case "fi": if (parameter !== undefined) state.firstLineIndent = parameter; break;
      case "sb": if (parameter !== undefined) state.spaceBefore = parameter; break;
      case "sa": if (parameter !== undefined) state.spaceAfter = parameter; break;
      case "sl": if (parameter !== undefined) state.lineSpacing = Math.abs(parameter); break;
      case "uc": if (parameter !== undefined) ucSkip = Math.max(0, Math.min(16, parameter)); break;
      case "u": if (parameter !== undefined) { emit(String.fromCharCode((parameter + 65536) % 65536)); fallbackSkip = ucSkip; } break;
      case "par": case "row": flushParagraph(); break;
      case "page": case "pagebb":
        flushParagraph();
        paragraphs.push('<div class="page-break" data-imported-page-break="true"></div>');
        break;
      case "line": emit("\n"); break;
      case "tab": emit("\t"); break;
      case "emdash": emit("\u2014"); break;
      case "endash": emit("\u2013"); break;
      case "bullet": emit("\u2022"); break;
      case "lquote": emit("\u2018"); break;
      case "rquote": emit("\u2019"); break;
      case "ldblquote": emit("\u201c"); break;
      case "rdblquote": emit("\u201d"); break;
      default: break;
    }
  }
  decodeHexBytes();
  if (paragraph || run || !paragraphs.length) flushParagraph();
  return paragraphs.join("");
}

/** Lit les dimensions physiques RTF (twips) pour que le texte soit placé
 * dans les mêmes marges et sur le même format de feuille que le fichier source.
 */
export function readRtfLayout(source: string): ImportedDocxLayout | undefined {
  if (!/^\s*\{\s*\\rtf/i.test(source)) throw new Error("Fichier RTF invalide.");
  const read = (word: string): number | undefined => {
    const match = source.match(new RegExp("\\\\" + word + "(-?\\d+)", "i"));
    if (!match) return undefined;
    const value = Number(match[1]);
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  };
  const width = read("paperw");
  const height = read("paperh");
  if (!width || !height) return undefined;
  const settings = docxSectionLayoutToWriterSettings(JSON.stringify({
    width, height,
    orientation: /\\landscape(?:\s|\\|})/i.test(source) || width > height ? "landscape" : "portrait",
    ...(read("margl") !== undefined ? { left: read("margl") } : {}),
    ...(read("margr") !== undefined ? { right: read("margr") } : {}),
    ...(read("margt") !== undefined ? { top: read("margt") } : {}),
    ...(read("margb") !== undefined ? { bottom: read("margb") } : {}),
  }));
  return settings ? { version: 2, ...settings } as ImportedDocxLayout : undefined;
}

let pendingFile: File | null = null;
export function queueDocumentFile(file: File) { pendingFile = file; }
/** Lit sans consommer le fichier : utile aux lecteurs dont les effets peuvent être rejoués par React StrictMode. */
export function peekDocumentFile() { return pendingFile; }
export function takeDocumentFile() { const file = pendingFile; pendingFile = null; return file; }
/** Convertit les notes Mammoth en véritables appels Writer, reliés à la couche de notes de bas de page. */
export function restoreMammothFootnotes(html: string, options: Partial<Pick<ImportedDocxLayout, "footnoteNumberFormat" | "footnoteStartAt" | "footnoteSeparator">> = {}): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  // Accepte le balisage Mammoth et les identifiants Word historiques (_ftn1).
  const items = Array.from(doc.querySelectorAll<HTMLElement>('li[id^="footnote-"], li[id^="_ftn"], li[id^="ftn"]'));
  let restoredCount = 0;
  const firstNumber = Number(items[0]?.id.match(/^(?:footnote-|_ftn|ftn)(\d+)$/i)?.[1]) || 1;
  const startAt = Math.max(1, Number(options.footnoteStartAt) || firstNumber);
  const hasStartOverride = Number.isInteger(options.footnoteStartAt) && Number(options.footnoteStartAt) > 0;
  for (const item of items) {
    const match = item.id.match(/^(?:footnote-|_ftn|ftn)(\d+)$/i);
    if (!match) continue;
    const number = match[1]!;
    // Les liens issus de Word peuvent varier par casse, encodage ou préfixe
    // (_ftn1 / ftn1 / footnote-1). Comparer le fragment normalisé plutôt que
    // l'attribut href brut évite de laisser la note dans le flux principal.
    const normalizeFootnoteReference = (href: string | null): string | null => {
      if (!href) return null;
      const fragment = href.slice(href.lastIndexOf("#") + 1);
      let decoded = fragment;
      try { decoded = decodeURIComponent(fragment); } catch { /* fragment déjà décodé */ }
      const match = decoded.trim().match(/^(?:footnote-(?:ref-)?|_ftn(?:ref)?|ftn(?:ref)?)(\d+)$/i);
      return match?.[1] ?? null;
    };
    const reference = Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href]'))
      .find(anchor => normalizeFootnoteReference(anchor.getAttribute("href")) === number);
    // Mammoth peut placer l'appel dans un <sup> ou conserver un lien seul.
    // Dans les deux cas, le remplacer par le nœud natif Writer est sûr.
    const referenceSup = reference?.closest("sup");
    // Word et certains convertisseurs alternent <sup><a>…</a></sup> et
    // <a><sup>…</sup></a>. Remplacer le conteneur complet évite de laisser
    // un lien Word externe autour du nœud atomique Writer.
    const referenceContainer = referenceSup?.parentElement?.tagName === "A"
      ? referenceSup.parentElement
      : referenceSup ?? reference;
    if (!reference || !referenceContainer) continue;

    const noteContent = item.cloneNode(true) as HTMLElement;
    noteContent.querySelectorAll('a[href^="#footnote-ref-"], a[href^="#_ftnref"], a[href^="#ftnref"]').forEach(link => link.remove());
    // Mammoth peut représenter une note Word par plusieurs paragraphes ou
    // retours <br>. Ne pas les concaténer : la note Writer accepte les lignes.
    const noteParts: string[] = [];
    const readNoteText = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        noteParts.push(node.nodeValue || "");
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const element = node as Element;
      const tag = element.tagName.toLowerCase();
      const isBlock = ["p", "div", "li"].includes(tag);
      if (tag === "br") {
        noteParts.push("\n");
        return;
      }
      if (isBlock && noteParts.length && !noteParts[noteParts.length - 1]?.endsWith("\n")) noteParts.push("\n");
      Array.from(element.childNodes).forEach(readNoteText);
      if (isBlock && !noteParts[noteParts.length - 1]?.endsWith("\n")) noteParts.push("\n");
    };
    Array.from(noteContent.childNodes).forEach(readNoteText);
    const note = noteParts.join("")
      .replace(/^\s*\[?\d+\]?\s*[.)]?\s*/, "")
      .split("\n").map(line => line.replace(/[\t ]+/g, " ").trim()).join("\n").trim();

    // Les notes Mammoth qui n'ont pas pu être rapprochées de l'OOXML restent
    // traitées par ce secours. Conserver leurs blocs et marques dans le même
    // format JSON que restoreDocxFootnotes évite de réduire ces notes au texte brut.
    const inlineNoteNodes = (parent: Node, inheritedMarks: Array<Record<string, unknown>> = []): Array<Record<string, unknown>> => {
      const result: Array<Record<string, unknown>> = [];
      for (const child of Array.from(parent.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) {
          const text = child.nodeValue || "";
          if (text) result.push({ type: "text", text, ...(inheritedMarks.length ? { marks: inheritedMarks } : {}) });
          continue;
        }
        if (child.nodeType !== Node.ELEMENT_NODE) continue;
        const element = child as HTMLElement;
        const tag = element.tagName.toLowerCase();
        if (tag === "a" && /^#(?:footnote-ref-|_ftnref|ftnref)/i.test(element.getAttribute("href") || "")) continue;
        if (tag === "br") { result.push({ type: "hardBreak" }); continue; }
        const marks = [...inheritedMarks];
        const addMark = (type: string, attrs?: Record<string, unknown>) => marks.push({ type, ...(attrs ? { attrs } : {}) });
        if (tag === "strong" || tag === "b") addMark("bold");
        else if (tag === "em" || tag === "i") addMark("italic");
        else if (tag === "u") addMark("underline");
        else if (tag === "s" || tag === "strike" || tag === "del") addMark("strike");
        else if (tag === "sup") addMark("superscript");
        else if (tag === "sub") addMark("subscript");
        else if (tag === "a") {
          const href = element.getAttribute("href") || "";
          if (/^(https?:\/\/|mailto:|tel:|#)/i.test(href)) addMark("link", { href });
        }
        if (tag === "span" && element.hasAttribute("style")) {
          const style = element.style;
          const attrs: Record<string, unknown> = {};
          if (style["fontFamily"]) attrs["fontFamily"] = style["fontFamily"];
          if (style["fontSize"]) attrs["fontSize"] = style["fontSize"];
          if (/^#[0-9a-f]{3,8}$/i.test(style["color"])) attrs["color"] = style["color"];
          if (/^#[0-9a-f]{3,8}$/i.test(style["backgroundColor"])) attrs["backgroundColor"] = style["backgroundColor"];
          if (Object.keys(attrs).length) addMark("textStyle", attrs);
        }
        result.push(...inlineNoteNodes(element, marks));
      }
      return result;
    };
    const blockElements = Array.from(noteContent.children).filter(element => ["p", "div"].includes(element.tagName.toLowerCase()));
    const noteContentJson: Array<Record<string, unknown>> = blockElements.length
      ? blockElements.map(block => ({ type: "paragraph", content: inlineNoteNodes(block) }))
      : [{ type: "paragraph", content: inlineNoteNodes(noteContent) }];
    // Retirer du JSON le même numéro d'appel que celui retiré du texte plat.
    const stripLeadingNumber = (nodes: Array<Record<string, unknown>>): void => {
      for (const node of nodes) {
        if (node["type"] === "text" && typeof node["text"] === "string") {
          const cleanedText = node["text"].replace(/^\s*\[?\d+\]?\s*[.)]?\s*/, "");
          if (cleanedText) node["text"] = cleanedText;
          else nodes.splice(nodes.indexOf(node), 1);
          return;
        }
        if (Array.isArray(node["content"])) {
          stripLeadingNumber(node["content"] as Array<Record<string, unknown>>);
          return;
        }
      }
    };
    stripLeadingNumber(noteContentJson);
    const displayValue = hasStartOverride ? startAt + restoredCount : Math.max(1, Number(number) || restoredCount + 1);
    const displayNumber = formatFootnoteNumber(displayValue, options.footnoteNumberFormat || "arabic");
    const sup = doc.createElement("sup");
    sup.className = "footnote-ref";
    sup.id = `fnref-mammoth-${number}-${restoredCount}`;
    sup.setAttribute("data-fn-id", `mammoth-${number}-${restoredCount}`);
    sup.setAttribute("data-fn-num", String(displayValue));
    sup.setAttribute("data-fn-format", options.footnoteNumberFormat || "arabic");
    sup.setAttribute("data-fn-start", String(startAt));
    sup.setAttribute("data-fn-separator", options.footnoteSeparator || "solid");
    sup.setAttribute("data-note", note);
    if (noteContentJson.some(block => Array.isArray(block["content"]) && block["content"].length)) {
      sup.setAttribute("data-note-content", JSON.stringify(noteContentJson));
    }
    sup.title = `${note} (Cliquer pour voir la note)`;
    const link = doc.createElement("a");
    link.href = `#fn-mammoth-${number}-${restoredCount}`;
    link.className = "footnote-link";
    link.setAttribute("aria-label", `Aller à la note de bas de page ${displayNumber}`);
    link.textContent = displayNumber;
    sup.appendChild(link);
    referenceContainer.replaceWith(sup);
    item.remove();
    restoredCount += 1;
  }

  doc.querySelectorAll("ol, ul").forEach(list => {
    if (list.children.length === 0 && !list.textContent?.trim()) list.remove();
  });
  return doc.body.innerHTML;
}

type ImportedDocxLayout = import("@/lib/writer-layout").SavedLayout;

/** Attache le nombre de pages Word source à la première page importée.
 * Cette valeur reste une référence du fichier d'origine et ne force pas la pagination Writer.
 */
export function retainDocxSourcePageCount(html: string, sourcePageCount?: number): string {
  if (!Number.isSafeInteger(sourcePageCount) || !sourcePageCount || sourcePageCount < 1) return html;
  const openingTag = /<section\b/i;
  if (!openingTag.test(html)) return html;
  return html.replace(openingTag, tag => tag + ' data-source-page-count="' + sourcePageCount + '"');
}

function xmlText(element: Element | null): string {
  if (!element) return "";
  const paragraphs = element.localName === "p"
    ? [element]
    : Array.from(element.getElementsByTagNameNS("*", "p"));
  return paragraphs.map(paragraph => {
    const parts: string[] = [];
    const fields: Array<{ instruction: string; skipResult: boolean }> = [];
    const walk = (node: Node) => {
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node as Element;
      if (el.localName === "fldChar") {
        const fieldType = getAttributeByLocalName(el, "fldCharType") || el.getAttribute("w:fldCharType");
        if (fieldType === "begin") fields.push({ instruction: "", skipResult: false });
        else if (fieldType === "separate" && fields.length) {
          const field = fields[fields.length - 1]!;
          // Seul le résultat PAGE est recalculé par la pagination de Writer.
          // Les résultats REF, PAGEREF, NOTEREF, DATE, etc. restent du texte utile
          // pour faire correspondre les paragraphes OOXML au HTML importé.
          field.skipResult = /\bPAGE\b/i.test(field.instruction);
        } else if (fieldType === "end") fields.pop();
        return;
      }
      if (el.localName === "instrText") {
        if (fields.length) fields[fields.length - 1]!.instruction += el.textContent || "";
        return;
      }
      if (el.localName === "fldSimple") {
        const instruction = getAttributeByLocalName(el, "instr") || el.getAttribute("w:instr") || "";
        if (/\bPAGE\b/i.test(instruction)) return;
      }
      if (el.localName === "t") {
        if (!fields.some(field => field.skipResult)) parts.push(el.textContent || "");
      } else if (el.localName === "tab") parts.push("\t");
      else if (el.localName === "br" || el.localName === "cr") parts.push("\n");
      else Array.from(el.childNodes).forEach(walk);
    };
    Array.from(paragraph.childNodes).forEach(walk);
    return parts.join("").trim();
  }).filter(Boolean).join("\n");
}

/**
 * Extrait le contenu textuel des notes sans supprimer les espaces significatifs,
 * tabulations ou paragraphes vides. Le modèle texte historique reste inchangé,
 * mais ces caractères ne sont plus perdus dès l'importation.
 */
function xmlFootnoteText(element: Element): string {
  const paragraphs = Array.from(element.getElementsByTagNameNS("*", "p"));
  return paragraphs.map(paragraph => {
    const parts: string[] = [];
    const walk = (node: Node) => {
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node as Element;
      // Le texte supprimé ou déplacé hors du contenu visible ne doit pas
      // contaminer la note de repli ni invalider sa représentation riche.
      if (el.localName === "del" || el.localName === "moveFrom" || el.localName === "delText") return;
      if (el.localName === "t") parts.push(el.textContent || "");
      else if (el.localName === "tab") parts.push("\t");
      else if (el.localName === "br" || el.localName === "cr") parts.push("\n");
      else if (el.localName === "noBreakHyphen") parts.push("‑");
      else if (el.localName === "softHyphen") parts.push("­");
      else Array.from(el.childNodes).forEach(walk);
    };
    Array.from(paragraph.childNodes).forEach(walk);
    return parts.join("");
  }).join("\n");
}


/** Cache les styles Word résolus pour toutes les notes d'un même document. */
const footnoteStyleResolutionCache = new WeakMap<Map<string, Element>, { run: Map<string, any[]>; alignment: Map<string, string> }>();

/** Résout les familles de polices major/minor du thème OOXML pour les notes. */
function readDocxThemeFontFamilies(source: string): Record<string, string> {
  if (!source) return {};
  const doc = new DOMParser().parseFromString(source, "application/xml");
  if (doc.querySelector("parsererror")) return {};
  const scheme = doc.getElementsByTagNameNS("*", "fontScheme")[0];
  const result: Record<string, string> = {};
  for (const groupName of ["majorFont", "minorFont"]) {
    const group = Array.from(scheme?.children || []).find(child => child.localName === groupName);
    for (const script of ["latin", "ea", "cs"]) {
      const font = Array.from(group?.children || []).find(child => child.localName === script);
      const family = font?.getAttribute("typeface")?.trim() || "";
      if (family) result[groupName + ":" + script] = family;
    }
  }
  return result;
}

/** Palette de couleurs du thème Word/WPS, y compris les couleurs système de repli. */
function readDocxThemeColorPalette(source: string): Record<string, string> {
  if (!source) return {};
  const doc = new DOMParser().parseFromString(source, "application/xml");
  if (doc.querySelector("parsererror")) return {};
  const scheme = doc.getElementsByTagNameNS("*", "clrScheme")[0];
  const result: Record<string, string> = {};
  for (const entry of Array.from(scheme?.children || [])) {
    const color = Array.from(entry.children).find(child => child.localName === "srgbClr" || child.localName === "sysClr");
    if (!color) continue;
    const value = color.localName === "sysClr"
      ? color.getAttribute("lastClr") || color.getAttribute("val") || ""
      : color.getAttribute("val") || "";
    if (/^[0-9a-f]{6}$/i.test(value)) result[entry.localName] = value.toLowerCase();
  }
  return result;
}

/** Résout une couleur de thème, son fallback direct et ses modificateurs tint/shade. */
function resolveDocxThemeColor(
  palette: Record<string, string>,
  token: string,
  fallback: string,
  tint = "",
  shade = "",
): string {
  const aliases: Record<string, string> = {
    text1: "dk1", background1: "lt1", text2: "dk2", background2: "lt2",
    dark1: "dk1", light1: "lt1", dark2: "dk2", light2: "lt2",
    hyperlink: "hlink", followedHyperlink: "folHlink",
  };
  const key = aliases[token] || token;
  let hex = token ? palette[key] || "" : "";
  if (!hex && /^[0-9a-f]{6}$/i.test(fallback)) hex = fallback.toLowerCase();
  if (!hex) return "";
  if (/^[0-9a-f]{2}$/i.test(tint) || /^[0-9a-f]{2}$/i.test(shade)) {
    const amount = parseInt(tint || shade, 16) / 255;
    const channels = [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16));
    hex = channels.map(channel => {
      const value = tint ? channel + (255 - channel) * amount : channel * amount;
      return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
    }).join("");
  }
  return "#" + hex;
}

/** Convertit les paragraphes OOXML d'une note en contenu Tiptap structuré. */
function xmlFootnoteContent(
  element: Element,
  relationships: Map<string, string>,
  styles: Map<string, Element>,
  themeFonts: Record<string, string> = {},
  themeColors: Record<string, string> = {},
): unknown[] {
  const paragraphs = Array.from(element.getElementsByTagNameNS("*", "p"));
  const readProperties = (properties: Element | null): any[] => {
    const marks: any[] = [];
    if (!properties) return marks;
    for (const property of Array.from(properties.children)) {
      if (property.localName === "b" && !["0", "false", "off"].includes((getAttributeByLocalName(property, "val") || "").toLowerCase())) marks.push({ type: "bold" });
      else if (property.localName === "i" && !["0", "false", "off"].includes((getAttributeByLocalName(property, "val") || "").toLowerCase())) marks.push({ type: "italic" });
      else if (property.localName === "u" && getAttributeByLocalName(property, "val") !== "none") marks.push({ type: "underline" });
      else if (property.localName === "strike" || property.localName === "dstrike") marks.push({ type: "strike" });
      else if (property.localName === "vertAlign") {
        const value = getAttributeByLocalName(property, "val");
        if (value === "superscript" || value === "subscript") marks.push({ type: value });
      } else if (property.localName === "color") {
        const value = resolveDocxThemeColor(
          themeColors,
          getAttributeByLocalName(property, "themeColor") || "",
          getAttributeByLocalName(property, "val") || "",
          getAttributeByLocalName(property, "themeTint") || "",
          getAttributeByLocalName(property, "themeShade") || "",
        );
        if (value) marks.push({ type: "textStyle", attrs: { color: value } });
      } else if (property.localName === "rFonts") {
        const directFont = getAttributeByLocalName(property, "ascii")
          || getAttributeByLocalName(property, "hAnsi")
          || getAttributeByLocalName(property, "eastAsia")
          || getAttributeByLocalName(property, "cs");
        const themeToken = getAttributeByLocalName(property, "asciiTheme")
          || getAttributeByLocalName(property, "hAnsiTheme")
          || getAttributeByLocalName(property, "eastAsiaTheme")
          || getAttributeByLocalName(property, "cstheme")
          || "";
        const group = themeToken.startsWith("major") ? "majorFont" : themeToken.startsWith("minor") ? "minorFont" : "";
        const script = /EastAsia$/i.test(themeToken) ? "ea" : /Bidi$/i.test(themeToken) ? "cs" : "latin";
        const value = directFont || (group ? themeFonts[group + ":" + script] || "" : "");
        if (value) marks.push({ type: "textStyle", attrs: { fontFamily: value } });
      } else if (property.localName === "lang") {
        const value = getAttributeByLocalName(property, "val");
        if (value) marks.push({ type: "textStyle", attrs: { lang: value } });
      } else if (property.localName === "sz") {
        const value = Number(getAttributeByLocalName(property, "val"));
        if (Number.isFinite(value) && value > 0) marks.push({ type: "textStyle", attrs: { fontSize: (value / 2) + "pt" } });
      } else if (property.localName === "highlight") {
        const value = getAttributeByLocalName(property, "val");
        const colors: Record<string, string> = { yellow: "#FFFF00", green: "#00FF00", cyan: "#00FFFF", magenta: "#FF00FF", blue: "#0000FF", red: "#FF0000", darkBlue: "#00008B", darkCyan: "#008B8B", darkGreen: "#006400", darkMagenta: "#8B008B", darkRed: "#8B0000", darkYellow: "#808000", darkGray: "#A9A9A9", lightGray: "#D3D3D3", black: "#000000", white: "#FFFFFF" };
        if (value && colors[value]) marks.push({ type: "highlight", attrs: { color: colors[value] } });
      }
    }
    return marks;
  };
  const mergeMarks = (marks: any[]) => {
    const textStyle = Object.assign({}, ...marks.filter(mark => mark.type === "textStyle").map(mark => mark.attrs));
    const result = marks.filter(mark => mark.type !== "textStyle");
    if (Object.keys(textStyle).length) result.push({ type: "textStyle", attrs: textStyle });
    return result;
  };
  // Les mêmes styles et chaînes basedOn sont réutilisés par de nombreuses
  // notes d'un mémoire. Conserver les résolutions par document évite de
  // reparcourir la hiérarchie OOXML pour chaque paragraphe et chaque appel.
  let resolvedStyles = footnoteStyleResolutionCache.get(styles);
  if (!resolvedStyles) {
    resolvedStyles = { run: new Map<string, any[]>(), alignment: new Map<string, string>() };
    footnoteStyleResolutionCache.set(styles, resolvedStyles);
  }
  const readStyleProperties = (styleId: string, visited = new Set<string>()): any[] => {
    if (!styleId || visited.has(styleId)) return [];
    const cached = resolvedStyles!.run.get(styleId);
    if (cached) return cached;
    visited.add(styleId);
    const style = styles.get(styleId);
    if (!style) return [];
    const basedOn = Array.from(style.children).find(child => child.localName === "basedOn");
    const parentId = basedOn ? getAttributeByLocalName(basedOn, "val") || "" : "";
    const properties = Array.from(style.children).find(child => child.localName === "rPr") || null;
    const result = [...readStyleProperties(parentId, visited), ...readProperties(properties)];
    resolvedStyles!.run.set(styleId, result);
    return result;
  };
  const readStyleParagraphAlignment = (styleId: string, visited = new Set<string>()): string => {
    if (!styleId || visited.has(styleId)) return "";
    const cached = resolvedStyles!.alignment.get(styleId);
    if (cached !== undefined) return cached;
    visited.add(styleId);
    const style = styles.get(styleId);
    if (!style) return "";
    const basedOn = Array.from(style.children).find(child => child.localName === "basedOn");
    const parentId = basedOn ? getAttributeByLocalName(basedOn, "val") || "" : "";
    const pPr = Array.from(style.children).find(child => child.localName === "pPr") || null;
    const jc = pPr ? Array.from(pPr.children).find(child => child.localName === "jc") || null : null;
    const result = (jc && getAttributeByLocalName(jc, "val")) || readStyleParagraphAlignment(parentId, visited);
    resolvedStyles!.alignment.set(styleId, result);
    return result;
  };
  const readRun = (run: Element, href = "", inheritedMarks: any[] = []): any[] => {
    const properties = Array.from(run.children).find(child => child.localName === "rPr") || null;
    const characterStyle = properties
      ? Array.from(properties.children).find(child => child.localName === "rStyle")
      : null;
    const characterStyleId = characterStyle ? getAttributeByLocalName(characterStyle, "val") || "" : "";
    const marks = mergeMarks([...inheritedMarks, ...readStyleProperties(characterStyleId), ...readProperties(properties)]);
    const children: any[] = [];
    const appendText = (value: string) => {
      if (value) children.push({ type: "text", text: value, marks: [...marks, ...(href ? [{ type: "link", attrs: { href } }] : [])] });
    };
    const walk = (node: Element) => {
      if (node.localName === "rPr") return;
      if (node.localName === "t") appendText(node.textContent || "");
      else if (node.localName === "delText") return;
      else if (node.localName === "tab") appendText("\t");
      else if (node.localName === "br" || node.localName === "cr") children.push({ type: "hardBreak" });
      else if (node.localName === "noBreakHyphen") appendText("‑");
      else if (node.localName === "softHyphen") appendText("­");
      else if (node.localName === "drawing" || node.localName === "pict" || node.localName === "object") return;
      else Array.from(node.children).forEach(walk);
    };
    Array.from(run.children).forEach(walk);
    return children;
  };
  const readContainer = (container: Element, output: any[], inheritedMarks: any[], inheritedHref = "") => {
    for (const child of Array.from(container.children)) {
      // Le texte des révisions supprimées ou déplacées hors du document visible
      // ne doit jamais être réintroduit dans le contenu riche des notes.
      if (child.localName === "del" || child.localName === "moveFrom") continue;
      if (child.localName === "r") output.push(...readRun(child, inheritedHref, inheritedMarks));
      else if (child.localName === "hyperlink") {
        const id = getAttributeByLocalName(child, "id") || "";
        const href = relationships.get(id) || inheritedHref;
        readContainer(child, output, inheritedMarks, href);
      } else if ([
        "smartTag", "sdtContent", "customXml", "ins", "moveTo",
        "dir", "bdo", "proofErr", "fldSimple",
      ].includes(child.localName)) {
        // Ces conteneurs OOXML sont transparents pour le texte visible :
        // les ignorer faisait disparaître les segments suivis/inclus des notes.
        readContainer(child, output, inheritedMarks, inheritedHref);
      }
    }
  };
  return paragraphs.map(paragraph => {
    const pPr = Array.from(paragraph.children).find(child => child.localName === "pPr") || null;
    const pStyle = pPr ? Array.from(pPr.children).find(child => child.localName === "pStyle") || null : null;
    const styleId = pStyle ? getAttributeByLocalName(pStyle, "val") || "" : "";
    const style = styles.get(styleId);
    const styleRPr = style ? Array.from(style.children).find(child => child.localName === "rPr") || null : null;
    const paragraphRPr = pPr ? Array.from(pPr.children).find(child => child.localName === "rPr") || null : null;
    const inheritedMarks = mergeMarks([...readStyleProperties(styleId), ...readProperties(paragraphRPr)]);
    const textStyle = Object.assign({}, ...inheritedMarks.filter(mark => mark.type === "textStyle").map(mark => mark.attrs));
    const languageNode = paragraphRPr ? Array.from(paragraphRPr.children).find(child => child.localName === "lang") : null;
    const styleLanguageNode = styleRPr ? Array.from(styleRPr.children).find(child => child.localName === "lang") : null;
    const lang = (languageNode && getAttributeByLocalName(languageNode, "val")) || (styleLanguageNode && getAttributeByLocalName(styleLanguageNode, "val")) || "";
    const attrs: Record<string, string> = {};
    if (styleId) attrs["styleId"] = styleId;
    if (lang) attrs["lang"] = lang;
    const paragraphAlignmentNode = pPr ? Array.from(pPr.children).find(child => child.localName === "jc") || null : null;
    const paragraphAlignment = (paragraphAlignmentNode && getAttributeByLocalName(paragraphAlignmentNode, "val"))
      || readStyleParagraphAlignment(styleId);
    const normalizedAlignment = paragraphAlignment === "left" || paragraphAlignment === "start" ? "left"
      : paragraphAlignment === "center" ? "center"
      : paragraphAlignment === "right" || paragraphAlignment === "end" ? "right"
      : paragraphAlignment === "both" || paragraphAlignment === "distribute" ? "justify" : "";
    if (normalizedAlignment) attrs["textAlign"] = normalizedAlignment;
    if (textStyle["fontFamily"]) attrs["fontFamily"] = textStyle["fontFamily"];
    if (textStyle["fontSize"]) attrs["fontSize"] = textStyle["fontSize"];
    const content: any[] = [];
    readContainer(paragraph, content, inheritedMarks);
    return { type: "paragraph", ...(Object.keys(attrs).length ? { attrs } : {}), content };
  });
}

/**
 * Restaure les notes de bas de page directement depuis footnotes.xml.
 * Mammoth ne restitue pas systématiquement le corps des notes : les marqueurs
 * peuvent alors rester dans le texte sans qu'aucune note éditable soit créée.
 */
export async function restoreDocxFootnotes(
  html: string,
  buffer: ArrayBuffer,
  options: Partial<Pick<ImportedDocxLayout, "footnoteNumberFormat" | "footnoteStartAt" | "footnoteSeparator">> = {},
): Promise<string> {
  const zip = await loadDocxZip(buffer);
  const notesPart = zip.file("word/footnotes.xml");
  const documentPart = zip.file("word/document.xml");
  if (!documentPart) throw new Error("Import Word interrompu : word/document.xml est absent.");
  const documentSourceForReferences = await documentPart.async("string");
  const referenceCheckXml = new DOMParser().parseFromString(documentSourceForReferences, "application/xml");
  if (referenceCheckXml.querySelector("parsererror")) {
    throw new Error("Import Word interrompu : les références de notes du document sont illisibles.");
  }
  const hasFootnoteReferences = referenceCheckXml.getElementsByTagNameNS("*", "footnoteReference").length > 0;
  if (!notesPart) {
    if (hasFootnoteReferences) throw new Error("Import Word interrompu : le document contient des appels de notes, mais word/footnotes.xml est absent.");
    return html;
  }
  const [notesSource, documentSource, relationshipsSource, stylesSource, themeSource] = await Promise.all([
    notesPart.async("string"),
    Promise.resolve(documentSourceForReferences),
    zip.file("word/_rels/footnotes.xml.rels")?.async("string") ?? Promise.resolve(""),
    zip.file("word/styles.xml")?.async("string") ?? Promise.resolve(""),
    zip.file("word/theme/theme1.xml")?.async("string") ?? Promise.resolve(""),
  ]);
  const relationshipsXml = relationshipsSource ? new DOMParser().parseFromString(relationshipsSource, "application/xml") : null;
  const stylesXml = stylesSource ? new DOMParser().parseFromString(stylesSource, "application/xml") : null;
  const footnoteThemeFonts = readDocxThemeFontFamilies(themeSource);
  const footnoteThemeColors = readDocxThemeColorPalette(themeSource);
  // Les styles Word sont communs à toutes les notes : les indexer une seule
  // fois évite de reparcourir styles.xml pour chaque note d'un mémoire long.
  const footnoteStyles = new Map<string, Element>();
  Array.from(stylesXml?.getElementsByTagNameNS("*", "style") ?? []).forEach(style => {
    const id = getAttributeByLocalName(style, "styleId");
    if (id) footnoteStyles.set(id, style);
  });
  const noteRelationships = new Map<string, string>();
  Array.from(relationshipsXml?.getElementsByTagNameNS("*", "Relationship") ?? []).forEach((relation: Element) => {
    const id = relation.getAttribute("Id") || "";
    const target = relation.getAttribute("Target") || "";
    const type = relation.getAttribute("Type") || "";
    if (id && /\/hyperlink$/i.test(type) && relation.getAttribute("TargetMode") === "External" && /^(https?:\/\/|mailto:|tel:)/i.test(target)) noteRelationships.set(id, target);
  });
  const notesXml = new DOMParser().parseFromString(notesSource, "application/xml");
  const documentXml = new DOMParser().parseFromString(documentSource, "application/xml");
  if (notesXml.querySelector("parsererror") || documentXml.querySelector("parsererror")) {
    throw new Error("Import Word interrompu : le contenu XML des notes de bas de page est illisible.");
  }
  const notes = Array.from(notesXml.getElementsByTagNameNS("*", "footnote"))
    .map(note => ({
      id: getAttributeByLocalName(note, "id") || note.getAttribute("w:id") || "",
      type: getAttributeByLocalName(note, "type") || note.getAttribute("w:type") || "",
      text: xmlFootnoteText(note),
      content: xmlFootnoteContent(note, noteRelationships, footnoteStyles, footnoteThemeFonts, footnoteThemeColors),
    }))
    .filter(note => /^-?\d+$/.test(note.id) && !note.type && note.text.trim());
  if (!notes.length) {
    if (hasFootnoteReferences) throw new Error("Import Word interrompu : des appels de notes existent, mais aucune note exploitable n'a été trouvée dans word/footnotes.xml.");
    return html;
  }
  // Indexer les notes une seule fois évite de reparcourir footnotes.xml pour
  // chaque appel de note dans les documents volumineux.
  const notesById = new Map(notes.map(note => [note.id, note]));
  const referencesByParagraph = getDocxMainBodyParagraphs(documentXml).map(paragraph => ({
    text: xmlText(paragraph),
    ids: Array.from(paragraph.getElementsByTagNameNS("*", "footnoteReference"))
      .map(reference => getAttributeByLocalName(reference, "id") || reference.getAttribute("w:id") || "")
      .filter(Boolean),
  })).filter(entry => entry.ids.length);
  const unresolvedNoteIds = referencesByParagraph.flatMap(entry => entry.ids).filter(id => !notesById.has(id));
  if (unresolvedNoteIds.length) {
    throw new Error("Import Word interrompu : certains appels de notes ne correspondent à aucune note exploitable (IDs : " + [...new Set(unresolvedNoteIds)].join(", ") + ").");
  }
  if (!referencesByParagraph.length) {
    if (hasFootnoteReferences) throw new Error("Import Word interrompu : les appels de notes n'ont pas pu être reliés aux paragraphes du document.");
    return html;
  }
  const doc = new DOMParser().parseFromString(html, "text/html");
  const targets = Array.from(doc.body.querySelectorAll<HTMLElement>("p,h1,h2,h3,h4,h5,h6,li"));
  const normalize = (value: string) => value
    .normalize("NFC")
    .replace(/[\u00a0\u2007\u202f\u200b\ufeff]/g, " ")
    .replace(/[\u2011]/g, "-")
    .replace(/\u00ad/g, "")
    .replace(/\s+/g, " ")
    .trim();
  // Les ancres et les textes exacts sont indexés par cible. La recherche
  // retrouve ensuite la prochaine occurrence après le curseur, sans rescanner
  // tous les paragraphes à chaque renvoi.
  const anchorTargetIndexes = new Map<string, number[]>();
  const exactTextTargetIndexes = new Map<string, number[]>();
  const addTargetIndex = (map: Map<string, number[]>, key: string, index: number) => {
    if (!key) return;
    const indexes = map.get(key);
    if (indexes) indexes.push(index);
    else map.set(key, [index]);
  };
  const decodeFragment = (href: string) => {
    const fragment = href.slice(href.lastIndexOf("#") + 1);
    try { return decodeURIComponent(fragment).toLowerCase(); }
    catch { return fragment.toLowerCase(); }
  };
  targets.forEach((target, index) => {
    addTargetIndex(exactTextTargetIndexes, normalize(target.textContent || ""), index);
    target.querySelectorAll<HTMLAnchorElement>("a[href]").forEach(anchor => {
      const href = anchor.getAttribute("href") || "";
      if (href.includes("#")) addTargetIndex(anchorTargetIndexes, decodeFragment(href), index);
    });
  });
  const nextTargetIndex = (indexes: number[] | undefined, after: number) => {
    if (!indexes?.length) return -1;
    let low = 0;
    let high = indexes.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (indexes[middle]! < after) low = middle + 1;
      else high = middle;
    }
    return indexes[low] ?? -1;
  };
  const startAt = Math.max(1, Number(options.footnoteStartAt) || 1);
  const hasStartOverride = Number.isInteger(options.footnoteStartAt) && Number(options.footnoteStartAt) > 0;
  let restoredCount = 0;
  const restoredNoteIds = new Set<string>();
  let cursor = 0;
  let unmatchedReferenceCount = 0;
  let preservedFallbackReferenceCount = 0;
  const hasMammothFallbackForNote = (id: string) => {
    const candidates = ["footnote-" + id, "_ftn" + id, "ftn" + id];
    return candidates.some(candidate => {
      const item = doc.getElementById(candidate);
      return Boolean(item?.textContent?.trim());
    });
  };
  for (const source of referencesByParagraph) {
    const sourceText = normalize(source.text);
    let matched = -1;
    // Les ancres Word sont plus fiables que le texte : elles restent identifiables
    // même lorsque le paragraphe est vide, traduit, découpé par Mammoth ou enrichi
    // de marques. Les index pré-calculés préservent l'ordre des occurrences.
    for (const id of source.ids) {
      for (const fragment of ["footnote-" + id, "footnote-ref-" + id, "_ftn" + id, "_ftnref" + id, "ftn" + id, "ftnref" + id]) {
        const candidate = nextTargetIndex(anchorTargetIndexes.get(fragment), cursor);
        if (candidate >= 0 && (matched < 0 || candidate < matched)) matched = candidate;
      }
    }
    // Sans ancre HTML exploitable, retrouver d'abord le texte exact en O(log n).
    // Une source sans texte et sans ancre ne doit jamais être rattachée au hasard.
    if (matched < 0 && sourceText) {
      matched = nextTargetIndex(exactTextTargetIndexes.get(sourceText), cursor);
    }
    if (matched < 0 && sourceText) {
      for (let index = cursor; index < targets.length; index++) {
        const targetText = normalize(targets[index]?.textContent || "");
        if (targetText && targetText.includes(sourceText)) {
          matched = index;
          break;
        }
      }
    }
    if (matched < 0) {
      for (const id of source.ids) {
        if (hasMammothFallbackForNote(id)) preservedFallbackReferenceCount++;
        else unmatchedReferenceCount++;
      }
      continue;
    }
    const target = targets[matched]!;
    // Chaque paragraphe OOXML source est consommé une seule fois. Les appels
    // multiples du même paragraphe sont traités ensemble dans la boucle interne.
    cursor = matched + 1;
    const used = new Map<string, number>();
    for (const id of source.ids) {
      const note = notesById.get(id);
      if (!note) continue;
      const occurrence = used.get(id) || 0;
      const links = Array.from(target.querySelectorAll<HTMLAnchorElement>("a[href]")).filter(anchor => {
        const href = anchor.getAttribute("href") || "";
        const fragment = href.slice(href.lastIndexOf("#") + 1);
        let decoded = fragment;
        try { decoded = decodeURIComponent(fragment); } catch { /* fragment conservé */ }
        const normalized = decoded.toLowerCase();
        return normalized === "footnote-" + id || normalized === "footnote-ref-" + id || normalized === "_ftn" + id || normalized === "_ftnref" + id || normalized === "ftn" + id || normalized === "ftnref" + id;
      });
      const anchor = links[occurrence];
      const displayValue = hasStartOverride ? startAt + restoredCount : Math.max(1, Number(id) || restoredCount + 1);
      const displayNumber = formatFootnoteNumber(displayValue, options.footnoteNumberFormat || "arabic");
      const sup = doc.createElement("sup");
      sup.className = "footnote-ref";
      sup.id = `fnref-docx-${id}-${restoredCount}`;
      sup.setAttribute("data-fn-id", `docx-${id}-${restoredCount}`);
      sup.setAttribute("data-fn-docx-id", String(Number(id) > 0 ? Number(id) : restoredCount + 1));
      sup.setAttribute("data-fn-num", String(displayValue));
      sup.setAttribute("data-fn-format", options.footnoteNumberFormat || "arabic");
      sup.setAttribute("data-fn-start", String(startAt));
      sup.setAttribute("data-fn-separator", options.footnoteSeparator || "solid");
      sup.setAttribute("data-note", note.text);
      if (note.content.length) sup.setAttribute("data-note-content", JSON.stringify(note.content));
      sup.title = `${note.text} (Cliquer pour voir la note)`;
      const link = doc.createElement("a");
      link.href = `#fn-${displayValue}`;
      link.className = "footnote-link";
      link.setAttribute("aria-label", `Aller à la note de bas de page ${displayNumber}`);
      link.textContent = displayNumber;
      sup.appendChild(link);
      if (anchor) anchor.replaceWith(sup);
      else {
        target.appendChild(doc.createTextNode(" "));
        target.appendChild(sup);
      }
      used.set(id, occurrence + 1);
      restoredNoteIds.add(id);
      restoredCount++;
    }
  }
  const expectedRestoredCount = referencesByParagraph.reduce((count, entry) => count + entry.ids.length, 0) - preservedFallbackReferenceCount;
  if (unmatchedReferenceCount > 0 || restoredCount !== expectedRestoredCount) {
    throw new Error("Import Word interrompu : " + unmatchedReferenceCount + " appel(s) de note de bas de page n'ont pas pu être rattachés avec certitude au texte importé.");
  }
  if (!restoredCount && hasFootnoteReferences) {
    throw new Error("Import Word interrompu : les appels de notes existent, mais aucun renvoi n'a pu être restauré.");
  }
  if (!restoredCount) return html;
  // Ne supprimer que les entrées dont l'appel a réellement été restauré.
  // Si un paragraphe Word ne peut pas être rapproché du HTML Mammoth, son
  // entrée doit rester disponible pour le mécanisme de secours Mammoth.
  doc.querySelectorAll<HTMLElement>('li[id^="footnote-"],li[id^="_ftn"],li[id^="ftn"]').forEach(item => {
    const match = item.id.match(/^(?:footnote-|_ftn|ftn)(-?\d+)$/i);
    if (match && restoredNoteIds.has(match[1]!)) item.remove();
  });
  return doc.body.innerHTML;
}

/**
 * Récupère les notes de fin OOXML dans une section documentaire distincte.") + "$", "i").test(decoded);
      });
      const anchor = links[occurrence];
      const displayValue = hasStartOverride ? startAt + restoredCount : Math.max(1, Number(id) || restoredCount + 1);
      const displayNumber = formatFootnoteNumber(displayValue, options.footnoteNumberFormat || "arabic");
      const sup = doc.createElement("sup");
      sup.className = "footnote-ref";
      sup.id = `fnref-${displayValue}`;
      sup.setAttribute("data-fn-num", String(displayValue));
      sup.setAttribute("data-fn-format", options.footnoteNumberFormat || "arabic");
      sup.setAttribute("data-fn-start", String(startAt));
      sup.setAttribute("data-fn-separator", options.footnoteSeparator || "solid");
      sup.setAttribute("data-note", note.text);
      sup.title = `${note.text} (Cliquer pour voir la note)`;
      const link = doc.createElement("a");
      link.href = `#fn-${displayValue}`;
      link.className = "footnote-link";
      link.setAttribute("aria-label", `Aller à la note de bas de page ${displayNumber}`);
      link.textContent = displayNumber;
      sup.appendChild(link);
      if (anchor) anchor.replaceWith(sup);
      else {
        target.appendChild(doc.createTextNode(" "));
        target.appendChild(sup);
      }
      used.set(id, occurrence + 1);
      restoredCount++;
    }
  }
  if (!restoredCount) return html;
  doc.querySelectorAll<HTMLElement>('li[id^="footnote-"],li[id^="_ftn"],li[id^="ftn"]').forEach(item => item.remove());
  return doc.body.innerHTML;
}

/**
 * Récupère les notes de fin OOXML dans une section documentaire distincte.
 * Elles ne sont jamais converties en notes de bas de page : leurs identifiants
 * Word sont conservés pour permettre de rétablir les renvois ultérieurement.
 */
/** Paragraphes du flux principal Word uniquement : les zones de texte sont restaurées séparément. */
function getDocxMainBodyParagraphs(documentXml: Document): Element[] {
  const body = documentXml.getElementsByTagNameNS("*", "body")[0] || null;
  return Array.from(body?.getElementsByTagNameNS("*", "p") || []).filter(paragraph => {
    if (paragraph.getElementsByTagNameNS("*", "txbxContent").length
      || paragraph.getElementsByTagNameNS("*", "txBody").length) return false;
    let ancestor: Element | null = paragraph.parentElement;
    while (ancestor && ancestor !== body) {
      if (ancestor.localName === "txbxContent" || ancestor.localName === "txBody") return false;
      ancestor = ancestor.parentElement;
    }
    return true;
  });
}

export async function restoreDocxEndnotes(html: string, buffer: ArrayBuffer): Promise<string> {
  const zip = await loadDocxZip(buffer);
  const part = zip.file("word/endnotes.xml");
  if (!part) {
    const documentPart = zip.file("word/document.xml");
    const documentXml = documentPart ? new DOMParser().parseFromString(await documentPart.async("string"), "application/xml") : null;
    if (documentXml?.querySelector("parsererror")) throw new Error("Import Word interrompu : le XML des notes de fin est illisible.");
    if (documentXml?.getElementsByTagNameNS("*", "endnoteReference").length) throw new Error("Import Word interrompu : les appels de notes de fin existent, mais word/endnotes.xml est absent.");
    return html;
  }
  const xml = new DOMParser().parseFromString(await part.async("string"), "application/xml");
  if (xml.querySelector("parsererror")) throw new Error("Import Word interrompu : word/endnotes.xml est illisible.");
  const [stylesSource, relationshipsSource, themeSource] = await Promise.all([
    zip.file("word/styles.xml")?.async("string") ?? Promise.resolve(""),
    zip.file("word/_rels/endnotes.xml.rels")?.async("string") ?? Promise.resolve(""),
    zip.file("word/theme/theme1.xml")?.async("string") ?? Promise.resolve(""),
  ]);
  const stylesXml = stylesSource ? new DOMParser().parseFromString(stylesSource, "application/xml") : null;
  const endnoteThemeFonts = readDocxThemeFontFamilies(themeSource);
  const endnoteThemeColors = readDocxThemeColorPalette(themeSource);
  const endnoteStyles = new Map<string, Element>();
  Array.from(stylesXml?.getElementsByTagNameNS("*", "style") ?? []).forEach(style => {
    const id = getAttributeByLocalName(style, "styleId");
    if (id) endnoteStyles.set(id, style);
  });
  const relationshipsXml = relationshipsSource ? new DOMParser().parseFromString(relationshipsSource, "application/xml") : null;
  const noteRelationships = new Map<string, string>();
  Array.from(relationshipsXml?.getElementsByTagNameNS("*", "Relationship") ?? []).forEach((relation: Element) => {
    const id = relation.getAttribute("Id") || "";
    const target = relation.getAttribute("Target") || "";
    const type = relation.getAttribute("Type") || "";
    if (id && /\/hyperlink$/i.test(type) && relation.getAttribute("TargetMode") === "External" && /^(https?:\/\/|mailto:|tel:)/i.test(target)) noteRelationships.set(id, target);
  });
  const escapeNoteHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const renderNoteNodes = (nodes: any[]): string => nodes.map(node => {
    if (node.type === "hardBreak") return "<br>";
    if (node.type !== "text") return "";
    let value = escapeNoteHtml(String(node.text || "")).replace(/\n/g, "<br>");
    for (const mark of node.marks || []) {
      const attrs = mark.attrs || {};
      if (mark.type === "bold") value = "<strong>" + value + "</strong>";
      else if (mark.type === "italic") value = "<em>" + value + "</em>";
      else if (mark.type === "underline") value = "<u>" + value + "</u>";
      else if (mark.type === "strike") value = "<s>" + value + "</s>";
      else if (mark.type === "superscript") value = "<sup>" + value + "</sup>";
      else if (mark.type === "subscript") value = "<sub>" + value + "</sub>";
      else if (mark.type === "link" && /^(https?:\/\/|mailto:|tel:)/i.test(String(attrs.href || ""))) value = '<a href="' + escapeNoteHtml(String(attrs.href)) + '">' + value + "</a>";
      else if (mark.type === "highlight" && /^#[0-9a-f]{6}$/i.test(String(attrs.color || ""))) value = '<mark style="background-color:' + attrs.color + '">' + value + "</mark>";
      else if (mark.type === "textStyle") {
        const styles: string[] = [];
        if (/^#[0-9a-f]{6}$/i.test(String(attrs.color || ""))) styles.push("color:" + attrs.color);
        if (/^[\w ,'-]{1,80}$/.test(String(attrs.fontFamily || ""))) styles.push("font-family:" + attrs.fontFamily);
        if (/^\d+(?:\.\d+)?(?:pt|px|em|rem)$/.test(String(attrs.fontSize || ""))) styles.push("font-size:" + attrs.fontSize);
        if (styles.length) value = '<span style="' + styles.join(";") + '">' + value + "</span>";
      }
    }
    return value;
  }).join("");
  const notes = Array.from(xml.getElementsByTagNameNS("*", "endnote"))
    .map(note => ({
      id: getAttributeByLocalName(note, "id") || "",
      type: getAttributeByLocalName(note, "type") || "",
      element: note,
      text: xmlText(note),
    }))
    .filter(note => note.id && !note.type && note.id !== "-1" && note.id !== "-2" && note.text);
  if (!notes.length) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  let section = doc.querySelector<HTMLElement>("[data-writer-endnotes]");
  if (!section) {
    // Mammoth peut déjà avoir matérialisé les notes de fin sous forme de liste
    // HTML. Les conserver puis ajouter la version OOXML crée deux copies de
    // chaque note. Remplacer uniquement ses entrées identifiées comme endnotes;
    // les notes de bas de page (_ftn/footnote) restent traitées séparément.
    doc.querySelectorAll<HTMLElement>('li[id^="endnote-"], li[id^="_edn"]').forEach(item => {
      const list = item.parentElement;
      item.remove();
      if (list && ["ol", "ul"].includes(list.tagName.toLowerCase()) && !list.children.length) list.remove();
    });
    section = doc.createElement("section");
    section.setAttribute("data-writer-endnotes", "true");
    section.setAttribute("aria-label", "Notes de fin");
    const heading = doc.createElement("h2");
    heading.textContent = "Notes de fin";
    section.appendChild(heading);
    const list = doc.createElement("ol");
    for (const note of notes) {
      const item = doc.createElement("li");
      item.setAttribute("data-word-endnote-id", note.id);
      const paragraphs = xmlFootnoteContent(note.element, noteRelationships, endnoteStyles, endnoteThemeFonts, endnoteThemeColors) as any[];
      if (paragraphs.length) {
        item.innerHTML = paragraphs.map(paragraph => "<p>" + renderNoteNodes(paragraph.content || []) + "</p>").join("");
      } else {
        item.textContent = note.text;
      }
      // Le schéma ProseMirror ne conserve pas l'id natif d'un <li>.
      // Un marqueur inline dédié maintient la cible des renvois #endnote-*.
      const targetMarker = doc.createElement("span");
      targetMarker.setAttribute("data-bookmark", `endnote-${note.id}`);
      targetMarker.id = `endnote-${note.id}`;
      // Une marque inline vide est éliminée par ProseMirror. L'ancre doit
      // envelopper le premier contenu réel pour survivre au parsing.
      const firstParagraph = item.querySelector("p");
      if (firstParagraph) {
        while (firstParagraph.firstChild) targetMarker.appendChild(firstParagraph.firstChild);
        firstParagraph.appendChild(targetMarker);
      } else {
        while (item.firstChild) targetMarker.appendChild(item.firstChild);
        item.appendChild(targetMarker);
      }
      list.appendChild(item);
    }
    section.appendChild(list);
    doc.body.appendChild(section);
  }

  // Rétablir les appels Word à partir de document.xml. Le texte du paragraphe
  // sert d'ancrage de rapprochement avec le HTML produit par Mammoth ; l'identifiant
  // OOXML reste la clé stable du lien, sans transformer une note de fin en note de bas.
  const documentPart = zip.file("word/document.xml");
  if (documentPart) {
    const sourceXml = new DOMParser().parseFromString(await documentPart.async("string"), "application/xml");
    if (sourceXml.querySelector("parsererror")) {
      throw new Error("Import Word interrompu : le XML principal ne permet pas de rétablir les appels de notes de fin.");
    }
    {
  const normalize = (value: string) => value.replace(/[\u00a0\u200b\ufeff]/g, " ").replace(/\s+/g, " ").trim();
      const sourceParagraphs = getDocxMainBodyParagraphs(sourceXml);
      const targets = Array.from(doc.body.querySelectorAll<HTMLElement>("p,h1,h2,h3,h4,h5,h6"));
      let cursor = 0;
      let restoredEndnoteReferenceCount = 0;
      let unresolvedEndnoteReferenceCount = 0;
      for (const source of sourceParagraphs) {
        const references = Array.from(source.getElementsByTagNameNS("*", "endnoteReference"))
          .map(reference => getAttributeByLocalName(reference, "id") || "")
          .filter(id => /^\d+$/.test(id));
        if (!references.length) continue;
        const missingNotes = references.filter(id => !notes.some(note => note.id === id));
        if (missingNotes.length) {
          unresolvedEndnoteReferenceCount += missingNotes.length;
          continue;
        }
        const text = normalize(Array.from(source.getElementsByTagNameNS("*", "t"))
          .map(node => node.textContent || "").join(""));
        if (!text) {
          unresolvedEndnoteReferenceCount += references.length;
          continue;
        }
        let matched = -1;
        for (let index = cursor; index < targets.length; index++) {
          if (normalize(targets[index]?.textContent || "").includes(text)) { matched = index; break; }
        }
        if (matched < 0) {
          unresolvedEndnoteReferenceCount += references.length;
          continue;
        }
        const target = targets[matched];
        if (!target) {
          unresolvedEndnoteReferenceCount += references.length;
          continue;
        }
        cursor = matched + 1;
        const usedAnchors = new Map<string, number>();
        for (const id of references) {
          const item = doc.getElementById(`endnote-${id}`);
          if (!item) continue;
          const occurrence = usedAnchors.get(id) || 0;
          const matchingAnchors = Array.from(target.querySelectorAll<HTMLAnchorElement>(`a[href="#endnote-${id}"]`));
          let anchor = matchingAnchors[occurrence];
          if (!anchor) {
            anchor = doc.createElement("a");
            anchor.href = `#endnote-${id}`;
            anchor.setAttribute("aria-label", `Aller à la note de fin ${id}`);
            const marker = doc.createElement("sup");
            marker.textContent = id;
            anchor.appendChild(marker);
            target.appendChild(doc.createTextNode(" "));
            target.appendChild(anchor);
          }
          usedAnchors.set(id, occurrence + 1);
          if (!anchor.id || (doc.getElementById(anchor.id) && doc.getElementById(anchor.id) !== anchor)) {
            const baseId = `endnote-ref-${id}`;
            let referenceId = baseId;
            let suffix = 2;
            while (doc.getElementById(referenceId)) referenceId = `${baseId}-${suffix++}`;
            anchor.id = referenceId;
          }
          if (!item.querySelector(`a[href="#${anchor.id}"]`)) {
            const back = doc.createElement("a");
            // L'id porté par <a> seul est perdu lors du parsing Writer.
            // Le marqueur conserve la cible du lien de retour après import.
            back.href = `#${anchor.id}`;
            back.setAttribute("aria-label", "Retour au texte");
            // La cible unique est l'appel de note dans le corps du document.
            // Le lien de retour ne doit pas dupliquer son id dans la liste des notes.
            back.textContent = "↩";
            item.appendChild(back);
          }
          const note = notes.find(candidate => candidate.id === id);
          if (note) {
            restoredEndnoteReferenceCount++;
            const paragraphs = xmlFootnoteContent(note.element, noteRelationships, endnoteStyles, endnoteThemeFonts, endnoteThemeColors) as any[];
            const noteContent = paragraphs.length ? paragraphs : [{ type: "paragraph", content: [{ type: "text", text: note.text }] }];
            const endnoteReference = doc.createElement("sup");
            endnoteReference.className = "endnote-ref";
            endnoteReference.setAttribute("data-en-num", id);
            endnoteReference.setAttribute("data-en-note", note.text);
            endnoteReference.setAttribute("data-en-content", JSON.stringify(noteContent));
            const link = doc.createElement("a");
            link.href = `#endnote-${id}`;
            link.className = "endnote-link";
            link.id = anchor.id;
            link.setAttribute("aria-label", `Aller à la note de fin ${id}`);
            link.textContent = id;
            endnoteReference.appendChild(link);
            anchor.replaceWith(endnoteReference);
          }
        }
      }
      const expectedEndnoteReferenceCount = sourceParagraphs.reduce((count, paragraph) =>
        count + paragraph.getElementsByTagNameNS("*", "endnoteReference").length, 0);
      if (unresolvedEndnoteReferenceCount > 0 || restoredEndnoteReferenceCount !== expectedEndnoteReferenceCount) {
        throw new Error("Import Word interrompu : " + unresolvedEndnoteReferenceCount
          + " appel(s) de note de fin n'ont pas pu être rattachés avec certitude au texte importé.");
      }
    }
  }
  return doc.body.innerHTML;
}

function xmlParagraphAlign(element: Element | null): "left" | "center" | "right" {
  const value = getAttributeByLocalName(element?.getElementsByTagNameNS("*", "jc")[0], "val")
    || element?.getElementsByTagNameNS("*", "jc")[0]?.getAttribute("w:val");
  return value === "center" ? "center" : value === "right" || value === "end" ? "right" : "left";
}

/** Convertit les dimensions et marges OOXML d'une section en réglages Writer contrôlés. */
export function docxSectionLayoutToWriterSettings(sectionLayout: string): Record<string, unknown> | null {
  let parsed: unknown;
  try { parsed = JSON.parse(sectionLayout); } catch { return null; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const section = parsed as Record<string, unknown>;
  const number = (key: string, fallback = 0) => {
    const raw = section[key];
    // Une propriété absente/invalide n'est pas équivalente à une marge nulle.
    // Word applique une marge standard d'un pouce lorsque pgMar ou l'un de
    // ses attributs n'est pas fourni ; une valeur explicite "0" reste valide.
    if (raw === undefined || raw === null || raw === "") return fallback;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  const width = number("width");
  const height = number("height");
  if (width <= 0 || height <= 0) return null;
  const detectedLandscape = section["orientation"] === "landscape" || width > height;
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  const format = WRITER_PAPER_FORMATS
    .map(candidate => {
      const [candidateWidth, candidateHeight] = WRITER_PAPER_DIMENSIONS_TWIPS[candidate];
      return { candidate, distance: Math.abs(short - Math.min(candidateWidth, candidateHeight)) + Math.abs(long - Math.max(candidateWidth, candidateHeight)) };
    })
    .sort((a, b) => a.distance - b.distance)[0];
  // Le nom de preset peut retomber sur A4 pour l'interface, mais l'orientation
  // et les dimensions physiques restent celles du document Word importé.
  const hasRecognizedFormat = Boolean(format && format.distance <= 360);
  const landscape = detectedLandscape;
  // Les marges OOXML sont des dimensions physiques exactes.

  // Dans les documents Word classiques en lecture gauche-à-droite, la marge de reliure
  // s’ajoute au côté gauche : l’ignorer ferait empiéter le texte dans la zone de reliure.
  // Elle est intégrée à la marge physique conservée par Writer afin de rester visible
  // même si l’interface ne propose pas encore un réglage de reliure indépendant.
  const defaultWordMarginTwips = 1440;
  const rawLeft = number("left", defaultWordMarginTwips) + number("gutter");
  const rawRight = number("right", defaultWordMarginTwips);
  const pageMetrics = resolveWriterOoxmlPageMetrics({
    widthTwips: width,
    heightTwips: height,
    leftTwips: number("left", defaultWordMarginTwips),
    rightTwips: number("right", defaultWordMarginTwips),
    topTwips: number("top", defaultWordMarginTwips),
    bottomTwips: number("bottom", defaultWordMarginTwips),
    gutterTwips: number("gutter"),
    defaultMarginTwips: defaultWordMarginTwips,
  });
  if (!pageMetrics) return null;
  const { left, right, top, bottom } = pageMetrics.pageInsets;
  const horizontalAverage = rawLeft > 0 && rawRight > 0 ? (rawLeft + rawRight) / 2 : Math.max(rawLeft, rawRight);
  const marginPresets = [
    { value: "Étroites", twips: 720 },
    { value: "Normales", twips: 1440 },
    { value: "Larges", twips: 1984 },
  ] as const;
  const margin = [...marginPresets].sort((a, b) =>
    Math.abs(a.twips - horizontalAverage) - Math.abs(b.twips - horizontalAverage),
  )[0]?.value || "Normales";
  const settings: Record<string, unknown> = {
    // Le format nommé sert aux menus ; les dimensions physiques du fichier
    // Word restent prioritaires, y compris pour les formats personnalisés.
    format: hasRecognizedFormat ? format!.candidate : "A4",
    orientation: landscape ? "Paysage" : "Portrait",
    pageWidthPx: pageMetrics.widthPx,
    pageHeightPx: pageMetrics.heightPx,
    margin,
  };
  // Les quatre côtés doivent toujours être enregistrés : quatre zéros sont
  // des marges explicitement nulles, et non l'absence de métadonnées.
  settings["pageInsets"] = pageMetrics.pageInsets;
  if (typeof section["pageBorder"] === "boolean") settings["pageBorder"] = section["pageBorder"];
  const pageBorderColor = typeof section["pageBorderColor"] === "string" ? section["pageBorderColor"] : "";
  if (/^#[0-9a-f]{6}$/i.test(pageBorderColor)) settings["pageBorderColor"] = pageBorderColor;
  // 0 twip est une distance explicite valide dans Word : ne pas la confondre
  // avec une métadonnée absente, sinon Writer réinjecte sa distance par défaut.
  const header = number("header", 720);
  const footer = number("footer", 720);
  settings["headerDistance"] = formatDocxDistance(header);
  settings["footerDistance"] = formatDocxDistance(footer);
  const columns = Math.floor(number("columns"));
  if (columns >= 1) settings["columns"] = Math.min(12, columns);
  const columnSpace = number("columnSpace");
  if (columnSpace > 0) settings["columnGap"] = Math.min(72, Math.max(8, columnSpace / 15));
  if (section["columnSeparator"] === "1") settings["columnSeparator"] = true;
  if (section["columnEqualWidth"] === "0") settings["columnEqualWidth"] = false;
  if (section["columnEqualWidth"] === "1") settings["columnEqualWidth"] = true;
  if (Array.isArray(section["columnDefinitions"])) settings["columnDefinitions"] = section["columnDefinitions"];
  if (typeof section["pageNumberFormatWord"] === "string" && section["pageNumberFormatWord"]) settings["pageNumberFormatWord"] = section["pageNumberFormatWord"];
  const pageNumberStart = Number(section["pageNumberStart"]);
  if (Number.isInteger(pageNumberStart) && pageNumberStart > 0 && pageNumberStart <= 32767) settings["pageNumberStart"] = pageNumberStart;
  if (section["footnotePosition"] === "beneathText" || section["footnotePosition"] === "pageBottom") {
    settings["footnotePosition"] = section["footnotePosition"];
  }
  if (section["titlePage"] === true) settings["differentFirstPage"] = true;
  return settings;
}

/** Transforme les sections DOCX en feuilles structurelles indépendantes. */
export async function structureDocxSectionPages(html: string, buffer: ArrayBuffer): Promise<string> {
  const zip = await loadDocxZip(buffer);
  const documentPart = zip.file("word/document.xml");
  if (!documentPart) return html;
  const xml = new DOMParser().parseFromString(await documentPart.async("string"), "application/xml");
  if (xml.querySelector("parsererror")) throw new Error("Import Word interrompu : le XML des sections, marges et réglages de pages est illisible.");
  const sectionNodes = Array.from(xml.getElementsByTagNameNS("*", "sectPr"));
  const finalSection = sectionNodes[sectionNodes.length - 1];
  const read = (element: Element | undefined, name: string) => getAttributeByLocalName(element, name) || "";
  // Chaque section Word peut posséder ses propres en-têtes et pieds. Les
  // références absentes héritent de la section précédente, comme dans Word.
  const relationshipsPart = zip.file("word/_rels/document.xml.rels");
  const relationshipsXml = relationshipsPart
    ? new DOMParser().parseFromString(await relationshipsPart.async("string"), "application/xml")
    : null;
  if (relationshipsXml?.querySelector("parsererror")) throw new Error("Import Word interrompu : les relations des en-têtes et pieds de page sont illisibles.");
  const relationshipTargets = new Map<string, string>();
  Array.from(relationshipsXml?.getElementsByTagNameNS("*", "Relationship") || []).forEach(rel => {
    const id = rel.getAttribute("Id");
    const target = rel.getAttribute("Target");
    if (!id || !target || rel.getAttribute("TargetMode") === "External") return;
    const segments = ["word"];
    for (const segment of target.replace(/^\//, "").split("/")) {
      if (!segment || segment === ".") continue;
      if (segment === "..") segments.pop();
      else segments.push(segment);
    }
    relationshipTargets.set(id, target.startsWith("/") ? target.replace(/^\//, "") : segments.join("/"));
  });
  const settingsPart = zip.file("word/settings.xml");
  const settingsXml = settingsPart
    ? new DOMParser().parseFromString(await settingsPart.async("string"), "application/xml")
    : null;
  // Les préférences globales d'en-têtes sont facultatives : si leur XML est
  // corrompu, les sections et relations encore valides restent importables.
  const validSettingsXml = settingsXml && !settingsXml.querySelector("parsererror") ? settingsXml : null;
  const evenOddEnabled = Boolean(validSettingsXml?.getElementsByTagNameNS("*", "evenAndOddHeaders").length);
  const themePart = zip.file("word/theme/theme1.xml");
  const themeSource = themePart ? await themePart.async("string") : "";
  const themeColors = readDocxThemeColorPalette(themeSource);
  const readSectionPart = async (sectionIndex: number, kind: "header" | "footer", pageType: "default" | "first" | "even") => {
    for (let index = Math.min(sectionIndex, sectionNodes.length - 1); index >= 0; index -= 1) {
      const reference = Array.from(sectionNodes[index]!.children).find(node =>
        node.localName === kind + "Reference"
        && (getAttributeByLocalName(node, "type") || node.getAttribute("w:type") || "default") === pageType,
      );
      if (!reference) continue;
      const relId = getAttributeByLocalName(reference, "id") || reference.getAttribute("r:id");
      const target = relId ? relationshipTargets.get(relId) : undefined;
      const part = target ? zip.file(target) : null;
      if (!part) return "";
      const partXml = new DOMParser().parseFromString(await part.async("string"), "application/xml");
      if (partXml.querySelector("parsererror")) throw new Error("Import Word interrompu : un fichier d’en-tête ou de pied de page est illisible.");
      return xmlText(partXml.documentElement);
    }
    return "";
  };
  const sectionMarginContent = await Promise.all(sectionNodes.map(async (section, index) => {
    const [headerText, footerText, firstHeaderText, firstFooterText, evenHeaderText, evenFooterText] = await Promise.all([
      readSectionPart(index, "header", "default"), readSectionPart(index, "footer", "default"),
      readSectionPart(index, "header", "first"), readSectionPart(index, "footer", "first"),
      readSectionPart(index, "header", "even"), readSectionPart(index, "footer", "even"),
    ]);
    const readAlignment = async (kind: "header" | "footer"): Promise<"left" | "center" | "right"> => {
      for (let cursor = index; cursor >= 0; cursor -= 1) {
        const reference = Array.from(sectionNodes[cursor]!.children).find(node =>
          node.localName === kind + "Reference"
          && (getAttributeByLocalName(node, "type") || node.getAttribute("w:type") || "default") === "default",
        );
        if (!reference) continue;
        const relId = getAttributeByLocalName(reference, "id") || reference.getAttribute("r:id");
        const target = relId ? relationshipTargets.get(relId) : undefined;
        const part = target ? zip.file(target) : null;
        if (!part) return "left";
        const partXml = new DOMParser().parseFromString(await part.async("string"), "application/xml");
        if (partXml.querySelector("parsererror")) throw new Error("Import Word interrompu : un fichier d’en-tête ou de pied de page est illisible.");
        return xmlParagraphAlign(partXml.getElementsByTagNameNS("*", "p")[0] || null);
      }
      return "left";
    };
    const [headerAlign, footerAlign] = await Promise.all([readAlignment("header"), readAlignment("footer")]);
    const hasEvenReference = Array.from(section.children).some(node =>
      (node.localName === "headerReference" || node.localName === "footerReference")
      && (getAttributeByLocalName(node, "type") || node.getAttribute("w:type")) === "even",
    );
    return {
      headerText, footerText, firstHeaderText, firstFooterText, evenHeaderText, evenFooterText,
      headerAlign, footerAlign,
      differentFirstPage: Boolean(section.getElementsByTagNameNS("*", "titlePg").length || firstHeaderText || firstFooterText),
      differentOddEvenPages: evenOddEnabled || hasEvenReference,
    };
  }));
  const serializeSection = (section: Element | undefined, rawLayout = "") => {
    if (!section) return rawLayout;
    const sectionIndex = sectionNodes.indexOf(section);
    let explicit: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(rawLayout);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) explicit = parsed as Record<string, unknown>;
    } catch { /* Les valeurs OOXML héritées restent la source de repli. */ }
    // Certains producteurs OOXML omettent les propriétés de page inchangées
    // dans les sections suivantes. Résoudre chaque propriété depuis la dernière
    // section qui la définit évite de réinitialiser les marges au préréglage A4.
    // Les valeurs explicites du marqueur de section restent prioritaires : elles
    // sont déjà la capture exacte de la section qui vient de se terminer.
    const inherited = (elementName: string, attributeName: string, key: string) => {
      const direct = explicit[key];
      if (direct !== undefined && direct !== null && String(direct) !== "") return String(direct);
      for (let index = sectionIndex; index >= 0; index -= 1) {
        const owner = sectionNodes[index];
        const element = owner
          ? Array.from(owner.getElementsByTagNameNS("*", elementName))[0]
          : undefined;
        const value = read(element, attributeName);
        if (value !== "") return value;
      }
      return "";
    };
    const columns = (() => {
      for (let index = sectionIndex; index >= 0; index -= 1) {
        const owner = sectionNodes[index];
        const element = owner ? Array.from(owner.getElementsByTagNameNS("*", "cols"))[0] : undefined;
        if (element) return element;
      }
      return undefined;
    })();
    const inheritedDefinitions = columns
      ? Array.from(columns.children).filter(column => column.localName === "col").map(column => ({
        width: getAttributeByLocalName(column, "w") || "",
        space: getAttributeByLocalName(column, "space") || "",
      }))
      : [];
    const explicitDefinitions = Array.isArray(explicit["columnDefinitions"])
      ? explicit["columnDefinitions"] : inheritedDefinitions;
    const pageBorderSettings = (() => {
      const pageBorders = Array.from(section.children).find(child => child.localName === "pgBorders");
      const edges = pageBorders
        ? Array.from(pageBorders.children).filter(edge => ["top", "right", "bottom", "left"].includes(edge.localName))
        : [];
      const activeEdges = edges.filter(edge => {
        const value = (read(edge, "val") || "single").toLowerCase();
        return value !== "none" && value !== "nil";
      });
      const explicitBorder = typeof explicit["pageBorder"] === "boolean" ? explicit["pageBorder"] : undefined;
      const pageBorder = explicitBorder ?? (pageBorders ? activeEdges.length > 0 : undefined);
      const sourceEdge = activeEdges.find(edge => read(edge, "themeColor") || read(edge, "color")) || activeEdges[0];
      const sourceColor = sourceEdge ? read(sourceEdge, "color") : "";
      const resolvedColor = sourceEdge
        ? resolveDocxThemeColor(themeColors, read(sourceEdge, "themeColor"), sourceColor, read(sourceEdge, "themeTint"), read(sourceEdge, "themeShade"))
          || (sourceColor.toLowerCase() === "auto" || !sourceColor ? "#000000" : "")
        : "";
      const explicitColor = typeof explicit["pageBorderColor"] === "string" ? String(explicit["pageBorderColor"]) : "";
      const pageBorderColor = /^#[0-9a-f]{6}$/i.test(explicitColor) ? explicitColor : resolvedColor;
      const pageBorderEdges = Object.fromEntries(edges.map(edge => {
        const edgeName = edge.localName;
        const edgeRawColor = read(edge, "color");
        const edgeThemeColor = read(edge, "themeColor");
        const edgeColor = resolveDocxThemeColor(themeColors, edgeThemeColor, edgeRawColor, read(edge, "themeTint"), read(edge, "themeShade"))
          || (edgeRawColor.toLowerCase() === "auto" || !edgeRawColor ? "#000000" : "");
        const edgeSize = Number(read(edge, "sz"));
        const edgeSpace = Number(read(edge, "space"));
        return [edgeName, {
          val: (read(edge, "val") || "single").toLowerCase(),
          ...(Number.isFinite(edgeSize) && edgeSize > 0 ? { sz: edgeSize } : {}),
          ...(Number.isFinite(edgeSpace) && edgeSpace >= 0 ? { space: edgeSpace } : {}),
          ...(edgeColor ? { color: edgeColor } : {}),
        }];
      }));
      return {
        ...(pageBorder !== undefined ? { pageBorder } : {}),
        ...(pageBorderColor ? { pageBorderColor } : {}),
        ...(edges.length ? { pageBorderEdges } : {}),
      };
    })();
    return JSON.stringify({
      type: typeof explicit["type"] === "string" ? explicit["type"] : "nextPage",
      width: inherited("pgSz", "w", "width"), height: inherited("pgSz", "h", "height"), orientation: inherited("pgSz", "orient", "orientation"),
      top: inherited("pgMar", "top", "top"), right: inherited("pgMar", "right", "right"), bottom: inherited("pgMar", "bottom", "bottom"), left: inherited("pgMar", "left", "left"),
      header: inherited("pgMar", "header", "header"), footer: inherited("pgMar", "footer", "footer"),
      gutter: inherited("pgMar", "gutter", "gutter"),
      footnotePosition: (() => {
        if (explicit["footnotePosition"] === "beneathText" || explicit["footnotePosition"] === "pageBottom") return explicit["footnotePosition"];
        // Contrairement aux dimensions de page, le réglage des notes n'est
        // pas hérité de la section précédente : chaque section utilise son
        // propre footnotePr, puis le réglage global de word/settings.xml.
        // Hériter du premier sectPr propageait par erreur beneathText à toutes
        // les sections suivantes, même lorsque Word demandait pageBottom.
        const sectionNode = sectionNodes[sectionIndex];
        const sectionFootnotePr = sectionNode
          ? Array.from(sectionNode.children).find(child => child.localName === "footnotePr")
          : undefined;
        const sectionPosition = sectionFootnotePr
          ? Array.from(sectionFootnotePr.children).find(child => child.localName === "pos")
          : undefined;
        const sectionValue = read(sectionPosition, "val");
        if (sectionValue === "beneathText" || sectionValue === "pageBottom") return sectionValue;
        const globalFootnotePr = settingsXml
          ? Array.from(settingsXml.getElementsByTagNameNS("*", "footnotePr"))[0]
          : undefined;
        const globalPosition = globalFootnotePr
          ? Array.from(globalFootnotePr.children).find(child => child.localName === "pos")
          : undefined;
        const globalValue = read(globalPosition, "val");
        return globalValue === "beneathText" || globalValue === "pageBottom" ? globalValue : "";
      })(),
      columns: inherited("cols", "num", "columns"), columnSpace: inherited("cols", "space", "columnSpace"), columnSeparator: inherited("cols", "sep", "columnSeparator"),
      columnEqualWidth: inherited("cols", "equalWidth", "columnEqualWidth"),
      columnDefinitions: explicitDefinitions,
      titlePage: explicit["titlePage"] === true || Boolean(section.getElementsByTagNameNS("*", "titlePg").length),
      ...pageBorderSettings,
      pageNumberFormatWord: (() => { if (explicit["pageNumberFormatWord"]) return String(explicit["pageNumberFormatWord"]); for (let index = sectionIndex; index >= 0; index -= 1) { const owner = sectionNodes[index]; const node = owner ? Array.from(owner.getElementsByTagNameNS("*", "pgNumType"))[0] : undefined; const value = read(node, "fmt"); if (value) return value; } return ""; })(),
      // OOXML w:pgNumType/@w:start est un redémarrage propre à cette section.
      // Son absence signifie « continuer », jamais réutiliser le départ d'une section précédente.
      pageNumberStart: (() => {
        if (explicit["pageNumberStart"] !== undefined) return String(explicit["pageNumberStart"]);
        const node = Array.from(section.getElementsByTagNameNS("*", "pgNumType"))[0];
        return read(node, "start");
      })(),
    });
  };
  const finalSectionIndex = Math.max(0, sectionNodes.length - 1);
  const finalSettings = {
    ...(docxSectionLayoutToWriterSettings(serializeSection(finalSection)) || {}),
    ...(sectionMarginContent[finalSectionIndex] || {}),
  };
  const doc = new DOMParser().parseFromString(html, "text/html");
  const original = Array.from(doc.body.childNodes);
  const pages: HTMLElement[] = [];
  let current = doc.createElement("section");
  let sectionIndex = 0;
  const finishPage = (
    settings: Record<string, unknown> | null,
    preserveIntentionalBlank = false,
    pageSectionIndex = sectionIndex,
  ) => {
    // Un marqueur terminal ou initial isolé ne constitue pas une feuille.
    // Les pages vides réellement voulues (par ex. parité odd/even ou deux
    // sauts consécutifs) sont conservées explicitement par preserveIntentionalBlank.
    if (!current.hasChildNodes() && !preserveIntentionalBlank) return false;
    current.setAttribute("data-writer-page", "");
    current.setAttribute("data-page-id", "imported-docx-section-" + (pages.length + 1));
    // Keep the OOXML section identity on every physical page so the reader can
    // restart numbering only at a true section boundary, not on each page.
    current.setAttribute("data-section-index", String(pageSectionIndex));
    if (settings) current.setAttribute("data-page-settings", JSON.stringify(settings));
    pages.push(current);
    current = doc.createElement("section");
    return true;
  };
  for (const child of original) {
    // Un saut de page explicite n'est pas un changement de section : il clôt
    // la feuille courante sans avancer l'index ni modifier les propriétés Word.
    if (child instanceof Element && child.matches(".page-break:not([data-section-break='true'])")) {
      const activeLayout = serializeSection(sectionNodes[sectionIndex]);
      const activeSettings = {
        ...(docxSectionLayoutToWriterSettings(activeLayout || "") || {}),
        ...(sectionMarginContent[sectionIndex] || {}),
      };
      // Un saut initial ne crée pas de page 1 vide ; deux sauts consécutifs
      // après une page remplie conservent, eux, la page blanche intermédiaire.
      finishPage(activeSettings, !current.hasChildNodes() && pages.length > 0);
      continue;
    }
    if (child instanceof Element && child.matches(".page-break[data-section-break='true']")) {
      if (child.getAttribute("data-section-start") === "true") {
        // Une frontière initiale de section ne termine pas une feuille vide.
        sectionIndex = Math.min(sectionIndex + 1, Math.max(0, sectionNodes.length - 1));
        continue;
      }
      const raw = child.getAttribute("data-section-layout") || "";
      let sectionType = "nextPage";
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (typeof parsed["type"] === "string") sectionType = parsed["type"] as string;
      } catch { /* Une section invalide reste une frontière de page sécurisée. */ }
      if (sectionType === "continuous") {
        // Résoudre aussi les propriétés omises d'une section continue : même
        // sans nouvelle feuille, ses dimensions/marges/colonnes doivent rester
        // disponibles au moteur de mise en page et à l'export DOCX.
        const nextSectionIndex = Math.min(sectionIndex + 1, Math.max(0, sectionNodes.length - 1));
        // Le sectPr porté par le paragraphe clôt la section précédente ;
        // une frontière continue prend effet avec la section suivante.
        const nextLayout = serializeSection(sectionNodes[nextSectionIndex], JSON.stringify({ type: "continuous" }));
        if (nextLayout) {
          // Garder le sectPr OOXML intact pour l'export Word, tout en ajoutant
          // les réglages Writer résolus dont l'export PDF a besoin.
          let rawLayout: Record<string, unknown> = {};
          try { rawLayout = JSON.parse(nextLayout) as Record<string, unknown>; } catch { /* métadonnées brutes absentes */ }
          const resolvedSettings = docxSectionLayoutToWriterSettings(nextLayout) || {};
          child.setAttribute("data-section-layout", JSON.stringify({
            ...rawLayout,
            ...resolvedSettings,
            ...(sectionMarginContent[nextSectionIndex] || {}),
          }));
        }
        child.setAttribute("data-section-layout-resolved", "true");
        current.appendChild(child);
        sectionIndex = nextSectionIndex;
        continue;
      }
      // Le marqueur indique le type de rupture ; les dimensions et marges
      // viennent de la section OOXML résolue avec ses propriétés héritées.
      const endedSectionIndex = sectionIndex;
      const effectiveLayout = serializeSection(sectionNodes[endedSectionIndex], raw);
      const endedSectionSettings = {
        ...(docxSectionLayoutToWriterSettings(effectiveLayout || raw) || {}),
        ...(sectionMarginContent[endedSectionIndex] || {}),
      };
      finishPage(endedSectionSettings, !current.hasChildNodes() && pages.length > 0, endedSectionIndex);
      sectionIndex = Math.min(sectionIndex + 1, Math.max(0, sectionNodes.length - 1));
      // Word peut imposer le début d'une section sur une page paire ou impaire.
      // La feuille vide intermédiaire fait partie de la pagination physique,
      // mais reste vide et conserve les réglages de la section qui vient de finir.
      if (sectionType === "oddPage" || sectionType === "evenPage") {
        const nextPageNumber = pages.length + 1;
        const needsBlankPage = sectionType === "oddPage"
          ? nextPageNumber % 2 === 0
          : nextPageNumber % 2 === 1;
        // The parity filler belongs to the section that just ended; the
        // following content page is the actual first page of the next section.
        if (needsBlankPage) finishPage(endedSectionSettings, true, endedSectionIndex);
      }
      continue;
    }
    current.appendChild(child);
  }
  // Un saut final ne doit pas ajouter une feuille vide ; un document
  // réellement vide conserve néanmoins sa feuille initiale éditable.
  finishPage(finalSettings, pages.length === 0);
  doc.body.replaceChildren(...pages);
  return doc.body.innerHTML;
}

/** Détecte le format physique d'un PDF uniquement si toutes ses pages
 * utilisent la même dimension et correspondent à un format Writer connu.
 * Les PDF ne déclarent pas de marges de rédaction : les marges standard BERSA
 * sont donc appliquées par docxSectionLayoutToWriterSettings.
 */
export function pdfPageSizesToWriterLayout(
  pageSizes: readonly { width: number; height: number }[],
): ImportedDocxLayout | undefined {
  if (!pageSizes.length) return undefined;
  const first = pageSizes[0];
  if (!first || !Number.isFinite(first.width) || !Number.isFinite(first.height)
    || first.width <= 0 || first.height <= 0) return undefined;
  const short = Math.min(first.width, first.height);
  const long = Math.max(first.width, first.height);
  // Une variation supérieure à un point indique un document à formats mixtes.
  if (pageSizes.some(page => !Number.isFinite(page.width) || !Number.isFinite(page.height)
    || page.width <= 0 || page.height <= 0
    || Math.abs(Math.min(page.width, page.height) - short) > 1
    || Math.abs(Math.max(page.width, page.height) - long) > 1)) return undefined;
  const widthTwips = Math.round(first.width * 20);
  const heightTwips = Math.round(first.height * 20);
  const formatDistance = WRITER_PAPER_FORMATS.reduce((best, candidate) => {
    const [candidateWidth, candidateHeight] = WRITER_PAPER_DIMENSIONS_TWIPS[candidate];
    const distance = Math.abs(Math.min(widthTwips, heightTwips) - Math.min(candidateWidth, candidateHeight))
      + Math.abs(Math.max(widthTwips, heightTwips) - Math.max(candidateWidth, candidateHeight));
    return Math.min(best, distance);
  }, Number.POSITIVE_INFINITY);
  // Le preset peut être absent pour un format personnalisé : les dimensions
  // exactes sont conservées dans les réglages physiques de Writer.
  const settings = docxSectionLayoutToWriterSettings(JSON.stringify({
    width: widthTwips, height: heightTwips,
    orientation: first.width > first.height ? "landscape" : "portrait",
  }));
  return settings ? { version: 2, ...settings } as ImportedDocxLayout : undefined;
}

export async function readDocxLayout(buffer: ArrayBuffer): Promise<ImportedDocxLayout | undefined> {
  const zip = await loadDocxZip(buffer);
  const documentFile = zip.file("word/document.xml");
  const relationshipsFile = zip.file("word/_rels/document.xml.rels");
  const appPropertiesFile = zip.file("docProps/app.xml");
  if (!documentFile) return undefined;
  const [documentXml, relationshipsXml, appPropertiesXml, themeXml] = await Promise.all([
    documentFile.async("string"),
    relationshipsFile ? relationshipsFile.async("string") : Promise.resolve('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>'),
    appPropertiesFile ? appPropertiesFile.async("string") : Promise.resolve(""),
    zip.file("word/theme/theme1.xml")?.async("string") ?? Promise.resolve(""),
  ]);
  const themeDoc = themeXml ? new DOMParser().parseFromString(themeXml, "application/xml") : null;
  const themeColors = readDocxThemeColorPalette(themeXml);
  // Une erreur XML ne doit pas être prise pour une section sans marge ou sans
  // en-tête : les métadonnées sont rejetées explicitement puis signalées par
  // importDocumentFile, qui conserve le contenu récupérable.
  if (themeDoc?.querySelector("parsererror")) {
    throw new Error("Métadonnées Word illisibles : le thème OOXML est mal formé.");
  }
  // docProps/app.xml contient le nombre de pages calculé par Word lors du
  // dernier enregistrement. C'est une référence de pagination source, pas une
  // consigne de forcer Writer à conserver ce nombre après redistribution.
  const appPropertiesDoc = appPropertiesXml
    ? new DOMParser().parseFromString(appPropertiesXml, "application/xml")
    : null;
  const sourcePageCountValue = Number(appPropertiesDoc?.getElementsByTagNameNS("*", "Pages")[0]?.textContent);
  const sourcePageCount = Number.isSafeInteger(sourcePageCountValue) && sourcePageCountValue > 0
    ? sourcePageCountValue
    : undefined;
  const documentDoc = new DOMParser().parseFromString(documentXml, "application/xml");
  const relationshipsDoc = new DOMParser().parseFromString(relationshipsXml, "application/xml");
  if (documentDoc.querySelector("parsererror") || relationshipsDoc.querySelector("parsererror")) {
    throw new Error("Métadonnées Word illisibles : le document ou ses relations OOXML sont mal formés.");
  }
  if (appPropertiesDoc?.querySelector("parsererror")) {
    throw new Error("Métadonnées Word illisibles : les propriétés du document sont mal formées.");
  }
  // Les cibles OOXML sont des URI relatives à la partie source (ici
  // /word/document.xml), pas nécessairement des fichiers directement sous
  // /word. Résoudre les segments "." et ".." évite de perdre les en-têtes,
  // pieds et autres parties rangées dans des sous-dossiers du paquet.
  const resolvePackageTarget = (sourcePart: string, target: string): string => {
    const cleanTarget = target.split(/[?#]/, 1)[0] || "";
    const segments = cleanTarget.startsWith("/")
      ? []
      : sourcePart.split("/").slice(0, -1);
    for (const segment of cleanTarget.replace(/^\//, "").split("/")) {
      if (!segment || segment === ".") continue;
      if (segment === "..") segments.pop();
      else segments.push(segment);
    }
    return segments.join("/");
  };
  const rels = new Map<string, string>();
  Array.from(relationshipsDoc.getElementsByTagNameNS("*", "Relationship")).forEach(rel => {
    const id = rel.getAttribute("Id");
    const target = rel.getAttribute("Target");
    const targetMode = rel.getAttribute("TargetMode");
    if (id && target && targetMode !== "External") {
      rels.set(id, resolvePackageTarget("word/document.xml", target));
    }
  });
  // Le sectPr final du corps décrit la dernière section Word. Les sections
  // précédentes sont conservées sur leurs marqueurs de saut dans restoreDocxPageBreaks.
  const sectionNodes = Array.from(documentDoc.getElementsByTagNameNS("*", "sectPr"));
  const section = sectionNodes[sectionNodes.length - 1];
  // Word hérite des références d'en-tête et de pied de page des sections
  // précédentes lorsqu'une section ne redéfinit pas le type demandé.
  const effectiveSectionReference = (kind: "header" | "footer", pageType: "default" | "first" | "even" = "default") => {
    for (let index = sectionNodes.length - 1; index >= 0; index -= 1) {
      const refNode = Array.from(sectionNodes[index]!.children)
        .find(node => node.localName === `${kind}Reference`
          && (getAttributeByLocalName(node, "type") || node.getAttribute("w:type") || "default") === pageType);
      if (refNode) return refNode;
    }
    return null;
  };
  const readMarginText = async (kind: "header" | "footer", pageType: "default" | "first" | "even" = "default") => {
    const refNode = effectiveSectionReference(kind, pageType);
    if (!refNode) return "";
    const relId = getAttributeByLocalName(refNode, "id") || refNode.getAttribute("r:id");
    const target = relId ? rels.get(relId) : undefined;
    if (!target) return "";
    const part = zip.file(target);
    if (!part) return "";
    const xml = new DOMParser().parseFromString(await part.async("string"), "application/xml");
    return xmlText(xml.documentElement);
  };
  const readMarginAlign = async (kind: "header" | "footer"): Promise<"left" | "center" | "right"> => {
    const refNode = effectiveSectionReference(kind, "default");
    const relId = getAttributeByLocalName(refNode, "id") || refNode?.getAttribute("r:id");
    const target = relId ? rels.get(relId) : undefined;
    const part = target ? zip.file(target) : null;
    if (!part) return "left";
    const xml = new DOMParser().parseFromString(await part.async("string"), "application/xml");
    return xmlParagraphAlign(xml.documentElement.getElementsByTagNameNS("*", "p")[0] || null);
  };
  const settingsPart = zip.file("word/settings.xml");
  const settingsXml = settingsPart ? new DOMParser().parseFromString(await settingsPart.async("string"), "application/xml") : null;
  // settings.xml porte des options globales (dont certaines préférences de notes),
  // mais n'est pas la source des dimensions/marges de page. Un fichier settings
  // corrompu ne doit donc pas bloquer l'import du contenu ni écraser les valeurs
  // fiables de sectPr ; on ignore uniquement ces options globales.
  const validSettingsXml = settingsXml && !settingsXml.querySelector("parsererror") ? settingsXml : null;
  const hasEvenAndOddHeaders = Boolean(validSettingsXml?.getElementsByTagNameNS("*", "evenAndOddHeaders").length);
  const hasEvenMarginReference = ["header", "footer"].some(kind =>
    Boolean(effectiveSectionReference(kind as "header" | "footer", "even")),
  );
  const [headerText, footerText, firstHeaderText, firstFooterText, evenHeaderText, evenFooterText, headerAlign, footerAlign] = await Promise.all([
    readMarginText("header"), readMarginText("footer"), readMarginText("header", "first"), readMarginText("footer", "first"),
    readMarginText("header", "even"), readMarginText("footer", "even"), readMarginAlign("header"), readMarginAlign("footer"),
  ]);
  const layout: ImportedDocxLayout = {
    version: 2,
    headerText,
    footerText,
    firstHeaderText,
    firstFooterText,
    evenHeaderText,
    evenFooterText,
    differentOddEvenPages: hasEvenAndOddHeaders || hasEvenMarginReference,
    differentFirstPage: Boolean(firstHeaderText || firstFooterText || section?.getElementsByTagNameNS("*", "titlePg").length),
    headerAlign,
    footerAlign,
    pageNumbers: false,
    ...(sourcePageCount ? { sourcePageCount } : {}),
  };
  // Les paramètres globaux des notes résident dans settings.xml ; une section
  // peut les remplacer avec son propre footnotePr. Ne pas ignorer le réglage global.
  const sectionFootnotePr = section?.getElementsByTagNameNS("*", "footnotePr")[0];
  const globalFootnotePr = validSettingsXml?.getElementsByTagNameNS("*", "footnotePr")[0];
  const footnotePr = sectionFootnotePr || globalFootnotePr;
  const sectionFootnotePosition = sectionFootnotePr?.getElementsByTagNameNS("*", "pos")[0];
  const globalFootnotePosition = globalFootnotePr?.getElementsByTagNameNS("*", "pos")[0];
  const footnotePosition = getAttributeByLocalName(sectionFootnotePosition, "val")
    || sectionFootnotePosition?.getAttribute("w:val")
    || getAttributeByLocalName(globalFootnotePosition, "val")
    || globalFootnotePosition?.getAttribute("w:val");
  if (footnotePosition === "beneathText" || footnotePosition === "pageBottom") {
    layout.footnotePosition = footnotePosition;
  }
  const footnoteNumFmt = getAttributeByLocalName(footnotePr?.getElementsByTagNameNS("*", "numFmt")[0], "val")
    || footnotePr?.getElementsByTagNameNS("*", "numFmt")[0]?.getAttribute("w:val");
  if (footnoteNumFmt === "lowerRoman" || footnoteNumFmt === "upperRoman") layout.footnoteNumberFormat = "roman";
  else if (footnoteNumFmt === "lowerLetter" || footnoteNumFmt === "upperLetter") layout.footnoteNumberFormat = "letters";
  else if (footnoteNumFmt) layout.footnoteNumberFormat = "arabic";
  const footnoteStart = Number(getAttributeByLocalName(footnotePr?.getElementsByTagNameNS("*", "numStart")[0], "val")
    || footnotePr?.getElementsByTagNameNS("*", "numStart")[0]?.getAttribute("w:val"));
  if (Number.isFinite(footnoteStart) && footnoteStart > 0) layout.footnoteStartAt = footnoteStart;
  const restartValue = getAttributeByLocalName(footnotePr?.getElementsByTagNameNS("*", "numRestart")[0], "val")
    || footnotePr?.getElementsByTagNameNS("*", "numRestart")[0]?.getAttribute("w:val");
  if (restartValue === "eachPage") layout.footnoteNumberingRestart = "eachPage";
  else if (restartValue === "eachSect" || restartValue === "eachSection") layout.footnoteNumberingRestart = "eachSection";
  else if (restartValue === "continuous") layout.footnoteNumberingRestart = "continuous";
  const footnotesPart = zip.file("word/footnotes.xml");
  if (footnotesPart) {
    // Lire les balises OOXML directement dans la partie XML. Certains DOM
    // parsers mobiles/jsdom exposent mal les éléments préfixés w: et leurs
    // attributs namespace-aware ; le nom local est donc extrait sans dépendre
    // du préfixe choisi par Word ou par le producteur du DOCX.
    const footnotesXmlText = await footnotesPart.async("string");
    const separatorMatch = footnotesXmlText.match(
      /<(?:[\w.-]+:)?footnote\b(?=[^>]*\b(?:[\w.-]+:)?type\s*=\s*["']separator["'])[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?footnote\s*>/i,
    );
    const separatorContent = separatorMatch?.[1] ?? "";
    const borderMatch = separatorContent.match(/<(?:[\w.-]+:)?bottom\b([^>]*)\/?\s*>/i);
    const readXmlAttribute = (attributes: string, name: string): string | undefined => {
      const match = attributes.match(new RegExp("(?:^|\\s)(?:[\\w.-]+:)?" + name + "\\s*=\\s*([\"'])(.*?)\\1", "i"));
      return match?.[2];
    };
    const borderAttributes = borderMatch?.[1] ?? "";
    const borderValue = readXmlAttribute(borderAttributes, "val");
    const borderColor = readXmlAttribute(borderAttributes, "color");
    const borderSize = Number(readXmlAttribute(borderAttributes, "sz"));
    const borderSpaceRaw = readXmlAttribute(borderAttributes, "space");
    const borderSpace = Number(borderSpaceRaw);
    if (borderColor && /^[0-9a-f]{6}$/i.test(borderColor)) layout.footnoteSeparatorColor = `#${borderColor.toLowerCase()}`;
    if (Number.isFinite(borderSize) && borderSize > 0) layout.footnoteSeparatorWidth = borderSize;
    if (borderSpaceRaw !== undefined && Number.isFinite(borderSpace) && borderSpace >= 0) layout.footnoteSeparatorSpace = borderSpace;
    if (borderValue === "dotted") layout.footnoteSeparator = "dotted";
    else if (borderValue === "double") layout.footnoteSeparator = "double";
    else if (borderValue === "nil" || separatorMatch && !/<(?:[\w.-]+:)?separator\b/i.test(separatorContent)) layout.footnoteSeparator = "none";
    else if (separatorMatch) layout.footnoteSeparator = "solid";
  }
  const pageFieldDetailsIn = async (kind: "header" | "footer"): Promise<{ format: "arabic" | "roman"; align: "left" | "center" | "right" } | null> => {
    const refs = (["default", "first", "even"] as const)
      .map(pageType => effectiveSectionReference(kind, pageType))
      .filter((node): node is Element => Boolean(node));
    for (const refNode of refs) {
      const relId = getAttributeByLocalName(refNode, "id") || refNode.getAttribute("r:id");
      const target = relId ? rels.get(relId) : undefined;
      const part = target ? zip.file(target) : null;
      if (!part) continue;
      const xml = await part.async("string");
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      const paragraphs = Array.from(doc.getElementsByTagNameNS("*", "p"));
      const pageParagraph = paragraphs.find(paragraph => {
        const instructions = Array.from(paragraph.getElementsByTagNameNS("*", "instrText")).map(node => node.textContent || "");
        const simpleFields = Array.from(paragraph.getElementsByTagNameNS("*", "fldSimple")).map(node =>
          getAttributeByLocalName(node, "instr") || node.getAttribute("w:instr") || "",
        );
        return [...instructions, ...simpleFields].some(value => /\bPAGE\b/i.test(value));
      });
      if (!pageParagraph) continue;
      const instructions = Array.from(pageParagraph.getElementsByTagNameNS("*", "instrText")).map(node => node.textContent || "");
      const simpleFields = Array.from(pageParagraph.getElementsByTagNameNS("*", "fldSimple")).map(node =>
        getAttributeByLocalName(node, "instr") || node.getAttribute("w:instr") || "",
      );
      const instruction = [...instructions, ...simpleFields].find(value => /\bPAGE\b/i.test(value)) || "";
      const tabAlignments = Array.from(pageParagraph.getElementsByTagNameNS("*", "tab"))
        .map(node => getAttributeByLocalName(node, "val") || node.getAttribute("w:val") || "")
        .filter((value): value is "left" | "center" | "right" => value === "left" || value === "center" || value === "right");
      const explicitTabAlign = tabAlignments[tabAlignments.length - 1];
      return {
        format: /\*\s*roman\b/i.test(instruction) ? "roman" : "arabic",
        align: explicitTabAlign || xmlParagraphAlign(pageParagraph),
      };
    }
    return null;
  };
  const [headerPage, footerPage] = await Promise.all([pageFieldDetailsIn("header"), pageFieldDetailsIn("footer")]);
  layout.pageNumbers = Boolean(headerPage || footerPage);
  if (headerPage) {
    layout.pageNumberPosition = "header";
    layout.pageNumberAlign = headerPage.align;
    layout.pageNumberFormat = headerPage.format;
  } else if (footerPage) {
    layout.pageNumberPosition = "footer";
    layout.pageNumberAlign = footerPage.align;
    layout.pageNumberFormat = footerPage.format;
  }
  const background = documentDoc.getElementsByTagNameNS("*", "background")[0];
  const backgroundColor = resolveDocxThemeColor(
    themeColors,
    getAttributeByLocalName(background, "themeColor") || "",
    getAttributeByLocalName(background, "color") || background?.getAttribute("w:color") || "",
    getAttributeByLocalName(background, "themeTint") || "",
    getAttributeByLocalName(background, "themeShade") || "",
  );
  if (backgroundColor) layout.pageColor = backgroundColor;
  const pageBorders = section?.getElementsByTagNameNS("*", "pgBorders")[0];
  if (pageBorders) {
    const edges = ["top", "right", "bottom", "left"].flatMap(edge => Array.from(pageBorders.getElementsByTagNameNS("*", edge)));
    const activeEdges = edges.filter(edge => {
      const value = (getAttributeByLocalName(edge, "val") || edge.getAttribute("w:val") || "single").toLowerCase();
      return value !== "none" && value !== "nil";
    });
    layout.pageBorder = activeEdges.length > 0;
    // Writer possède une couleur uniforme de contour. Préférer une arête qui
    // déclare réellement une couleur ; une arête sans attribut couleur ne doit
    // pas masquer la teinte explicite portée par une autre arête WPS.
    const sourceEdge = activeEdges.find(edge =>
      getAttributeByLocalName(edge, "themeColor") || getAttributeByLocalName(edge, "color"),
    ) || activeEdges[0];
    if (sourceEdge) {
      const sourceColor = getAttributeByLocalName(sourceEdge, "color") || "";
      const borderColor = resolveDocxThemeColor(
        themeColors,
        getAttributeByLocalName(sourceEdge, "themeColor") || "",
        sourceColor,
        getAttributeByLocalName(sourceEdge, "themeTint") || "",
        getAttributeByLocalName(sourceEdge, "themeShade") || "",
      ) || (sourceColor.toLowerCase() === "auto" || !sourceColor ? "#000000" : "");
      if (borderColor) layout.pageBorderColor = borderColor;
    }
    layout.pageBorderEdges = Object.fromEntries(edges.map(edge => {
      const edgeName = edge.localName;
      const rawColor = getAttributeByLocalName(edge, "color") || "";
      const resolvedColor = resolveDocxThemeColor(
        themeColors,
        getAttributeByLocalName(edge, "themeColor") || "",
        rawColor,
        getAttributeByLocalName(edge, "themeTint") || "",
        getAttributeByLocalName(edge, "themeShade") || "",
      ) || (rawColor.toLowerCase() === "auto" || !rawColor ? "#000000" : "");
      const size = Number(getAttributeByLocalName(edge, "sz"));
      const space = Number(getAttributeByLocalName(edge, "space"));
      return [edgeName, {
        val: (getAttributeByLocalName(edge, "val") || "single").toLowerCase(),
        ...(Number.isFinite(size) && size > 0 ? { sz: size } : {}),
        ...(Number.isFinite(space) && space >= 0 ? { space } : {}),
        ...(resolvedColor ? { color: resolvedColor } : {}),
      }];
    }));
  }
  const columns = section?.getElementsByTagNameNS("*", "cols")[0];
  const declaredColumnCount = Number(getAttributeByLocalName(columns, "num") || columns?.getAttribute("w:num"));
  const definedColumnCount = columns
    ? Array.from(columns.children).filter(column => column.localName === "col").length
    : 0;
  const columnCount = Number.isFinite(declaredColumnCount) && declaredColumnCount >= 1
    ? declaredColumnCount
    : definedColumnCount;
  if (Number.isFinite(columnCount) && columnCount >= 1) layout.columns = Math.min(12, Math.floor(columnCount));
  if (columns) {
    const equalWidth = getAttributeByLocalName(columns, "equalWidth") || columns.getAttribute("w:equalWidth");
    if (equalWidth === "0" || equalWidth?.toLowerCase() === "false") layout.columnEqualWidth = false;
    else if (equalWidth === "1" || equalWidth?.toLowerCase() === "true") layout.columnEqualWidth = true;
    const definitions = Array.from(columns.children)
      .filter(column => column.localName === "col")
      .map(column => ({
        width: getAttributeByLocalName(column, "w") || "",
        space: getAttributeByLocalName(column, "space") || "",
      }));
    if (definitions.length) layout.columnDefinitions = definitions;
  }
  layout.lineNumbers = Boolean(section?.getElementsByTagNameNS("*", "lnNumType").length);
  const pageSize = section?.getElementsByTagNameNS("*", "pgSz")[0];
  const width = Number(getAttributeByLocalName(pageSize, "w") || pageSize?.getAttribute("w:w"));
  const height = Number(getAttributeByLocalName(pageSize, "h") || pageSize?.getAttribute("w:h"));
  if (width > 0 && height > 0) {
    const landscape = width > height;
    layout.orientation = landscape ? "Paysage" : "Portrait";
    const short = Math.min(width, height);
    const long = Math.max(width, height);
    const candidates = WRITER_PAPER_FORMATS.map(format => [format, ...WRITER_PAPER_DIMENSIONS_TWIPS[format]] as const);
    const match = candidates.find(([, w, h]) => Math.abs(short - w) < 180 && Math.abs(long - h) < 180);
    if (match) layout.format = match[0] || "A4";
  }
  const margins = section?.getElementsByTagNameNS("*", "pgMar")[0];
  const sectionSettings = docxSectionLayoutToWriterSettings(JSON.stringify({
    width: getAttributeByLocalName(pageSize, "w") || pageSize?.getAttribute("w:w"),
    height: getAttributeByLocalName(pageSize, "h") || pageSize?.getAttribute("w:h"),
    orientation: getAttributeByLocalName(pageSize, "orient") || pageSize?.getAttribute("w:orient"),
    top: getAttributeByLocalName(margins, "top") || margins?.getAttribute("w:top"),
    right: getAttributeByLocalName(margins, "right") || margins?.getAttribute("w:right"),
    bottom: getAttributeByLocalName(margins, "bottom") || margins?.getAttribute("w:bottom"),
    left: getAttributeByLocalName(margins, "left") || margins?.getAttribute("w:left"),
    header: getAttributeByLocalName(margins, "header") || margins?.getAttribute("w:header"),
    footer: getAttributeByLocalName(margins, "footer") || margins?.getAttribute("w:footer"),
    gutter: getAttributeByLocalName(margins, "gutter") || margins?.getAttribute("w:gutter"),
  }));
  if (sectionSettings) {
    layout.pageInsets = sectionSettings["pageInsets"] as import("@/lib/writer-layout").SavedLayout["pageInsets"];
    layout.margin = sectionSettings["margin"] as string;
    layout.format = sectionSettings["format"] as string;
    layout.orientation = sectionSettings["orientation"] as string;
  }
  const rawHeaderTwips = getAttributeByLocalName(margins, "header") || margins?.getAttribute("w:header");
  const rawFooterTwips = getAttributeByLocalName(margins, "footer") || margins?.getAttribute("w:footer");
  const headerTwips = rawHeaderTwips === null || rawHeaderTwips === undefined || rawHeaderTwips === "" ? 720 : Number(rawHeaderTwips);
  const footerTwips = rawFooterTwips === null || rawFooterTwips === undefined || rawFooterTwips === "" ? 720 : Number(rawFooterTwips);
  if (Number.isFinite(headerTwips) && headerTwips >= 0) layout.headerDistance = formatDocxDistance(headerTwips);
  if (Number.isFinite(footerTwips) && footerTwips >= 0) layout.footerDistance = formatDocxDistance(footerTwips);
  return layout;
}

/** Restaure les sauts de page et de section explicites perdus par Mammoth.
 * Les marqueurs sont réinsérés comme blocs .page-break que Writer sait paginer.
 * Le rapprochement se fait par le texte normalisé des paragraphes afin de ne pas
 * dépendre des identifiants XML, absents du HTML généré par Mammoth.
 */
/**
 * Restaure les formats de numérotation OOXML sur les listes HTML produites par Mammoth.
 * La structure (imbrication et puces) reste celle du convertisseur ; cette passe
 * réapplique uniquement les styles de liste et les reprises de numérotation vérifiables.
 */
export async function restoreDocxNumbering(html: string, buffer: ArrayBuffer): Promise<string> {
  const zip = await loadDocxZip(buffer);
  const documentPart = zip.file("word/document.xml");
  const numberingPart = zip.file("word/numbering.xml");
  if (!documentPart) throw new Error("Import Word interrompu : word/document.xml est absent pendant la restauration des listes.");
  if (!numberingPart) {
    const source = await documentPart.async("string");
    const sourceXml = new DOMParser().parseFromString(source, "application/xml");
    if (sourceXml.querySelector("parsererror")) throw new Error("Import Word interrompu : le XML des listes est illisible.");
    if (sourceXml.getElementsByTagNameNS("*", "numPr").length) throw new Error("Import Word interrompu : le document contient des listes numérotées, mais word/numbering.xml est absent.");
    return html;
  }

  const [documentXml, numberingXml] = await Promise.all([
    documentPart.async("string"),
    numberingPart.async("string"),
  ]);
  const documentDoc = new DOMParser().parseFromString(documentXml, "application/xml");
  const numberingDoc = new DOMParser().parseFromString(numberingXml, "application/xml");
  if (documentDoc.querySelector("parsererror") || numberingDoc.querySelector("parsererror")) throw new Error("Import Word interrompu : le XML de numérotation est illisible.");

  const attr = (element: Element | null | undefined, name: string) =>
    element ? Array.from(element.attributes).find(item => item.localName === name)?.value || "" : "";
  const child = (element: Element | null | undefined, name: string) =>
    element ? Array.from(element.children).find(item => item.localName === name) || null : null;
      const normalize = (value: string) => value.replace(/[\u00a0\u200b\ufeff]/g, " ").replace(/\s+/g, " ").trim();
  const formatTypes: Record<string, string> = {
    decimal: "1",
    decimalZero: "decimalZero",
    lowerLetter: "a",
    upperLetter: "A",
    lowerRoman: "i",
    upperRoman: "I",
    // Les puces sont conservées comme une vraie liste non ordonnée,
    // avec le glyphe OOXML enregistré séparément pour le rendu.
    bullet: "bullet",
  };
  type NumberingLevel = {
    format: string;
    start: number;
    marker: string;
    markerFont: string;
    indentLeft: number;
    hanging: number;
    alignment: string;
  };
  const normalizeBulletGlyph = (marker: string, font: string) => {
    const code = marker.codePointAt(0) || 0;
    const family = font.toLowerCase().replace(/["']/g, "");
    // WPS embeds Wingdings/Symbol for its built-in multilevel bullet sets.
    // BERSA does not redistribute those proprietary fonts: map the exact
    // glyphs used by WPS to portable Unicode equivalents instead.
    if (family.includes("wingdings")) {
      if (code === 0xf06e) return "■"; // Wingdings square6
      if (code === 0xf0a7) return "▪"; // Wingdings square4
      if (code === 0xf06c) return "●"; // Wingdings circle6
      if (code === 0xf0b7) return "🕐"; // Wingdings oneoclock
    }
    if (family.includes("symbol")) {
      if (code === 0xf0b7) return "•"; // Symbol bullet
      if (code === 0xf0a7) return "♣"; // Symbol club
    }
    // An unmapped private-use glyph cannot be rendered consistently across
    // Android fonts; retain its source code separately and use a safe bullet.
    return code >= 0xe000 && code <= 0xf8ff ? "•" : marker;
  };
  const levels = new Map<string, Map<number, NumberingLevel>>();
  for (const abstract of Array.from(numberingDoc.getElementsByTagNameNS("*", "abstractNum"))) {
    const abstractId = attr(abstract, "abstractNumId");
    if (!abstractId) continue;
    const byLevel = new Map<number, NumberingLevel>();
    for (const level of Array.from(abstract.children).filter(node => node.localName === "lvl")) {
      const index = Number(attr(level, "ilvl"));
      const format = attr(child(level, "numFmt"), "val");
      const start = Number(attr(child(level, "start"), "val")) || 1;
      const marker = attr(child(level, "lvlText"), "val");
      const fonts = child(child(level, "rPr"), "rFonts");
      const markerFont = attr(fonts, "ascii") || attr(fonts, "hAnsi") || attr(fonts, "cs");
      const indentation = child(child(level, "pPr"), "ind");
      const indentLeftRaw = attr(indentation, "left") || attr(indentation, "start");
      const hangingRaw = attr(indentation, "hanging");
      const indentLeft = indentLeftRaw && Number.isFinite(Number(indentLeftRaw)) ? Math.max(0, Number(indentLeftRaw)) : 0;
      const hanging = hangingRaw && Number.isFinite(Number(hangingRaw)) ? Math.max(0, Number(hangingRaw)) : 0;
      const alignment = attr(child(level, "lvlJc"), "val") || "left";
      if (Number.isInteger(index) && index >= 0 && format) {
        byLevel.set(index, { format, start, marker, markerFont, indentLeft, hanging, alignment });
      }
    }
    levels.set(abstractId, byLevel);
  }

  const instances = new Map<string, Map<number, NumberingLevel>>();
  for (const num of Array.from(numberingDoc.getElementsByTagNameNS("*", "num"))) {
    const numId = attr(num, "numId");
    const abstractId = attr(child(num, "abstractNumId"), "val");
    if (!numId || !abstractId) continue;
    const byLevel = new Map<number, NumberingLevel>();
    for (const [index, value] of levels.get(abstractId) || []) byLevel.set(index, { ...value });
    for (const override of Array.from(num.children).filter(node => node.localName === "lvlOverride")) {
      const index = Number(attr(override, "ilvl"));
      if (!Number.isInteger(index) || index < 0) continue;
      const existing = byLevel.get(index) || {
        format: "", start: 1, marker: "", markerFont: "", indentLeft: 0, hanging: 0, alignment: "left",
      };
      const overrideLevel = child(override, "lvl");
      const format = attr(child(overrideLevel, "numFmt"), "val") || existing.format;
      const startOverride = Number(attr(child(override, "startOverride"), "val"));
      const start = Number.isFinite(startOverride) && startOverride > 0
        ? startOverride
        : Number(attr(child(overrideLevel, "start"), "val")) || existing.start;
      const marker = attr(child(overrideLevel, "lvlText"), "val") || existing.marker;
      const fonts = child(child(overrideLevel, "rPr"), "rFonts");
      const markerFont = attr(fonts, "ascii") || attr(fonts, "hAnsi") || attr(fonts, "cs") || existing.markerFont;
      const indentation = child(child(overrideLevel, "pPr"), "ind");
      const indentLeftRaw = attr(indentation, "left") || attr(indentation, "start");
      const hangingRaw = attr(indentation, "hanging");
      const indentLeft = indentLeftRaw && Number.isFinite(Number(indentLeftRaw)) ? Math.max(0, Number(indentLeftRaw)) : existing.indentLeft;
      const hanging = hangingRaw && Number.isFinite(Number(hangingRaw)) ? Math.max(0, Number(hangingRaw)) : existing.hanging;
      const alignment = attr(child(overrideLevel, "lvlJc"), "val") || existing.alignment;
      byLevel.set(index, { format, start, marker, markerFont, indentLeft, hanging, alignment });
    }
    instances.set(numId, byLevel);
  }

  const sourceParagraphs = getDocxMainBodyParagraphs(documentDoc);
  const parsedHtml = new DOMParser().parseFromString(html, "text/html");
  const targets = Array.from(parsedHtml.body.querySelectorAll<HTMLElement>("li"));
  const ownText = (item: HTMLElement) => {
    const clone = item.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("ol, ul").forEach(nested => nested.remove());
    return normalize(clone.textContent || "");
  };
  const used = new Set<number>();
  const assignments: Array<{
    targetIndex: number;
    format: string;
    start: number;
    level: number;
    marker: string;
    sourceMarker: string;
    markerFont: string;
    indentLeft: number;
    hanging: number;
    alignment: string;
    markerPrefix: string;
    markerSuffix: string;
    customMarker: boolean;
  }> = [];
  for (const paragraph of sourceParagraphs) {
    const pPr = child(paragraph, "pPr");
    const numPr = child(pPr, "numPr");
    if (!numPr) continue;
    const numId = attr(child(numPr, "numId"), "val");
    if (!numId) continue;
    const level = Number(attr(child(numPr, "ilvl"), "val")) || 0;
    const definition = instances.get(numId)?.get(level);
    if (!definition) continue;
    const format = formatTypes[definition.format];
    if (!format) continue;
    const text = normalize(Array.from(paragraph.getElementsByTagNameNS("*", "t")).map(node => node.textContent || "").join(""));
    if (!text) continue;
    const targetIndex = targets.findIndex((item, index) => !used.has(index) && ownText(item) === text);
    if (targetIndex < 0) continue;
    used.add(targetIndex);
    const sourceMarker = definition.marker;
    const marker = format === "bullet" ? normalizeBulletGlyph(sourceMarker, definition.markerFont) : sourceMarker;
    const numberingToken = `%${level + 1}`;
    const tokenIndex = sourceMarker.indexOf(numberingToken);
    const customMarker = format !== "bullet" && tokenIndex >= 0
      && !/%[1-9]/.test(sourceMarker.replace(numberingToken, ""));
    const markerPrefix = customMarker ? sourceMarker.slice(0, tokenIndex) : "";
    const markerSuffix = customMarker ? sourceMarker.slice(tokenIndex + numberingToken.length) : "";
    assignments.push({
      targetIndex, format, start: definition.start, level, marker, sourceMarker, markerFont: definition.markerFont,
      indentLeft: definition.indentLeft, hanging: definition.hanging, alignment: definition.alignment,
      markerPrefix, markerSuffix, customMarker,
    });
  }

  const resultDoc = new DOMParser().parseFromString(html, "text/html");
  const resultItems = Array.from(resultDoc.body.querySelectorAll<HTMLElement>("li"));
  const byTarget = new Map(assignments.map(assignment => [assignment.targetIndex, assignment]));
  for (const assignment of assignments) {
    const target = resultItems[assignment.targetIndex];
    if (!target) continue;
    target.setAttribute("data-writer-numbering-restored", "true");
    target.setAttribute("data-writer-numbering-level", String(assignment.level));
    target.setAttribute("data-writer-numbering-format", assignment.format);
    if (assignment.marker) target.setAttribute("data-writer-numbering-marker", assignment.marker);
    if (assignment.sourceMarker) target.setAttribute("data-writer-numbering-source-marker", assignment.sourceMarker);
    if (assignment.markerFont) target.setAttribute("data-writer-numbering-font-family", assignment.markerFont);
    if (assignment.indentLeft > 0) target.setAttribute("data-writer-numbering-indent-left-twips", String(assignment.indentLeft));
    if (assignment.hanging > 0) target.setAttribute("data-writer-numbering-hanging-twips", String(assignment.hanging));
    if (assignment.alignment) target.setAttribute("data-writer-numbering-alignment", assignment.alignment);
    if (assignment.customMarker) {
      target.setAttribute("data-writer-numbering-marker-render", "custom");
      target.setAttribute("data-writer-numbering-marker-prefix", assignment.markerPrefix);
      target.setAttribute("data-writer-numbering-marker-suffix", assignment.markerSuffix);
    }
  }
  const lists = Array.from(resultDoc.body.querySelectorAll<HTMLOListElement | HTMLUListElement>("ol,ul"));
  for (const list of lists) {
    const directItems = Array.from(list.children).filter((item): item is HTMLElement => item.tagName === "LI");
    const mapped = directItems
      .map(item => byTarget.get(resultItems.indexOf(item)))
      .filter((entry): entry is typeof assignments[number] => Boolean(entry));
    if (!mapped.length) continue;
    const formats = new Set(mapped.map(entry => entry.format));
    const levelsInList = new Set(mapped.map(entry => entry.level));
    if (formats.size !== 1 || levelsInList.size !== 1 || mapped.length !== directItems.length) continue;
    const first = mapped[0]!;
    const parentItem = list.parentElement?.closest<HTMLElement>("li[data-writer-numbering-indent-left-twips]");
    const parentIndent = Number(parentItem?.getAttribute("data-writer-numbering-indent-left-twips")) || 0;
    if (first.indentLeft > 0) {
      const indentDeltaTwips = Math.max(0, first.indentLeft - parentIndent);
      // padding-left est explicitement autorisé par le sanitizer HTML
      // de Writer ; padding-inline-start serait supprimé à l'import final.
      list.style.paddingLeft = `${indentDeltaTwips / 15}px`;
      list.setAttribute("data-writer-numbering-indent-left-twips", String(first.indentLeft));
      list.setAttribute("data-writer-numbering-hanging-twips", String(first.hanging));
      list.setAttribute("data-writer-numbering-alignment", first.alignment);
    }
    if (first.format === "bullet" && list.tagName === "UL") {
      const glyph = first.marker.trim();
      const bulletStyle = /▪|■|▣|◼/.test(glyph) ? "square"
        : /○|◦|o|●/i.test(glyph) ? "circle" : "disc";
      list.style.listStyleType = bulletStyle;
      list.setAttribute("data-writer-numbering-format", "bullet");
      list.setAttribute("data-writer-numbering-marker", glyph || "•");
    } else if (list.tagName === "OL" && first.format !== "bullet") {
      list.setAttribute("data-writer-numbering-format", first.format);
      // Garder le type natif pour la sémantique/accessibilité ; le CSS ne
      // masque que le marqueur visuel lorsqu'un marqueur WPS custom est rendu.
      list.setAttribute("type", first.format === "decimalZero" ? "1" : first.format);
      if (first.start !== 1) list.setAttribute("start", String(first.start));
    }
  }
  return resultDoc.body.innerHTML;
}

export async function restoreDocxPageBreaks(html: string, buffer: ArrayBuffer): Promise<string> {
  const zip = await loadDocxZip(buffer);
  const documentFile = zip.file("word/document.xml");
  if (!documentFile) return html;
  const xml = new DOMParser().parseFromString(await documentFile.async("string"), "application/xml");
  if (xml.querySelector("parsererror")) throw new Error("Import Word interrompu : le XML des sauts de page et des sections est illisible.");

// pageBreakBefore peut être défini directement sur le paragraphe ou hérité
  // d'un style Word (y compris une chaîne basedOn et le style Normal par défaut).
  // Résoudre cette propriété ici évite de perdre les sauts éditoriaux des DOCX
  // dont la mise en page s'appuie sur des styles plutôt que sur du format direct.
  const stylesPart = zip.file("word/styles.xml");
  const stylesXml = stylesPart
    ? new DOMParser().parseFromString(await stylesPart.async("string"), "application/xml")
    : null;
  if (stylesXml?.querySelector("parsererror")) throw new Error("Import Word interrompu : les styles de paragraphe sont illisibles.");
  const paragraphStyles = new Map<string, Element>();
  let defaultParagraphStyle = "";
  Array.from(stylesXml?.getElementsByTagNameNS("*", "style") || []).forEach(style => {
    if ((getAttributeByLocalName(style, "type") || "") !== "paragraph") return;
    const id = getAttributeByLocalName(style, "styleId");
    if (!id) return;
    paragraphStyles.set(id, style);
    if (getAttributeByLocalName(style, "default") === "1") defaultParagraphStyle = id;
  });
  const readOnOff = (node: Element | undefined): boolean | undefined => {
    if (!node) return undefined;
    const value = (getAttributeByLocalName(node, "val") || "").toLowerCase();
    return !["0", "false", "off", "no"].includes(value);
  };
  const inheritedPageBreakBefore = (styleId: string): boolean | undefined => {
    let current = styleId || defaultParagraphStyle;
    const visited = new Set<string>();
    while (current && !visited.has(current)) {
visited.add(current);
const style = paragraphStyles.get(current);
if (!style) break;
const properties = Array.from(style.children).find(node => node.localName === "pPr");
const rule = properties
  ? Array.from(properties.children).find(node => node.localName === "pageBreakBefore")
  : undefined;
const value = readOnOff(rule);
if (value !== undefined) return value;
const basedOn = Array.from(style.children).find(node => node.localName === "basedOn");
current = getAttributeByLocalName(basedOn, "val") || "";
    }
    return undefined;
  };


  const normalize = (value: string) => value.replace(/[\u00a0\u200b\ufeff]/g, " ").replace(/\s+/g, " ").trim();
  // Mammoth ajoute le numéro d'appel dans une ancre, alors que
  // w:footnoteReference ne produit aucun w:t. L'exclure du rapprochement
  // évite de perdre les sauts de page/section des paragraphes avec notes.
  const readHtmlParagraphText = (paragraph: HTMLElement) => {
    const comparable = paragraph.cloneNode(true) as HTMLElement;
    comparable.querySelectorAll<HTMLAnchorElement>("a[href]").forEach(anchor => {
      const href = anchor.getAttribute("href") || "";
      const fragment = href.slice(href.lastIndexOf("#") + 1);
      let decoded = fragment;
      try { decoded = decodeURIComponent(fragment); } catch { /* fragment conservé */ }
      if (/^(?:footnote-(?:ref-)?|_ftn(?:ref)?|ftn(?:ref)?)-?\d+$/i.test(decoded.trim())) anchor.remove();
    });
    return comparable.textContent || "";
  };
  const readWordParagraphText = (paragraph: Element) => {
    let value = "";
    const visit = (node: Node) => {
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const element = node as Element;
      if (element.localName === "txbxContent" || element.localName === "txBody") return;
      if (element.localName === "t") { value += element.textContent || ""; return; }
      if (element.localName === "tab") { value += " "; return; }
      if (element.localName === "br" || element.localName === "cr") { value += "\n"; return; }
      if (["footnoteReference", "instrText", "delText", "lastRenderedPageBreak"].includes(element.localName)) return;
      Array.from(element.childNodes).forEach(visit);
    };
    Array.from(paragraph.childNodes).forEach(visit);
    return value;
  };
  const sourceParagraphs = Array.from(xml.getElementsByTagNameNS("*", "body")[0]?.getElementsByTagNameNS("*", "p") || [])
    // Les paragraphes des zones de texte flottantes ne font pas partie du flux
    // principal : ils sont restaurés comme formes natives plus loin. Les garder
    // ici peut consommer une correspondance HTML et décaler les vrais sauts Word.
    .filter(paragraph => {
      let parent: Element | null = paragraph.parentElement;
      while (parent && parent.localName !== "body") {
        if (parent.localName === "txbxContent") return false;
        parent = parent.parentElement;
      }
      return true;
    });
  const doc = new DOMParser().parseFromString(html, "text/html");
  const htmlParagraphs = Array.from(doc.body.querySelectorAll<HTMLElement>("p,h1,h2,h3,h4,h5,h6"));
  let cursor = 0;
  let lastMatchedTarget: HTMLElement | null = null;
  let pendingSectionBreak = false;
  let pendingSectionAtStart = false;
  let pendingExplicitBreak = false;
  let pendingSectionLayout: string | undefined;

  const addBreak = (paragraph: HTMLElement, position: "before" | "after", section = false, sectionLayout?: string) => {
    const sibling = position === "before" ? paragraph.previousElementSibling : paragraph.nextElementSibling;
    if (sibling?.classList.contains("page-break")) {
      if (section) {
        sibling.classList.add("section-break");
        sibling.setAttribute("data-section-break", "true");
        if (sectionLayout) sibling.setAttribute("data-section-layout", sectionLayout);
      }
      return;
    }
    const marker = doc.createElement("div");
    marker.className = section ? "page-break section-break" : "page-break";
    marker.setAttribute("data-imported-page-break", "true");
    if (section) marker.setAttribute("data-section-break", "true");
    if (sectionLayout) marker.setAttribute("data-section-layout", sectionLayout);
    paragraph.insertAdjacentElement(position === "before" ? "beforebegin" : "afterend", marker);
  };

  for (const source of sourceParagraphs) {
    const properties = Array.from(source.children).find(node => node.localName === "pPr");
    const pageBreakBeforeNode = properties
      ? Array.from(properties.children).find(node => node.localName === "pageBreakBefore")
      : undefined;
    const directPageBreakBefore = readOnOff(pageBreakBeforeNode);
    const paragraphStyle = properties
      ? Array.from(properties.children).find(node => node.localName === "pStyle")
      : undefined;
    const styleId = getAttributeByLocalName(paragraphStyle, "val") || "";
    // Une propriété directe explicite (y compris val="0") remplace toujours
    // l'héritage du style. En son absence, parcourir basedOn jusqu'au style de base.
    const pageBreakBefore = directPageBreakBefore
      ?? inheritedPageBreakBefore(styleId)
      ?? false;
    const sectionProperties = properties?.getElementsByTagNameNS("*", "sectPr")[0];
    const sectionType = sectionProperties?.getElementsByTagNameNS("*", "type")[0];
    const sectionTypeValue = getAttributeByLocalName(sectionType, "val") || sectionType?.getAttribute("w:val") || "nextPage";
    // Une section continue change la mise en page sans démarrer une nouvelle page.
    const sectionBreak = Boolean(sectionProperties);
    const sectionLayout = sectionProperties ? (() => {
      const read = (node: Element | undefined, name: string) => getAttributeByLocalName(node, name) || "";
      const pageSize = sectionProperties.getElementsByTagNameNS("*", "pgSz")[0];
      const margins = sectionProperties.getElementsByTagNameNS("*", "pgMar")[0];
      const columns = sectionProperties.getElementsByTagNameNS("*", "cols")[0];
      return JSON.stringify({
        type: ["nextPage", "oddPage", "evenPage", "continuous"].includes(sectionTypeValue) ? sectionTypeValue : "nextPage",
        width: read(pageSize, "w"), height: read(pageSize, "h"), orientation: read(pageSize, "orient"),
        top: read(margins, "top"), right: read(margins, "right"), bottom: read(margins, "bottom"), left: read(margins, "left"),
        header: read(margins, "header"), footer: read(margins, "footer"), gutter: read(margins, "gutter"),
        columns: read(columns, "num"), columnSpace: read(columns, "space"), columnSeparator: read(columns, "sep"),
        columnEqualWidth: read(columns, "equalWidth"),
        columnDefinitions: columns ? Array.from(columns.children)
          .filter(column => column.localName === "col")
          .map(column => ({
            width: getAttributeByLocalName(column, "w") || "",
            space: getAttributeByLocalName(column, "space") || "",
          })) : [],
        titlePage: Boolean(sectionProperties.getElementsByTagNameNS("*", "titlePg").length),
      });
    })() : undefined;
    const isInsideTextBox = (node: Element) => {
      let parent: Element | null = node.parentElement;
      while (parent && parent !== source) {
        if (parent.localName === "txbxContent") return true;
        parent = parent.parentElement;
      }
      return false;
    };
    // Le texte des zones flottantes appartient à la forme, jamais au texte du
    // paragraphe porteur : l’inclure fausse la correspondance avec Mammoth.
    const text = normalize(readWordParagraphText(source));
    const explicitBreak = Array.from(source.getElementsByTagNameNS("*", "br"))
      .filter(node => !isInsideTextBox(node))
      .some(node => (getAttributeByLocalName(node, "type") || node.getAttribute("w:type")) === "page");

    // Un saut de section ou un saut de page explicite peut occuper à lui seul
    // un paragraphe Word vide. Ne pas le perdre : il sépare la dernière ligne
    // reconnue de la suivante, sans confondre le contenu des formes flottantes.
    if (!text) {
      if (sectionBreak) {
        if (lastMatchedTarget) addBreak(lastMatchedTarget, "after", true, sectionLayout);
        else { pendingSectionBreak = true; pendingSectionAtStart = true; pendingSectionLayout = sectionLayout; }
      } else if (explicitBreak) {
        if (lastMatchedTarget) addBreak(lastMatchedTarget, "after");
        else pendingExplicitBreak = true;
      }
      continue;
    }

    let matchedIndex = -1;
    for (let index = cursor; index < htmlParagraphs.length; index++) {
      if (normalize(readHtmlParagraphText(htmlParagraphs[index]!)) === text) {
        matchedIndex = index;
        break;
      }
    }
    if (matchedIndex < 0) {
      // La conversion du contenu reste prioritaire : une différence de texte
      // Mammoth/OOXML ne doit pas annuler tout l'import pour une frontière
      // éditoriale facultative. Reporter le saut sur le prochain paragraphe
      // reconnu conserve l'ordre sans fabriquer une page blanche au début.
      if (sectionBreak) {
        pendingSectionBreak = true;
        pendingSectionAtStart = lastMatchedTarget === null;
        pendingSectionLayout = sectionLayout;
      } else if ((pageBreakBefore || explicitBreak) && lastMatchedTarget) {
        pendingExplicitBreak = true;
      }
      continue;
    }
    const target = htmlParagraphs[matchedIndex];
    if (!target) continue;
    cursor = matchedIndex + 1;
    const isFirstMatchedParagraph = lastMatchedTarget === null;
    lastMatchedTarget = target;

    const widowNode = properties?.getElementsByTagNameNS("*", "widowControl")[0];
    const widowValue = getAttributeByLocalName(widowNode, "val") || widowNode?.getAttribute("w:val");
    if (widowNode && (widowValue === "0" || widowValue === "false")) target.setAttribute("data-widow-control", "false");
    const tabNode = properties?.getElementsByTagNameNS("*", "tabs")[0]?.getElementsByTagNameNS("*", "tab")[0];
    const tabPosition = Number(getAttributeByLocalName(tabNode, "pos") || tabNode?.getAttribute("w:pos"));
    if (Number.isFinite(tabPosition) && tabPosition > 0) target.setAttribute("data-tab-size", `${Math.round((tabPosition / 567) * 100) / 100}cm`);
    // lastRenderedPageBreak est uniquement une trace du dernier calcul de pagination
    // effectué par Word. Ce n'est pas un saut éditorial : l'importer comme saut fixe
    // fige une ancienne mise en page et provoque des pages blanches après changement
    // de format, de police ou d'éditeur. Seuls les sauts explicites sont restaurés.
    if (pendingSectionBreak) {
      if (!pendingSectionAtStart) {
        addBreak(target, "before", true, pendingSectionLayout);
      } else {
        // Une propriété sectPr portée par un paragraphe vide avant le premier
        // contenu décrit la section initiale, pas une page blanche à insérer.
        // Le marqueur sera consommé par structureDocxSectionPages sans finir
        // la première feuille, tout en avançant vers les réglages de section.
        const marker = doc.createElement("div");
        marker.className = "page-break section-break";
        marker.setAttribute("data-section-break", "true");
        marker.setAttribute("data-section-start", "true");
        if (pendingSectionLayout) marker.setAttribute("data-section-layout", pendingSectionLayout);
        target.insertAdjacentElement("beforebegin", marker);
      }
      pendingSectionBreak = false;
      pendingSectionAtStart = false;
      pendingSectionLayout = undefined;
    }
    if (pendingExplicitBreak) {
      addBreak(target, "before");
      pendingExplicitBreak = false;
    }
    // Un pageBreakBefore sur le tout premier paragraphe ne doit pas fabriquer
    // une feuille vide : il n'existe aucune page précédente à quitter.
    if (pageBreakBefore && !isFirstMatchedParagraph) addBreak(target, "before");
    if (explicitBreak || sectionBreak) addBreak(target, "after", sectionBreak, sectionBreak ? sectionLayout : undefined);
  }

  // Si le seul paragraphe Word portant sectPr n'a pas pu être rapproché
  // du HTML Mammoth, le marqueur de section initial ne doit pas disparaître.
  // L'attacher avant le premier paragraphe converti conserve les réglages de
  // section sans créer une page vide ni sacrifier le contenu importé.
  if (pendingSectionBreak && pendingSectionAtStart) {
    const marker = doc.createElement("div");
    marker.className = "page-break section-break";
    marker.setAttribute("data-section-break", "true");
    marker.setAttribute("data-section-start", "true");
    if (pendingSectionLayout) marker.setAttribute("data-section-layout", pendingSectionLayout);
    const firstParagraph = htmlParagraphs[0];
    if (firstParagraph?.parentNode) firstParagraph.parentNode.insertBefore(marker, firstParagraph);
    else doc.body.appendChild(marker);
  }

  return doc.body.innerHTML;
}

/** Restaure les dimensions physiques des images DOCX à partir du DrawingML.
 * Mammoth conserve le contenu des images mais omet parfois leurs dimensions Word.
 * On réapplique la largeur enregistrée en EMU, sans forcer la hauteur : le ratio
 * natif est ainsi conservé et l'image reste limitée à la largeur de la page.
 */
export async function restoreDocxImageDimensions(html: string, buffer: ArrayBuffer): Promise<string> {
  const zip = await loadDocxZip(buffer);
  const documentFile = zip.file("word/document.xml");
  if (!documentFile) throw new Error("Import Word interrompu : word/document.xml est absent pendant la restauration des images.");
  const xml = new DOMParser().parseFromString(await documentFile.async("string"), "application/xml");
  if (xml.querySelector("parsererror")) throw new Error("Import Word interrompu : le XML des dimensions et positions des images est illisible.");
  const extents = Array.from(xml.getElementsByTagNameNS("*", "extent")).filter(extent => {
    const parent = extent.parentElement;
    if (!parent || parent.getElementsByTagNameNS("*", "blip").length === 0) return false;
    // Mammoth ne restitue pas nécessairement les images des zones de texte
    // comme des images du flux principal. Les compter ici décale les dimensions
    // appliquées aux images ordinaires qui suivent dans le HTML importé.
    let ancestor: Element | null = parent;
    while (ancestor && ancestor !== xml.documentElement) {
      if (ancestor.localName === "txbxContent" || ancestor.localName === "txBody") return false;
      ancestor = ancestor.parentElement;
    }
    return true;
  });
  if (!extents.length) return html;
  const dimensions = extents.map(extent => {
    const cx = Number(extent.getAttribute("cx"));
    const cy = Number(extent.getAttribute("cy"));
    if (!(cx > 0 && cy > 0)) return null;
    const drawing = extent.parentElement;
    const transform = drawing?.getElementsByTagNameNS("*", "xfrm")[0];
    const rawRotation = Number(transform?.getAttribute("rot"));
    const rotation = Number.isFinite(rawRotation) ? ((rawRotation / 60000) % 360 + 360) % 360 : 0;
    const blipFill = drawing?.getElementsByTagNameNS("*", "blipFill")[0];
    const sourceCrop = blipFill?.getElementsByTagNameNS("*", "srcRect")[0];
    const cropValue = (name: string) => {
      const raw = Number(sourceCrop?.getAttribute(name) || 0);
      return Number.isFinite(raw) ? Math.max(0, Math.min(90, raw / 1000)) : 0;
    };
    const crop = [cropValue("t"), cropValue("r"), cropValue("b"), cropValue("l")];
    const anchor = extent.parentElement?.localName === "anchor" ? extent.parentElement : null;
    const positionNode = (axis: "H" | "V") =>
      Array.from(anchor?.children ?? []).find(child => child.localName === "position" + axis) ?? null;
    const readPosition = (axis: "H" | "V") => {
      const node = positionNode(axis);
      const align = Array.from(node?.children ?? []).find(child => child.localName === "align")?.textContent?.trim();
      const relativeFrom = node?.getAttribute("relativeFrom") || "";
      const relativeAlignment = relativeFrom === "leftMargin" ? "left"
        : relativeFrom === "rightMargin" ? "right" : relativeFrom === "center" ? "center" : "";
      const offset = Array.from(node?.children ?? []).find(child => child.localName === "posOffset")?.textContent?.trim();
      const emu = Number(offset);
      return {
        align: ["left", "right", "center"].includes(align || "") ? align || "" : relativeAlignment,
        offset: Number.isFinite(emu) ? Math.round(emu / 9525) : 0,
      };
    };
    const horizontal = readPosition("H");
    const vertical = readPosition("V");
    const wrapNode = Array.from(anchor?.children ?? []).find(child => /^wrap/.test(child.localName));
    const wrap = wrapNode?.localName === "wrapSquare" ? "square"
      : wrapNode?.localName === "wrapTight" ? "tight"
      : wrapNode?.localName === "wrapThrough" ? "through"
      : wrapNode?.localName === "wrapTopAndBottom" ? "top-bottom" : "inline";
    const behind = anchor?.getAttribute("behindDoc") === "1";
    return {
      width: Math.max(1, Math.round(cx / 9525)),
      height: Math.max(1, Math.round(cy / 9525)),
      rotation,
      crop,
      position: anchor ? (horizontal.align || (horizontal.offset ? "left" : "inline")) : "inline",
      wrap,
      offsetX: horizontal.offset,
      offsetY: vertical.offset,
      layer: behind ? "back" : "front",
    };
  });
  const doc = new DOMParser().parseFromString(html, "text/html");
  const images = Array.from(doc.querySelectorAll<HTMLImageElement>("img"));
  images.forEach((image, index) => {
    const size = dimensions[index];
    if (!size) return;
    // Conserver les deux dimensions DrawingML : le moteur de page ajuste ensuite
    // uniformément le cadre à la surface disponible sans perdre sa géométrie.
    image.setAttribute("width", String(size.width));
    image.setAttribute("height", String(size.height));
    image.setAttribute("data-writer-rotation", String(size.rotation));
    image.setAttribute("data-writer-crop", size.crop.join(","));
    image.setAttribute("data-writer-position", size.position);
    image.setAttribute("data-writer-wrap", size.wrap);
    image.setAttribute("data-writer-offset-x", String(size.offsetX));
    image.setAttribute("data-writer-offset-y", String(size.offsetY));
    image.setAttribute("data-writer-layer", size.layer);
    image.style.maxWidth = "100%";
    image.style.height = "";
    if (size.rotation) image.style.transform = `rotate(${size.rotation}deg)`;
  });
  return doc.body.innerHTML;
}
/** Restaure les formes Word qui contiennent une zone de texte DrawingML. */
export async function restoreDocxTextBoxes(html: string, buffer: ArrayBuffer): Promise<string> {
  const zip = await loadDocxZip(buffer);
  const part = zip.file("word/document.xml");
  if (!part) throw new Error("Import Word interrompu : word/document.xml est absent pendant la restauration des formes.");
  const xml = new DOMParser().parseFromString(await part.async("string"), "application/xml");
  if (xml.querySelector("parsererror")) {
    throw new Error("Import Word interrompu : le XML source des formes est illisible.");
  }
  const body = xml.getElementsByTagNameNS("*", "body")[0];
  if (!body) throw new Error("Import Word interrompu : le corps OOXML est absent pendant la restauration des formes.");
  const doc = new DOMParser().parseFromString(html, "text/html");
  const htmlParagraphs = Array.from(doc.body.querySelectorAll<HTMLElement>("p,h1,h2,h3,h4,h5,h6"));
  const normalize = (value: string) => value.replace(/[\u00a0\u200b\ufeff]/g, " ").replace(/\s+/g, " ").trim();
  const sourceParagraphs = Array.from(body.getElementsByTagNameNS("*", "p"));
  let inserted = 0;
  sourceParagraphs.forEach((sourceParagraph, sourceIndex) => {
    for (const shape of Array.from(sourceParagraph.getElementsByTagNameNS("*", "wsp"))) {
      // Word 2010+ encode le texte des formes DrawingML dans wps:txBody ;
      // les anciens documents peuvent encore utiliser w:txbxContent.
      // Lire les deux structures évite de restaurer la forme en perdant son texte.
      const textBox = shape.getElementsByTagNameNS("*", "txbxContent")[0]
        || shape.getElementsByTagNameNS("*", "txBody")[0];
      const textParagraphs = textBox ? Array.from(textBox.getElementsByTagNameNS("*", "p")) : [];
      // Lire les nœuds dans leur ordre OOXML : concaténer uniquement les <t>
      // supprimait les retours internes (<a:br>/<w:br>) et les tabulations.
      // Ne pas trim() : les espaces significatifs et les lignes vides font partie du texte.
      const readShapeParagraph = (paragraph: Element): string => {
        const parts: string[] = [];
        const visit = (node: Node) => {
          if (node.nodeType !== Node.ELEMENT_NODE) return;
          const element = node as Element;
          if (element.localName === "t") {
            parts.push(element.textContent || "");
            return;
          }
          // WordprocessingML peut encoder un saut manuel avec <w:cr/>,
          // tandis que DrawingML utilise <a:br/>. Les deux sont des retours
          // visibles et doivent produire le même caractère dans Writer.
          if (element.localName === "br" || element.localName === "cr") {
            parts.push("\n");
            return;
          }
          if (element.localName === "tab") {
            parts.push("\t");
            return;
          }
          Array.from(element.childNodes).forEach(visit);
        };
        Array.from(paragraph.childNodes).forEach(visit);
        return parts.join("");
      };
      const text = textParagraphs.map(readShapeParagraph).join("\n");
      // Conserver les styles de chaque run OOXML : une zone de texte peut
      // mélanger plusieurs polices, couleurs et emphases dans un même paragraphe.
      const textRuns: Array<{text:string;fontFamily?:string;fontSize?:number;color?:string;bold?:boolean;italic?:boolean;underline?:boolean}> = [];
      const appendStyledText = (value:string, properties:Element|null) => {
        if (!value) return;
        const children = Array.from(properties?.children || []);
        const fonts = children.find(node => node.localName === "rFonts");
        const latin = children.find(node => node.localName === "latin");
        const fontFamily = getAttributeByLocalName(fonts || null,"ascii") || getAttributeByLocalName(fonts || null,"hAnsi")
          || getAttributeByLocalName(fonts || null,"cs") || latin?.getAttribute("typeface") || undefined;
        const wordSize = Number(getAttributeByLocalName(children.find(node => node.localName === "sz") || null,"val"));
        const drawingSize = Number(properties?.getAttribute("sz"));
        const fontSize = wordSize > 0 ? wordSize/1.5 : drawingSize > 0 ? drawingSize/75 : undefined;
        const wordColor = getAttributeByLocalName(children.find(node => node.localName === "color") || null,"val");
        const fill = children.find(node => node.localName === "solidFill");
        const drawingColor = getAttributeByLocalName(fill?.getElementsByTagNameNS("*","srgbClr")[0] || null,"val");
        const rawColor = wordColor || drawingColor;
        const color = /^[0-9a-f]{6}$/i.test(rawColor || "") ? "#"+rawColor : undefined;
        const flag = (name:string) => children.find(node => node.localName === name);
        const enabled = (name:string,node:Element|undefined) => node
          ? !["0","false","none"].includes(getAttributeByLocalName(node,"val") || "1")
          : ["1","true"].includes(properties?.getAttribute(name) || "");
        const run = {text:value,...(fontFamily?{fontFamily:fontFamily.slice(0,120)}:{}),
          ...(fontSize && Number.isFinite(fontSize)?{fontSize:Math.max(6,Math.min(96,fontSize))}:{}),
          ...(color?{color}:{}),...(enabled("b",flag("b"))?{bold:true}:{}),
          ...(enabled("i",flag("i"))?{italic:true}:{}),...(enabled("u",flag("u"))?{underline:true}:{})};
        const previous = textRuns[textRuns.length-1];
        if (previous && JSON.stringify({...previous,text:""}) === JSON.stringify({...run,text:""})) previous.text += value;
        else textRuns.push(run);
      };
      textParagraphs.forEach((paragraph, paragraphIndex) => {
        if (paragraphIndex) appendStyledText("\n",null);
        const visit = (node:Node, properties:Element|null) => {
          if (node.nodeType !== Node.ELEMENT_NODE) return;
          const element = node as Element;
          if (element.localName === "t") { appendStyledText(element.textContent || "",properties); return; }
          if (["br","cr"].includes(element.localName)) { appendStyledText("\n",properties); return; }
          if (element.localName === "tab") { appendStyledText("\t",properties); return; }
          Array.from(element.childNodes).forEach(child => visit(child,properties));
        };
        Array.from(paragraph.childNodes).forEach(child => {
          if (child.nodeType === Node.ELEMENT_NODE && ["r","fld"].includes((child as Element).localName)) {
            const properties = Array.from((child as Element).children).find(node => node.localName === "rPr") || null;
            Array.from(child.childNodes).forEach(part => visit(part,properties));
          } else visit(child,null);
        });
      });
      // Une forme Word peut être purement décorative et ne contenir aucune zone
      // de texte. Elle doit tout de même devenir un objet Writer éditable.
      const firstRunProperties = textParagraphs.map(paragraph => paragraph.getElementsByTagNameNS("*", "rPr")[0]).find(Boolean) || null;
      const runPropertyChildren = Array.from(firstRunProperties?.children || []);
      const runFonts = runPropertyChildren.find(node => node.localName === "rFonts") || null;
      const drawingLatinFont = runPropertyChildren.find(node => node.localName === "latin") || null;
      const textFontFamily = getAttributeByLocalName(runFonts, "ascii")
        || getAttributeByLocalName(runFonts, "hAnsi")
        || getAttributeByLocalName(runFonts, "cs")
        || drawingLatinFont?.getAttribute("typeface")
        || "Arial";
      const wordHalfPoints = Number(getAttributeByLocalName(firstRunProperties?.getElementsByTagNameNS("*", "sz")[0], "val"));
      const drawingPoints = Number(firstRunProperties?.getAttribute("sz"));
      const textSize = Number.isFinite(wordHalfPoints) && wordHalfPoints > 0
        ? Math.max(8, Math.min(32, wordHalfPoints / 1.5))
        : Number.isFinite(drawingPoints) && drawingPoints > 0
          ? Math.max(8, Math.min(32, drawingPoints / 75))
          : 12;
      const wordColor = getAttributeByLocalName(firstRunProperties?.getElementsByTagNameNS("*", "color")[0], "val");
      const drawingColor = getAttributeByLocalName(firstRunProperties?.getElementsByTagNameNS("*", "srgbClr")[0], "val");
      const textColor = /^([0-9a-f]{6})$/i.test(wordColor || drawingColor || "")
        ? "#" + (wordColor || drawingColor)
        : "#172033";
      const paragraphAlignment = getAttributeByLocalName(textParagraphs[0]?.getElementsByTagNameNS("*", "jc")[0], "val")
        || textParagraphs[0]?.getElementsByTagNameNS("*", "pPr")[0]?.getAttribute("algn");
      // WordprocessingML utilise left/right ; DrawingML utilise l/r/ctr/just.
      const normalizedParagraphAlignment = (paragraphAlignment || "").toLowerCase();
      const textAlign = ["left", "start", "l"].includes(normalizedParagraphAlignment)
        ? "left" : ["right", "end", "r"].includes(normalizedParagraphAlignment) ? "right" : "center";
      const properties = shape.getElementsByTagNameNS("*", "spPr")[0];
      const transform = properties?.getElementsByTagNameNS("*", "xfrm")[0];
      const extent = transform?.getElementsByTagNameNS("*", "ext")[0] || properties?.getElementsByTagNameNS("*", "ext")[0];
      const emuToPx = (value: string | null, fallback: number) => {
        const numeric = Number(value);
        return Number.isFinite(numeric) && numeric > 0 ? Math.max(24, Math.min(1200, Math.round(numeric / 9525))) : fallback;
      };
      const width = emuToPx(extent?.getAttribute("cx") || null, 240);
      const height = emuToPx(extent?.getAttribute("cy") || null, 150);
      const preset = properties?.getElementsByTagNameNS("*", "prstGeom")[0]?.getAttribute("prst") || "rect";
      const presetNames: Record<string, string> = { rect:"Rectangle", roundRect:"Rectangle arrondi", ellipse:"Cercle", triangle:"Triangle", rtTriangle:"Triangle", diamond:"Losange", hexagon:"Hexagone", pentagon:"Pentagone", parallelogram:"Parallélogramme", trapezoid:"Trapèze", leftArrow:"Flèche vers la gauche", rightArrow:"Flèche", upArrow:"Flèche vers le haut", downArrow:"Flèche vers le bas", heart:"Cœur" };
      const fillColor = getAttributeByLocalName(properties?.getElementsByTagNameNS("*", "solidFill")[0]?.getElementsByTagNameNS("*", "srgbClr")[0], "val");
      const lineNode = properties?.getElementsByTagNameNS("*", "ln")[0];
      const strokeColor = getAttributeByLocalName(lineNode?.getElementsByTagNameNS("*", "solidFill")[0]?.getElementsByTagNameNS("*", "srgbClr")[0], "val");
      const rawRotation = Number(transform?.getAttribute("rot") || 0);
      const rotation = Number.isFinite(rawRotation) ? Math.round(rawRotation / 60000) : 0;
      const anchor = sourceParagraph.getElementsByTagNameNS("*", "anchor")[0];
      const offset = (axis: "H" | "V") => {
        const position = Array.from(anchor?.children || []).find(node => node.localName === "position" + axis);
        const raw = Array.from(position?.children || []).find(node => node.localName === "posOffset")?.textContent || "0";
        const value = Number(raw);
        return Number.isFinite(value) ? Math.max(-1200, Math.min(1200, Math.round(value / 9525))) : 0;
      };
      const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("data-bersa-vector-shape", "true");
      svg.setAttribute("data-bersa-shape", presetNames[preset] || "Rectangle");
      svg.setAttribute("width", String(width)); svg.setAttribute("height", String(height));
      svg.setAttribute("data-bersa-text", text);
      svg.setAttribute("data-bersa-text-size", String(textSize)); svg.setAttribute("data-bersa-text-color", textColor);
      svg.setAttribute("data-bersa-text-font-family", textFontFamily.slice(0, 120));
      svg.setAttribute("data-bersa-text-align", textAlign);
      svg.setAttribute("data-bersa-fill", fillColor ? "#" + fillColor : "none");
      svg.setAttribute("data-bersa-stroke", strokeColor ? "#" + strokeColor : "#1e3a8a");
      svg.setAttribute("data-bersa-stroke-width", "1"); svg.setAttribute("data-bersa-rotation", String(rotation));
      svg.setAttribute("data-bersa-offset-x", String(offset("H"))); svg.setAttribute("data-bersa-offset-y", String(offset("V")));
      svg.setAttribute("data-bersa-shape-id", "docx-shape-" + sourceIndex + "-" + inserted);
      svg.setAttribute("aria-label", "Forme Word importée");
      if (textRuns.length) svg.setAttribute("data-bersa-text-runs", JSON.stringify(textRuns));
      const sourceText = normalize(Array.from(sourceParagraph.getElementsByTagNameNS("*", "t"))
        .filter(node => {
          let parent: Element | null = node.parentElement;
          while (parent && parent !== sourceParagraph) {
            if (parent.localName === "txbxContent" || parent.localName === "txBody") return false;
            parent = parent.parentElement;
          }
          return true;
        })
        .map(node => node.textContent || "").join(""));
      const target = sourceText ? htmlParagraphs.find(paragraph => normalize(paragraph.textContent || "") === sourceText)
        : htmlParagraphs[Math.min(sourceIndex, Math.max(0, htmlParagraphs.length - 1))];
      if (target) target.insertAdjacentElement("afterend", svg);
      else if (sourceIndex === 0 || htmlParagraphs.length === 0) doc.body.insertBefore(svg, doc.body.firstChild);
      else doc.body.appendChild(svg);
      inserted++;
    }
  });

  // Les anciens documents Word utilisent VML (w:pict/v:shape) au lieu de
  // DrawingML (wp:anchor/wps:wsp). Restaurer ces zones de texte séparément,
  // sans traiter les shapetype comme des formes visibles.
  let legacyInserted = 0;
  const cssLengthToPx = (raw: string | undefined, fallback: number) => {
    if (!raw) return fallback;
    const match = raw.trim().match(/^(-?[\d.]+)\s*(pt|px|in|cm|mm)?$/i);
    if (!match) return fallback;
    const amount = Number(match[1]);
    if (!Number.isFinite(amount)) return fallback;
    const unit = (match[2] || "pt").toLowerCase();
    const factor = unit === "pt" ? 96 / 72 : unit === "in" ? 96
      : unit === "cm" ? 96 / 2.54 : unit === "mm" ? 96 / 25.4 : 1;
    return Math.max(fallback === 0 ? -1200 : 24, Math.min(1200, Math.round(amount * factor)));
  };
  sourceParagraphs.forEach((sourceParagraph, sourceIndex) => {
    const legacyShapes = Array.from(sourceParagraph.getElementsByTagName("*"))
      .filter(shape =>
        /vml|schemas-microsoft-com:vml/i.test(shape.namespaceURI || "")
        && ["shape", "rect", "roundrect", "oval", "ellipse", "arc", "line", "polyline", "curve"].includes((shape.localName || "").toLowerCase()),
      );
    for (const legacyShape of legacyShapes) {
      const textBox = legacyShape.getElementsByTagNameNS("*", "textbox")[0];
      const textContent = textBox?.getElementsByTagNameNS("*", "txbxContent")[0] || null;
      const textParagraphs = textContent ? Array.from(textContent.getElementsByTagNameNS("*", "p")) : [];
      // VML ancien : conserver aussi les sauts manuels et tabulations Word.
      // Le parcours récursif respecte l'ordre XML et ne supprime pas les espaces.
      const readLegacyTextParagraph = (paragraph: Element): string => {
        const parts: string[] = [];
        const visit = (node: Node) => {
          if (node.nodeType !== Node.ELEMENT_NODE) return;
          const element = node as Element;
          if (element.localName === "t") {
            parts.push(element.textContent || "");
            return;
          }
          if (element.localName === "br" || element.localName === "cr") {
            parts.push("\n");
            return;
          }
          if (element.localName === "tab") {
            parts.push("\t");
            return;
          }
          Array.from(element.childNodes).forEach(visit);
        };
        Array.from(paragraph.childNodes).forEach(visit);
        return parts.join("");
      };
      const text = textParagraphs.map(readLegacyTextParagraph).join("\n");
      const style = legacyShape.getAttribute("style") || "";
      const css = new Map(Array.from(style.matchAll(/([\w-]+)\s*:\s*([^;]+)/g))
        .map(match => [match[1]!.toLowerCase(), match[2]!.trim()]));
      const width = cssLengthToPx(css.get("width"), 240);
      const height = cssLengthToPx(css.get("height"), 150);
      const marginX = cssLengthToPx(css.get("margin-left"), 0);
      const marginY = cssLengthToPx(css.get("margin-top"), 0);
      const rotationRaw = Number(css.get("rotation") || 0);
      const rotation = Number.isFinite(rotationRaw) ? Math.max(-360, Math.min(360, Math.round(rotationRaw))) : 0;
      const fill = legacyShape.getAttribute("fillcolor") || legacyShape.getAttribute("fill") || "none";
      const stroke = legacyShape.getAttribute("strokecolor") || "#1e3a8a";
      const textRun = textParagraphs.map(paragraph => paragraph.getElementsByTagNameNS("*", "rPr")[0]).find(Boolean) || null;
      const halfPoints = Number(getAttributeByLocalName(textRun?.getElementsByTagNameNS("*", "sz")[0], "val"));
      const textSize = Number.isFinite(halfPoints) && halfPoints > 0 ? Math.max(8, Math.min(32, halfPoints / 1.5)) : 12;
      const color = getAttributeByLocalName(textRun?.getElementsByTagNameNS("*", "color")[0], "val");
      const textColor = /^[0-9a-f]{6}$/i.test(color || "") ? "#" + color : "#172033";
      const jc = getAttributeByLocalName(textParagraphs[0]?.getElementsByTagNameNS("*", "jc")[0], "val");
      const textAlign = jc === "left" || jc === "start" ? "left" : jc === "right" || jc === "end" ? "right" : "center";
      const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("data-bersa-vector-shape", "true");
      const vmlKind = (legacyShape.localName || "").toLowerCase();
      const vmlShapeName = vmlKind === "oval" ? "Cercle"
        : vmlKind === "roundrect" ? "Rectangle arrondi"
          : vmlKind === "triangle" ? "Triangle" : "Rectangle";
      svg.setAttribute("data-bersa-shape", vmlShapeName);
      svg.setAttribute("width", String(width)); svg.setAttribute("height", String(height));
      svg.setAttribute("data-bersa-text", text);
      svg.setAttribute("data-bersa-text-size", String(textSize));
      svg.setAttribute("data-bersa-text-color", textColor);
      svg.setAttribute("data-bersa-text-align", textAlign);
      svg.setAttribute("data-bersa-fill", /^(none|transparent)$/i.test(fill) ? "none" : fill);
      svg.setAttribute("data-bersa-stroke", stroke);
      svg.setAttribute("data-bersa-rotation", String(rotation));
      svg.setAttribute("data-bersa-offset-x", String(marginX));
      svg.setAttribute("data-bersa-offset-y", String(marginY));
      svg.setAttribute("data-bersa-shape-id", "docx-vml-shape-" + sourceIndex + "-" + legacyInserted);
      svg.setAttribute("aria-label", "Forme Word VML importée");
      const sourceText = normalize(Array.from(sourceParagraph.getElementsByTagNameNS("*", "t"))
        .filter(node => !textContent?.contains(node))
        .map(node => node.textContent || "").join(""));
      const target = sourceText ? htmlParagraphs.find(paragraph => normalize(paragraph.textContent || "") === sourceText)
        : htmlParagraphs[Math.min(sourceIndex, Math.max(0, htmlParagraphs.length - 1))];
      if (target) target.insertAdjacentElement("afterend", svg);
      else if (sourceIndex === 0 || htmlParagraphs.length === 0) doc.body.insertBefore(svg, doc.body.firstChild);
      else doc.body.appendChild(svg);
      legacyInserted++;
    }
  });
  return inserted + legacyInserted ? doc.body.innerHTML : html;
}

/** Les variantes OOXML Word partagent le même conteneur ZIP et le même document WordprocessingML.
 * Les macros éventuelles des .docm/.dotm ne sont jamais exécutées pendant l'import.
 */
export function isOpenXmlWordFileName(name: string): boolean {
  return hasWriterImportExtension(name, WRITER_IMPORT_FORMATS.openXmlWord);
}


/** Lit le format physique et les marges du style de page ODT (OpenDocument). */
export async function readOdtLayout(buffer: ArrayBuffer): Promise<ImportedDocxLayout | undefined> {
  const zip = await loadDocxZip(buffer);
  const stylesFile = zip.file("styles.xml");
  const contentFile = zip.file("content.xml");
  if (!stylesFile && !contentFile) return undefined;
  const [stylesSource, contentSource] = await Promise.all([
    stylesFile ? stylesFile.async("string") : Promise.resolve(""),
    contentFile ? contentFile.async("string") : Promise.resolve(""),
  ]);
  const stylesDoc = stylesSource ? new DOMParser().parseFromString(stylesSource, "application/xml") : null;
  const contentDoc = contentSource ? new DOMParser().parseFromString(contentSource, "application/xml") : null;
  if (stylesDoc?.querySelector("parsererror") || contentDoc?.querySelector("parsererror")) {
    throw new Error("Le XML des styles ou de la mise en page ODT est illisible.");
  }
  const attr = (element: Element | null | undefined, name: string) =>
    Array.from(element?.attributes ?? []).find(attribute => attribute.localName === name)?.value || "";
  const masters = Array.from(stylesDoc?.getElementsByTagNameNS("*", "master-page") || []);
  // Standard est le style de page initial le plus courant. Ne pas choisir
  // simplement le premier master-page : certains ODT placent FirstPage avant.
  const master = masters.find(item => attr(item, "name").toLowerCase() === "standard") ?? masters[0];
  const layoutName = attr(master, "page-layout-name");
  const layouts = [
    ...Array.from(stylesDoc?.getElementsByTagNameNS("*", "page-layout") || []),
    ...Array.from(contentDoc?.getElementsByTagNameNS("*", "page-layout") || []),
  ];
  const layout = layouts.find(item => attr(item, "name") === layoutName) ?? layouts[0];
  const properties = layout?.getElementsByTagNameNS("*", "page-layout-properties")[0];
  if (!properties) return undefined;
  const toTwips = (raw: string): number | undefined => {
    if (!raw.trim()) return undefined;
    const match = raw.trim().match(/^([\d.]+)\s*(cm|mm|in|pt|px)$/i);
    if (!match) return undefined;
    const amount = Number(match[1]);
    const unit = match[2]!.toLowerCase();
    const factor = unit === "cm" ? 1440 / 2.54 : unit === "mm" ? 1440 / 25.4
      : unit === "in" ? 1440 : unit === "pt" ? 20 : 15;
    return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * factor) : undefined;
  };
  const width = toTwips(attr(properties, "page-width"));
  const height = toTwips(attr(properties, "page-height"));
  if (width == null || height == null || width <= 0 || height <= 0) return undefined;
  const settings = docxSectionLayoutToWriterSettings(JSON.stringify({
    width, height, orientation: width > height ? "landscape" : "portrait",
    left: toTwips(attr(properties, "margin-left")),
    right: toTwips(attr(properties, "margin-right")),
    top: toTwips(attr(properties, "margin-top")),
    bottom: toTwips(attr(properties, "margin-bottom")),
  }));
  if (!settings) return undefined;
  // OpenDocument stocke le fond de page sur page-layout-properties. Le lire
  // ici évite que l'importateur conserve les couleurs de paragraphes mais
  // perde la couleur réelle de la feuille.
  const backgroundColor = attr(properties, "background-color").trim();
  const pageColor = /^#[0-9a-f]{6}$/i.test(backgroundColor)
    ? backgroundColor.toLowerCase()
    : undefined;
  const headerNode = master?.getElementsByTagNameNS("*", "header")[0] ?? null;
  const footerNode = master?.getElementsByTagNameNS("*", "footer")[0] ?? null;
  const readOdtMarginText = (node: Element | null): string => {
    if (!node) return "";
    const clone = node.cloneNode(true) as Element;
    Array.from(clone.getElementsByTagNameNS("*", "page-number"))
      .concat(Array.from(clone.getElementsByTagNameNS("*", "page-count")))
      .forEach(field => field.remove());
    return Array.from(clone.getElementsByTagNameNS("*", "p"))
      .map(paragraph => (paragraph.textContent || "").replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("\n");
  };
  const headerText = readOdtMarginText(headerNode);
  const footerText = readOdtMarginText(footerNode);
  return {
    version: 2,
    ...settings,
    ...(pageColor ? { pageColor } : {}),
    ...(headerText ? { headerText } : {}),
    ...(footerText ? { footerText } : {}),
  } as ImportedDocxLayout;
}

/** Importation ODT native : conserve la structure textuelle et les styles
 * typographiques courants sans exécuter de contenu embarqué. */
async function readOdtHtml(buffer: ArrayBuffer): Promise<string> {
  const zip = await loadDocxZip(buffer);
  const contentFile = zip.file("content.xml");
  if (!contentFile) throw new Error("Fichier ODT invalide : content.xml est absent.");
  const contentXml = await contentFile.async("string");
  const doc = new DOMParser().parseFromString(contentXml, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("Le contenu XML du fichier ODT est illisible.");
  const stylesFile = zip.file("styles.xml");
  const stylesDoc = stylesFile
    ? new DOMParser().parseFromString(await stylesFile.async("string"), "application/xml")
    : null;
  const attr = (element: Element, name: string) => Array.from(element.attributes).find(attribute => attribute.localName === name)?.value || "";
  // Les images ODT sont des parties du paquet ZIP référencées depuis
  // draw:image. Les intégrer comme data URL les rend autonomes et éditables
  // dans Writer, sans dépendre d'un chemin temporaire du fichier source.
  for (const imageNode of Array.from(doc.getElementsByTagNameNS("*", "image"))) {
    const href = attr(imageNode, "href");
    if (!href || /^(?:https?:|data:|file:|\/\/)/i.test(href)) continue;
    const cleanPath = href.split(/[?#]/, 1)[0]!.replace(/^\.\//, "");
    const segments = cleanPath.split("/");
    if (!cleanPath || segments.some(segment => segment === ".." || !segment)) {
      throw new Error("Image ODT ignorée : chemin interne non valide.");
    }
    const imagePart = zip.file(cleanPath);
    if (!imagePart) throw new Error("Image ODT introuvable dans le paquet : " + cleanPath);
    const bytes = await imagePart.async("uint8array");
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
    }
    const extension = cleanPath.split(".").pop()?.toLowerCase() || "";
    const mime = extension === "jpg" || extension === "jpeg" ? "image/jpeg"
      : extension === "gif" ? "image/gif"
        : extension === "webp" ? "image/webp"
          : extension === "svg" ? "image/svg+xml" : "image/png";
    imageNode.setAttribute("data-writer-import-src", "data:" + mime + ";base64," + btoa(binary));
  }
  const styleMap = new Map<string, { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; color?: string; background?: string; fontSize?: string; fontFamily?: string }>();
  const paragraphStyleMap = new Map<string, { parent?: string; css: string }>();
  const listStyleMap = new Map<string, "ordered" | "unordered">();
  const listStyleElements = [
    ...Array.from(doc.getElementsByTagNameNS("*", "list-style")),
    ...Array.from(stylesDoc?.getElementsByTagNameNS("*", "list-style") || []),
  ];
  for (const listStyle of listStyleElements) {
    const name = attr(listStyle, "name");
    if (!name) continue;
    const levels = Array.from(listStyle.children).filter(child =>
      child.localName === "list-level-style-number" || child.localName === "list-level-style-bullet",
    );
    const firstLevel = levels[0];
    listStyleMap.set(name, firstLevel?.localName === "list-level-style-number" ? "ordered" : "unordered");
  }
  const styleElements = [
    ...Array.from(doc.getElementsByTagNameNS("*", "style")),
    ...Array.from(stylesDoc?.getElementsByTagNameNS("*", "style") || []),
  ];
  for (const style of styleElements) {
    const name = attr(style, "name");
    if (!name) continue;
    const textProps = style.getElementsByTagNameNS("*", "text-properties")[0];
    if (textProps) {
      const weight = attr(textProps, "font-weight");
      const fontStyle = attr(textProps, "font-style");
      const decoration = attr(textProps, "text-underline-style");
      const lineThrough = attr(textProps, "text-line-through-style");
      const color = attr(textProps, "color");
      const background = attr(textProps, "background-color");
      const fontSize = attr(textProps, "font-size");
      const fontFamily = attr(textProps, "font-name");
      styleMap.set(name, {
        bold: weight === "bold" || weight === "700",
        italic: fontStyle === "italic" || fontStyle === "oblique",
        underline: !!decoration && decoration !== "none",
        strike: !!lineThrough && lineThrough !== "none",
        ...(color ? { color } : {}),
        ...(background ? { background } : {}),
        ...(fontSize ? { fontSize } : {}),
        ...(fontFamily ? { fontFamily } : {}),
      });
    }
    const paragraphProps = style.getElementsByTagNameNS("*", "paragraph-properties")[0];
    const declarations: string[] = [];
    if (paragraphProps) {
      const cssProperties: Array<[string, string]> = [
        ["text-align", "text-align"], ["margin-left", "margin-left"],
        ["margin-right", "margin-right"], ["margin-top", "margin-top"],
        ["margin-bottom", "margin-bottom"], ["text-indent", "text-indent"],
        ["line-height", "line-height"], ["background-color", "background-color"],
      ];
      for (const [sourceName, cssName] of cssProperties) {
        const value = attr(paragraphProps, sourceName);
        if (value && !/[<>;]/.test(value)) declarations.push(cssName + ":" + value);
      }
      const breakBefore = attr(paragraphProps, "break-before");
      if (breakBefore === "page") declarations.push("break-before:page");
      const breakAfter = attr(paragraphProps, "break-after");
      if (breakAfter === "page") declarations.push("break-after:page");
    }
    // Conserver aussi les styles intermédiaires sans propriétés directes :
    // leur parent peut porter l'alignement ou les marges hérités.
    paragraphStyleMap.set(name, {
      ...(attr(style, "parent-style-name") ? { parent: attr(style, "parent-style-name") } : {}),
      css: declarations.join(";"),
    });
  }
  const paragraphCssFor = (name: string): string => {
    const visited = new Set<string>();
    const chain: string[] = [];
    let current: string | undefined = name;
    while (current && !visited.has(current)) {
      visited.add(current);
      chain.unshift(current);
      current = paragraphStyleMap.get(current)?.parent;
    }
    return chain.map(key => paragraphStyleMap.get(key)?.css || "").filter(Boolean).join(";");
  };
  const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  let odtFootnoteSequence = 0;
  let odtNoteBodyDepth = 0;
  const odtEndnotes: Array<{ id: string; citation: string; html: string; text: string }> = [];
  const inline = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return esc(node.nodeValue || "");
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const el = node as Element;
    const tag = el.localName;
    if (tag === "note") {
      // ODF stores both note classes in text:note. LibreOffice distinguishes
      // XML_ENDNOTE from XML_FOOTNOTE while sharing the import context.
      // Nested notes are deliberately ignored inside either note body.
      const noteClass = attr(el, "note-class");
      if (odtNoteBodyDepth > 0 || (noteClass !== "footnote" && noteClass !== "endnote")) return "";
      const noteBody = Array.from(el.children).find(child => child.localName === "note-body");
      if (!noteBody) return "";
      const sequence = ++odtFootnoteSequence;
      const citation = Array.from(el.children).find(child => child.localName === "note-citation")?.textContent?.trim() || String(sequence);
      odtNoteBodyDepth += 1;
      const noteHtml = renderBlocks(noteBody);
      odtNoteBodyDepth -= 1;
      const noteDoc = new DOMParser().parseFromString(noteHtml, "text/html");
      const noteText = (noteDoc.body.textContent || noteBody.textContent || "").trim();
      const identity = "odt-" + (attr(el, "id") || sequence) + "-" + sequence;
      if (noteClass === "endnote") {
        // Endnotes are collected at document end, not in the page footnote band.
        odtEndnotes.push({ id: identity, citation, html: noteHtml, text: noteText });
        return '<sup class="endnote-ref" id="endnote-ref-' + esc(identity) + '"><a href="#endnote-' +
          esc(identity) + '" aria-label="Aller à la note de fin ' + esc(citation) + '">' + esc(citation) + '</a></sup>';
      }
      const noteContent = odtHtmlToFootnoteContent(noteHtml);
      const contentAttribute = noteContent.length ? ' data-note-content="' + esc(JSON.stringify(noteContent)) + '"' : "";
      const number = /^\d+$/.test(citation) ? Number(citation) : sequence;
      return '<sup class="footnote-ref" id="fnref-' + esc(identity) + '" data-fn-id="' + esc(identity) +
        '" data-fn-num="' + number + '" data-fn-format="arabic" data-fn-start="1" data-fn-separator="solid" data-note="' +
        esc(noteText) + '"' + contentAttribute + '><a href="#fn-' + esc(identity) +
        '" class="footnote-link" aria-label="Aller à la note de bas de page ' + number + '">' + esc(citation) + '</a></sup>';
    }
    if (tag === "image") {
      const src = attr(el, "data-writer-import-src");
      const title = attr(el, "title");
      return src ? '<img src="' + esc(src) + '" alt="' + esc(title) + '" style="max-width:100%;height:auto">' : "";
    }
    if (tag === "s") {
      const count = Math.min(1000, Math.max(1, Number(attr(el, "c") || 1)));
      return "&nbsp;".repeat(count);
    }
    if (tag === "tab") return "&#9;";
    if (tag === "line-break") return "<br>";
    if (tag === "a") {
      const href = attr(el, "href") || "";
      const safeHref = /^(https?:|mailto:|tel:)/i.test(href) ? href : "";
      const content = Array.from(el.childNodes).map(inline).join("");
      return safeHref ? '<a href="' + esc(safeHref) + '">' + content + "</a>" : content;
    }
    const content = Array.from(el.childNodes).map(inline).join("");
    if (tag === "span") {
      const style = styleMap.get(attr(el, "style-name") || "");
      if (!style) return content;
      let result = content;
      if (style.bold) result = "<strong>" + result + "</strong>";
      if (style.italic) result = "<em>" + result + "</em>";
      if (style.underline) result = "<u>" + result + "</u>";
      if (style.strike) result = "<s>" + result + "</s>";
      const css = [
        style.color ? "color:" + style.color : "",
        style.background && style.background !== "transparent" ? "background-color:" + style.background : "",
        style.fontSize ? "font-size:" + style.fontSize : "",
        style.fontFamily ? "font-family:" + style.fontFamily : "",
      ].filter(Boolean).join(";");
      return css ? '<span style="' + esc(css) + '">' + result + "</span>" : result;
    }
    return content;
  };
  const renderBlocks = (parent: Element): string => Array.from(parent.children).map(el => {
    const tag = el.localName;
    if (tag === "p" || tag === "h") {
      const content = Array.from(el.childNodes).map(inline).join("");
      const paragraphStyle = paragraphCssFor(attr(el, "style-name"));
      const breakBefore = /(?:^|;)\s*break-before\s*:\s*page(?:;|$)/i.test(paragraphStyle);
      const breakAfter = /(?:^|;)\s*break-after\s*:\s*page(?:;|$)/i.test(paragraphStyle);
      const breakMarker = '<div class="page-break" data-imported-page-break="true"></div>';
      const styleAttribute = paragraphStyle ? ' style="' + esc(paragraphStyle) + '"' : "";
      const tagName = tag === "h"
        ? "h" + Math.min(6, Math.max(1, Number(attr(el, "outline-level") || 1)))
        : "p";
      const block = "<" + tagName + styleAttribute + ">" + content + "</" + tagName + ">";
      return (breakBefore ? breakMarker : "") + block + (breakAfter ? breakMarker : "");
    }
    if (tag === "list") {
      const items = Array.from(el.children).filter(child => child.localName === "list-item")
        .map(item => "<li>" + renderBlocks(item) + "</li>").join("");
      const listStyle = listStyleMap.get(attr(el, "style-name")) || "unordered";
      const tagName = listStyle === "ordered" ? "ol" : "ul";
      return "<" + tagName + ">" + items + "</" + tagName + ">";
    }
    if (tag === "table") return renderOdtTable(el);
    if (tag === "section") return renderBlocks(el);
    return "";
  }).join("");
  // Parcourir uniquement les lignes enfants de chaque groupe de lignes :
  // getElementsByTagNameNS sur la table entière réinjectait les lignes des
  // tableaux imbriqués dans la table parente et dupliquait leur contenu.
  const renderOdtTable = (table: Element): string => {
    const rows: string[] = [];
    const span = (cell: Element, name: string): number => {
      const value = Number(attr(cell, name));
      return Number.isSafeInteger(value) && value > 1 && value <= 1000 ? value : 1;
    };
    const collectRows = (container: Element): void => {
      for (const child of Array.from(container.children)) {
        if (child.localName === "table-row") {
          const cells = Array.from(child.children).filter(cell =>
            cell.localName === "table-cell" || cell.localName === "covered-table-cell",
          );
          const renderedCells = cells.map(cell => {
            if (cell.localName === "covered-table-cell") return "";
            const colspan = span(cell, "number-columns-spanned");
            const rowspan = span(cell, "number-rows-spanned");
            const attributes = (colspan > 1 ? ' colspan="' + colspan + '"' : "")
              + (rowspan > 1 ? ' rowspan="' + rowspan + '"' : "");
            const repeated = span(cell, "number-columns-repeated");
            const html = "<td" + attributes + ">" + renderBlocks(cell) + "</td>";
            return html.repeat(repeated);
          }).join("");
          const rowHtml = "<tr>" + renderedCells + "</tr>";
          rows.push(rowHtml.repeat(span(child, "number-rows-repeated")));
        } else if (child.localName === "table-header-rows" ||
                   child.localName === "table-rows" ||
                   child.localName === "table-row-group") {
          collectRows(child);
        }
      }
    };
    collectRows(table);
    return rows.length ? "<table><tbody>" + rows.join("") + "</tbody></table>" : "";
  };
  // Convert rendered ODT note-body blocks into the same structured paragraph
  // model used by DOCX footnotes, so Writer can edit the note without flattening it.
  const odtHtmlToFootnoteContent = (html: string): any[] => {
    const noteDoc = new DOMParser().parseFromString(html, "text/html");
    const parseInline = (parent: ParentNode, inherited: any[] = []): any[] => Array.from(parent.childNodes).flatMap(child => {
      if (child.nodeType === Node.TEXT_NODE) {
        const value = child.nodeValue || "";
        // Pretty-printed XML indentation is structural whitespace, not note text.
        if (!value || /^\s*[\r\n]\s*$/.test(value)) return [];
        return [{ type: "text", text: value, ...(inherited.length ? { marks: inherited } : {}) }];
      }
      if (child.nodeType !== Node.ELEMENT_NODE) return [];
      const element = child as HTMLElement;
      if (element.tagName === "BR") return [{ type: "hardBreak" }];
      const marks = [...inherited];
      const add = (type: string, attrs?: Record<string, unknown>) => marks.push({ type, ...(attrs ? { attrs } : {}) });
      if (element.tagName === "STRONG" || element.tagName === "B") add("bold");
      else if (element.tagName === "EM" || element.tagName === "I") add("italic");
      else if (element.tagName === "U") add("underline");
      else if (element.tagName === "S" || element.tagName === "DEL") add("strike");
      else if (element.tagName === "SUP") add("superscript");
      else if (element.tagName === "SUB") add("subscript");
      else if (element.tagName === "A" && /^(https?:\/\/|mailto:|tel:)/i.test(element.getAttribute("href") || "")) {
        add("link", { href: element.getAttribute("href") });
      } else if (element.tagName === "MARK" && /^#[0-9a-f]{6}$/i.test(element.style.backgroundColor || "")) {
        add("highlight", { color: element.style.backgroundColor });
      } else if (element.tagName === "SPAN") {
        const attrs: Record<string, unknown> = {};
        if (/^#[0-9a-f]{6}$/i.test(element.style.color || "")) attrs["color"] = element.style.color;
        if (/^[\w ,'-]{1,80}$/.test(element.style.fontFamily || "")) attrs["fontFamily"] = element.style.fontFamily;
        if (/^\d+(?:\.\d+)?(?:pt|px|em|rem)$/.test(element.style.fontSize || "")) attrs["fontSize"] = element.style.fontSize;
        if (Object.keys(attrs).length) add("textStyle", attrs);
      }
      return parseInline(element, marks);
    });
    const paragraphs = Array.from(noteDoc.body.querySelectorAll("p"));
    const sources = paragraphs.length ? paragraphs : (noteDoc.body.textContent?.trim() ? [noteDoc.body] : []);
    return sources.map(source => {
      const element = source as HTMLElement;
      const attrs: Record<string, unknown> = {};
      if (["left", "right", "center", "justify"].includes(element.style.textAlign)) attrs["textAlign"] = element.style.textAlign;
      if (/^\d+(?:\.\d+)?(?:pt|px)$/.test(element.style.fontSize || "")) attrs["fontSize"] = element.style.fontSize;
      if (/^[\w ,'-]{1,80}$/.test(element.style.fontFamily || "")) attrs["fontFamily"] = element.style.fontFamily;
      const content = parseInline(source);
      return { type: "paragraph", ...(Object.keys(attrs).length ? { attrs } : {}), content };
    });
  };
  const body = doc.getElementsByTagNameNS("*", "body")[0];
  const officeText = body ? Array.from(body.children).find(child => child.localName === "text") : null;
  const text = officeText ? renderBlocks(officeText) : body ? renderBlocks(body) : "";
  if (!text.replace(/<[^>]*>/g, "").trim()) throw new Error("Document ODT vide ou sans texte exploitable.");
  // Preserve ODF endnotes as a distinct document-end collection after parsing the main flow.
  const endnotesHtml = odtEndnotes.length
    ? '<section data-writer-endnotes="true" aria-label="Notes de fin"><h2>Notes de fin</h2><ol>' +
      odtEndnotes.map(note => {
        const target = '<span id="endnote-' + esc(note.id) + '" data-bookmark="endnote-' + esc(note.id) + '">';
        const bodyHtml = note.html
          ? note.html.replace(/<p(\s[^>]*)?>/i, match => match + target).replace(/<\/p>/i, "</span></p>")
          : "<p>" + target + esc(note.text) + "</span></p>";
        return '<li>' + bodyHtml + '<p><a href="#endnote-ref-' + esc(note.id) +
          '" aria-label="Retour à l’appel de note">↩</a></p></li>';
      }).join("") + '</ol></section>'
    : "";
  return sanitizeDocumentHtml(text + endnotesHtml);
}

/** Restaure les commentaires OOXML Word dans le HTML Mammoth sous forme de marques Writer. */
export async function restoreMammothComments(html: string, buffer: ArrayBuffer): Promise<string> {
  const zip = await loadDocxZip(buffer);
  const documentPart = zip.file("word/document.xml");
  const commentsPart = zip.file("word/comments.xml");
  if (!documentPart || !commentsPart) return html;

  const [documentXml, commentsXml] = await Promise.all([
    documentPart.async("string"),
    commentsPart.async("string"),
  ]);
  const documentDoc = new DOMParser().parseFromString(documentXml, "application/xml");
  const commentsDoc = new DOMParser().parseFromString(commentsXml, "application/xml");
  if (documentDoc.querySelector("parsererror") || commentsDoc.querySelector("parsererror")) {
    throw new Error("Les commentaires Word ne peuvent pas être restaurés : le XML source est illisible.");
  }

  const commentDetails = new Map<string, { author: string; text: string }>();
  for (const comment of Array.from(commentsDoc.getElementsByTagNameNS("*", "comment"))) {
    const id = getAttributeByLocalName(comment, "id") || comment.getAttribute("w:id");
    if (!id) continue;
    const author = getAttributeByLocalName(comment, "author") || comment.getAttribute("w:author") || "WPS";
    const text = Array.from(comment.getElementsByTagNameNS("*", "t")).map(node => node.textContent || "").join("");
    if (text.trim()) commentDetails.set(id, { author, text });
  }

  const ranges: Array<{ id: string; text: string }> = [];
  for (const paragraph of Array.from(documentDoc.getElementsByTagNameNS("*", "p"))) {
    const active = new Map<string, string>();
    const visit = (node: Node) => {
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const element = node as Element;
      if (element.localName === "commentRangeStart") {
        const id = getAttributeByLocalName(element, "id") || element.getAttribute("w:id");
        if (id) active.set(id, "");
        return;
      }
      if (element.localName === "commentRangeEnd") {
        const id = getAttributeByLocalName(element, "id") || element.getAttribute("w:id");
        if (id && active.has(id)) {
          ranges.push({ id, text: active.get(id) || "" });
          active.delete(id);
        }
        return;
      }
      if (element.localName === "t" || element.localName === "tab" || element.localName === "br") {
        const value = element.localName === "tab" ? "\t" : element.localName === "br" ? "\n" : element.textContent || "";
        for (const [id, current] of active) active.set(id, current + value);
        return;
      }
      Array.from(element.childNodes).forEach(visit);
    };
    Array.from(paragraph.childNodes).forEach(visit);
  }

  const doc = new DOMParser().parseFromString(html, "text/html");
  const blocks = Array.from(doc.body.querySelectorAll<HTMLElement>("p, li, h1, h2, h3, h4, h5, h6, td, th"));
  const nextOffset = new WeakMap<HTMLElement, number>();
  for (const rangeInfo of ranges) {
    const details = commentDetails.get(rangeInfo.id);
    const target = rangeInfo.text;
    if (!details || !target.trim()) continue;

    let inserted = false;
    for (const block of blocks) {
      const textNodes: Text[] = [];
      const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      let fullText = "";
      let current: Node | null;
      while ((current = walker.nextNode())) {
        const textNode = current as Text;
        textNodes.push(textNode);
        fullText += textNode.nodeValue || "";
      }
      const startIndex = fullText.indexOf(target, nextOffset.get(block) || 0);
      if (startIndex < 0) continue;

      const locate = (offset: number): { node: Text; offset: number } | null => {
        let consumed = 0;
        for (const textNode of textNodes) {
          const length = textNode.nodeValue?.length || 0;
          if (offset <= consumed + length) return { node: textNode, offset: offset - consumed };
          consumed += length;
        }
        return null;
      };
      const start = locate(startIndex);
      const end = locate(startIndex + target.length);
      if (!start || !end) continue;

      const selected = doc.createRange();
      selected.setStart(start.node, start.offset);
      selected.setEnd(end.node, end.offset);
      const marker = doc.createElement("span");
      marker.className = "bersa-comment";
      marker.setAttribute("data-comment", `${details.author} : ${details.text}`);
      marker.appendChild(selected.extractContents());
      selected.insertNode(marker);
      nextOffset.set(block, startIndex + target.length);
      inserted = true;
      break;
    }
    if (!inserted) continue;
  }
  return doc.body.innerHTML;
}

/**
 * Restaure les signets Word et les liens internes (notamment les entrées de
 * table des matières) après conversion Mammoth. Le texte et les styles restent
 * ceux du HTML converti ; cette passe ne réécrit que les cibles et destinations.
 */
export async function restoreDocxBookmarks(html: string, buffer: ArrayBuffer): Promise<string> {
  const zip = await loadDocxZip(buffer);
  const part = zip.file("word/document.xml");
  if (!part) throw new Error("Import Word interrompu : word/document.xml est absent pendant la restauration des signets.");
  const xml = new DOMParser().parseFromString(await part.async("string"), "application/xml");
  if (xml.querySelector("parsererror")) throw new Error("Import Word interrompu : le XML des signets est illisible.");
  const body = xml.getElementsByTagNameNS("*", "body")[0];
  if (!body) throw new Error("Import Word interrompu : le corps du document est absent pendant la restauration des signets.");

  const attr = (element: Element, name: string) => getAttributeByLocalName(element, name) || "";
  const normalize = (value: string) => value.replace(/[\u00a0\u200b\ufeff]/g, " ").replace(/\s+/g, " ").trim();
  const readText = (root: Element): string => {
    const parts: string[] = [];
    const visit = (node: Node) => {
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const element = node as Element;
      if (element.localName === "t") { parts.push(element.textContent || ""); return; }
      if (element.localName === "tab") { parts.push("\t"); return; }
      if (element.localName === "br" || element.localName === "cr") { parts.push("\n"); return; }
      if (element.localName === "noBreakHyphen") { parts.push("\u2011"); return; }
      if (element.localName === "softHyphen") { parts.push("\u00ad"); return; }
      if (["instrText", "delText", "lastRenderedPageBreak"].includes(element.localName)) return;
      Array.from(element.childNodes).forEach(visit);
    };
    Array.from(root.childNodes).forEach(visit);
    return parts.join("");
  };

  // Exclure aussi les paragraphes enveloppes qui contiennent une zone de texte :
  // sinon leur texte interne peut voler la correspondance du paragraphe principal
  // et attribuer un signet Word à la mauvaise cible (sommaire/référence croisée).
  const sourceParagraphs = getDocxMainBodyParagraphs(xml);
  const doc = new DOMParser().parseFromString(html, "text/html");
  const targets = Array.from(doc.body.querySelectorAll<HTMLElement>("p,h1,h2,h3,h4,h5,h6,li,td,th"))
    .filter(target => !["td", "th"].includes(target.tagName.toLowerCase())
      || !target.querySelector("p,h1,h2,h3,h4,h5,h6,li"));
  const used = new Set<number>();
  const mapped = new Map<Element, HTMLElement>();
  let cursor = 0;
  for (const source of sourceParagraphs) {
    const sourceText = normalize(readText(source));
    if (!sourceText) continue;
    let index = targets.findIndex((target, candidate) => candidate >= cursor
      && !used.has(candidate) && normalize(target.textContent || "") === sourceText);
    if (index < 0) index = targets.findIndex((target, candidate) => !used.has(candidate)
      && normalize(target.textContent || "") === sourceText);
    if (index < 0) continue;
    used.add(index);
    cursor = index + 1;
    mapped.set(source, targets[index]!);
  }

  const bookmarkTargets = new Map<string, string>();
  for (const source of sourceParagraphs) {
    const target = mapped.get(source);
    if (!target) continue;
    for (const bookmark of Array.from(source.getElementsByTagNameNS("*", "bookmarkStart"))) {
      const name = attr(bookmark, "name");
      if (!name || name.length > 240 || !/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(name)) continue;
      let targetId = target.id;
      if (!targetId) {
        targetId = name;
        const collision = doc.getElementById(targetId);
        if (collision && collision !== target) targetId = name + "-writer-" + (attr(bookmark, "id") || "target");
        target.id = targetId;
      }
      // Tiptap conserve les signets sous forme de marqueurs inline distincts.
      // Le premier signet conserve le contenu du bloc dans son marqueur pour
      // préserver le comportement historique ; les signets supplémentaires du
      // même paragraphe deviennent des ancres sœurs, jamais des spans imbriqués.
      const marker = doc.createElement("span");
      marker.setAttribute("data-bookmark", name);
      marker.id = targetId;
      target.removeAttribute("id");
      const firstBookmarkMarker = Array.from(target.children)
        .find(child => child.matches("span[data-bookmark]"));
      if (firstBookmarkMarker) {
        target.insertBefore(marker, firstBookmarkMarker);
      } else {
        while (target.firstChild) marker.appendChild(target.firstChild);
        target.appendChild(marker);
      }
      target.setAttribute("data-writer-bookmark", name);
      bookmarkTargets.set(name, targetId);
    }
  }

  const nextTextOffset = new WeakMap<HTMLElement, number>();
  for (const source of sourceParagraphs) {
    const target = mapped.get(source);
    if (!target) continue;
    for (const hyperlink of Array.from(source.getElementsByTagNameNS("*", "hyperlink"))) {
      const bookmark = attr(hyperlink, "anchor");
      const targetId = bookmarkTargets.get(bookmark);
      const linkText = readText(hyperlink);
      if (!targetId || !linkText) continue;
      const existing = Array.from(target.querySelectorAll<HTMLAnchorElement>("a"))
        .find(anchor => normalize(anchor.textContent || "") === normalize(linkText));
      if (existing) {
        existing.setAttribute("href", "#" + targetId);
        continue;
      }

      const textNodes: Text[] = [];
      const walker = doc.createTreeWalker(target, NodeFilter.SHOW_TEXT);
      let fullText = "";
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const textNode = node as Text;
        textNodes.push(textNode);
        fullText += textNode.data;
      }
      const startIndex = fullText.indexOf(linkText, nextTextOffset.get(target) || 0);
      if (startIndex < 0) continue;
      const locate = (offset: number): { node: Text; offset: number } | null => {
        let consumed = 0;
        for (const textNode of textNodes) {
          const length = textNode.data.length;
          if (offset <= consumed + length) return { node: textNode, offset: offset - consumed };
          consumed += length;
        }
        return null;
      };
      const start = locate(startIndex);
      const end = locate(startIndex + linkText.length);
      if (!start || !end) continue;
      const range = doc.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      const anchor = doc.createElement("a");
      anchor.setAttribute("href", "#" + targetId);
      anchor.appendChild(range.extractContents());
      range.insertNode(anchor);
      nextTextOffset.set(target, startIndex + linkText.length);
    }
  }
  // Les références croisées Word sont souvent des champs REF/NOTEREF/PAGEREF,
  // et non des éléments w:hyperlink. Leur résultat est déjà visible dans le HTML
  // Mammoth, mais sans lien vers le signet : reconstruire ce lien à partir du
  // code de champ et du résultat mis en cache dans le DOCX.
  const crossReferenceFields = (paragraph: Element) => {
    const fields: Array<{ instruction: string; result: string }> = [];
    const stack: Array<{ instruction: string; result: string; separated: boolean }> = [];
    const walk = (node: Node) => {
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const element = node as Element;
      if (element.localName === "fldSimple") {
        const instruction = attr(element, "instr");
        const match = instruction.match(/^\s*(?:REF|NOTEREF|PAGEREF)\s+([^\s\\]+)/i);
        if (match) {
          const result = readText(element).trim();
          if (result) fields.push({ instruction: match[0].trim(), result });
        }
        return;
      }
      if (element.localName === "fldChar") {
        const kind = attr(element, "fldCharType");
        if (kind === "begin") stack.push({ instruction: "", result: "", separated: false });
        else if (kind === "separate" && stack.length) stack[stack.length - 1]!.separated = true;
        else if (kind === "end" && stack.length) {
          const field = stack.pop()!;
          const match = field.instruction.match(/^\s*(?:REF|NOTEREF|PAGEREF)\s+([^\s\\]+)/i);
          if (match && field.result.trim()) fields.push({ instruction: match[0].trim(), result: field.result.trim() });
        }
        return;
      }
      if (element.localName === "instrText") {
        const active = stack[stack.length - 1];
        if (active) active.instruction += element.textContent || "";
        return;
      }
      if (element.localName === "t") {
        for (const field of stack) if (field.separated) field.result += element.textContent || "";
        return;
      }
      Array.from(element.childNodes).forEach(walk);
    };
    Array.from(paragraph.childNodes).forEach(walk);
    return fields;
  };
  // Un résultat identique peut apparaître plusieurs fois dans un même
  // paragraphe (par exemple deux renvois « 3 » vers des signets distincts).
  // Consommer chaque ancre au plus une fois évite de réaffecter la première
  // occurrence à tous les champs suivants.
  const usedCrossReferenceAnchors = new WeakMap<HTMLElement, Set<HTMLAnchorElement>>();
  for (const source of sourceParagraphs) {
    const target = mapped.get(source);
    if (!target) continue;
    let usedAnchors = usedCrossReferenceAnchors.get(target);
    if (!usedAnchors) {
      usedAnchors = new Set<HTMLAnchorElement>();
      usedCrossReferenceAnchors.set(target, usedAnchors);
    }
    for (const field of crossReferenceFields(source)) {
      const match = field.instruction.match(/^\s*(?:REF|NOTEREF|PAGEREF)\s+([^\s\\]+)/i);
      const targetId = match ? bookmarkTargets.get(match[1]!) : undefined;
      if (!targetId) continue;
      const linkText = field.result;
      const existing = Array.from(target.querySelectorAll<HTMLAnchorElement>("a"))
        .find(anchor => !usedAnchors!.has(anchor)
          && normalize(anchor.textContent || "") === normalize(linkText));
      if (existing) {
        usedAnchors!.add(existing);
        existing.setAttribute("href", "#" + targetId);
        existing.setAttribute("data-writer-cross-reference", match?.[0] || "REF");
        // Un lien déjà produit par Mammoth consomme aussi sa position dans le
        // texte. Sans avancer le curseur, le champ suivant au résultat identique
        // peut retrouver cette même ancre et tenter de l'envelopper à nouveau.
        const preceding = doc.createRange();
        preceding.selectNodeContents(target);
        preceding.setEndBefore(existing);
        nextTextOffset.set(
          target,
          Math.max(nextTextOffset.get(target) || 0, preceding.toString().length + (existing.textContent || "").length),
        );
        continue;
      }
      const textNodes: Text[] = [];
      const walker = doc.createTreeWalker(target, NodeFilter.SHOW_TEXT);
      let fullText = "";
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const textNode = node as Text;
        textNodes.push(textNode);
        fullText += textNode.data;
      }
      const startIndex = fullText.indexOf(linkText, nextTextOffset.get(target) || 0);
      if (startIndex < 0) continue;
      const locate = (offset: number): { node: Text; offset: number } | null => {
        let consumed = 0;
        for (const textNode of textNodes) {
          const length = textNode.data.length;
          if (offset <= consumed + length) return { node: textNode, offset: offset - consumed };
          consumed += length;
        }
        return null;
      };
      const range = doc.createRange();
      const from = locate(startIndex);
      const to = locate(startIndex + linkText.length);
      if (!from || !to) continue;
      range.setStart(from.node, from.offset);
      range.setEnd(to.node, to.offset);
      const anchor = doc.createElement("a");
      anchor.setAttribute("href", "#" + targetId);
      anchor.setAttribute("data-writer-cross-reference", match?.[0] || "REF");
      anchor.appendChild(range.extractContents());
      range.insertNode(anchor);
      nextTextOffset.set(target, startIndex + linkText.length);
    }
  }
  return doc.body.innerHTML;
}

/**
 * Restaure les propriétés de mise en forme Word qui ne sont pas toujours émises
 * par la conversion HTML sémantique de Mammoth. Les valeurs proviennent des
 * propriétés OOXML du paragraphe, des styles hérités et des runs.
 */
export async function restoreDocxDirectFormatting(html: string, buffer: ArrayBuffer): Promise<string> {
  const zip = await loadDocxZip(buffer);
  const main = zip.file("word/document.xml");
  if (!main) return html;
  const [mainXml, stylesXml, themeXml, settingsXml] = await Promise.all([
    main.async("string"),
    zip.file("word/styles.xml")?.async("string") ?? Promise.resolve(""),
    zip.file("word/theme/theme1.xml")?.async("string") ?? Promise.resolve(""),
    zip.file("word/settings.xml")?.async("string") ?? Promise.resolve(""),
  ]);
  const xml = new DOMParser().parseFromString(mainXml, "application/xml");
  const stylesDoc = stylesXml ? new DOMParser().parseFromString(stylesXml, "application/xml") : null;
  const themeDoc = themeXml ? new DOMParser().parseFromString(themeXml, "application/xml") : null;
  const parsedSettingsDoc = settingsXml ? new DOMParser().parseFromString(settingsXml, "application/xml") : null;
  // settings.xml ne porte que des préférences globales facultatives. Une
  // corruption de ce fichier ne doit pas invalider les styles directs, le
  // contenu, ni les paramètres de section qui sont lus séparément.
  const settingsDoc = parsedSettingsDoc && !parsedSettingsDoc.querySelector("parsererror") ? parsedSettingsDoc : null;
  if (xml.querySelector("parsererror") || stylesDoc?.querySelector("parsererror") || themeDoc?.querySelector("parsererror")) {
    throw new Error("Import Word interrompu : le XML du document, des styles ou du thème est illisible.");
  }

  const direct = (parent: Element | null | undefined, name: string) =>
    parent ? Array.from(parent.children).find(child => child.localName === name) || null : null;
  const val = (node: Element | null | undefined, name: string) => {
    if (!node) return "";
    const attribute = Array.from(node.attributes).find(item => item.localName === name);
    return attribute?.value || "";
  };
      const normalize = (value: string) => value.replace(/[\u00a0\u200b\ufeff]/g, " ").replace(/\s+/g, " ").trim();
  // Mammoth et Word ne sérialisent pas toujours les mêmes caractères invisibles :
  // les césures conditionnelles, marques directionnelles et ligatures Unicode
  // peuvent différer sans que le texte visible du paragraphe ait changé.
  const normalizeForParagraphMatch = (value: string) => normalize(value)
    .normalize("NFKC")
    .replace(/[\u00ad\u034f\u061c\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, "")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  const isFootnoteReferenceAnchor = (anchor: HTMLAnchorElement) => {
    const href = anchor.getAttribute("href") || "";
    const fragment = href.slice(href.lastIndexOf("#") + 1);
    let decoded = fragment;
    try { decoded = decodeURIComponent(fragment); } catch { /* fragment conservé */ }
    return /^(?:footnote-(?:ref-)?|_ftn(?:ref)?|ftn(?:ref)?|endnote-(?:ref-)?|_edn(?:ref)?|edn(?:ref)?)-?\d+$/i.test(decoded.trim());
  };
  const readHtmlBlockText = (block: HTMLElement) => {
    // Mammoth ajoute le numéro visible de l'appel dans un lien d'ancre,
    // alors que w:footnoteReference ne contribue aucun caractère à w:t.
    // Retirer uniquement ces liens du texte de comparaison permet de retrouver
    // le paragraphe source sans supprimer l'appel du HTML réellement importé.
    const comparable = block.cloneNode(true) as HTMLElement;
    comparable.querySelectorAll<HTMLAnchorElement>("a[href]").forEach(anchor => {
      if (isFootnoteReferenceAnchor(anchor)) anchor.remove();
    });
    let value = "";
    const visit = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) { value += node.nodeValue || ""; return; }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const element = node as Element;
      if (element.tagName.toLowerCase() === "br") { value += "\n"; return; }
      Array.from(element.childNodes).forEach(visit);
    };
    visit(comparable);
    return value;
  };
  const pt = (raw: string) => {
    const n = Number(raw);
    return Number.isFinite(n) && Math.abs(n) <= 28800 ? (n / 20) + "pt" : "";
  };
  const styles = new Map<string, { base: string; p: Element | null; r: Element | null }>();
  const styleElements = Array.from(stylesDoc?.getElementsByTagNameNS("*", "style") || []);
  let defaultParagraphStyleId = "";
  for (const item of styleElements) {
    const id = val(item, "styleId");
    if (id) styles.set(id, { base: val(direct(item, "basedOn"), "val"), p: direct(item, "pPr"), r: direct(item, "rPr") });
    if (val(item, "type") === "paragraph" && ["1", "true"].includes(val(item, "default").toLowerCase())) {
      defaultParagraphStyleId = id;
    }
  }
  const docDefaults = direct(direct(stylesDoc?.documentElement, "docDefaults"), "pPrDefault");
  const defaultParagraphProperties = direct(docDefaults, "pPr");
  const defaultRunDefaults = direct(direct(direct(stylesDoc?.documentElement, "docDefaults"), "rPrDefault"), "rPr");
  const inherited = (id: string, kind: "p" | "r", includeDefaults = true) => {
    // La cascade OOXML va des valeurs par défaut vers le style parent, puis
    // le style dérivé. Les propriétés directes sont ajoutées ensuite par l'appelant.
    const chain: Element[] = includeDefaults
      ? kind === "p"
        ? (defaultParagraphProperties ? [defaultParagraphProperties] : [])
        : (defaultRunDefaults ? [defaultRunDefaults] : [])
      : [];
    const styleChain: Element[] = [];
    const seen = new Set<string>();
    while (id && !seen.has(id) && seen.size < 24) {
      seen.add(id);
      const item = styles.get(id);
      if (!item) break;
      if (item[kind]) styleChain.push(item[kind]!);
      id = item.base;
    }
    chain.push(...styleChain.reverse());
    return chain;
  };
  const props = (chain: Element[], name: string) => {
    // Word/WPS applique une cascade attribut par attribut, pas élément par
    // élément : un style dérivé peut ne définir que w:ascii dans w:rFonts
    // tout en héritant w:hAnsi/w:eastAsia du style parent. Retourner le seul
    // nœud le plus récent faisait disparaître ces propriétés héritées.
    const matching = chain
      .map(parent => direct(parent, name))
      .filter((node): node is Element => Boolean(node));
    if (!matching.length) return null;
    const merged = matching[0]!.cloneNode(false) as Element;
    for (const node of matching.slice(1)) {
      for (const attribute of Array.from(node.attributes)) {
        merged.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value);
      }
    }
    return merged;
  };
  const themeFontScheme = themeDoc?.getElementsByTagNameNS("*", "fontScheme")[0] || null;
  const themeColors = readDocxThemeColorPalette(themeXml);
  const resolveThemeColorNode = (node: Element | null, themeName = "themeColor", valueName = "val") => {
    const token = val(node, themeName);
    const tintName = themeName === "themeFill" ? "themeFillTint" : "themeTint";
    const shadeName = themeName === "themeFill" ? "themeFillShade" : "themeShade";
    return resolveDocxThemeColor(themeColors, token, val(node, valueName), val(node, tintName), val(node, shadeName));
  };
  const resolveThemeFont = (token: string) => {
    const value = token.trim();
    if (!value) return "";
    const groupName = value.startsWith("major") ? "majorFont" : value.startsWith("minor") ? "minorFont" : "";
    if (!groupName) return "";
    const script = /EastAsia$/i.test(value) ? "ea" : /Bidi$/i.test(value) ? "cs" : "latin";
    const group = direct(themeFontScheme, groupName);
    return val(direct(group, script), "typeface").trim();
  };
  const paragraphCss = (chain: Element[], sectionProperties: Element | null = null, sourceParagraph: Element | null = null) => {
    const css: string[] = [];
    const alignment = val(props(chain, "jc"), "val");
    if (alignment) css.push("text-align:" + (
      alignment === "both" || alignment === "distribute" ? "justify"
        : alignment === "center" ? "center"
          : alignment === "right" || alignment === "end" ? "right"
            : alignment === "start" || alignment === "left" ? "left" : "left"
    ));
    const bidi = props(chain, "bidi");
    if (bidi && !["0", "false", "off"].includes(val(bidi, "val").toLowerCase())) {
      css.push("direction:rtl", "unicode-bidi:plaintext");
    }
    const indent = props(chain, "ind");
    if (indent) {
      const left = pt(val(indent, "left") || val(indent, "start"));
      const rightRaw = val(indent, "right") || val(indent, "end");
      const right = Number(rightRaw) < 0 ? "" : pt(rightRaw);
      const firstRaw = val(indent, "firstLine");
      const hangingRaw = val(indent, "hanging");
      const first = Number(firstRaw) > 0 ? pt(firstRaw) : "";
      const hanging = Number(hangingRaw) > 0 ? pt(hangingRaw) : "";
      if (left) css.push("margin-left:" + left);
      // Word autorise les retraits droits négatifs. Sur une feuille mobile,
      // ils élargissent le paragraphe au-delà du bord physique et coupent le
      // texte (ex. le bloc de présentation de la page de couverture). On
      // conserve les retraits positifs, mais on neutralise cet débordement.
      if (right) css.push("margin-right:" + right);
      if (first) css.push("text-indent:" + first);
      else if (hanging) css.push("text-indent:-" + hanging);
    }
    // Les arrêts de tabulation Word sont des positions physiques dans le paragraphe.
    // Les conserver comme simples caractères \t laisse le navigateur appliquer
    // son tab-stop par défaut (8 espaces), ce qui décale fortement les retraits
    // des documents WPS/Word qui définissent une grille régulière explicite.
    // CSS tab-size accepte une longueur : ne l'utiliser que lorsque tous les
    // arrêts actifs sont à gauche et forment une grille régulière depuis zéro.
    // Les tabulations centrées/décimales/à droite restent intactes plutôt que
    // d'être approximées avec une grille qui changerait leur alignement.
    const tabStopOverrides = new Map<number, string>();
    for (const parent of chain) {
      const tabs = direct(parent, "tabs");
      if (!tabs) continue;
      for (const tab of Array.from(tabs.children).filter(child => child.localName === "tab")) {
        const position = Number(val(tab, "pos"));
        if (!Number.isFinite(position) || position <= 0) continue;
        const type = (val(tab, "val") || "left").toLowerCase();
        if (type === "clear") tabStopOverrides.delete(position);
        else tabStopOverrides.set(position, type);
      }
    }
    const tabStops = Array.from(tabStopOverrides.entries()).sort((a, b) => a[0] - b[0]);
    if (tabStops.length >= 2 && tabStops.every(([, type]) => type === "left")) {
      const interval = tabStops[0]![0];
      const regularGrid = interval > 0 && tabStops.every(([position], index) =>
        Math.abs(position - interval * (index + 1)) <= 1,
      );
      if (regularGrid) css.push("tab-size:" + Number((interval / 20).toFixed(3)) + "pt");
    }
    const spacing = props(chain, "spacing");
    if (spacing) {
      const beforeRaw = val(spacing, "before"), afterRaw = val(spacing, "after");
      // Un zéro OOXML est une valeur explicite, pas une absence de réglage.
      // L'omettre laissait réapparaître les marges par défaut du navigateur
      // (souvent 1em avant/après chaque paragraphe), ce qui déformait tout
      // l'espacement d'un document Word pourtant réglé à 0 pt dans WPS.
      const before = beforeRaw !== "" ? pt(beforeRaw) : "";
      const after = afterRaw !== "" ? pt(afterRaw) : "";
      const beforeAuto = ["1", "true", "on"].includes(val(spacing, "beforeAut").toLowerCase());
      const afterAuto = ["1", "true", "on"].includes(val(spacing, "afterAut").toLowerCase());
      if (before) css.push("margin-top:" + before);
      else if (beforeAuto) css.push("margin-top:14pt");
      if (after) css.push("margin-bottom:" + after);
      else if (afterAuto) css.push("margin-bottom:14pt");
      const line = Number(val(spacing, "line")), rule = val(spacing, "lineRule");
      if (line > 0 && Number.isFinite(line)) {
        if (rule === "exact") css.push("line-height:" + (line / 20) + "pt");
        else if (rule === "atLeast") css.push("line-height:max(" + (line / 20) + "pt, 1.2em)");
        else if (!rule || rule === "auto") css.push("line-height:" + Math.max(0.5, Math.min(5, line / 240)));
      }
    }
    // Word applique la grille de lignes de la section à chaque ligne, sauf
    // si le paragraphe la désactive ou impose un interligne exact. Omettre
    // docGrid compactait les lignes et faisait remonter plusieurs pages.
    const grid = direct(sectionProperties, "docGrid");
    const gridType = val(grid, "type");
    const linePitch = Number(val(grid, "linePitch"));
    const snapToGrid = props(chain, "snapToGrid");
    const gridEnabled = !snapToGrid || !["0", "false", "off"].includes(val(snapToGrid, "val").toLowerCase());
    const spacingForGrid = props(chain, "spacing");
    const lineRuleForGrid = val(spacingForGrid, "lineRule");
    const adjustLineHeightInTable = Boolean(settingsDoc
      ?.getElementsByTagNameNS("*", "adjustLineHeightInTable").length);
    let sourceParent: Element | null = sourceParagraph;
    let sourceIsInTable = false;
    while (sourceParent && sourceParent !== documentBody) {
      if (sourceParent.localName === "tc") { sourceIsInTable = true; break; }
      sourceParent = sourceParent.parentElement;
    }
    const tableAllowsGrid = !sourceIsInTable || adjustLineHeightInTable;
    if (gridType === "lines" && linePitch > 0 && Number.isFinite(linePitch)
      && gridEnabled && lineRuleForGrid !== "exact" && tableAllowsGrid) {
      const pitchPt = linePitch / 20;
      const minimumLinePt = lineRuleForGrid === "atLeast"
        ? Number(val(spacingForGrid, "line")) / 20
        : 0;
      if (lineRuleForGrid === "atLeast") {
        css.push("line-height:max(" + pitchPt + "pt, " + minimumLinePt + "pt, 1.2em)");
      } else {
        css.push("line-height:" + pitchPt + "pt");
      }
    }
    const fill = resolveThemeColorNode(props(chain, "shd"), "themeFill", "fill");
    if (fill) css.push("background-color:" + fill);
    return css;
  };
  const runCss = (chain: Element[]) => {
    const css: string[] = [];
    const c = resolveThemeColorNode(props(chain, "color"));
    if (c) css.push("color:" + c);
    const highlight = val(props(chain, "highlight"), "val");
    const highlights: Record<string, string> = { yellow:"#ffff00", green:"#00ff00", cyan:"#00ffff", magenta:"#ff00ff", red:"#ff0000", blue:"#0000ff", white:"#ffffff", black:"#000000", darkBlue:"#000080", darkGreen:"#008000", darkRed:"#800000", darkYellow:"#808000", darkGray:"#808080", lightGray:"#c0c0c0" };
    if (highlights[highlight]) css.push("background-color:" + highlights[highlight]);
    const fonts = props(chain, "rFonts");
    // Word/WPS peut référencer la police du thème au lieu d'écrire son nom.
    // Les noms major/minor viennent de word/theme/theme1.xml (latin, ea, cs).
    // Une famille explicite garde toujours la priorité sur son alias de thème.
    const fontFamilies = ([
      ["ascii", "asciiTheme"], ["hAnsi", "hAnsiTheme"],
      ["eastAsia", "eastAsiaTheme"], ["cs", "cstheme"],
    ] as const)
      .map(([directKey, themeKey]) => val(fonts, directKey).trim() || resolveThemeFont(val(fonts, themeKey)))
      .filter((font, index, all) => Boolean(font) && all.indexOf(font) === index && font.length <= 120 && !/[;{}<>]/.test(font));
    if (fontFamilies.length) css.push("font-family:" + fontFamilies.map(font => JSON.stringify(font.replace(/["\\]/g, ""))).join(","));
    const size = Number(val(props(chain, "sz"), "val")) || Number(val(props(chain, "szCs"), "val"));
    if (size > 0 && size <= 400) css.push("font-size:" + (size / 2) + "pt");
    const bold = props(chain, "b") || props(chain, "bCs");
    const italic = props(chain, "i") || props(chain, "iCs");
    if (bold && !["0", "false", "off"].includes(val(bold, "val").toLowerCase())) css.push("font-weight:700");
    if (italic && !["0", "false", "off"].includes(val(italic, "val").toLowerCase())) css.push("font-style:italic");
    const caps = props(chain, "caps"), smallCaps = props(chain, "smallCaps");
    if (caps && !["0", "false", "off"].includes(val(caps, "val").toLowerCase())) css.push("text-transform:uppercase");
    else if (smallCaps && !["0", "false", "off"].includes(val(smallCaps, "val").toLowerCase())) css.push("font-variant:small-caps");
    const underline = val(props(chain, "u"), "val");
    const strike = props(chain, "strike");
    const doubleStrike = props(chain, "dstrike");
    const hasUnderline = Boolean(underline && underline !== "none");
    const hasStrike = Boolean(strike && !["0", "false"].includes(val(strike, "val")));
    const hasDoubleStrike = Boolean(doubleStrike && !["0", "false"].includes(val(doubleStrike, "val")));
    const decorations = [hasUnderline ? "underline" : "", hasStrike || hasDoubleStrike ? "line-through" : ""].filter(Boolean);
    if (decorations.length) css.push("text-decoration-line:" + decorations.join(" "));
    if (hasDoubleStrike) css.push("text-decoration-style:double");
    const vertical = val(props(chain, "vertAlign"), "val");
    if (vertical === "superscript") css.push("vertical-align:super;font-size:smaller");
    if (vertical === "subscript") css.push("vertical-align:sub;font-size:smaller");
    return css;
  };

  const doc = new DOMParser().parseFromString(html, "text/html");
  // Mammoth place souvent un <p> dans les cellules et les éléments de liste.
  // Exclure le conteneur parent évite d'appliquer le style du paragraphe à toute la cellule.
  const targets = Array.from(doc.body.querySelectorAll<HTMLElement>("p,h1,h2,h3,h4,h5,h6,li,td,th"))
    .filter(target => !["li", "td", "th"].includes(target.tagName.toLowerCase())
      || !target.querySelector("p,h1,h2,h3,h4,h5,h6"));
  const documentBody = xml.getElementsByTagNameNS("*", "body")[0];
  // Les paragraphes des zones de texte DrawingML ne font pas partie du flux
  // principal. Les Mammoth n'expose pas toujours ces paragraphes dans le même
  // ordre HTML ; les apparier ici peut voler le style d'un paragraphe homonyme
  // du corps et décaler toutes les correspondances suivantes.
  const isDeletedRevisionContent = (element: Element, boundary: Element | null) => {
    let current: Element | null = element;
    while (current && current !== boundary) {
      if (current.localName === "del" || current.localName === "moveFrom") return true;
      current = current.parentElement;
    }
    return false;
  };
  const sources = Array.from(documentBody?.getElementsByTagNameNS("*", "p") || []).filter(paragraph => {
    // Le contenu supprimé ou déplacé hors du document visible ne doit pas
    // participer à l'appariement des paragraphes avec le HTML Mammoth.
    if (isDeletedRevisionContent(paragraph, documentBody ?? null)) return false;
    // Un paragraphe d'ancrage Word peut lui-même contenir la forme, même si
    // son parent n'est pas une zone de texte : exclure aussi ce cas.
    if (paragraph.getElementsByTagNameNS("*", "txbxContent").length
      || paragraph.getElementsByTagNameNS("*", "txBody").length) return false;
    let parent: Element | null = paragraph.parentElement;
    while (parent && parent !== documentBody) {
      if (parent.localName === "txbxContent" || parent.localName === "txBody") return false;
      parent = parent.parentElement;
    }
    return true;
  });
  // Reconstruire le texte OOXML dans son ordre réel : Word stocke les tabulations
  // et retours à la ligne dans des éléments distincts des nœuds w:t.
  const readParagraphText = (paragraph: Element, omitFieldResults = false) => {
    let value = "";
    // Les champs complexes Word (liens, références) peuvent être restitués
    // différemment par Mammoth. Pour la comparaison, on peut omettre uniquement
    // leur résultat visible, tout en continuant à parcourir les marqueurs de fin.
    const fieldResults: boolean[] = [];
    const visit = (node: Node) => {
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const element = node as Element;
      if (element.localName === "fldChar") {
        const fieldType = val(element, "fldCharType");
        if (fieldType === "begin") fieldResults.push(false);
        else if (fieldType === "separate" && fieldResults.length) fieldResults[fieldResults.length - 1] = true;
        else if (fieldType === "end" && fieldResults.length) fieldResults.pop();
        return;
      }
      // Ne jamais ignorer un conteneur entier pendant un champ : son enfant
      // peut être le marqueur fldChar=end qui réactive la lecture du paragraphe.
      if (omitFieldResults && fieldResults.some(Boolean)
        && ["t", "tab", "br", "cr", "noBreakHyphen", "softHyphen"].includes(element.localName)) return;
      // Les révisions supprimées/déplacées ne sont pas du texte visible,
      // même si un producteur OOXML y a laissé des w:t au lieu de w:delText.
      if (element.localName === "del" || element.localName === "moveFrom") return;
      if (element.localName === "t") { value += element.textContent || ""; return; }
      if (element.localName === "tab") { value += "\t"; return; }
      if (element.localName === "br" || element.localName === "cr") { value += "\n"; return; }
      if (element.localName === "noBreakHyphen") { value += "\u2011"; return; }
      if (element.localName === "softHyphen") { value += "\u00ad"; return; }
      // Les instructions, le texte supprimé et les marqueurs de pagination
      // calculés par Word ne font pas partie du texte visible.
      if (["instrText", "delText", "lastRenderedPageBreak"].includes(element.localName)) return;
      Array.from(element.childNodes).forEach(visit);
    };
    Array.from(paragraph.childNodes).forEach(visit);
    return value;
  };
  // Indexer une seule fois les textes source et convertis évite de reparcourir
  // tout le document pour chaque paragraphe vide. Cela garde l'import fluide
  // sur les DOCX longs et réduit les comparaisons répétées.
  const sourceTexts = sources.map(source => readParagraphText(source));
  const sourceTextsWithoutFieldResults = sources.map(source => readParagraphText(source, true));
  const normalizedSourceTexts = sourceTexts.map(normalizeForParagraphMatch);
  const normalizedSourceTextsWithoutFieldResults = sourceTextsWithoutFieldResults.map(normalizeForParagraphMatch);
  const sourcePositionsByText = new Map<string, number[]>();
  const targetPositionsByText = new Map<string, number[]>();
  const addPosition = (map: Map<string, number[]>, value: string, position: number) => {
    if (!value) return;
    const positions = map.get(value);
    if (positions) positions.push(position);
    else map.set(value, [position]);
  };
  normalizedSourceTexts.forEach((value, position) => addPosition(sourcePositionsByText, value, position));
  normalizedSourceTextsWithoutFieldResults.forEach((value, position) => {
    if (value !== normalizedSourceTexts[position]) addPosition(sourcePositionsByText, value, position);
  });
  // Les variantes sans résultat de champ sont ajoutées dans un second passage ;
  // trier garantit la recherche binaire par ordre de paragraphe source.
  for (const positions of sourcePositionsByText.values()) positions.sort((a, b) => a - b);
  const normalizedTargetTexts = targets.map(target => normalizeForParagraphMatch(readHtmlBlockText(target)));
  normalizedTargetTexts.forEach((value, position) => addPosition(targetPositionsByText, value, position));
  const firstPositionAfter = (positions: number[] | undefined, boundary: number): number => {
    if (!positions?.length) return -1;
    let low = 0, high = positions.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (positions[middle]! <= boundary) low = middle + 1;
      else high = middle;
    }
    return positions[low] ?? -1;
  };
  const bodySectionProperties = direct(documentBody, "sectPr");
  const sectionBoundaries = sources.map((source, index) => ({
    index,
    properties: direct(direct(source, "pPr"), "sectPr"),
  })).filter((entry): entry is { index: number; properties: Element } => Boolean(entry.properties));
  let sectionBoundaryCursor = 0;
  let cursor = 0;
  const pendingTabRestorations: Array<{ target: HTMLElement; positions: number[] }> = [];
  for (const [sourceIndex, source] of sources.entries()) {
    while (sectionBoundaryCursor < sectionBoundaries.length
      && sectionBoundaries[sectionBoundaryCursor]!.index < sourceIndex) sectionBoundaryCursor += 1;
    const sectionProperties = sectionBoundaries[sectionBoundaryCursor]?.properties || bodySectionProperties;
    const text = sourceTexts[sourceIndex] ?? "";
    const pPr = direct(source, "pPr");
    const styleId = val(direct(pPr, "pStyle"), "val") || defaultParagraphStyleId;
    const pChain = [...inherited(styleId, "p"), ...(pPr ? [pPr] : [])];
    const sourceAlignment = val(props(pChain, "jc"), "val");
    // Les paragraphes vides sont fréquents dans les documents Word et peuvent
    // porter une hauteur de ligne, un espacement ou un style de titre essentiel.
    // Les ignorer perdait leur géométrie et resserrait artificiellement le document.
    // Leur texte vide est recherché dans le même ordre documentaire que les autres
    // paragraphes ; les paragraphes avec images restent également appariables.
    let index = -1;
    // Un paragraphe Word vide peut retrouver son bloc vide plus loin seulement
    // si aucun paragraphe Word non vide suivant ne correspond à un bloc HTML
    // rencontré avant lui. Cela préserve les vrais espacements vides, tout en
    // empêchant un bloc vide tardif de prendre la place du prochain paragraphe
    // source non vide lorsque le convertisseur a omis un paragraphe vide initial.
    let searchEnd = targets.length;
    if (!normalize(text)) {
      for (let targetIndex = cursor; targetIndex < targets.length; targetIndex++) {
        const candidateText = normalizedTargetTexts[targetIndex] ?? "";
        if (!candidateText) continue;
        const belongsToLaterParagraph = firstPositionAfter(sourcePositionsByText.get(candidateText), sourceIndex) >= 0;
        if (belongsToLaterParagraph) {
          searchEnd = targetIndex;
          break;
        }
      }
    }
    for (let i = cursor; i < searchEnd; i++) {
      const candidate = targets[i];
      if (!candidate) continue;
      // Un paragraphe Word vide ne doit jamais être apparié à un paragraphe
      // Mammoth qui contient une image flottante/ancrée : le texte extrait est
      // vide dans les deux cas, mais la géométrie et le style ne sont pas vides.
      if (!normalize(text) && candidate.querySelector("img,svg,video,canvas,table,iframe")) continue;
      const convertedText = normalizedTargetTexts[i] ?? "";
      const sourceText = normalizedSourceTexts[sourceIndex] ?? "";
      const sourceWithoutFieldResults = normalizedSourceTextsWithoutFieldResults[sourceIndex] ?? "";
      if (convertedText === sourceText || (sourceWithoutFieldResults !== sourceText && convertedText === sourceWithoutFieldResults)) {
        index = i;
        break;
      }
    }
    if (index < 0) {
      // Mammoth peut supprimer un paragraphe Word vide. Le sauter compacte alors
      // artificiellement le document : les paragraphes suivants remontent et le
      // contenu de la page Word suivante peut se retrouver sur la page précédente.
      // Recréer le bloc vide juste avant le prochain paragraphe source reconnu
      // conserve sa place et sa géométrie sans inventer un saut de page.
      const emptyParagraphCss = paragraphCss(pChain, sectionProperties, source);
      // Ne recréer un paragraphe omis que si le DOCX fournit une géométrie
      // verticale explicite (directe ou héritée). Sans cette preuve, un bloc
      // vide peut être un artefact du convertisseur ou une cible tardive :
      // l'ajouter risquerait de décaler les paragraphes et leurs styles.
      const hasRestorableVerticalGeometry = emptyParagraphCss.some(rule =>
        /^(?:margin-top|margin-bottom|line-height|text-indent|margin-left|margin-right):/i.test(rule),
      );
      if (!normalize(text) && hasRestorableVerticalGeometry) {
        let nextTarget: HTMLElement | null = null;
        for (let laterIndex = sourceIndex + 1; laterIndex < sources.length && !nextTarget; laterIndex += 1) {
          const laterText = normalizedSourceTexts[laterIndex] ?? "";
          const laterWithoutFieldResults = normalizedSourceTextsWithoutFieldResults[laterIndex] ?? "";
          const first = firstPositionAfter(targetPositionsByText.get(laterText), cursor - 1);
          const second = laterWithoutFieldResults !== laterText
            ? firstPositionAfter(targetPositionsByText.get(laterWithoutFieldResults), cursor - 1)
            : -1;
          const targetIndex = first < 0 ? second : second < 0 ? first : Math.min(first, second);
          if (targetIndex >= 0) nextTarget = targets[targetIndex] ?? null;
        }
        if (nextTarget?.parentNode) {
          const placeholder = doc.createElement("p");
          if (emptyParagraphCss.length) placeholder.setAttribute("style", emptyParagraphCss.join(";"));
          if (styleId) placeholder.setAttribute("data-word-style", styleId);
          const isOn = (node: Element | null) =>
            Boolean(node) && !["0", "false", "off"].includes(val(node, "val").toLowerCase());
          const lastOnOff = (name: string) =>
            pChain.map(parent => direct(parent, name)).filter((node): node is Element => Boolean(node)).at(-1) || null;
          const keepNext = lastOnOff("keepNext");
          if (keepNext) placeholder.dataset["keepNext"] = String(isOn(keepNext));
          const keepLines = lastOnOff("keepLines");
          if (keepLines) placeholder.dataset["keep"] = String(isOn(keepLines));
          const widowControl = lastOnOff("widowControl");
          if (widowControl) placeholder.dataset["widowControl"] = String(isOn(widowControl));
          nextTarget.parentNode.insertBefore(placeholder, nextTarget);
          continue;
        }
      }
      // Les paragraphes réellement vides sans cible sont restaurés ci-dessus
      // lorsqu'un prochain bloc permet de déterminer leur position. En revanche,
      // tout paragraphe non vide aligné reste bloquant si sa cible manque.
      // Un paragraphe que Mammoth ne permet pas d'apparier ne doit pas
      // bloquer l'ouverture du document : le texte converti reste présent,
      // seule sa mise en forme Word spécifique est omise.
      continue;
    }
    const target = targets[index];
    if (!target) continue;
    cursor = index + 1;

    // Mammoth convertit parfois w:tab en espace ordinaire. Mémoriser les
    // positions OOXML maintenant, puis rétablir les tabulations après le
    // formatage des runs afin de ne pas décaler les plages de style.
    const sourceText = sourceTexts[sourceIndex] ?? "";
    const tabPositions: number[] = [];
    for (let tabIndex = sourceText.indexOf("\t"); tabIndex >= 0; tabIndex = sourceText.indexOf("\t", tabIndex + 1)) {
      tabPositions.push(tabIndex);
    }
    if (tabPositions.length) pendingTabRestorations.push({ target, positions: tabPositions });

    const pCss = paragraphCss(pChain, sectionProperties, source);
    if (pCss.length) target.setAttribute("style", [target.getAttribute("style") || "", ...pCss].filter(Boolean).join(";"));

    // Les règles de pagination Word peuvent être définies dans le paragraphe
    // ou héritées d'un style basedOn. Les perdre déplace les titres et sépare
    // les blocs qui doivent rester ensemble, même si leur typographie est exacte.
    const isOn = (node: Element | null) =>
      Boolean(node) && !["0", "false", "off"].includes(val(node, "val").toLowerCase());
    // Les éléments on/off ne sont pas des propriétés composées : c'est le
    // dernier élément défini (val="0" compris) qui remplace les valeurs héritées.
    const lastOnOff = (name: string) =>
      pChain.map(parent => direct(parent, name)).filter((node): node is Element => Boolean(node)).at(-1) || null;
    const keepNext = lastOnOff("keepNext");
    if (keepNext) target.dataset["keepNext"] = String(isOn(keepNext));
    const keepLines = lastOnOff("keepLines");
    if (keepLines) target.dataset["keep"] = String(isOn(keepLines));
    const widowControl = lastOnOff("widowControl");
    if (widowControl) target.dataset["widowControl"] = String(isOn(widowControl));

    if (styleId) target.setAttribute("data-word-style", styleId);

    // Les propriétés de caractères placées dans w:pPr/w:rPr s'appliquent
    // à tous les runs du paragraphe, avant leurs éventuelles surcharges locales.
    const paragraphRunProperties = direct(pPr, "rPr");
    const baseRun = [...inherited(styleId, "r"), ...(paragraphRunProperties ? [paragraphRunProperties] : [])];
    // Comparer les runs sur une vue où les suites d'espaces sont ramenées
    // à un seul espace, tout en gardant les offsets du HTML réel. Mammoth peut
    // normaliser les espaces Word ; la recherche brute faisait alors échouer
    // les runs suivants et perdait leurs styles.
    const normalizeWithOffsets = (value: string) => {
      let text = "";
      const starts: number[] = [];
      const ends: number[] = [];
      for (let position = 0; position < value.length; position += 1) {
        if (/\s/.test(value[position]!)) {
          const rawStart = position;
          while (position + 1 < value.length && /\s/.test(value[position + 1]!)) position += 1;
          text += " ";
          starts.push(rawStart);
          ends.push(position + 1);
        } else {
          text += value[position]!;
          starts.push(position);
          ends.push(position + 1);
        }
      }
      return { text, starts, ends };
    };
    let normalizedOffset = 0;
    for (const run of Array.from(source.getElementsByTagNameNS("*", "r"))) {
      // Ne jamais appliquer le format d'un run supprimé/déplacé au texte
      // visible homonyme qui le suit dans le paragraphe.
      if (isDeletedRevisionContent(run, source)) continue;
      // Word stocke tabulations et sauts de ligne dans w:tab/w:br ; Mammoth
      // peut les convertir en espaces ou en <br> avant le formatage des runs.
      const runText = readParagraphText(run).replace(/\t/g, " ");
      if (!runText) continue;
      const comparableText = readHtmlBlockText(target);
      const normalizedTarget = normalizeWithOffsets(comparableText);
      const normalizedRun = normalizeWithOffsets(runText).text;
      if (!normalizedRun) continue;
      const start = normalizedTarget.text.indexOf(normalizedRun, normalizedOffset);
      if (start < 0) continue;
      const rawStart = normalizedTarget.starts[start];
      const rawEnd = normalizedTarget.ends[start + normalizedRun.length - 1];
      if (rawStart === undefined || rawEnd === undefined) continue;
      normalizedOffset = start + normalizedRun.length;
      const rPr = direct(run, "rPr"), runStyle = val(direct(rPr, "rStyle"), "val");
      const css = runCss([...baseRun, ...(runStyle ? inherited(runStyle, "r", false) : []), ...(rPr ? [rPr] : [])]);
      if (!css.length) continue;
      const locate = (position: number): { node: Node; offset: number } | null => {
        if (!Number.isInteger(position) || position < 0) return null;
        let consumed = 0;
        let lastPoint: { node: Node; offset: number } | null = null;
        const visit = (parent: Node): { node: Node; offset: number } | null => {
          for (const child of Array.from(parent.childNodes)) {
            if (child.nodeType === Node.TEXT_NODE) {
              const node = child as Text;
              const anchor = node.parentElement?.closest("a[href]");
              if (anchor instanceof HTMLAnchorElement && isFootnoteReferenceAnchor(anchor)) continue;
              const length = node.nodeValue?.length || 0;
              // Les frontières appartiennent au nœud suivant. Si le caractère
              // suivant est un <br>, son propre point DOM sera utilisé ci-dessous.
              if (position < consumed + length) return { node, offset: position - consumed };
              consumed += length;
              lastPoint = { node, offset: length };
              continue;
            }
            if (child.nodeType !== Node.ELEMENT_NODE) continue;
            const element = child as Element;
            if (element.tagName.toLowerCase() === "a" && element instanceof HTMLAnchorElement && isFootnoteReferenceAnchor(element)) continue;
            if (element.tagName.toLowerCase() === "br") {
              // readHtmlBlockText compte <br> comme un caractère. Un <br> n'est
              // toutefois pas un nœud texte : le point équivalent est l'offset
              // de son parent, juste avant ou juste après l'élément. Sans cela,
              // le run Word qui porte uniquement w:br produit l'offset -1,
              // converti par DOM Range en 4294967295.
              const childIndex = Array.prototype.indexOf.call(parent.childNodes, child) as number;
              if (position === consumed) return { node: parent, offset: childIndex };
              consumed += 1;
              lastPoint = { node: parent, offset: childIndex + 1 };
              if (position === consumed) return lastPoint;
              continue;
            }
            const found = visit(element);
            if (found) return found;
          }
          return null;
        };
        const found = visit(target);
        if (found) return found;
        return position === consumed ? lastPoint : null;
      };
      const a = locate(rawStart), b = locate(rawEnd);
      if (!a || !b) continue;
      const range = doc.createRange();
      range.setStart(a.node, a.offset); range.setEnd(b.node, b.offset);
      const span = doc.createElement("span");
      span.setAttribute("style", css.join(";"));
      span.setAttribute("data-word-run", "true");
      try { span.appendChild(range.extractContents()); range.insertNode(span); } catch { /* Garder le texte même si une plage est atypique. */ }
    }
  }
  // Réinsérer les tabulations après le formatage : les offsets utilisés par
  // les plages de runs restent ainsi identiques à ceux du HTML Mammoth initial.
  for (const { target, positions } of pendingTabRestorations) {
    for (const position of positions) {
      let consumed = 0;
      const visit = (parent: Node): boolean => {
        for (const child of Array.from(parent.childNodes)) {
          if (child.nodeType === Node.TEXT_NODE) {
            const node = child as Text;
            const value = node.nodeValue || "";
            if (position >= consumed && position < consumed + value.length) {
              const localIndex = position - consumed;
              if (/\s/.test(value[localIndex] || "") && value[localIndex] !== "\n" && value[localIndex] !== "\r") {
                node.nodeValue = value.slice(0, localIndex) + "\t" + value.slice(localIndex + 1);
              }
              return true;
            }
            consumed += value.length;
            continue;
          }
          if (child.nodeType !== Node.ELEMENT_NODE) continue;
          const element = child as Element;
          if (element.tagName.toLowerCase() === "a" && element instanceof HTMLAnchorElement && isFootnoteReferenceAnchor(element)) continue;
          if (element.tagName.toLowerCase() === "br") {
            consumed += 1;
            continue;
          }
          if (visit(element)) return true;
        }
        return false;
      };
      visit(target);
    }
    // Une tabulation initiale est un retrait, pas un espace que la
    // justification peut redistribuer entre les mots. La convertir en espace
    // réservé inline conserve sa largeur Word sans participer à la justification.
    let atParagraphStart = true;
    const tabWidth = /^([\d.]+)pt$/i.exec(target.style.tabSize)?.[1];
    const leadingTabWidth = Math.max(1, Number(tabWidth) || 36);
    const normalizeLeadingTabs = (parent: Node): void => {
      for (const child of Array.from(parent.childNodes)) {
        if (!atParagraphStart) break;
        if (child.nodeType === Node.TEXT_NODE) {
          const node = child as Text;
          const value = node.nodeValue || "";
          let offset = 0;
          const fragments: Node[] = [];
          while (offset < value.length && /[\t ]/.test(value[offset]!)) {
            if (value[offset] === "\t") {
              const spacer = doc.createElement("span");
              spacer.setAttribute("data-word-leading-tab", "true");
              spacer.style.cssText = "display:inline-block;width:" + leadingTabWidth + "pt";
              fragments.push(spacer);
              offset += 1;
            } else {
              const spacesStart = offset;
              while (offset < value.length && value[offset] === " ") offset += 1;
              fragments.push(doc.createTextNode(value.slice(spacesStart, offset)));
            }
          }
          if (offset < value.length) atParagraphStart = false;
          if (fragments.length) {
            const tail = value.slice(offset);
            if (tail) fragments.push(doc.createTextNode(tail));
            const fragment = doc.createDocumentFragment();
            fragments.forEach(item => fragment.appendChild(item));
            node.parentNode?.replaceChild(fragment, node);
          }
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          const element = child as Element;
          if (element.tagName.toLowerCase() === "br") { atParagraphStart = false; break; }
          if (element.tagName.toLowerCase() === "a" && element instanceof HTMLAnchorElement && isFootnoteReferenceAnchor(element)) continue;
          normalizeLeadingTabs(element);
        }
      }
    };
    normalizeLeadingTabs(target);
    target.style.whiteSpace = "pre-wrap";
  }

  return doc.body.innerHTML;
}


/** Restaure les couleurs, bordures uniformes et alignements verticaux des cellules Word. */
export async function restoreDocxTableFormatting(html: string, buffer: ArrayBuffer): Promise<string> {
  const zip = await loadDocxZip(buffer);
  const main = zip.file("word/document.xml");
  if (!main) throw new Error("Import Word interrompu : word/document.xml est absent pendant la restauration des tableaux.");
  const [mainSource, stylesSource, themeSource] = await Promise.all([
    main.async("string"),
    zip.file("word/styles.xml")?.async("string") ?? Promise.resolve(""),
    zip.file("word/theme/theme1.xml")?.async("string") ?? Promise.resolve(""),
  ]);
  const xml = new DOMParser().parseFromString(mainSource, "application/xml");
  const stylesXml = stylesSource ? new DOMParser().parseFromString(stylesSource, "application/xml") : null;
  const themeXml = themeSource ? new DOMParser().parseFromString(themeSource, "application/xml") : null;
  if (xml.querySelector("parsererror") || stylesXml?.querySelector("parsererror") || themeXml?.querySelector("parsererror")) throw new Error("Import Word interrompu : le XML de mise en forme des tableaux est illisible.");
  const doc = new DOMParser().parseFromString(html, "text/html");
  // Les tableaux contenus dans les zones de texte flottantes sont des objets
  // internes aux formes, pas des tableaux du flux principal Mammoth. Les compter
  // ici décale les styles/largeurs de tous les tableaux ordinaires qui suivent.
  const sourceTables = Array.from(xml.getElementsByTagNameNS("*", "tbl")).filter(table => {
    let parent: Element | null = table.parentElement;
    while (parent && parent !== xml.documentElement) {
      if (parent.localName === "txbxContent" || parent.localName === "txBody") return false;
      parent = parent.parentElement;
    }
    return true;
  });
  const targetTables = Array.from(doc.querySelectorAll<HTMLTableElement>("table"));
  const directChildren = (parent: Element, name: string) =>
    Array.from(parent.children).filter(child => child.localName === name);
  const attr = (element: Element | null, name: string) => {
    if (!element) return "";
    const found = Array.from(element.attributes).find(item => item.localName === name);
    return found?.value || "";
  };
  const themeScheme = themeXml?.getElementsByTagNameNS("*", "clrScheme")[0];
  const themeAliases: Record<string, string> = {
    text1: "dk1", background1: "lt1", text2: "dk2", background2: "lt2",
  };
  const resolveOoxmlColor = (node: Element | null, valueName: string, themeName: string) => {
    if (!node) return "";
    const direct = attr(node, valueName);
    const themeToken = attr(node, themeName);
    // In WordprocessingML the theme reference is authoritative when present;
    // val/fill is only its cached fallback. WPS writes themeFill together with
    // themeFillTint/themeFillShade, so looking only for themeTint/themeShade
    // silently loses the actual table-cell shading.
    let hex = "";
    if (themeToken) {
      const themeKey = themeAliases[themeToken] || themeToken;
      const entry = themeScheme ? directChildren(themeScheme, themeKey)[0] : undefined;
      const rgb = entry && (directChildren(entry, "srgbClr")[0] || directChildren(entry, "sysClr")[0]);
      const themeValue = attr(rgb || null, "val");
      const systemFallback = attr(rgb || null, "lastClr");
      const candidate = /^[0-9a-f]{6}$/i.test(themeValue) ? themeValue : systemFallback;
      if (/^[0-9a-f]{6}$/i.test(candidate)) hex = candidate;
    }
    if (!hex && /^[0-9a-f]{6}$/i.test(direct)) hex = direct;
    if (!hex) return "";
    const tint = attr(node, themeName === "themeFill" ? "themeFillTint" : "themeTint");
    const shade = attr(node, themeName === "themeFill" ? "themeFillShade" : "themeShade");
    if (/^[0-9a-f]{2}$/i.test(tint) || /^[0-9a-f]{2}$/i.test(shade)) {
      const amount = parseInt(tint || shade, 16) / 255;
      const channels = [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16));
      hex = channels.map(channel => {
        const value = tint ? channel + (255 - channel) * amount : channel * amount;
        return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
      }).join("");
    }
    return "#" + hex.toLowerCase();
  };
  const normalize = (value: string) => value.replace(/[\u00a0\u200b\ufeff]/g, " ").replace(/\s+/g, " ").trim();
  const borderStyle = (value: string) => ({
    single: "solid", thick: "solid", double: "double", dotted: "dotted",
    dashed: "dashed", dashSmallGap: "dashed", dotDash: "dashed", dotDotDash: "dashed",
  } as Record<string, string>)[value] || "";
  // Les styles de tableaux OOXML sont définis dans styles.xml, séparément
  // des cellules du document. WPS s’appuie notamment sur les variantes
  // "Medium Grid 3 Accent 1…6" et leurs règles firstRow/band1Horz.
  const tableStyles = new Map<string, Element>();
  const normalizeTableStyleKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  Array.from(stylesXml?.getElementsByTagNameNS("*", "style") ?? []).forEach(style => {
    if (attr(style, "type") !== "table") return;
    const id = attr(style, "styleId");
    const name = attr(directChildren(style, "name")[0] || null, "val");
    if (id) tableStyles.set(normalizeTableStyleKey(id), style);
    if (name) tableStyles.set(normalizeTableStyleKey(name), style);
  });
  const tableStyleChain = (id: string) => {
    const chain: Element[] = [];
    const seen = new Set<string>();
    let current = tableStyles.get(normalizeTableStyleKey(id));
    while (current && chain.length < 16) {
      const currentId = attr(current, "styleId") || attr(directChildren(current, "name")[0] || null, "val");
      if (!currentId || seen.has(normalizeTableStyleKey(currentId))) break;
      seen.add(normalizeTableStyleKey(currentId));
      chain.unshift(current);
      const basedOn = attr(directChildren(current, "basedOn")[0] || null, "val");
      current = basedOn ? tableStyles.get(normalizeTableStyleKey(basedOn)) : undefined;
    }
    return chain;
  };
  sourceTables.forEach((sourceTable, tableIndex) => {
    const targetTable = targetTables[tableIndex];
    if (!targetTable) return;
    const sourceRows = directChildren(sourceTable, "tr");
    const targetRows = Array.from(targetTable.rows);
    const grid = directChildren(directChildren(sourceTable, "tblGrid")[0] || sourceTable, "gridCol")
      .map(column => Number(attr(column, "w")));
    const validGrid = grid.map(value => Number.isFinite(value) && value > 0 && value <= 31680 ? value : 0);
    const tableProperties = directChildren(sourceTable, "tblPr")[0];
    const tableStyleId = attr(directChildren(tableProperties || sourceTable, "tblStyle")[0] || null, "val");
    const styleChain = tableStyleId ? tableStyleChain(tableStyleId) : [];
    if (tableStyleId) targetTable.setAttribute("data-writer-table-style", tableStyleId);
    // Les propriétés générales du style de tableau (tblPr) sont distinctes
    // des règles conditionnelles (tblStylePr). Elles portent notamment les
    // bordures de grille et les marges de cellules des modèles WPS.
    const styledTableProperties = styleChain
      .map(style => directChildren(style, "tblPr")[0])
      .filter((value): value is Element => Boolean(value));
    const tableProperty = (name: string) =>
      directChildren(tableProperties || sourceTable, name)[0]
      || [...styledTableProperties].reverse().map(parent => directChildren(parent, name)[0]).find(Boolean);
    const tableBorders = tableProperty("tblBorders");
    const tableCellMargins = directChildren(tableProperties || sourceTable, "tblCellMar")[0]
      || [...styleChain].reverse()
        .map(style => directChildren(directChildren(style, "tblPr")[0] || style, "tblCellMar")[0])
        .find((value): value is Element => Boolean(value));
    // Métadonnée structurée exploitable par les outils de tableau de Writer.
    if (tableCellMargins) targetTable.setAttribute("data-writer-table-cell-margins", ["top", "right", "bottom", "left"]
      .map(side => attr(directChildren(tableCellMargins, side)[0] || null, "w")).join(","));
    const tableLook = directChildren(tableProperties || sourceTable, "tblLook")[0];
    const lookEnabled = (name: string, fallback: boolean) => {
      const value = attr(tableLook || null, name);
      return value ? !["0", "false", "off"].includes(value.toLowerCase()) : fallback;
    };
    // Valeurs par défaut OOXML de CT_TblLook : firstRow activé,
    // lastRow désactivé. Activer lastRow par défaut ajoutait à tort le style
    // de dernière ligne des modèles WPS quand w:tblLook était absent.
    const firstRowEnabled = lookEnabled("firstRow", true);
    const lastRowEnabled = lookEnabled("lastRow", false);
    const firstColumnEnabled = lookEnabled("firstColumn", false);
    const lastColumnEnabled = lookEnabled("lastColumn", false);
    const rowBanding = lookEnabled("noHBand", false) === false;
    const columnBanding = lookEnabled("noVBand", true) === false;
    const tableWidthNode = directChildren(tableProperties || sourceTable, "tblW")[0];
    const tableWidthType = attr(tableWidthNode || null, "type");
    const tableWidthValue = Number(attr(tableWidthNode || null, "w"));
    const tableWidthTwips = tableWidthType === "dxa" && Number.isFinite(tableWidthValue) && tableWidthValue > 0 && tableWidthValue <= 31680
      ? tableWidthValue
      : validGrid.length && validGrid.every(value => value > 0) ? validGrid.reduce((sum, value) => sum + value, 0) : 0;
    if (tableWidthTwips > 0) {
      const tableWidthPx = Math.max(1, Math.round(tableWidthTwips / 15));
      targetTable.setAttribute("data-writer-table-width", String(tableWidthPx));
      targetTable.style.width = tableWidthPx + "px";
    }
    if (tableBorders) {
      targetTable.style.borderCollapse = "collapse";
      targetTable.style.borderSpacing = "0";
    }
    const tableMargin = (side: string) => tableCellMargins ? directChildren(tableCellMargins, side)[0] : undefined;
    const marginCss = (side: string) => {
      const node = tableMargin(side);
      if (!node) return undefined;
      const amount = Number(attr(node, "w"));
      const unit = attr(node, "type");
      // Conserver l'unité OOXML (twips) ici : le convertisseur commun des
      // cellules applique /15 une seule fois au moment d'écrire le CSS.
      // Retourner des pixels provoquait une seconde conversion (/15) et
      // réduisait 120 twips (8 px) à 0,53 px.
      return Number.isFinite(amount) && amount >= 0 && amount <= 31680 && (!unit || unit === "dxa")
        ? amount : undefined;
    };
    sourceRows.forEach((sourceRow, rowIndex) => {
      const targetRow = targetRows[rowIndex];
      if (!targetRow) return;
      const rowProperties = directChildren(sourceRow, "trPr")[0];
      const rowHeight = directChildren(rowProperties || sourceRow, "trHeight")[0];
      const rowHeightTwips = Number(attr(rowHeight || null, "val"));
      const rowHeightRule = attr(rowHeight || null, "hRule");
      if (Number.isFinite(rowHeightTwips) && rowHeightTwips > 0 && rowHeightTwips <= 31680
        && (rowHeightRule === "exact" || rowHeightRule === "atLeast")) {
        const heightPx = Math.round((rowHeightTwips / 15) * 100) / 100;
        targetRow.setAttribute("data-writer-row-height", String(heightPx));
        targetRow.setAttribute("data-writer-row-height-rule", rowHeightRule);
        targetRow.style.height = heightPx + "px";
      }
      const sourceCells = directChildren(sourceRow, "tc");
      const targetCells = Array.from(targetRow.cells);
      let targetCursor = 0;
      let gridColumnCursor = 0;
      sourceCells.forEach((sourceCell, cellIndex) => {
        const sourceText = normalize(xmlText(sourceCell));
        let targetCell: HTMLTableCellElement | undefined;
        if (sourceText) {
          const found = targetCells.findIndex((cell, index) => index >= targetCursor && normalize(cell.textContent || "") === sourceText);
          if (found >= 0) {
            targetCell = targetCells[found];
            targetCursor = found + 1;
          }
        }
        targetCell ||= targetCells[cellIndex];
        if (!targetCell) return;
        const properties = directChildren(sourceCell, "tcPr")[0];
        const styleTypes: string[] = ["wholeTable"];
        // Les bandes WPS commencent après la première ligne/colonne lorsque
        // ces zones sont activées ; les règles de bordure restent prioritaires.
        const rowBandIndex = rowIndex - (firstRowEnabled ? 1 : 0);
        const columnBandIndex = cellIndex - (firstColumnEnabled ? 1 : 0);
        if (rowBanding && rowBandIndex >= 0) styleTypes.push(rowBandIndex % 2 === 0 ? "band1Horz" : "band2Horz");
        if (columnBanding && columnBandIndex >= 0) styleTypes.push(columnBandIndex % 2 === 0 ? "band1Vert" : "band2Vert");
        if (rowIndex === 0 && firstRowEnabled) styleTypes.push("firstRow");
        if (rowIndex === sourceRows.length - 1 && lastRowEnabled) styleTypes.push("lastRow");
        if (cellIndex === 0 && firstColumnEnabled) styleTypes.push("firstCol");
        if (cellIndex === sourceCells.length - 1 && lastColumnEnabled) styleTypes.push("lastCol");
        if (rowIndex === 0 && cellIndex === 0) styleTypes.push("nwCell");
        if (rowIndex === 0 && cellIndex === sourceCells.length - 1) styleTypes.push("neCell");
        if (rowIndex === sourceRows.length - 1 && cellIndex === 0) styleTypes.push("swCell");
        if (rowIndex === sourceRows.length - 1 && cellIndex === sourceCells.length - 1) styleTypes.push("seCell");
        const styledRules = styleTypes.flatMap(type => styleChain.flatMap(style =>
          directChildren(style, "tblStylePr").filter(rule => attr(rule, "type") === type),
        ));
        // Les propriétés tcPr/rPr directement portées par le style de
        // tableau forment le fond "wholeTable" ; les règles conditionnelles
        // (firstRow, band1Horz, etc.) les surchargent ensuite.
        const baseStyleCellProperties = styleChain
          .map(style => directChildren(style, "tcPr")[0])
          .filter((value): value is Element => Boolean(value));
        const baseStyleRunProperties = styleChain
          .map(style => directChildren(style, "rPr")[0])
          .filter((value): value is Element => Boolean(value));
        const styledCellProperties = [
          ...baseStyleCellProperties,
          ...styledRules.map(rule => directChildren(rule, "tcPr")[0]).filter((value): value is Element => Boolean(value)),
        ];
        const styledRunProperties = [
          ...baseStyleRunProperties,
          ...styledRules.map(rule => directChildren(rule, "rPr")[0]).filter((value): value is Element => Boolean(value)),
        ];
        const cellProperty = (name: string) =>
          directChildren(properties || sourceCell, name)[0]
          || [...styledCellProperties].reverse().map(parent => directChildren(parent, name)[0]).find(Boolean);
        const runProperty = (name: string) =>
          [...styledRunProperties].reverse().map(parent => directChildren(parent, name)[0]).find(Boolean);
        const gridSpanValue = Number(attr(directChildren(properties || sourceCell, "gridSpan")[0] || null, "val"));
        const gridSpan = Number.isInteger(gridSpanValue) && gridSpanValue > 0 && gridSpanValue <= 64 ? gridSpanValue : 1;
        const cellGridWidths = validGrid.slice(gridColumnCursor, gridColumnCursor + gridSpan);
        const tcWidth = Number(attr(directChildren(properties || sourceCell, "tcW")[0] || null, "w"));
        if (cellGridWidths.length === gridSpan && cellGridWidths.every(value => value > 0)) {
          const pixelWidths = cellGridWidths.map(value => Math.max(1, Math.round(value / 15)));
          targetCell.setAttribute("colwidth", pixelWidths.join(","));
          targetCell.setAttribute("data-writer-colwidth", pixelWidths.join(","));
        } else if (Number.isFinite(tcWidth) && tcWidth > 0 && tcWidth <= 31680) {
          const pixelWidth = Math.max(1, Math.round(tcWidth / 15));
          targetCell.setAttribute("colwidth", String(pixelWidth));
          targetCell.setAttribute("data-writer-colwidth", String(pixelWidth));
        }
        gridColumnCursor += gridSpan;
        if (!properties && !styledCellProperties.length && !styledRunProperties.length) return;
        if (gridSpan > 1) {
          targetCell.colSpan = gridSpan;
          targetCell.setAttribute("data-writer-colspan", String(gridSpan));
        }
        const verticalMerge = directChildren(properties || sourceCell, "vMerge")[0];
        const verticalMergeValue = verticalMerge ? (attr(verticalMerge, "val") || "continue") : "";
        if (verticalMergeValue === "restart") {
          let rowSpan = 1;
          let gridColumn = 0;
          for (const precedingCell of sourceCells.slice(0, cellIndex)) {
            const precedingProperties = directChildren(precedingCell, "tcPr")[0];
            const precedingSpan = Number(attr(directChildren(precedingProperties || sourceCell, "gridSpan")[0] || null, "val"));
            gridColumn += Number.isInteger(precedingSpan) && precedingSpan > 0 ? precedingSpan : 1;
          }
          for (const followingRow of sourceRows.slice(rowIndex + 1)) {
            const followingCells = directChildren(followingRow, "tc");
            let followingColumn = 0;
            let continuationFound = false;
            for (const followingCell of followingCells) {
              const followingProperties = directChildren(followingCell, "tcPr")[0];
              const followingSpan = Number(attr(directChildren(followingProperties || followingCell, "gridSpan")[0] || null, "val"));
              const span = Number.isInteger(followingSpan) && followingSpan > 0 ? followingSpan : 1;
              const merge = directChildren(followingProperties || followingCell, "vMerge")[0];
              const mergeValue = merge ? (attr(merge, "val") || "continue") : "";
              if (followingColumn === gridColumn && mergeValue === "continue") continuationFound = true;
              followingColumn += span;
            }
            if (!continuationFound) break;
            rowSpan += 1;
          }
          if (rowSpan > 1) {
            targetCell.rowSpan = rowSpan;
            targetCell.setAttribute("data-writer-rowspan", String(rowSpan));
          }
        }
        const css: string[] = [];
        // Les styles de tableaux WPS définissent aussi la typographie des
        // lignes/colonnes conditionnelles (gras, couleur, police et taille).
        const bold = runProperty("b");
        if (bold) css.push("font-weight:" + (["0", "false", "off"].includes(attr(bold, "val").toLowerCase()) ? "normal" : "bold"));
        const italic = runProperty("i");
        if (italic) css.push("font-style:" + (["0", "false", "off"].includes(attr(italic, "val").toLowerCase()) ? "normal" : "italic"));
        const runColor = resolveOoxmlColor(runProperty("color") || null, "val", "themeColor");
        if (runColor) css.push("color:" + runColor);
        const fonts = runProperty("rFonts");
        const fontFamily = attr(fonts || null, "ascii") || attr(fonts || null, "hAnsi") || attr(fonts || null, "eastAsia");
        if (/^[\\w ,'-]{1,80}$/.test(fontFamily)) css.push("font-family:'" + fontFamily.replace(/['\\\\]/g, "") + "'");
        const size = Number(attr(runProperty("sz") || null, "val"));
        if (Number.isFinite(size) && size >= 8 && size <= 400) css.push("font-size:" + (size / 2) + "pt");
        const shading = cellProperty("shd");
        const color = resolveOoxmlColor(shading || null, "fill", "themeFill");
        if (color) {
          targetCell.setAttribute("data-writer-cell-bg", color);
          css.push("background-color:" + color);
        }
        const vertical = attr(cellProperty("vAlign") || null, "val");
        if (["top", "center", "bottom"].includes(vertical)) css.push("vertical-align:" + (vertical === "center" ? "middle" : vertical));
        const cellMargins = directChildren(properties || sourceCell, "tcMar")[0];
        const padding = (["top", "right", "bottom", "left"] as const)
          .map(side => {
            const direct = directChildren(cellMargins || sourceCell, side)[0];
            const amount = direct ? Number(attr(direct, "w")) : marginCss(side);
            const unit = attr(direct || null, "type");
            return amount !== undefined && Number.isFinite(amount) && amount >= 0 && amount <= 31680
              && (!direct || !unit || unit === "dxa")
              ? Math.round((amount / 15) * 100) / 100 + "px" : "";
          });
        if (padding.some(Boolean)) css.push("padding:" + (padding.map(value => value || "0px").join(" ")));
        const cellBorders = cellProperty("tcBorders");
        const edgeNames = ["top", "right", "bottom", "left"] as const;
        const tableEdgeForCell = (edge: typeof edgeNames[number]) => {
          const outer = edge === "top" ? rowIndex === 0
            : edge === "bottom" ? rowIndex === sourceRows.length - 1
            : edge === "left" ? cellIndex === 0
            : cellIndex === sourceCells.length - 1;
          if (outer) return edge;
          return edge === "top" || edge === "bottom" ? "insideH" : "insideV";
        };
        const edges = edgeNames.map(edge => {
            const node = directChildren(cellBorders || sourceCell, edge)[0]
              || directChildren(tableBorders || sourceTable, tableEdgeForCell(edge))[0];
            if (!node) return null;
            const rawValue = attr(node, "val");
            const style = rawValue === "nil" || rawValue === "none" ? "none" : borderStyle(rawValue);
            const edgeColor = resolveOoxmlColor(node, "color", "themeColor");
            const size = Number(attr(node, "sz"));
            const width = Number.isFinite(size) && size > 0 ? Math.max(0.5, size / 6) : 0;
            
            targetCell.setAttribute("data-writer-cell-border-" + edge + "-style", style || "none");
            if (edgeColor) targetCell.setAttribute("data-writer-cell-border-" + edge + "-color", edgeColor);
            targetCell.setAttribute("data-writer-cell-border-" + edge + "-width", String(width));
            if (style && style !== "none" && edgeColor && width > 0) {
              css.push("border-" + edge + ":" + width + "px " + style + " " + edgeColor);
            } else if (style === "none") {
              css.push("border-" + edge + ":none");
            }
            return style && style !== "none" && edgeColor && width > 0
              ? { color: edgeColor, width, style }
              : null;
          });
          const valid = edges.filter((edge): edge is NonNullable<typeof edge> => edge !== null);
          const first = valid[0];
          if (first && valid.length === 4 && edges.every(edge => edge !== null) && valid.every(edge =>
            edge.color === first.color && edge.width === first.width && edge.style === first.style,
          )) {
            targetCell.setAttribute("data-writer-cell-border-color", first.color);
            targetCell.setAttribute("data-writer-cell-border-width", String(first.width));
            targetCell.setAttribute("data-writer-cell-border-style", first.style);
            // Un raccourci uniforme rend aussi la propriété lisible par les moteurs
            // CSS qui ne reconstruisent pas borderStyle depuis quatre côtés distincts.
            css.push("border:" + first.width + "px " + first.style + " " + first.color);
          }
        if (css.length) {
          const existing = targetCell.getAttribute("style") || "";
          targetCell.setAttribute("style", [existing, ...css].filter(Boolean).join(";"));
        }
      });
    });
  });
  return doc.body.innerHTML;
}

/** Lit les règles @page CSS embarquées dans un HTML importé.
 * Les feuilles distantes ne sont jamais téléchargées : seules les métadonnées
 * réellement présentes dans le fichier sont utilisées.
 */
export function htmlPageRulesToWriterLayout(html: string): ImportedDocxLayout | undefined {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const css = Array.from(doc.querySelectorAll("style"))
    .map(style => style.textContent || "")
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = Array.from(css.matchAll(/@page\s*([^{]*)\{([^}]*)\}/gi))
    .map(match => ({ name: (match[1] || "").trim().split(/\s+/)[0] || "", body: match[2] || "" }));
  if (!rules.length) return undefined;
  const namedRules = rules.filter(rule => rule.name);
  const referencedNames = new Set(Array.from(css.matchAll(/\bpage\s*:\s*([a-z_][\w-]*)/gi)).map(match => match[1]));
  let selected = rules.find(rule => !rule.name);
  if (namedRules.length === 1) selected = namedRules[0];
  else if (namedRules.length > 1) {
    const referenced = namedRules.filter(rule => referencedNames.has(rule.name));
    if (referenced.length === 1) selected = referenced[0];
    else return undefined;
  }
  if (!selected) return undefined;
  const declarations = new Map<string, string>();
  selected.body.split(";").forEach(declaration => {
    const separator = declaration.indexOf(":");
    if (separator < 0) return;
    const key = declaration.slice(0, separator).trim().toLowerCase();
    const value = declaration.slice(separator + 1).trim();
    if (key && value) declarations.set(key, value);
  });
  const toTwips = (raw: string | undefined): number | undefined => {
    if (!raw) return undefined;
    const normalized = raw.trim();
    if (/^[+-]?0(?:\.0+)?$/.test(normalized)) return 0;
    const match = normalized.match(/^([+-]?(?:\d+\.?\d*|\.\d+))\s*(cm|mm|in|pt|px|pc)$/i);
    if (!match) return undefined;
    const amount = Number(match[1]);
    if (!Number.isFinite(amount) || amount < 0) return undefined;
    const unit = match[2]!.toLowerCase();
    const factor = unit === "cm" ? 1440 / 2.54 : unit === "mm" ? 1440 / 25.4
      : unit === "in" ? 1440 : unit === "pt" ? 20 : unit === "pc" ? 240 : 15;
    return Math.round(amount * factor);
  };
  const sizeValue = declarations.get("size") || "A4";
  const sizeParts = sizeValue.split(/\s+/).filter(Boolean);
  const orientationToken = sizeParts.find(value => /^(portrait|landscape)$/i.test(value));
  let width: number | undefined;
  let height: number | undefined;
  const namedFormat = WRITER_PAPER_FORMATS.find(format => format.toLowerCase() === sizeParts[0]?.toLowerCase());
  if (namedFormat) {
    [width, height] = WRITER_PAPER_DIMENSIONS_TWIPS[namedFormat];
  } else if (sizeParts.length >= 2) {
    width = toTwips(sizeParts[0]);
    height = toTwips(sizeParts[1]);
  }
  if (width == null || height == null || width <= 0 || height <= 0) return undefined;
  const landscape = orientationToken ? orientationToken.toLowerCase() === "landscape" : width > height;
  if (landscape !== (width > height)) [width, height] = [height, width];
  // Le convertisseur de section bascule sur A4 si le format mesuré est inconnu.
  // Les marges CSS explicitement reconnues restent indépendamment applicables.
  const marginTokens = (declarations.get("margin") || "").split(/\s+/).filter(Boolean);
  const shorthand = marginTokens.length === 1 ? [marginTokens[0], marginTokens[0], marginTokens[0], marginTokens[0]]
    : marginTokens.length === 2 ? [marginTokens[0], marginTokens[1], marginTokens[0], marginTokens[1]]
    : marginTokens.length === 3 ? [marginTokens[0], marginTokens[1], marginTokens[2], marginTokens[1]]
    : marginTokens.length >= 4 ? marginTokens.slice(0, 4) : [];
  const marginKeys = ["top", "right", "bottom", "left"] as const;
  const marginValues: Record<string, number | undefined> = {};
  marginKeys.forEach((side, index) => {
    const explicit = declarations.get("margin-" + side);
    const raw = explicit || shorthand[index];
    if (raw !== undefined) marginValues[side] = toTwips(raw);
  });
  return {
    version: 2,
    ...docxSectionLayoutToWriterSettings(JSON.stringify({
      width, height, orientation: landscape ? "landscape" : "portrait",
      ...(marginValues["left"] !== undefined ? { left: marginValues["left"] } : {}),
      ...(marginValues["right"] !== undefined ? { right: marginValues["right"] } : {}),
      ...(marginValues["top"] !== undefined ? { top: marginValues["top"] } : {}),
      ...(marginValues["bottom"] !== undefined ? { bottom: marginValues["bottom"] } : {}),
    })),
  } as ImportedDocxLayout;
}

/** Convertit les règles CSS de saut de page HTML en frontières reconnues par Writer. */
export function htmlPageBreaksToWriterHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const declarations = (source: string): { before: boolean; after: boolean } => {
    const values = new Map<string, string>();
    source.split(";").forEach(part => {
      const separator = part.indexOf(":");
      if (separator < 0) return;
      values.set(part.slice(0, separator).trim().toLowerCase(), part.slice(separator + 1).trim().toLowerCase());
    });
    const isPage = (value: string | undefined) => Boolean(value && /^(?:always|page|left|right|recto|verso)$/i.test(value));
    return {
      before: isPage(values.get("page-break-before")) || isPage(values.get("break-before")),
      after: isPage(values.get("page-break-after")) || isPage(values.get("break-after")),
    };
  };
  const targets = new Map<Element, { before: boolean; after: boolean }>();
  const apply = (element: Element, rule: { before: boolean; after: boolean }) => {
    const current = targets.get(element) || { before: false, after: false };
    targets.set(element, { before: current.before || rule.before, after: current.after || rule.after });
  };
  const css = Array.from(doc.querySelectorAll("style")).map(style => style.textContent || "").join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const rule = declarations(match[2] || "");
    if (!rule.before && !rule.after) continue;
    for (const selector of (match[1] || "").split(",")) {
      const safeSelector = selector.trim();
      if (!safeSelector || safeSelector.startsWith("@")) continue;
      try { doc.querySelectorAll(safeSelector).forEach(element => apply(element, rule)); }
      catch { /* Un sélecteur CSS exotique ne doit pas interrompre l'import du contenu. */ }
    }
  }
  doc.body.querySelectorAll<HTMLElement>("[style]").forEach(element => {
    const rule = declarations(element.getAttribute("style") || "");
    if (rule.before || rule.after) apply(element, rule);
  });
  const insertMarker = (element: Element, position: "before" | "after") => {
    const adjacent = position === "before" ? element.previousElementSibling : element.nextElementSibling;
    if (adjacent?.classList.contains("page-break")) return;
    const marker = doc.createElement("div");
    marker.className = "page-break";
    marker.setAttribute("data-imported-page-break", "true");
    element.insertAdjacentElement(position === "before" ? "beforebegin" : "afterend", marker);
  };
  for (const [element, rule] of targets) {
    if (rule.before) insertMarker(element, "before");
    if (rule.after) insertMarker(element, "after");
    if (element.tagName === "BR" && (rule.before || rule.after)) element.remove();
  }
  return doc.body.innerHTML;
}

export async function importDocumentFile(file: File): Promise<{ html: string; layout?: ImportedDocxLayout; warnings?: string[] }> {
  if (hasWriterImportExtension(file.name, WRITER_IMPORT_FORMATS.image)) {
    if (file.size > 6 * 1024 * 1024) throw new Error("Image : 6 Mo maximum pour l’intégrer au document.");
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Lecture de l’image impossible."));
      reader.onerror = () => reject(new Error("Lecture de l’image impossible."));
      reader.readAsDataURL(file);
    });
    return { html: `<figure style="text-align:center"><img src="${dataUrl}" alt="${file.name.replace(/[<>&"]/g, "")}" style="max-width:100%;height:auto" /></figure>` };
  }
  // 1. Documents et modèles Word OOXML : .docx, .docm, .dotx et .dotm.
  // Les macros ne sont ni chargées ni exécutées ; seul le contenu documentaire est converti.
  if (isOpenXmlWordFileName(file.name)) {
    const mammoth = await import("mammoth");
    const buffer = await file.arrayBuffer();
    let layout: ImportedDocxLayout | undefined;
    const importWarnings: string[] = [];
    // Les préférences globales Word sont secondaires aux sections et au corps.
    // Signaler leur corruption tout en poursuivant l'import avec les données valides.
    const settingsPart = (await loadDocxZip(buffer)).file("word/settings.xml");
    if (settingsPart) {
      const settingsXml = new DOMParser().parseFromString(await settingsPart.async("string"), "application/xml");
      if (settingsXml.querySelector("parsererror")) {
        importWarnings.push("Réglages globaux Word illisibles (word/settings.xml) ; paramètres de section conservés");
      }
    }
    try {
      layout = await readDocxLayout(buffer);
      if (!layout) throw new Error("Les métadonnées de page Word n'ont pas pu être lues.");
    } catch (error) {
      // Les dimensions et marges conditionnent toute la pagination. Continuer
      // avec le préréglage Writer créerait un document visiblement différent.
      const detail = error instanceof Error && error.message ? " " + error.message : "";
      throw new Error("Import Word interrompu : impossible de préserver les sections, les marges et la géométrie des pages." + detail);
    }
    // Mammoth expose deux contrats d'entrée selon le runtime :
    // Buffer pour son adaptateur Node (tests/outils), ArrayBuffer dans le navigateur.
    const mammothInput = typeof Buffer !== "undefined"
      ? { buffer: Buffer.from(buffer) }
      : { arrayBuffer: buffer };
    const result = await mammoth.convertToHtml(
      mammothInput,
      {
        // Les images intégrées au DOCX sont conservées dans le HTML éditable.
        // Le nettoyeur n'accepte ensuite que les formats image intégrés sûrs.
        convertImage: mammoth.images.imgElement(async image => ({
          src: `data:${image.contentType};base64,${await image.read("base64")}`,
        })),
      },
    );
    if (!result.value.trim()) throw new Error("Document Word vide.");
    // Les propriétés qui déterminent la présentation et l'éditabilité ne sont
    // jamais facultatives : si une restauration échoue, ne pas livrer un DOCX
    // amputé en le présentant comme importé. Les commentaires restent une
    // annotation secondaire et peuvent être omis sans déformer le corps.
    const restoreRequired = async <T,>(label: string, action: () => Promise<T>): Promise<T> => {
      try {
        return await action();
      } catch (error) {
        const detail = error instanceof Error && error.message ? " " + error.message : "";
        console.error("[BERSA Writer] Import DOCX refusé : restauration essentielle impossible :", label, error);
        throw new Error("Import Word interrompu : " + label + " n'a pas pu être préservé." + detail);
      }
    };
    const restoreOptional = async <T,>(label: string, fallback: T, action: () => Promise<T>): Promise<T> => {
      try {
        return await action();
      } catch (error) {
        importWarnings.push(label);
        console.warn("[BERSA Writer] Élément secondaire non restauré :", label, error);
        return fallback;
      }
    };
    const withDirectFormatting = await restoreRequired("la mise en forme directe (polices, tailles et paragraphes)", () => restoreDocxDirectFormatting(result.value, buffer));
    const withBookmarks = await restoreRequired("les signets et renvois", () => restoreDocxBookmarks(withDirectFormatting, buffer));
    const withTableFormatting = await restoreRequired("la mise en forme des tableaux", () => restoreDocxTableFormatting(withBookmarks, buffer));
    const withNumbering = await restoreRequired("les listes et la numérotation", () => restoreDocxNumbering(withTableFormatting, buffer));
    const withPageBreaks = await restoreRequired("les sauts de page et de section", () => restoreDocxPageBreaks(withNumbering, buffer));
    const withImageDimensions = await restoreRequired("les dimensions et positions des images", () => restoreDocxImageDimensions(withPageBreaks, buffer));
    const withTextBoxes = await restoreRequired("les zones de texte et les formes", () => restoreDocxTextBoxes(withImageDimensions, buffer));
    const withComments = await restoreOptional("Commentaires Word", withTextBoxes, () => restoreMammothComments(withTextBoxes, buffer));
    const withEndnotes = await restoreRequired("les notes de fin", () => restoreDocxEndnotes(withComments, buffer));
    const withDocxFootnotes = await restoreRequired("les notes de bas de page", () => restoreDocxFootnotes(withEndnotes, buffer, layout));
    const safeHtml = sanitizeDocumentHtml(restoreMammothFootnotes(withDocxFootnotes, layout));
    const structuredHtml = await restoreRequired("la structuration des pages et sections", () => structureDocxSectionPages(safeHtml, buffer));
    const retainedHtml = retainDocxSourcePageCount(structuredHtml, layout?.sourcePageCount);
    return { html: retainedHtml, ...(layout ? { layout } : {}), ...(importWarnings.length ? { warnings: importWarnings } : {}) };
  }

  // 2. RTF : conversion locale des paragraphes et marques typographiques.
  if (hasWriterImportExtension(file.name, WRITER_IMPORT_FORMATS.richText)) {
    const source = await readDocumentText(file);
    const html = sanitizeDocumentHtml(decodeRtfToHtml(source));
    const layout = readRtfLayout(source);
    return { html, ...(layout ? { layout } : {}) };
  }

  // 3. OpenDocument Text (.odt), format natif de LibreOffice et pris en charge par WPS.
  if (hasWriterImportExtension(file.name, WRITER_IMPORT_FORMATS.openDocument)) {
    const buffer = await file.arrayBuffer();
    const html = await readOdtHtml(buffer);
    let layout: ImportedDocxLayout | undefined;
    let warnings: string[] = [];
    try {
      layout = await readOdtLayout(buffer);
    } catch (error) {
      // Le texte ODT reste importable, mais l'échec de géométrie ne doit pas
      // être silencieux : l'utilisateur doit savoir que les marges peuvent différer.
      warnings = ["Géométrie des pages et marges ODT non restaurée"];
      console.warn("[BERSA Writer] Géométrie ODT non restaurée :", error);
      layout = undefined;
    }
    return { html, ...(layout ? { layout } : {}), ...(warnings.length ? { warnings } : {}) };
  }

  // 4. Pages HTML et anciens fichiers .doc exportés en HTML.
  if (hasWriterImportExtension(file.name, WRITER_IMPORT_FORMATS.web) || /\.doc$/i.test(file.name)) {
    const text = await readDocumentText(file);
    if (/<(?:!doctype\s+html|html|body|p|div)\b/i.test(text)) {
      const layout = htmlPageRulesToWriterLayout(text);
      const withPageBreaks = htmlPageBreaksToWriterHtml(text);
      return { html: sanitizeDocumentHtml(restoreMammothFootnotes(withPageBreaks)), ...(layout ? { layout } : {}) };
    }
    if (/\.doc$/i.test(file.name)) {
      throw new Error("Ce fichier .doc est un ancien format Word binaire. Ouvrez-le dans Word ou WPS puis enregistrez-le en .docx avant de l’importer.");
    }
    return { html: textHtml(text) };
  }

  // 5. Fichiers PDF (extraction du texte et pagination)
  if (hasWriterImportExtension(file.name, WRITER_IMPORT_FORMATS.pdf)) {
    const pdfjs = await import("pdfjs-dist");
    try {
      const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
            pdfjs.GlobalWorkerOptions.workerSrc = (worker.default || worker) as unknown as string;
    } catch (error) {
      const detail = error instanceof Error && error.message ? " " + error.message : "";
      throw new Error("Import PDF interrompu : le moteur de lecture PDF n’a pas pu être initialisé." + detail);
    }
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const pages: string[] = [];
    const pageSizes: Array<{ width: number; height: number }> = [];
    let ocrWorker: Awaited<ReturnType<typeof import("tesseract.js").createWorker>> | null = null;
    try {
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        const viewport = page.getViewport({ scale: 1 });
        pageSizes.push({ width: viewport.width, height: viewport.height });
        const text = await page.getTextContent();
        const editableText = pdfTextItemsToHtml(text.items, text.styles);
        if (editableText.trim()) {
          pages.push(editableText);
          continue;
        }
        // Les PDF issus d'un scanner n'ont souvent aucune couche texte. L'OCR
        // local évite de bloquer l'importation de tout le document.
        const ocrViewport = page.getViewport({ scale: 1.75 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.ceil(ocrViewport.width));
        canvas.height = Math.max(1, Math.ceil(ocrViewport.height));
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("Canvas indisponible pour lire une page PDF numérisée.");
        try {
          await page.render({ canvas, canvasContext: context, viewport: ocrViewport }).promise;
          if (!ocrWorker) {
            const { createWorker } = await import("tesseract.js");
            ocrWorker = await createWorker("fra+eng");
          }
          const recognized = await ocrWorker.recognize(canvas);
          const ocrHtml = pdfOcrTextToHtml(recognized.data.text);
          if (!ocrHtml.trim()) throw new Error("Aucun texte n’a pu être reconnu sur la page " + n + " du PDF.");
          pages.push(ocrHtml);
        } finally {
          canvas.width = 1;
          canvas.height = 1;
        }
      }
    } finally {
      if (ocrWorker) await ocrWorker.terminate();
      await pdf.cleanup();
    }
    if (!pages.join("").trim()) throw new Error("Aucun texte exploitable n’a été trouvé dans ce PDF.");
    const layout = pdfPageSizesToWriterLayout(pageSizes);
    return {
      html: pdfPagesToWriterHtml(pages, pageSizes),
      ...(layout ? { layout } : {}),
    };
  }

  // 6. CSV : tableau lisible avec détection du séparateur et des champs entre guillemets
  if (hasWriterImportExtension(file.name, WRITER_IMPORT_FORMATS.spreadsheetText)) return { html: csvHtml(await readDocumentText(file)) };

  // 7. Markdown : titres, listes, citations, code et liens sûrs
  if (hasWriterImportExtension(file.name, WRITER_IMPORT_FORMATS.markdown)) return { html: markdownHtml(await readDocumentText(file)) };

  // 8. Fichiers texte simples
  if (hasWriterImportExtension(file.name, WRITER_IMPORT_FORMATS.plainText)) return { html: textHtml(await readDocumentText(file)) };

  throw new Error("Format non pris en charge. Formats disponibles : " + WRITER_IMPORT_ACCEPT.split(",").join(", ") + ". Les anciens .doc binaires doivent être convertis en .docx.");
}

function textHtml(text: string) {
  return text.split(/\n/).map(line => `<p>${line.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}</p>`).join("");
}


function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function csvHtml(source: string) {
  const firstLine = source.split(/\r?\n/, 1)[0] ?? "";
  const candidates = [",", ";", "\t"];
  const delimiter = candidates.sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0] ?? ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '"' && quoted && source[i + 1] === '"') { cell += '"'; i++; }
    else if (ch === '"') quoted = !quoted;
    else if (ch === delimiter && !quoted) { row.push(cell); cell = ""; }
    else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && source[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(value => value.trim())) rows.push(row);
  if (!rows.length) return "<p>Le fichier CSV est vide.</p>";
  const header = rows[0] ?? [];
  if (!header.length) return "<p>Le fichier CSV ne contient pas d’en-tête.</p>";
  const body = rows.slice(1);
  return '<div class="csv-reader"><table><thead><tr>' + header.map(v => '<th>' + escapeHtml(v) + '</th>').join("") +
    '</tr></thead><tbody>' + body.map(values => '<tr>' + header.map((_, i) => '<td>' + escapeHtml(values[i] ?? "") + '</td>').join("") + '</tr>').join("") +
    '</tbody></table></div><p><small>' + body.length.toLocaleString("fr-FR") + ' ligne(s) · ' + header.length.toLocaleString("fr-FR") + ' colonne(s)</small></p>';
}

function markdownHtml(source: string) {
  const lines = source.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  let paragraph: string[] = [], list: "ul" | "ol" | null = null, code: string[] | null = null;
  const inline = (raw: string) => {
    let value = escapeHtml(raw);
    value = value.replace(/`([^`]+)`/g, "<code>$1</code>");
    value = value.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    value = value.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    value = value.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    return value;
  };
  const flushParagraph = () => { if (paragraph.length) { out.push("<p>" + paragraph.map(inline).join("<br>") + "</p>"); paragraph = []; } };
  const closeList = () => { if (list) { out.push("</" + list + ">"); list = null; } };
  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      flushParagraph(); closeList();
      if (code) { out.push("<pre><code>" + escapeHtml(code.join("\n")) + "</code></pre>"); code = null; }
      else code = [];
      continue;
    }
    if (code) { code.push(line); continue; }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (heading) { flushParagraph(); closeList(); const level = heading[1]?.length ?? 1; out.push("<h" + level + ">" + inline(heading[2] ?? "") + "</h" + level + ">"); }
    else if (bullet || numbered) {
      flushParagraph(); const nextList = bullet ? "ul" : "ol";
      if (list !== nextList) { closeList(); out.push("<" + nextList + ">"); list = nextList; }
      out.push("<li>" + inline((bullet ?? numbered)?.[1] ?? "") + "</li>");
    } else if (/^\s*>/.test(line)) { flushParagraph(); closeList(); out.push("<blockquote>" + inline(line.replace(/^\s*>\s?/, "")) + "</blockquote>"); }
    else if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { flushParagraph(); closeList(); out.push("<hr>"); }
    else if (!line.trim()) { flushParagraph(); closeList(); }
    else { closeList(); paragraph.push(line); }
  }
  if (code) out.push("<pre><code>" + escapeHtml(code.join("\n")) + "</code></pre>");
  flushParagraph(); closeList();
  return out.join("") || "<p></p>";
}