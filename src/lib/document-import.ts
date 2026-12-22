import type { PageSettings } from "@/components/EditorRibbon";

export type ImportedDocumentLayout = Pick<PageSettings, "format" | "orientation" | "margin" | "pageColor" | "fontFamily" | "fontSize">;
export type ImportedPageSize = { width: number; height: number; marginTop?: number; marginRight?: number; marginBottom?: number; marginLeft?: number };
export type DocumentImportResult = { html: string; layout?: Partial<ImportedDocumentLayout> };
const DEFAULT_IMPORTED_LAYOUT: ImportedDocumentLayout = {
  format: "A4", orientation: "Portrait", margin: "Normales", pageColor: "#ffffff",
};

let pendingFile: File | null = null;
export function queueDocumentFile(file: File) { pendingFile = file; }
export function takeDocumentFile() { const file = pendingFile; pendingFile = null; return file; }

export function attachSourceFileReference(html: string, path: string, format: string) {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const marker = parsed.createElement("span");
  marker.hidden = true;
  marker.setAttribute("data-bersa-source-path", path);
  marker.setAttribute("data-bersa-source-format", format);
  const page = parsed.body.querySelector("section[data-writer-page]");
  (page ?? parsed.body).appendChild(marker);
  return parsed.body.innerHTML;
}

const SAFE_CSS_PROPERTIES = new Set([
  "text-align", "text-indent", "font-weight", "font-style", "font-size", "font-family",
  "color", "background-color", "margin", "margin-top", "margin-right", "margin-bottom",
  "margin-left", "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "border", "border-top", "border-right", "border-bottom", "border-left", "line-height",
  "width", "height", "vertical-align", "white-space", "break-before", "break-after",
  "page-break-before", "page-break-after", "list-style-type", "border-collapse",
]);

