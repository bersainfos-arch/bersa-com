import { WRITER_PAPER_DIMENSIONS_TWIPS, writerPageSize, type WriterPaperFormat } from "./writer-viewport";
import { Extension, Mark, type Editor } from "@tiptap/core";

export const WriterLayout = Extension.create({
  name: "writerLayout",
  addGlobalAttributes() {
    const sharedAttributes = {
      paragraphSpacing: { default: null, parseHTML: (el: HTMLElement) => el.style.marginBottom || null, renderHTML: (a: Record<string, any>) => a["paragraphSpacing"] ? { style: `margin-bottom:${a["paragraphSpacing"]}` } : {} },
      paragraphBefore: { default: null, parseHTML: (el: HTMLElement) => el.style.marginTop || null, renderHTML: (a: Record<string, any>) => a["paragraphBefore"] ? { style: "margin-top:" + a["paragraphBefore"] } : {} },
      paragraphLine: { default: null, parseHTML: (el: HTMLElement) => el.style.lineHeight || null, renderHTML: (a: Record<string, any>) => a["paragraphLine"] ? { style: `line-height:${a["paragraphLine"]}` } : {} },
      keepTogether: { default: false, parseHTML: (el: HTMLElement) => el.dataset["keep"] === "true", renderHTML: (a: Record<string, any>) => a["keepTogether"] ? { "data-keep": "true", style: "break-inside:avoid" } : {} },
      dropCap: { default: false, parseHTML: (el: HTMLElement) => el.dataset["dropCap"] === "true", renderHTML: (a: Record<string, any>) => a["dropCap"] ? { "data-drop-cap": "true" } : {} },
      textBox: { default: false, parseHTML: (el: HTMLElement) => el.dataset["textBox"] === "true", renderHTML: (a: Record<string, any>) => a["textBox"] ? { "data-text-box": "true" } : {} },
      paragraphBorder: { default: false, parseHTML: (el: HTMLElement) => el.dataset["border"] === "true", renderHTML: (a: Record<string, any>) => a["paragraphBorder"] ? { "data-border": "true", style: `border: ${a["paragraphBorderWidth"] || "1pt"} ${a["paragraphBorderStyle"] || "solid"} ${a["paragraphBorderColor"] || "#808080"}; padding: 3pt 5pt` } : {} },
      paragraphBorderColor: { default: "#808080", parseHTML: (el: HTMLElement) => el.style.borderColor || "#808080", renderHTML: () => ({}) },
      paragraphBorderWidth: { default: "1pt", parseHTML: (el: HTMLElement) => el.style.borderWidth || "1pt", renderHTML: () => ({}) },
      paragraphBorderStyle: { default: "solid", parseHTML: (el: HTMLElement) => el.style.borderStyle || "solid", renderHTML: () => ({}) },
      paragraphBackground: { default: null, parseHTML: (el: HTMLElement) => el.style.backgroundColor || null, renderHTML: (a: Record<string, any>) => a["paragraphBackground"] ? { style: `background-color: ${a["paragraphBackground"]}` } : {} },
      paragraphDirection: { default: "auto", parseHTML: (el: HTMLElement) => el.getAttribute("dir") || "auto", renderHTML: (a: Record<string, any>) => a["paragraphDirection"] && a["paragraphDirection"] !== "auto" ? { dir: a["paragraphDirection"], style: `direction: ${a["paragraphDirection"]}` } : { dir: "auto" } },
      paragraphTabSize: { default: null, parseHTML: (el: HTMLElement) => el.dataset["tabSize"] || null, renderHTML: (a: Record<string, any>) => a["paragraphTabSize"] ? { "data-tab-size": a["paragraphTabSize"], style: `tab-size: ${a["paragraphTabSize"]}; white-space: pre-wrap` } : {} },
      widowControl: { default: true, parseHTML: (el: HTMLElement) => el.dataset["widowControl"] !== "false", renderHTML: (a: Record<string, any>) => a["widowControl"] === false ? { "data-widow-control": "false", style: "widows:1;orphans:1" } : { "data-widow-control": "true", style: "widows:2;orphans:2" } },
      pageBreakBefore: { default: false, parseHTML: (el: HTMLElement) => el.dataset["pageBreakBefore"] === "true", renderHTML: (a: Record<string, any>) => a["pageBreakBefore"] ? { "data-page-break-before": "true", style: "break-before:page;page-break-before:always" } : {} },
    };
    const keepWithNext = (defaultValue: boolean) => ({
      default: defaultValue,
      parseHTML: (el: HTMLElement) => el.dataset["keepNext"] === "true" ? true : el.dataset["keepNext"] === "false" ? false : defaultValue,
      renderHTML: (a: Record<string, any>) => a["keepWithNext"]
        ? { "data-keep-next": "true", style: "break-after:avoid-page;page-break-after:avoid" }
        : defaultValue ? { "data-keep-next": "false", style: "break-after:auto;page-break-after:auto" } : {},
    });
    return [
      { types: ["paragraph"], attributes: { ...sharedAttributes, keepWithNext: keepWithNext(false) } },
      { types: ["heading"], attributes: { ...sharedAttributes, keepWithNext: keepWithNext(true) } },
    ];
  },
});

