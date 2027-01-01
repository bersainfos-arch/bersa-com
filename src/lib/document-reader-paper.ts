import { sanitizeDocumentHtml } from "@/lib/document-html-sanitizer";
import { extractLayout, writerMarginPixels } from "@/lib/writer-layout";
import { writerPageSize, WRITER_PAPER_FORMATS, type WriterPaperFormat } from "@/lib/writer-viewport";

type Settings = Record<string, unknown>;
const number = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;

/** Uses the saved paper, never the viewport, to resolve physical dimensions. */
export function readerPageGeometry(settings: Settings) {
  const format = WRITER_PAPER_FORMATS.includes(settings["format"] as WriterPaperFormat)
    ? settings["format"] as WriterPaperFormat : "A4";
  const dimensions = writerPageSize(format, settings["orientation"] === "Paysage" ? "Paysage" : "Portrait");
  const margin = settings["margin"];
  const fallback = margin === "Normales" || margin === "Étroites" || margin === "Larges"
    ? writerMarginPixels(margin) : 96;
  const insets = settings["pageInsets"] as Settings | null;
  return {
    width: number(settings["pageWidthPx"], dimensions.width) || dimensions.width,
    height: number(settings["pageHeightPx"], dimensions.height) || dimensions.height,
    top: number(insets?.["top"], fallback), right: number(insets?.["right"], fallback),
    bottom: number(insets?.["bottom"], fallback), left: number(insets?.["left"], fallback),
  };
}

export const READER_PAPER_CSS = `
*{box-sizing:border-box}html,body{margin:0;padding:0;background:#e9eef5}
.reader-paper-stack{width:max-content;margin:0 auto}
.reader-paper{position:relative;background:white;color:#111;overflow-wrap:break-word;
font-family:Aptos,Arial,sans-serif;font-size:11pt;line-height:1.15;margin:0 auto 16px}
p{margin:0;white-space:pre-wrap}h1,h2,h3,h4,h5,h6{break-after:avoid}
table{border-collapse:collapse;max-width:100%}td,th{white-space:pre-wrap}
img{max-width:100%}pre{white-space:pre-wrap}ul{list-style:disc}ol{list-style:decimal}
.page-break{break-after:page}.reader-header,.reader-footer{position:absolute;left:0;right:0;white-space:pre-wrap}
@media print{html,body{background:white}.reader-paper-stack{zoom:1!important}
.reader-paper{margin:0;break-after:page;print-color-adjust:exact}.reader-paper:last-child{break-after:auto}}
`;

/** Browser-only: sanitize first, then add trusted page geometry in an isolated document. */
export function buildReaderPaper(raw: string, title: string, availableWidth?: number, zoomFactor = 1) {
  const { html, layout } = extractLayout(raw);
  const doc = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
  const stack = doc.createElement("main");
  stack.className = "reader-paper-stack";
  const sections = Array.from(doc.body.children);
  const structured = sections.length > 0 && sections.every(el => el.matches("section[data-writer-page]"));
  if (structured) sections.forEach(el => stack.append(el));
  else {
    const page = doc.createElement("section");
    while (doc.body.firstChild) page.append(doc.body.firstChild);
    stack.append(page);
  }
  let maxWidth = 0;
  const printRules: string[] = [];
  Array.from(stack.children).forEach((element, index) => {
    const page = element as HTMLElement;
    let saved: Settings = {};
    try {
      const parsed: unknown = JSON.parse(page.getAttribute("data-page-settings") || "{}");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) saved = parsed as Settings;
    } catch { /* Fall back to the outer saved layout, not a previous page. */ }
    const settings: Settings = { ...layout, ...saved };
    const geometry = readerPageGeometry(settings);
    maxWidth = Math.max(maxWidth, geometry.width);
    page.classList.add("reader-paper");
    page.style.width = `${geometry.width}px`;
    page.style.minHeight = `${geometry.height}px`;
    page.style.padding = `${geometry.top}px ${geometry.right}px ${geometry.bottom}px ${geometry.left}px`;
    for (const [key, property] of [["fontFamily", "font-family"], ["fontSize", "font-size"], ["lineSpacing", "line-height"], ["pageColor", "background-color"]]) {
      const value = settings[key ?? ""];
      if (property && typeof value === "string") page.style.setProperty(property, value);
    }
    const columns = number(settings["columns"], 1);
    if (columns > 1 && columns <= 12) {
      const content = doc.createElement("div");
      content.style.columnCount = String(columns);
      content.style.columnGap = `${number(settings["columnGap"], 24)}px`;
      while (page.firstChild) content.append(page.firstChild);
      page.append(content);
    }
    for (const kind of ["header", "footer"] as const) {
      const text = index === 0 && settings["differentFirstPage"]
        ? settings[kind === "header" ? "firstHeaderText" : "firstFooterText"]
        : settings[kind === "header" ? "headerText" : "footerText"];
      if (typeof text !== "string" || !text) continue;
      const band = doc.createElement("div");
      band.className = `reader-${kind}`;
      band.textContent = text;
      band.style.paddingInline = `${geometry.left}px ${geometry.right}px`;
      band.style.setProperty(kind === "header" ? "top" : "bottom", "24px");
      const align = settings[kind === "header" ? "headerAlign" : "footerAlign"];
      band.style.textAlign = align === "left" || align === "right" ? align : "center";
      page.append(band);
    }
    const name = `reader-page-${index}`;
    page.style.setProperty("page", name);
    printRules.push(`@page ${name}{size:${geometry.width}px ${geometry.height}px;margin:0}`);
  });
  if (availableWidth && availableWidth > 0) stack.style.setProperty("zoom", String(Math.min(1, availableWidth / maxWidth) * Math.max(0.5, Math.min(2, zoomFactor))));
  doc.body.append(stack);
  doc.title = title;
  const style = doc.createElement("style");
  style.textContent = READER_PAPER_CSS + printRules.join("\n");
  doc.head.append(style);
  return "<!doctype html>" + doc.documentElement.outerHTML;
}