function applySafeEmbeddedStyles(doc: Document) {
  const css = Array.from(doc.querySelectorAll("style")).map(style => style.textContent ?? "").join("\n");
  for (const match of css.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
    const selectors = (match[1] ?? "").replace(/\/\*[\s\S]*?\*\//g, "").split(",");
    const declarations = (match[2] ?? "").split(";").flatMap(rule => {
      const colon = rule.indexOf(":");
      if (colon < 1) return [];
      const property = rule.slice(0, colon).trim().toLowerCase();
      const value = rule.slice(colon + 1).replace(/!important/gi, "").trim();
      if (!SAFE_CSS_PROPERTIES.has(property) || !value || /url\s*\(|expression\s*\(|javascript:/i.test(value)) return [];
      return [[property, value] as const];
    });
    if (!declarations.length) continue;
    for (const rawSelector of selectors) {
      const selector = rawSelector.trim();
      if (!selector || selector.startsWith("@") || !/^[a-zA-Z0-9.#_\s>+~-]+$/.test(selector)) continue;
      try {
        const targets: Element[] = selector === "body" || selector === "html"
          ? [doc.body]
          : Array.from(doc.body.querySelectorAll(selector));
        for (const target of targets) {
          if (!(target instanceof HTMLElement)) continue;
          for (const [property, value] of declarations) target.style.setProperty(property, value);
        }
      } catch {
        // Un sélecteur non standard ne doit jamais interrompre l'import.
      }
    }
  }
}

export function sanitizeDocumentHtml(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  applySafeEmbeddedStyles(doc);
  doc.querySelectorAll("script,iframe,object,embed,form,input,button,link,meta").forEach(el => el.remove());

  for (const el of doc.body.querySelectorAll("*")) {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.startsWith("on")) {
        el.removeAttribute(attr.name);
      } else if (attr.name === "style") {
        const safeStyles = attr.value
          .split(";")
          .filter(rule => /^(text-align|text-indent|font-weight|font-style|font-size|font-family|color|background-color|margin|padding|border|line-height|width|height|vertical-align|white-space|break-before|page-break-before|break-after|page-break-after|list-style-type|border-collapse)/i.test(rule.trim()))
          .join("; ");
        if (safeStyles) el.setAttribute("style", safeStyles);
        else el.removeAttribute("style");
      } else if ((attr.name === "href" || attr.name === "src") && !/^(https?:|data:image\/(png|jpeg|webp);base64,|#)/i.test(attr.value)) {
        el.removeAttribute(attr.name);
      }
    }
  }
  return doc.body.innerHTML;
}

const PAPER_SIZES: Record<string, [number, number]> = {
  A4: [11906, 16838], A5: [8391, 11906], B5: [9978, 14173],
  Letter: [12240, 15840], A3: [16838, 23811], Legal: [12240, 20160],
};

function nearestPaperFormat(widthTwips: number, heightTwips: number): PageSettings["format"] {
  const width = Math.min(widthTwips, heightTwips);
  const height = Math.max(widthTwips, heightTwips);
  return (Object.entries(PAPER_SIZES) as Array<[PageSettings["format"], [number, number]]>)
    .map(([format, size]) => ({ format, error: Math.abs(width - size[0]) / size[0] + Math.abs(height - size[1]) / size[1] }))
    .sort((a, b) => a.error - b.error)[0]?.format ?? "A4";
}

function twipsToCm(value: string | null) {
  const twips = Number(value);
  return Number.isFinite(twips) && twips >= 0 ? twips / 1440 * 2.54 : 2.54;
}

function xmlAttribute(element: Element | null | undefined, name: string) {
  if (!element) return null;
  for (const attribute of Array.from(element.attributes)) {
    if (attribute.localName === name) return attribute.value;
  }
  return null;
}

export function readDocxPageLayout(documentXml: string): Partial<ImportedDocumentLayout> {
  const xml = new DOMParser().parseFromString(documentXml, "application/xml");
  if (xml.querySelector("parsererror")) return { ...DEFAULT_IMPORTED_LAYOUT };
  const sections = Array.from(xml.getElementsByTagNameNS("*", "sectPr"));
  const section = sections.at(-1);
  if (!section) return { ...DEFAULT_IMPORTED_LAYOUT };
  const pageSize = Array.from(section.getElementsByTagNameNS("*", "pgSz")).at(-1);
  const pageMargins = Array.from(section.getElementsByTagNameNS("*", "pgMar")).at(-1);
  const width = Number(xmlAttribute(pageSize, "w"));
  const height = Number(xmlAttribute(pageSize, "h"));
  const orientation = xmlAttribute(pageSize, "orient") === "landscape" || (width > height)
    ? "Paysage" : "Portrait";
  const layout: Partial<ImportedDocumentLayout> = {
    ...DEFAULT_IMPORTED_LAYOUT,
    orientation,
    format: width > 0 && height > 0 ? nearestPaperFormat(width, height) : "A4",
  };
  if (pageMargins) {
    const left = twipsToCm(xmlAttribute(pageMargins, "left"));
    const right = twipsToCm(xmlAttribute(pageMargins, "right"));
    const average = (left + right) / 2;
    layout.margin = average < 1.8 ? "Étroites" : average > 3.1 ? "Larges" : "Normales";
  }
  const background = Array.from(xml.getElementsByTagNameNS("*", "background")).at(0);
  const color = xmlAttribute(background, "color");
  if (color && /^[0-9a-f]{6}$/i.test(color)) layout.pageColor = "#" + color;
  return layout;
}

/** Lit la police et la taille par défaut définies dans word/styles.xml. */
export function readDocxDefaultTextStyle(stylesXml: string): Partial<ImportedDocumentLayout> {
  const xml = new DOMParser().parseFromString(stylesXml, "application/xml");
  if (xml.querySelector("parsererror")) return {};
  const defaults = xml.getElementsByTagNameNS("*", "docDefaults").item(0);
  const runProperties = defaults?.getElementsByTagNameNS("*", "rPr").item(0) ?? null;
  const attribute = (element: Element | null, name: string) => {
    if (!element) return null;
    for (const item of Array.from(element.attributes)) {
      if (item.localName === name) return item.value;
    }
    return null;
  };
  const fonts = runProperties?.getElementsByTagNameNS("*", "rFonts").item(0) ?? null;
  const font = attribute(fonts, "ascii") || attribute(fonts, "hAnsi") || attribute(fonts, "eastAsia");
  const sizeNode = runProperties?.getElementsByTagNameNS("*", "sz").item(0) ?? null;
  const halfPoints = Number(attribute(sizeNode, "val"));
  return {
    ...(font ? { fontFamily: font } : {}),
    ...(Number.isFinite(halfPoints) && halfPoints > 0 ? { fontSize: (halfPoints / 2) + "pt" } : {}),
  };
}

export function readDocxPageSize(documentXml: string): ImportedPageSize | null {
  const xml = new DOMParser().parseFromString(documentXml, "application/xml");
  if (xml.querySelector("parsererror")) return null;
  const section = Array.from(xml.getElementsByTagNameNS("*", "sectPr")).at(-1);
  const pageSize = section ? Array.from(section.getElementsByTagNameNS("*", "pgSz")).at(-1) : null;
  let width = Number(xmlAttribute(pageSize, "w"));
  let height = Number(xmlAttribute(pageSize, "h"));
  if (!(width > 0 && height > 0)) return null;
  if (xmlAttribute(pageSize, "orient") === "landscape" && width < height) [width, height] = [height, width];
  const margins = section ? Array.from(section.getElementsByTagNameNS("*", "pgMar")).at(-1) : null;
  const px = (value: string | null) => {
    if (value === null || value.trim() === "") return undefined;
    const twips = Number(value);
    return Number.isFinite(twips) && twips >= 0 ? Math.round(twips / 15) : undefined;
  };
  const marginTop = px(xmlAttribute(margins, "top"));
  const marginRight = px(xmlAttribute(margins, "right"));
  const marginBottom = px(xmlAttribute(margins, "bottom"));
  const marginLeft = px(xmlAttribute(margins, "left"));
  return {
    width: Math.round(width / 15),
    height: Math.round(height / 15),
    ...(marginTop !== undefined ? { marginTop } : {}),
    ...(marginRight !== undefined ? { marginRight } : {}),
    ...(marginBottom !== undefined ? { marginBottom } : {}),
    ...(marginLeft !== undefined ? { marginLeft } : {}),
  };
}

function cssLengthToTwips(value: string | undefined) {
  if (!value) return null;
  const match = value.trim().match(/^([0-9.]+)\s*(pt|px|in|cm|mm)?$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const unit = (match[2] || "pt").toLowerCase();
  return Math.round(amount * (unit === "in" ? 1440 : unit === "cm" ? 1440 / 2.54 : unit === "mm" ? 1440 / 25.4 : unit === "px" ? 15 : 20));
}

export function readHtmlPageLayout(html: string): Partial<ImportedDocumentLayout> {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const css = Array.from(parsed.querySelectorAll("style")).map(style => style.textContent ?? "").join("\n");
  const pageRule = css.match(/@page(?:\s+[^{}]+)?\s*\{([^}]*)\}/i)?.[1] ?? "";
  const size = pageRule.match(/(?:^|;)\s*size\s*:\s*([^;]+)/i)?.[1] ?? "";
  const orientation = /\blandscape\b/i.test(size) ? "Paysage" : /\bportrait\b/i.test(size) ? "Portrait" : undefined;
  const named = size.match(/\b(A4|A5|B5|Letter|A3|Legal)\b/i)?.[1];
  const dimensions = size.match(/([0-9.]+\s*(?:pt|px|in|cm|mm)?)\s+([0-9.]+\s*(?:pt|px|in|cm|mm)?)/i);
  let format: PageSettings["format"] | undefined;
  if (named) format = (named.toLowerCase() === "letter" ? "Letter" : named.toUpperCase()) as PageSettings["format"];
  else if (dimensions) {
    const width = cssLengthToTwips(dimensions[1]);
    const height = cssLengthToTwips(dimensions[2]);
    if (width && height) format = nearestPaperFormat(width, height);
  }

  const marginText = pageRule.match(/(?:^|;)\s*margin\s*:\s*([^;]+)/i)?.[1]?.trim().split(/\s+/) ?? [];
  const leftText = pageRule.match(/(?:^|;)\s*margin-left\s*:\s*([^;]+)/i)?.[1] ?? (marginText.length >= 4 ? marginText[3] : marginText[1] ?? marginText[0]);
  const rightText = pageRule.match(/(?:^|;)\s*margin-right\s*:\s*([^;]+)/i)?.[1] ?? marginText[1] ?? marginText[0];
  const left = cssLengthToTwips(leftText);
  const right = cssLengthToTwips(rightText);
  const layout: Partial<ImportedDocumentLayout> = { ...DEFAULT_IMPORTED_LAYOUT };
  if (format) layout.format = format;
  if (orientation) layout.orientation = orientation;
  else if (dimensions) {
    const width = cssLengthToTwips(dimensions[1]);
    const height = cssLengthToTwips(dimensions[2]);
    if (width && height) layout.orientation = width > height ? "Paysage" : "Portrait";
  }
  if (left !== null && right !== null) {
    const averageCm = ((left + right) / 2) / 1440 * 2.54;
    layout.margin = averageCm < 1.8 ? "Étroites" : averageCm > 3.1 ? "Larges" : "Normales";
  }
  const rawBodyColor = parsed.body.style.backgroundColor
    || css.match(/(?:body|html)\s*\{[^}]*background-color\s*:\s*([^;}]+)/i)?.[1]
    || "";
  const hexBodyColor = rawBodyColor.match(/#([0-9a-f]{6})/i)?.[1];
  const rgbBodyColor = rawBodyColor.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  const bodyColor = hexBodyColor
    ? "#" + hexBodyColor
    : rgbBodyColor
      ? "#" + rgbBodyColor.slice(1, 4).map(value => Number(value).toString(16).padStart(2, "0")).join("")
      : "#ffffff";
  layout.pageColor = bodyColor;
  return layout;
}

export function readHtmlPageSize(html: string): ImportedPageSize | null {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const css = Array.from(parsed.querySelectorAll("style")).map(style => style.textContent ?? "").join("\n");
  const pageRule = css.match(/@page[^{]*\{([^}]*)\}/i)?.[1] ?? "";
  const size = pageRule.match(/(?:^|;)\s*size\s*:\s*([^;]+)/i)?.[1]?.trim() ?? "";
  const tokens = size.split(/\s+/).filter(Boolean);
  let widthTwips: number | null = null;
  let heightTwips: number | null = null;
  const firstLength = cssLengthToTwips(tokens[0]);
  const secondLength = cssLengthToTwips(tokens[1]);
  if (firstLength !== null && secondLength !== null) {
    widthTwips = firstLength;
    heightTwips = secondLength;
  } else {
    const named = tokens.find(token => /^(A4|A5|B5|Letter|A3|Legal)$/i.test(token));
    if (!named) return null;
    const format = (named.toLowerCase() === "letter" ? "Letter" : named.toUpperCase()) as keyof typeof PAPER_SIZES;
    const paper = PAPER_SIZES[format];
    if (!paper) return null;
    [widthTwips, heightTwips] = paper;
  }
  if (widthTwips === null || heightTwips === null || widthTwips <= 0 || heightTwips <= 0) return null;
  if (tokens.some(token => token.toLowerCase() === "landscape") && widthTwips < heightTwips) [widthTwips, heightTwips] = [heightTwips, widthTwips];

  const marginText = pageRule.match(/(?:^|;)\s*margin\s*:\s*([^;]+)/i)?.[1]?.trim().split(/\s+/) ?? [];
  const topText = pageRule.match(/(?:^|;)\s*margin-top\s*:\s*([^;]+)/i)?.[1] ?? marginText[0];
  const rightText = pageRule.match(/(?:^|;)\s*margin-right\s*:\s*([^;]+)/i)?.[1] ?? marginText[1] ?? marginText[0];
  const bottomText = pageRule.match(/(?:^|;)\s*margin-bottom\s*:\s*([^;]+)/i)?.[1] ?? marginText[2] ?? marginText[0];
  const leftText = pageRule.match(/(?:^|;)\s*margin-left\s*:\s*([^;]+)/i)?.[1] ?? (marginText.length >= 4 ? marginText[3] : marginText[1] ?? marginText[0]);
  const toPixels = (value: string | undefined) => {
    const twips = cssLengthToTwips(value);
    return twips === null ? undefined : Math.round(twips / 15);
  };
  const marginTop = toPixels(topText);
  const marginRight = toPixels(rightText);
  const marginBottom = toPixels(bottomText);
  const marginLeft = toPixels(leftText);
  return {
    width: Math.round(widthTwips / 15),
    height: Math.round(heightTwips / 15),
    ...(marginTop !== undefined ? { marginTop } : {}),
    ...(marginRight !== undefined ? { marginRight } : {}),
    ...(marginBottom !== undefined ? { marginBottom } : {}),
    ...(marginLeft !== undefined ? { marginLeft } : {}),
  };
}

function wrapImportedPage(html: string, pageSize: ImportedPageSize, id: string) {
  const margins = [
    pageSize.marginTop !== undefined ? ` data-page-margin-top="${pageSize.marginTop}"` : "",
    pageSize.marginRight !== undefined ? ` data-page-margin-right="${pageSize.marginRight}"` : "",
    pageSize.marginBottom !== undefined ? ` data-page-margin-bottom="${pageSize.marginBottom}"` : "",
    pageSize.marginLeft !== undefined ? ` data-page-margin-left="${pageSize.marginLeft}"` : "",
  ].join("");
  return `<section data-writer-page="" data-page-id="${id}" data-page-width="${pageSize.width}" data-page-height="${pageSize.height}"${margins}>${html}</section>`;
}

export function preserveHtmlPageBreaks(html: string) {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const blocks = Array.from(parsed.body.querySelectorAll<HTMLElement>("p,h1,h2,h3,h4,h5,h6,li,table,pre,blockquote"));
  const markers = new Set<Element>();
  blocks.forEach((block, index) => {
    const before = block.style.getPropertyValue("break-before") || block.style.getPropertyValue("page-break-before");
    const after = block.style.getPropertyValue("break-after") || block.style.getPropertyValue("page-break-after");
    if (/^(page|always)$/i.test(before.trim()) || /^(page|always)$/i.test(after.trim())) {
      const target = /^(page|always)$/i.test(before.trim()) ? block : blocks[index + 1];
      if (target) markers.add(target);
    }
  });
  for (const target of markers) {
    if (target.previousElementSibling?.classList.contains("page-break")) continue;
    const marker = parsed.createElement("div");
    marker.className = "page-break";
    marker.setAttribute("data-imported-page-break", "true");
    target.parentNode?.insertBefore(marker, target);
  }
  return parsed.body.innerHTML;
}

function normalizedText(value: string) {
  return value.normalize("NFC").replace(/\s+/g, " ").trim();
}

/** Réinjecte les sauts de page explicites enregistrés dans le XML Word après conversion HTML. */
export function preserveDocxPageBreaks(html: string, documentXml: string) {
  const xml = new DOMParser().parseFromString(documentXml, "application/xml");
  const parsed = new DOMParser().parseFromString(html, "text/html");
  if (xml.querySelector("parsererror")) return html;
  const sourceParagraphs = Array.from(xml.getElementsByTagNameNS("*", "p"));
  const outputParagraphs = Array.from(parsed.body.querySelectorAll("p,h1,h2,h3,h4,h5,h6,li"));
  const targets = new Set<Element>();
  let cursor = 0;

  for (let index = 0; index < sourceParagraphs.length; index++) {
    const source = sourceParagraphs[index];
    if (!source) continue;
    const text = normalizedText(Array.from(source.getElementsByTagNameNS("*", "t")).map(node => node.textContent ?? "").join(""));
    let matchIndex = -1;
    if (text) {
      matchIndex = outputParagraphs.findIndex((node, i) => i >= cursor && normalizedText(node.textContent ?? "") === text);
      if (matchIndex < 0) matchIndex = outputParagraphs.findIndex((node, i) => i >= cursor && normalizedText(node.textContent ?? "").includes(text));
    }
    if (matchIndex < 0) continue;
    cursor = matchIndex + 1;

    const hasBefore = source.getElementsByTagNameNS("*", "pageBreakBefore").length > 0;
    const hasAfter = Array.from(source.getElementsByTagNameNS("*", "br")).some(node => xmlAttribute(node, "type") === "page")
      || source.getElementsByTagNameNS("*", "lastRenderedPageBreak").length > 0;
    if (hasBefore && outputParagraphs[matchIndex]) targets.add(outputParagraphs[matchIndex]!);
    if (hasAfter && outputParagraphs[matchIndex + 1]) targets.add(outputParagraphs[matchIndex + 1]!);
  }

  for (const target of targets) {
    if (target.previousElementSibling?.classList.contains("page-break")) continue;
    const marker = parsed.createElement("div");
    marker.className = "page-break";
    marker.setAttribute("data-imported-page-break", "true");
    target.parentNode?.insertBefore(marker, target);
  }
  return parsed.body.innerHTML;
}

async function importDocx(file: File): Promise<DocumentImportResult> {
  const bytes = await file.arrayBuffer();
  const mammoth = await import("mammoth");
  const result = await mammoth.convertToHtml({ arrayBuffer: bytes });
  if (!result.value.trim()) throw new Error("Document Word vide.");
  let html = result.value;
  let layout: Partial<ImportedDocumentLayout> = {};
  let pageSize: ImportedPageSize | null = null;
  try {
    const JSZip = (await import("jszip")).default;
    const archive = await JSZip.loadAsync(bytes);
    const xmlFile = archive.file("word/document.xml");
    if (xmlFile) {
      const documentXml = await xmlFile.async("string");
      layout = readDocxPageLayout(documentXml);
      pageSize = readDocxPageSize(documentXml);
      html = preserveDocxPageBreaks(html, documentXml);
      const stylesXml = await archive.file("word/styles.xml")?.async("string");
      if (stylesXml) layout = { ...layout, ...readDocxDefaultTextStyle(stylesXml) };
    }
  } catch {
    // Une conversion textuelle reste possible si les métadonnées DOCX sont endommagées.
  }
  const safeHtml = sanitizeDocumentHtml(html);
  return {
    html: pageSize ? wrapImportedPage(safeHtml, pageSize, "import-docx-1") : safeHtml,
    ...(Object.keys(layout).length ? { layout } : {}),
  };
}

export async function importDocumentFile(file: File): Promise<DocumentImportResult> {
  if (/\.(png|jpe?g|webp)$/i.test(file.name)) {
    if (file.size > 6 * 1024 * 1024) throw new Error("Image : 6 Mo maximum pour l’intégrer au document.");
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Lecture de l’image impossible."));
      reader.onerror = () => reject(new Error("Lecture de l’image impossible."));
      reader.readAsDataURL(file);
    });
    return { html: `<figure style="text-align:center"><img src="${dataUrl}" alt="${file.name.replace(/[<>&"]/g, "")}" style="max-width:100%;height:auto" /></figure>`, layout: { ...DEFAULT_IMPORTED_LAYOUT } };
  }

  if (/\.docx$/i.test(file.name)) return importDocx(file);

  if (/\.(html|htm|xhtml|doc)$/i.test(file.name)) {
    const text = await file.text();
    if (/<(?:!doctype\s+html|html|body|p|div)\b/i.test(text)) {
      const html = preserveHtmlPageBreaks(sanitizeDocumentHtml(text));
      const layout = readHtmlPageLayout(text);
      const pageSize = readHtmlPageSize(text);
      return {
        html: pageSize ? wrapImportedPage(html, pageSize, "import-html-1") : html,
        ...(Object.keys(layout).length ? { layout } : {}),
      };
    }
    if (/\.doc$/i.test(file.name)) {
      throw new Error("Ce fichier .doc est un ancien format Word binaire. Ouvrez-le dans Word ou WPS puis enregistrez-le en .docx avant de l’importer.");
    }
    return { html: textHtml(text) };
  }

  if (/\.pdf$/i.test(file.name)) {
    const pdfjs = await import("pdfjs-dist");
    try {
      const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
      pdfjs.GlobalWorkerOptions.workerSrc = (worker.default || worker) as unknown as string;
    } catch {}
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const pages: string[] = [];
    let firstPageSize: [number, number] | null = null;
    try {
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        const viewport = page.getViewport({ scale: 1 });
        const width = Math.round(viewport.width * 96 / 72);
        const height = Math.round(viewport.height * 96 / 72);
        if (!firstPageSize) firstPageSize = [width, height];
        const text = await page.getTextContent();
        const pageHtml = textHtml(text.items.map(item => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "")).join(""));
        pages.push(`<section data-writer-page="" data-page-id="import-pdf-${n}" data-page-width="${width}" data-page-height="${height}">${pageHtml}</section>`);
      }
    } finally {
      await pdf.cleanup();
    }
    if (!pages.length || !pages.some(page => !page.includes("<p></p>"))) throw new Error("PDF numérisé sans texte modifiable.");
    const layout: Partial<ImportedDocumentLayout> = { ...DEFAULT_IMPORTED_LAYOUT };
    if (firstPageSize) {
      const [width, height] = firstPageSize;
      layout.orientation = width > height ? "Paysage" : "Portrait";
      layout.format = nearestPaperFormat(Math.round(Math.min(width, height) * 15), Math.round(Math.max(width, height) * 15));
    }
    return { html: pages.join(""), ...(Object.keys(layout).length ? { layout } : {}) };
  }

  if (/\.csv$/i.test(file.name)) return { html: csvHtml(await file.text()) };
  if (/\.md$/i.test(file.name)) return { html: markdownHtml(await file.text()) };
  if (/\.txt$/i.test(file.name)) return { html: textHtml(await file.text()) };
  throw new Error("Formats acceptés : Word .docx, PDF, HTML/XHTML, CSV, Markdown, TXT et images PNG/JPEG/WebP.");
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