export function collectBookmarks(editor: Editor): string[] {
  const names = new Set<string>();
  editor.state.doc.descendants(node => {
    if (!node.isText) return;
    for (const mark of node.marks) {
      if (mark.type.name !== "bookmark") continue;
      const name = String(mark.attrs["name"] || "").trim();
      if (name) names.add(name);
    }
  });
  return Array.from(names);
}

export function findBookmarkRange(editor: Editor, name: string): { from: number; to: number } | null {
  const targetName = name.trim();
  if (!targetName) return null;
  let range: { from: number; to: number } | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText) return true;
    const marked = node.marks.some(mark =>
      mark.type.name === "bookmark" && String(mark.attrs["name"] || "").trim() === targetName
    );
    if (!marked) return true;
    const end = pos + node.nodeSize;
    if (!range) {
      range = { from: pos, to: end };
      return true;
    }
    if (pos <= range.to) {
      range.to = Math.max(range.to, end);
      return true;
    }
    return false;
  });
  return range;
}

export const Bookmark = Mark.create({
  name: "bookmark",
  inclusive: false,
  addAttributes: () => ({
    name: { default: "", parseHTML: el => el.getAttribute("data-bookmark") },
    // Les liens internes Word utilisent des fragments #id. Conserver l'identifiant
    // sur le marqueur ProseMirror est indispensable : l'id du paragraphe parent
    // est sinon perdu au parsing HTML.
    id: { default: "", parseHTML: el => el.getAttribute("id") || "" },
  }),
  parseHTML: () => [{ tag: "span[data-bookmark]" }],
  renderHTML: ({ mark }) => ["span", {
    "data-bookmark": mark.attrs["name"],
    ...(mark.attrs["id"] ? { id: mark.attrs["id"] } : {}),
  }, 0],
});

export function setParagraphLayout(editor: Editor, attrs: Record<string, unknown>) {
  const { from, to, $from } = editor.state.selection;
  const tr = editor.state.tr;
  const updated = new Set<number>();
  let changed = false;
  const apply = (node: { type: { name: string }; attrs: Record<string, unknown> }, pos: number) => {
    if (!["paragraph", "heading"].includes(node.type.name) || updated.has(pos)) return;
    updated.add(pos);
    const nextAttrs = { ...node.attrs, ...attrs };
    if (Object.keys(attrs).every(key => Object.is(node.attrs[key], nextAttrs[key]))) return;
    tr.setNodeMarkup(pos, undefined, nextAttrs);
    changed = true;
  };
  if (from === to) {
    if (["paragraph", "heading"].includes($from.parent.type.name)) apply($from.parent as never, $from.before());
  } else {
    editor.state.doc.nodesBetween(from, to, (node, pos) => apply(node as never, pos));
  }
  if (changed && tr.docChanged) editor.view.dispatch(tr);
  editor.commands.focus();
  return changed;
}

export function changeCase(editor: Editor, mode: "upper" | "lower" | "sentence" | "title" | "toggle") {
  const { from, to } = editor.state.selection;
  if (from === to) return false;
  const replacements: Array<{ from: number; to: number; text: string }> = [];
  // Le contexte avant la sélection est indispensable pour les sélections partielles :
  // une sélection au milieu d'un mot ou d'une phrase ne doit pas créer une fausse majuscule.
  let context = editor.state.doc.textBetween(0, from, "\n", "\n");
  let previousParent: typeof editor.state.doc | null = null;
  editor.state.doc.nodesBetween(from, to, (node, pos, parent) => {
    if (!node.isText || !node.text) return;
    const start = Math.max(from, pos), end = Math.min(to, pos + node.nodeSize);
    const original = node.text.slice(start - pos, end - pos);
    if (previousParent && parent !== previousParent) context += "\n";
    previousParent = parent;
    const lower = original.toLocaleLowerCase("fr");
    let transformed = original;
    if (mode === "upper") transformed = original.toLocaleUpperCase("fr");
    else if (mode === "lower") transformed = lower;
    else if (mode === "toggle") {
      transformed = Array.from(original).map(char =>
        char === char.toLocaleUpperCase("fr") && char !== char.toLocaleLowerCase("fr")
          ? char.toLocaleLowerCase("fr") : char.toLocaleUpperCase("fr")
      ).join("");
    } else {
      let prefix = context;
      transformed = Array.from(lower).map(char => {
        let result = char;
        if (/\p{L}/u.test(char)) {
          const boundary = mode === "title"
            ? /[\s\-'\u2019]$/u.test(prefix) || prefix.length === 0
            : /(?:^|[.!?]\s+|\n+)$/u.test(prefix);
          if (boundary) result = char.toLocaleUpperCase("fr");
        }
        prefix += char;
        return result;
      }).join("");
    }
    replacements.push({ from: start, to: end, text: transformed });
    context += original;
  });
  const tr = editor.state.tr;
  replacements.reverse().forEach(r => tr.insertText(r.text, r.from, r.to));
  editor.view.dispatch(tr);
  return true;
}
export function pageGeometry(width: number, landscape = false, format: WriterPaperFormat = "A4") {
  const paper = writerPageSize(format, landscape ? "Paysage" : "Portrait");
  const height = width * paper.height / paper.width;
  return { height, stride: height + 16 };
}
/** Page layout (header/footer/numbering) saved alongside document HTML as a trailing comment. */
export type SavedLayout = { sourcePageCount?: number | undefined; version?: 2 | undefined; pageInsets?: { top: number; right: number; bottom: number; left: number } | null | undefined; headerText?: string; footerText?: string; pageNumbers?: boolean; pageNumberPosition?: "header" | "footer" | undefined; differentFirstPage?: boolean; margin?: string; orientation?: string; format?: string; columns?: number | undefined; columnEqualWidth?: boolean | undefined; columnDefinitions?: Array<{ width: string; space: string }> | undefined; columnGap?: number | undefined; columnSeparator?: boolean | undefined; pageBorder?: boolean | undefined; pageColor?: string | undefined; pageBorderColor?: string | undefined; pageBorderEdges?: Record<string, { val?: string; sz?: number; space?: number; color?: string }> | undefined; lineSpacing?: string | undefined; watermark?: string | undefined; lineNumbers?: boolean | undefined; ruler?: boolean | undefined; viewMode?: string | undefined; nightMode?: boolean | undefined; eyeCare?: boolean | undefined; spellcheck?: boolean | undefined; spellcheckLanguage?: string | undefined; showComments?: boolean | undefined; showRevisions?: boolean | undefined; showMarks?: boolean | undefined; fontFamily?: string | undefined; fontSize?: string | undefined; pageNumberAlign?: PageNumberAlign | undefined; pageNumberFormat?: PageNumberFormat | undefined; pageNumberFormatWord?: string | undefined; pageNumberStart?: number | undefined; headerDistance?: string | undefined; footerDistance?: string | undefined; firstHeaderText?: string | undefined; firstFooterText?: string | undefined; differentOddEvenPages?: boolean | undefined; evenHeaderText?: string | undefined; evenFooterText?: string | undefined; headerAlign?: "left" | "center" | "right" | undefined; footerAlign?: "left" | "center" | "right" | undefined; footnoteNumberFormat?: "arabic" | "roman" | "letters" | undefined; footnoteStartAt?: number | undefined; footnoteNumberingRestart?: "continuous" | "eachPage" | "eachSection" | undefined; footnotePosition?: "beneathText" | "pageBottom" | undefined; footnoteSeparator?: "solid" | "dotted" | "double" | "none" | undefined; footnoteSeparatorColor?: string | undefined; footnoteSeparatorWidth?: number | undefined; footnoteSeparatorSpace?: number | undefined };

/**
 * Résout les réglages physiques communs du document avant toute mesure ou export.
 * Les champs inconnus sont conservés pour ne pas détruire les métadonnées importées ;
 * seuls les paramètres consommés par la géométrie sont normalisés ici.
 */
export function normalizeWriterPageSettings(
  raw: unknown,
  fallback: Record<string, unknown> = {},
): Record<string, unknown> {
  let parsed = raw;
  if (typeof parsed === "string") {
    try { parsed = JSON.parse(parsed) as unknown; } catch { parsed = null; }
  }
  const source = parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? parsed as Record<string, unknown> : {};
  const values: Record<string, unknown> = { ...fallback, ...source };
  const format = values["format"];
  if (typeof format === "string" && Object.prototype.hasOwnProperty.call(WRITER_PAPER_DIMENSIONS_TWIPS, format)) {
    values["format"] = format;
  } else if (typeof fallback["format"] === "string" && Object.prototype.hasOwnProperty.call(WRITER_PAPER_DIMENSIONS_TWIPS, fallback["format"])) {
    values["format"] = fallback["format"];
  } else {
    values["format"] = "A4";
  }
  const orientation = values["orientation"];
  const fallbackOrientation = fallback["orientation"];
  values["orientation"] = orientation === "Paysage" || orientation === "landscape"
    ? "Paysage"
    : orientation === "Portrait" || orientation === "portrait"
      ? "Portrait"
      : fallbackOrientation === "Paysage" || fallbackOrientation === "landscape" ? "Paysage" : "Portrait";
  const margin = values["margin"];
  if (margin !== "Normales" && margin !== "Étroites" && margin !== "Larges") delete values["margin"];
  const columns = Number(values["columns"] ?? 1);
  values["columns"] = Math.max(1, Math.min(12, Number.isFinite(columns) ? Math.floor(columns) : 1));
  const gap = Number(values["columnGap"] ?? 24);
  values["columnGap"] = values["columns"] === 1 ? 24 : Math.max(8, Math.min(72, Number.isFinite(gap) ? gap : 24));
  for (const key of ["columnEqualWidth", "columnSeparator", "pageBorder", "pageNumbers", "differentFirstPage", "differentOddEvenPages", "lineNumbers"] as const) {
    if (typeof values[key] !== "boolean") delete values[key];
  }
  const insets = values["pageInsets"];
  if (insets && typeof insets === "object" && !Array.isArray(insets)) {
    const candidate = insets as Record<string, unknown>;
    const safeInsets: Record<string, number> = {};
    for (const side of ["top", "right", "bottom", "left"] as const) {
      const amount = Number(candidate[side]);
      if (Number.isFinite(amount)) safeInsets[side] = Math.max(0, amount);
    }
    if (Object.keys(safeInsets).length === 4) {
      // Les marges importées sont des mesures documentaires, pas une préférence
      // d'affichage. Ne jamais les réduire pour inventer une zone de rédaction
      // minimale : si elles occupent toute la feuille, le moteur doit signaler
      // l'absence d'espace utile plutôt que faire chevaucher ou déplacer le texte.
      values["pageInsets"] = safeInsets;
    } else delete values["pageInsets"];
  } else if (insets !== undefined) delete values["pageInsets"];
  for (const key of ["headerDistance", "footerDistance"] as const) {
    const value = values[key];
    if (value !== undefined && (typeof value !== "string" || !/^\d+(?:\.\d+)?\s*(?:cm|mm|in|px)?$/i.test(value.trim()))) delete values[key];
  }
  const fontFamily = values["fontFamily"];
  if (fontFamily !== undefined && (typeof fontFamily !== "string" || !/^[\w\s,'-]{1,80}$/.test(fontFamily.trim()))) delete values["fontFamily"];
  const fontSize = values["fontSize"];
  if (fontSize !== undefined && (typeof fontSize !== "string" || !/^\d+(?:\.\d+)?(?:pt|px|em|rem|%)?$/i.test(fontSize.trim()))) delete values["fontSize"];
  const lineSpacing = Number(values["lineSpacing"]);
  if (values["lineSpacing"] !== undefined && (!Number.isFinite(lineSpacing) || lineSpacing <= 0 || lineSpacing > 10)) delete values["lineSpacing"];
  const color = values["pageColor"];
  if (color !== undefined && (typeof color !== "string" || color.length > 64 || !/^(?:#[0-9a-f]{3,8}|rgba?\([\d.,%\s]+\)|[a-z]{3,20})$/i.test(color.trim()))) delete values["pageColor"];
  const borderColor = values["pageBorderColor"];
  if (borderColor !== undefined && (typeof borderColor !== "string" || !/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(borderColor.trim()))) delete values["pageBorderColor"];
  if (Array.isArray(values["columnDefinitions"])) {
    values["columnDefinitions"] = (values["columnDefinitions"] as unknown[]).slice(0, 12).filter(item =>
      Boolean(item) && typeof item === "object" && !Array.isArray(item)
      && ["width", "space"].every(key => {
        const value = (item as Record<string, unknown>)[key];
        return value === undefined || ((typeof value === "string" || typeof value === "number")
          && String(value).length <= 32 && /^[\d.]+(?:cm|mm|in|px|%)?$/i.test(String(value)));
      }));
  } else if (values["columnDefinitions"] !== undefined) delete values["columnDefinitions"];
  return values;
}

const LAYOUT_RE = /<!--BERSA_LAYOUT:([A-Za-z0-9+/=]*)-->\s*$/;
/** Unifie les mesures des marges de l'écran, du PDF et de Word. */
export type WriterMarginPreset = "Normales" | "Étroites" | "Larges";
export function writerMarginScale(margin: WriterMarginPreset): number {
  return margin === "Étroites" ? 0.5 : margin === "Larges" ? 1.378 : 1;
}
export function writerMarginPixels(margin: WriterMarginPreset): number {
  return 96 * writerMarginScale(margin);
}


/** Choisit automatiquement une encre à contraste élevé pour la couleur du papier. */
export function writerInkForColor(color: string): "#111827" | "#f8fafc" {
  const value = String(color || "").trim().toLowerCase();
  let channels: [number, number, number] | null = null;
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1];
  if (hex) {
    const expanded = hex.length === 3 ? hex.split("").map(char => char + char).join("") : hex;
    channels = [
      parseInt(expanded.slice(0, 2), 16),
      parseInt(expanded.slice(2, 4), 16),
      parseInt(expanded.slice(4, 6), 16),
    ];
  } else {
    const rgb = value.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+)?\s*\)$/);
    if (rgb) channels = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])].map(channel => Math.min(255, channel)) as [number, number, number];
  }
  if (!channels) return "#111827";
  const linear = channels.map(channel => {
    const normalized = channel / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
  return luminance < 0.179 ? "#f8fafc" : "#111827";
}

/** Indique si un groupe typographique doit passer ensemble à la page suivante. */
export function shouldMoveKeptGroup(usedHeight: number, groupHeight: number, usableHeight: number): boolean {
  return usedHeight > 0 && groupHeight > 0 && groupHeight <= usableHeight && usedHeight + groupHeight > usableHeight;
}

/** Convertit une distance de mise en page en pixels CSS à 96 dpi. */
export function distanceToPixels(value = "1.25cm"): number {
  const match = String(value).trim().match(/^([\d.]+)\s*(cm|mm|in|px)?$/i);
  if (!match) return 1.25 * 96 / 2.54;
  const amount = Math.max(0, Number(match[1]) || 0);
  const unit = (match[2] || "cm").toLowerCase();
  return unit === "mm" ? amount * 96 / 25.4
    : unit === "in" ? amount * 96
    : unit === "px" ? amount
    : amount * 96 / 2.54;
}

/** Réserve la zone d'en-tête et de pied de page pour éviter le chevauchement du corps. */
export function writerPageReserves(
  marginPx: number,
  headerDistance = "1.25cm",
  footerDistance = "1.25cm",
  headerExtraPx = 30,
  footerExtraPx = 30,
) {
  const margin = Math.max(0, Number.isFinite(marginPx) ? marginPx : 0);
  // Une mesure DOM transitoire ou invalide ne doit jamais produire un padding NaN
  // qui supprimerait la marge de sécurité et ferait se chevaucher le corps et l'en-tête.
  const safeHeaderExtra = Number.isFinite(headerExtraPx) ? Math.max(30, headerExtraPx) : 30;
  const safeFooterExtra = Number.isFinite(footerExtraPx) ? Math.max(30, footerExtraPx) : 30;
  return {
    top: Math.max(margin, distanceToPixels(headerDistance) + safeHeaderExtra),
    // La réserve basse suit la position réelle du pied de page, pas la marge
    // générale du document : garder la marge entière ici bloquait inutilement
    // la dernière bande de rédaction au-dessus du pied. La hauteur du pied
    // (et un dégagement minimal) reste protégée contre tout chevauchement.
    // Le pied et les notes restent dans la marge basse : la zone de rédaction
    // ne peut jamais descendre sous la marge physique choisie. Les notes qui
    // remontent au-dessus de cette limite sont ensuite réservées au pixel près
    // par calculateWriterNoteOverlapReserve, sans bloquer la marge entière.
    bottom: Math.max(margin, distanceToPixels(footerDistance) + safeFooterExtra),
  };
}

/** Convertit les distances en twips Word avec la convention 567 twips par centimètre. */
export function distanceToTwips(value = "1.25cm"): number {
  const match = String(value).trim().match(/^([0-9.]+)(cm|mm|in|px)?$/i);
  if (!match) return Math.round(1.25 * 567);
  const amount = Math.max(0, Number(match[1]) || 0);
  const unit = (match[2] || "cm").toLowerCase();
  return Math.round(unit === "mm" ? amount * 56.7
    : unit === "in" ? amount * 1440
    : unit === "px" ? amount * 15
    : amount * 567);
}

/** Capture les paramètres physiques de la section qui précède un saut Word.
 * Les valeurs sont enregistrées en twips afin que l'export ne dépende pas
 * des réglages globaux modifiés après l'insertion du saut.
 */
export function buildWriterSectionLayout(settings: {
  format?: string;
  orientation?: string;
  margin?: string;
  columns?: number;
  columnGap?: number;
  columnSeparator?: boolean;
  columnEqualWidth?: boolean;
  columnDefinitions?: Array<{ width: string | number; space: string | number }>;
  headerDistance?: string;
  footerDistance?: string;
  differentFirstPage?: boolean;
  pageInsets?: { top?: number; right?: number; bottom?: number; left?: number } | null;
  pageWidthPx?: number;
  pageHeightPx?: number;
  pageNumberFormatWord?: string | undefined;
  pageNumberStart?: number | undefined;
}): string {
  const requestedFormat = String(settings.format || "");
  const format = (Object.prototype.hasOwnProperty.call(WRITER_PAPER_DIMENSIONS_TWIPS, requestedFormat)
    ? requestedFormat
    : "A4") as WriterPaperFormat;
  const [baseWidth, baseHeight] = WRITER_PAPER_DIMENSIONS_TWIPS[format];
  const landscape = settings.orientation === "Paysage";
  // Les dimensions importées sont déjà orientées et stockées en pixels CSS.
  // Les convertir directement en twips évite de remplacer un papier Word
  // personnalisé par le preset A4 utilisé uniquement pour les menus.
  const customWidth = Number(settings.pageWidthPx);
  const customHeight = Number(settings.pageHeightPx);
  const hasCustomDimensions = Number.isFinite(customWidth) && customWidth > 0
    && Number.isFinite(customHeight) && customHeight > 0;
  const pageWidthTwips = hasCustomDimensions ? Math.round(customWidth * 15) : landscape ? baseHeight : baseWidth;
  const pageHeightTwips = hasCustomDimensions ? Math.round(customHeight * 15) : landscape ? baseWidth : baseHeight;
  const margin = Math.round(1440 * writerMarginScale(
    settings.margin === "Étroites" || settings.margin === "Larges" ? settings.margin : "Normales",
  ));
  // Les pageInsets sont stockés en pixels CSS dans Writer ; Word attend des twips.
  // On conserve chaque côté indépendamment et on garantit au moins 20 % de zone imprimable.
  const rawInsets = settings.pageInsets;
  // Les marges sont des mesures physiques du document : ne jamais les réduire
  // pour forcer une zone imprimable artificielle. Si leur somme dépasse le papier,
  // le document conserve ses valeurs exactes et la zone de texte devient nulle.
  const readInset = (key: "top" | "right" | "bottom" | "left") => {
    const raw = rawInsets?.[key];
    const px = raw === undefined || raw === null || !Number.isFinite(Number(raw)) ? margin / 15 : Math.max(0, Number(raw));
    return Math.round(px * 15);
  };
  const insets = {
    top: readInset("top"),
    right: readInset("right"),
    bottom: readInset("bottom"),
    left: readInset("left"),
  };
  const requestedColumns = Number(settings.columns);
  const columns = Math.max(1, Math.min(12, Number.isFinite(requestedColumns) ? Math.floor(requestedColumns) : 1));
  const requestedGap = Number(settings.columnGap);
  const columnGap = Number.isFinite(requestedGap) ? requestedGap : 24;
  const columnSpace = Math.round(Math.max(8, Math.min(72, columnGap)) * 15);
  return JSON.stringify({
    type: "nextPage",
    width: pageWidthTwips,
    height: pageHeightTwips,
    orientation: landscape ? "landscape" : "portrait",
    top: insets.top, right: insets.right, bottom: insets.bottom, left: insets.left,
    header: distanceToTwips(settings.headerDistance || "1.25cm"),
    footer: distanceToTwips(settings.footerDistance || "1.25cm"),
    gutter: 0,
    columns,
    columnSpace,
    columnSeparator: settings.columnSeparator ? "1" : "0",
    columnEqualWidth: settings.columnEqualWidth === false ? "0" : "1",
    columnDefinitions: Array.isArray(settings.columnDefinitions) ? settings.columnDefinitions.slice(0, 12) : [],
    titlePage: Boolean(settings.differentFirstPage),
    pageNumberFormatWord: typeof settings.pageNumberFormatWord === "string" ? settings.pageNumberFormatWord : "",
    pageNumberStart: Number.isFinite(Number(settings.pageNumberStart)) ? Math.max(1, Math.floor(Number(settings.pageNumberStart))) : undefined,
  });
}

export const normalizeLegacyLineSpacing = (value?: string) => {
  if (!value) return value;
  const legacy: Record<string, string> = {
    "1.2": "1.15", "1.5": "1", "1.725": "1.15", "2.25": "1.5",
    "2.4": "1.6", "3": "2", "3.75": "2.5", "4.5": "3",
  };
  return legacy[value] ?? value;
};
export function attachLayout(html: string, layout: SavedLayout): string {
  const clean = html.replace(LAYOUT_RE, "");
  const json = JSON.stringify(layout);
  const b64 = btoa(unescape(encodeURIComponent(json)));
  return `${clean}<!--BERSA_LAYOUT:${b64}-->`;
}
export function extractLayout(html: string): { html: string; layout: SavedLayout | null } {
  const m = html.match(LAYOUT_RE);
  if (!m) return { html, layout: null };
  try { return { html: html.replace(LAYOUT_RE, ""), layout: JSON.parse(decodeURIComponent(escape(atob(m[1] ?? "")))) }; }
  catch { return { html: html.replace(LAYOUT_RE, ""), layout: null }; }
}

export type PageNumberAlign = "left" | "center" | "right";
export type PageNumberFormat = "arabic" | "roman";
/** Numéro de page affiché selon le format choisi (arabe 1, 2, 3 ou romain i, ii, iii). */
export function formatPageNumber(n: number, format: PageNumberFormat = "arabic"): string {
  if (format !== "roman" || n < 1) return String(n);
  const table: Array<[number, string]> = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
  let out = "", rest = Math.floor(n);
  for (const [v, r] of table) while (rest >= v) { out += r; rest -= v; }
  return out;
}

/** Formats OOXML section page numbering, including its per-section restart value. */
export function formatWordSectionPageNumber(
  sectionOrdinal: number,
  rawFormat: unknown,
  rawStart: unknown,
): string {
  const start = Number(rawStart);
  const value = Math.max(1, Number.isInteger(start) && start > 0 && start <= 32767 ? start : 1)
    + Math.max(0, Math.floor(sectionOrdinal) - 1);
  const format = String(rawFormat || "decimal");
  if (format === "lowerRoman" || format === "upperRoman") {
    const roman = formatPageNumber(value, "roman");
    return format === "upperRoman" ? roman.toUpperCase() : roman;
  }
  if (format === "lowerLetter" || format === "upperLetter") {
    let remaining = value, letters = "";
    while (remaining > 0) {
      remaining -= 1;
      letters = String.fromCharCode(97 + remaining % 26) + letters;
      remaining = Math.floor(remaining / 26);
    }
    return format === "upperLetter" ? letters.toUpperCase() : letters;
  }
  if (format === "decimalZero") return String(value).padStart(2, "0");
  return String(value);
}

/** Supprime uniquement les espaces blancs réellement présents au début du bloc courant. */
export function removeLeadingParagraphWhitespace(editor: Editor): boolean {
  const { $from } = editor.state.selection;
  let depth = $from.depth;
  while (depth > 0 && !$from.node(depth).isTextblock) depth -= 1;
  if (depth === 0) return false;

  const paragraph = $from.node(depth);
  const leading = paragraph.textContent.match(/^\s+/)?.[0] ?? "";
  if (!leading) return false;

  let remaining = leading.length;
  let start = -1;
  let end = -1;
  const base = $from.start(depth);
  let reachedContent = false;

  paragraph.descendants((child, pos) => {
    if (remaining <= 0 || reachedContent) return false;
    if (!child.isText) {
      if (child.isInline) reachedContent = true;
      return !reachedContent;
    }
    const text = child.text ?? "";
    const whitespace = text.match(/^\s*/)?.[0] ?? "";
    const take = Math.min(remaining, whitespace.length);
    if (take > 0) {
      if (start < 0) start = base + pos;
      end = base + pos + take;
      remaining -= take;
    }
    if (whitespace.length < text.length) reachedContent = true;
    return !reachedContent && remaining > 0;
  });

  if (start < 0 || end <= start || remaining > 0) return false;
  editor.view.dispatch(editor.state.tr.delete(start, end));
  return true;
}

/** Insère un paragraphe vide après le bloc courant si le parent accepte cette structure. */
export function insertBlankParagraphAfter(editor: Editor): boolean {
  const { $from } = editor.state.selection;
  let depth = $from.depth;
  while (depth > 0 && !$from.node(depth).isTextblock) depth -= 1;
  if (depth === 0) return false;

  const paragraphType = editor.schema.nodes["paragraph"];
  if (!paragraphType) return false;
  const parent = $from.node(depth - 1);
  const insertionIndex = $from.index(depth - 1) + 1;
  if (!parent.canReplaceWith(insertionIndex, insertionIndex, paragraphType)) return false;

  const position = $from.after(depth);
  const transaction = editor.state.tr.insert(position, paragraphType.create());
  if (!transaction.docChanged) return false;
  editor.view.dispatch(transaction);
  return true;
}

/** Supprime les paragraphes vides de premier niveau en conservant un bloc si le document est vide. */
/** Retrouve la liste numérotée précédente au même niveau et dans le même parent.
 * Ignore les listes imbriquées : elles ne doivent jamais modifier la reprise de numérotation
 * d'une liste sœur.
 */
export function findPreviousSiblingOrderedList(editor: Editor): { start: number; count: number } | null {
  const { $from } = editor.state.selection;
  let listDepth = -1;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type.name === "orderedList") {
      listDepth = depth;
      break;
    }
  }
  if (listDepth < 1) return null;

  const currentList = $from.node(listDepth);
  const currentParent = $from.node(listDepth - 1);
  const currentPosition = $from.before(listDepth);
  const previousCandidates: Array<{ start: number; count: number; pos: number }> = [];

  editor.state.doc.descendants((node, pos, parent) => {
    if (node.type.name !== "orderedList" || parent !== currentParent || pos >= currentPosition) return;
    previousCandidates.push({
      start: Math.max(1, Number(node.attrs["start"]) || 1),
      count: node.childCount,
      pos,
    });
  });

  if (previousCandidates.length === 0 || currentList.type.name !== "orderedList") return null;
  const previous = previousCandidates.reduce((nearest, candidate) => candidate.pos > nearest.pos ? candidate : nearest);
  return { start: previous.start, count: previous.count };
}

export function removeTopLevelBlankParagraphs(editor: Editor): number {
  const doc = editor.state.doc;
  const ranges: Array<{ from: number; to: number }> = [];
  doc.descendants((node, pos, parent) => {
    if (node.type.name === "paragraph" && node.textContent.trim() === "" && parent === doc) {
      ranges.push({ from: pos, to: pos + node.nodeSize });
    }
  });
  if (ranges.length === 0) return 0;

  if (ranges.length >= doc.childCount) ranges.pop();
  if (ranges.length === 0) return 0;

  const transaction = editor.state.tr;
  for (const range of ranges.reverse()) transaction.delete(range.from, range.to);
  if (!transaction.docChanged) return 0;
  editor.view.dispatch(transaction);
  return ranges.length;
}
