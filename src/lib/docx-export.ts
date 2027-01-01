import { WRITER_PAPER_DIMENSIONS_TWIPS, type WriterPaperFormat } from "./writer-viewport";
import { buildWriterSectionLayout, distanceToTwips, writerInkForColor } from "./writer-layout";
import { resolveWriterPageFrame } from "./writer-page-frame";
import { resolveWriterImageDimension } from "./writer-image-model";

// Real Office Open XML (.docx) writer: builds WordprocessingML from Tiptap JSON, including horizontal and vertical table merges
// and packs it in a ZIP archive (stored entries, CRC32) without external deps.

export type JNode = { type: string; attrs?: any; content?: JNode[]; text?: string; marks?: { type: string; attrs?: any }[] };
export type DocxOptions = { marginCm?: number; pageInsets?: { top?: number; right?: number; bottom?: number; left?: number } | null | undefined; lineSpacing?: number; landscape?: boolean; headerText?: string; footerText?: string; pageNumbers?: boolean; pageNumberAlign?: "left" | "center" | "right" | undefined; pageNumberPosition?: "header" | "footer" | undefined; pageNumberFormat?: "arabic" | "roman" | undefined; differentFirstPage?: boolean; differentOddEvenPages?: boolean; firstHeaderText?: string | undefined; firstFooterText?: string | undefined; evenHeaderText?: string | undefined; evenFooterText?: string | undefined; headerAlign?: "left" | "center" | "right" | undefined; footerAlign?: "left" | "center" | "right" | undefined; headerDistance?: string | undefined; footerDistance?: string | undefined; title?: string; fontFamily?: string; fontSize?: string; format?: WriterPaperFormat; columns?: number | undefined; columnEqualWidth?: boolean | undefined; columnDefinitions?: Array<{ width: string; space: string }> | undefined; columnGap?: number | undefined; columnSeparator?: boolean | undefined; pageBorder?: boolean | undefined; pageBorderColor?: string | undefined; pageBorderEdges?: Record<string, { val?: string; sz?: number; space?: number; color?: string }> | undefined; lineNumbers?: boolean | undefined; pageColor?: string | undefined; watermark?: string | undefined; language?: string | undefined; footnoteSeparatorColor?: string | undefined; footnoteSeparatorWidth?: number | undefined; footnoteSeparatorSpace?: number | undefined; direction?: "ltr" | "rtl" | undefined };
type Img = { id: string; name: string; data: Uint8Array; ext: string; w: number; h: number };
type LinkRef = { id: string; href: string };
const safeHyperlink = (href: string) => /^(https?:\/\/|mailto:|tel:)/i.test(href) || /^#[A-Za-z_][A-Za-z0-9_.:-]{0,239}$/.test(href) ? href : "";
function writerPageBordersXml(
  settings: Record<string, unknown> | DocxOptions | null | undefined,
  fallback: Record<string, unknown> | DocxOptions = {},
): string {
  const pageBorder = typeof settings?.pageBorder === "boolean"
    ? settings.pageBorder
    : fallback.pageBorder === true;
  if (!pageBorder) return "";
  const rawColor = typeof settings?.pageBorderColor === "string" && settings.pageBorderColor.trim()
    ? settings.pageBorderColor.trim()
    : typeof fallback.pageBorderColor === "string" ? fallback.pageBorderColor.trim() : "";
  const match = rawColor.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  const shortOrLong = match?.[1] || "CBD5E1";
  const color = (shortOrLong.length === 3
    ? shortOrLong.split("").map(char => char + char).join("")
    : shortOrLong).toUpperCase();
  const edgeSettings = settings?.pageBorderEdges && typeof settings.pageBorderEdges === "object"
    ? settings.pageBorderEdges as Record<string, { val?: unknown; sz?: unknown; space?: unknown; color?: unknown }>
    : fallback.pageBorderEdges && typeof fallback.pageBorderEdges === "object"
      ? fallback.pageBorderEdges as Record<string, { val?: unknown; sz?: unknown; space?: unknown; color?: unknown }>
      : {};
  const hasExplicitEdges = Object.keys(edgeSettings).length > 0;
  const edge = (name: "top" | "left" | "bottom" | "right") => {
    const item = edgeSettings[name] || {};
    const rawValue = typeof item.val === "string" ? item.val.toLowerCase() : hasExplicitEdges && !edgeSettings[name] ? "none" : "single";
    const allowedValues = new Set(["single", "double", "dashed", "dotted", "dashdot", "dashdotstroked", "threedemboss", "threedengrave", "outset", "inset", "none", "nil"]);
    const value = allowedValues.has(rawValue) ? rawValue : "single";
    const edgeColorRaw = typeof item.color === "string" ? item.color.trim().replace(/^#/, "") : "";
    const edgeColorMatch = edgeColorRaw.match(/^([0-9a-f]{3}|[0-9a-f]{6})$/i);
    const edgeColor = edgeColorMatch
      ? (edgeColorRaw.length === 3 ? edgeColorRaw.split("").map(char => char + char).join("") : edgeColorRaw).toUpperCase()
      : color;
    const rawSize = Number(item.sz);
    const size = Number.isFinite(rawSize) && rawSize >= 0 ? Math.min(96, Math.round(rawSize)) : 8;
    const rawSpace = Number(item.space);
    const space = Number.isFinite(rawSpace) && rawSpace >= 0 ? Math.min(31, Math.round(rawSpace)) : 18;
    return `<w:${name} w:val="${value}" w:sz="${size}" w:space="${space}" w:color="${edgeColor}"/>`;
  };
  return `<w:pgBorders w:offsetFrom="page">${(["top", "left", "bottom", "right"] as const).map(edge).join("")}</w:pgBorders>`;
}


const esc = (s: string) => s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function runsWithLineBreaks(value: string, fontSize?: number): string {
  return value.split(/\r?\n/).map((line, index) => {
    const lineBreak = index ? '<w:r><w:br/></w:r>' : '';
    const size = fontSize ? '<w:rPr><w:sz w:val="' + fontSize + '"/><w:szCs w:val="' + fontSize + '"/></w:rPr>' : '';
    const run = line ? '<w:r>' + size + '<w:t xml:space="preserve">' + esc(line) + '</w:t></w:r>' : '';
    return lineBreak + run;
  }).join('');
}

function footnoteParagraphsXml(value: string): string {
  const paragraphs = value.split(/\r?\n/);
  return paragraphs.map((paragraph, index) => {
    const content = paragraph.split("\t").map((part, tabIndex) => {
      const text = part ? '<w:r><w:t xml:space="preserve">' + esc(part) + '</w:t></w:r>' : "";
      return tabIndex === 0 ? text : '<w:r><w:tab/></w:r>' + text;
    }).join("");
    const reference = index === 0 ? '<w:r><w:footnoteRef/></w:r>' : "";
    return "<w:p>" + reference + content + "</w:p>";
  }).join("");
}

function structuredFootnoteParagraphsXml(content: JNode[] | undefined, links: LinkRef[], referenceElement: "footnoteRef" | "endnoteRef" = "footnoteRef"): string {
  if (!Array.isArray(content) || content.length === 0) return "";
  return content.map((paragraph, index) => {
    const children = Array.isArray(paragraph.content) ? paragraph.content : [];
    const attrs = paragraph.attrs ?? {};
    const styleId = /^[A-Za-z0-9_]+$/.test(String(attrs.styleId || "")) ? String(attrs.styleId) : "";
    const fontFamily = String(attrs.fontFamily || "").trim();
    const fontSize = ptSize(String(attrs.fontSize || ""));
    const language = String(attrs.lang || "");
    const lang = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(language) ? language : "";
    // L'alignement appartient au paragraphe de note lui-même : le perdre ici
    // rendait l'export DOCX différent du document importé/édité dans Writer.
    const textAlign = String(attrs.textAlign || "");
    const alignment = textAlign === "left" || textAlign === "start" ? "left"
      : textAlign === "center" ? "center"
      : textAlign === "right" || textAlign === "end" ? "right"
      : textAlign === "justify" ? "both" : "";
    const paragraphProperties = `${styleId ? `<w:pStyle w:val="${esc(styleId)}"/>` : ""}${alignment ? `<w:jc w:val="${alignment}"/>` : ""}${fontFamily || fontSize || lang ? `<w:rPr>${fontFamily ? `<w:rFonts w:ascii="${esc(fontFamily)}" w:hAnsi="${esc(fontFamily)}" w:cs="${esc(fontFamily)}"/>` : ""}${fontSize ? `<w:sz w:val="${fontSize}"/><w:szCs w:val="${fontSize}"/>` : ""}${lang ? `<w:lang w:val="${esc(lang)}"/>` : ""}</w:rPr>` : ""}`;
    const body = runs(children, links, "", new Map(), lang);
    const reference = index === 0 ? `<w:r><w:${referenceElement}/></w:r>` : "";
    return `<w:p>${paragraphProperties ? `<w:pPr>${paragraphProperties}</w:pPr>` : ""}${reference}${body}</w:p>`;
  }).join("");
}

function marginParagraph(value: string, align: string): string {
  return '<w:p><w:pPr><w:jc w:val="' + align + '"/></w:pPr>' + runsWithLineBreaks(value, 18) + '</w:p>';
}
/** Estime le nombre de lignes réellement occupées par un en-tête ou pied Word. */
export function estimateMarginTextLines(value: string | undefined, maxChars: number): number {
  if (!value) return 0;
  const width = Math.max(8, Math.floor(maxChars));
  return value.split(/\r?\n/).reduce((total, rawLine) => {
    const words = rawLine.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return total + 1;
    let lines = 1;
    let used = 0;
    for (const word of words) {
      const pieces = Math.max(1, Math.ceil(word.length / width));
      if (pieces > 1) {
        if (used > 0) { lines++; used = 0; }
        lines += pieces - 1;
        used = word.length % width;
        continue;
      }
      const needed = word.length + (used > 0 ? 1 : 0);
      if (used > 0 && used + needed > width) { lines++; used = word.length; }
      else used += needed;
    }
    return total + lines;
  }, 0);
}

const enc = new TextEncoder();

let CRC: Uint32Array | null = null;
export function crc32(data: Uint8Array) {
  if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (const byte of data) c = (CRC[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const chunks: Uint8Array[] = []; const central: Uint8Array[] = []; let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name); const crc = crc32(f.data); const size = f.data.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    chunks.push(new Uint8Array(lh.buffer), name, f.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((a, c) => a + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, c) => a + c.length, 0)); let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

const hex = (c?: string): string => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const g = (a: any, i: number) => String(a[i]); if (!c) return ""; const m = c.trim().match(/^#?([0-9a-f]{6})$/i) || c.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i); if (!m) { const r = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/); return r ? [g(r,1), g(r,2), g(r,3)].map(n => Number(n).toString(16).padStart(2, "0")).join("").toUpperCase() : ""; } return (m.length === 4 ? g(m,1) + g(m,1) + g(m,2) + g(m,2) + g(m,3) + g(m,3) : g(m,1)).toUpperCase(); };
const ptSize = (s?: string) => { if (!s) return 0; const n = parseFloat(s); if (!n) return 0; return Math.round((s.endsWith("px") ? n * 0.75 : n) * 2); };

function parseBlockCss(style: unknown): Record<string, string> {
  const parsed: Record<string, string> = {};
  for (const declaration of String(style || "").split(";")) {
    const separator = declaration.indexOf(":");
    if (separator <= 0) continue;
    const property = declaration.slice(0, separator).trim().toLowerCase();
    const value = declaration.slice(separator + 1).trim();
    if (value && !/(?:url\s*\(|expression\s*\(|javascript:|vbscript:)/i.test(value)) parsed[property] = value;
  }
  return parsed;
}

function runs(nodes: JNode[] = [], links: LinkRef[] = [], inheritedStyle: unknown = "", comments: Map<JNode, { id: number }> = new Map(), inheritedLanguage = "", emittedBookmarks: Set<string> = new Set()): string {
  const inherited = parseBlockCss(inheritedStyle);
  return nodes.map(n => {
    if (n.type === "hardBreak") return "<w:r><w:br/></w:r>";
    if (n.type === "footnote") return `<w:r><w:footnoteReference w:id="${Number(n.attrs?.docxId) || Number(n.attrs?.number) || 1}"/></w:r>`;
    if (n.type === "endnote") return `<w:r><w:endnoteReference w:id="${Number(n.attrs?.docxId) || Number(n.attrs?.number) || 1}"/></w:r>`;
    if (n.type !== "text" || !n.text) return "";
    const textMark = (n.marks ?? []).find(mark => mark.type === "textStyle")?.attrs ?? {};
    let pr = ""; let link = ""; let crossReference = "";
    const runLanguage = inheritedLanguage.trim();
    if (/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(runLanguage)) pr += `<w:lang w:val="${esc(runLanguage)}" w:eastAsia="${esc(runLanguage)}" w:bidi="${esc(runLanguage)}"/>`;
    for (const m of n.marks ?? []) {
      if (m.type === "bold") pr += "<w:b/>";
      else if (m.type === "italic") pr += "<w:i/>";
      else if (m.type === "underline") pr += '<w:u w:val="single"/>';
      else if (m.type === "strike") pr += "<w:strike/>";
      else if (m.type === "subscript") pr += '<w:vertAlign w:val="subscript"/>';
      else if (m.type === "superscript") pr += '<w:vertAlign w:val="superscript"/>';
      else if (m.type === "writerCharacterFormat") {
        if (m.attrs?.smallCaps) pr += "<w:smallCaps/>";
        if (m.attrs?.underline && !n.marks?.some(mark => mark.type === "underline")) pr += '<w:u w:val="single"/>';
        if (m.attrs?.strike && !m.attrs?.doubleStrike && !n.marks?.some(mark => mark.type === "strike")) pr += "<w:strike/>";
        if (m.attrs?.doubleStrike) pr += "<w:dstrike/>";
        const spacing = String(m.attrs?.letterSpacing || "");
        const match = spacing.match(/^(0\.5|1|2)px$/);
        if (match) pr += `<w:spacing w:val="${Math.round(Number(match[1]) * 15)}"/>`;
      }
      else if (m.type === "highlight") pr += `<w:shd w:val="clear" w:color="auto" w:fill="${hex(m.attrs?.color) || "FFFF00"}"/>`;
      else if (m.type === "link") { link = m.attrs?.href ?? ""; crossReference = String(m.attrs?.writerCrossReference || ""); }
    }
    const color = hex(textMark.color || inherited["color"]);
    const family = String(textMark.fontFamily || inherited["font-family"] || "").split(",")[0]?.replace(/['"]/g, "").trim();
    const size = ptSize(String(textMark.fontSize || inherited["font-size"] || ""));
    const bold = String(inherited["font-weight"] || "").toLowerCase();
    const italic = String(inherited["font-style"] || "").toLowerCase();
    const decoration = `${String(inherited["text-decoration"] || "").toLowerCase()} ${String(inherited["text-decoration-line"] || "").toLowerCase()}`.trim();
    const decorationStyle = String(inherited["text-decoration-style"] || "").toLowerCase();
    const inheritedSpacing = String(inherited["letter-spacing"] || "").trim();
    if (color) pr += `<w:color w:val="${color}"/>`;
    if (family) pr += `<w:rFonts w:ascii="${esc(family)}" w:hAnsi="${esc(family)}" w:cs="${esc(family)}"/>`;
    if (size) pr += `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`;
    if (!n.marks?.some(mark => mark.type === "bold") && (bold === "bold" || Number.parseInt(bold, 10) >= 600)) pr += "<w:b/>";
    if (!n.marks?.some(mark => mark.type === "italic") && italic === "italic") pr += "<w:i/>";
    if (!n.marks?.some(mark => mark.type === "underline") && decoration.includes("underline")) pr += '<w:u w:val="single"/>';
    if (!n.marks?.some(mark => mark.type === "strike") && decoration.includes("line-through")) pr += decorationStyle === "double" ? "<w:dstrike/>" : "<w:strike/>";
    if (String(inherited["font-variant"] || "").toLowerCase() === "small-caps") pr += "<w:smallCaps/>";
    const inheritedSpacingMatch = inheritedSpacing.match(/^(0\.5|1|2)px$/);
    if (inheritedSpacingMatch && !n.marks?.some(mark => mark.type === "writerCharacterFormat" && mark.attrs?.letterSpacing)) {
      pr += `<w:spacing w:val="${Math.round(Number(inheritedSpacingMatch[1]) * 15)}"/>`;
    }
    const href = safeHyperlink(link);
    if (href) pr += '<w:color w:val="1D4ED8"/><w:u w:val="single"/>';
    const runProperties = pr ? `<w:rPr>${pr}</w:rPr>` : "";
    const run = n.text.split(/(\t)/).map(part => {
      if (part === "\t") return `<w:r>${runProperties}<w:tab/></w:r>`;
      return part ? `<w:r>${runProperties}<w:t xml:space="preserve">${esc(part)}</w:t></w:r>` : "";
    }).join("");
    const relation = links.find(item => item.href === href);
    const internalAnchor = href.startsWith("#") ? href.slice(1) : "";
    const fieldMatch = crossReference.match(/^\s*(REF|NOTEREF|PAGEREF)\s+([A-Za-z_][A-Za-z0-9_.:-]{0,239})$/i);
    const content = fieldMatch && internalAnchor
      ? `<w:fldSimple w:instr="${esc(fieldMatch[1] + " " + fieldMatch[2] + " \\h")}">${run}</w:fldSimple>`
      : internalAnchor
        ? `<w:hyperlink w:anchor="${esc(internalAnchor)}" w:history="1">${run}</w:hyperlink>`
        : relation ? `<w:hyperlink r:id="${relation.id}" w:history="1">${run}</w:hyperlink>` : run;
    const bookmarkName = String((n.marks ?? []).find(mark => mark.type === "bookmark")?.attrs?.name ?? "");
    let bookmarkedContent = content;
    if (bookmarkName && /^[A-Za-z_][A-Za-z0-9_.:-]{0,239}$/.test(bookmarkName) && !emittedBookmarks.has(bookmarkName)) {
      const bookmarkId = emittedBookmarks.size + 1;
      emittedBookmarks.add(bookmarkName);
      bookmarkedContent = `<w:bookmarkStart w:id="${bookmarkId}" w:name="${esc(bookmarkName)}"/>${content}<w:bookmarkEnd w:id="${bookmarkId}"/>`;
    }
    const comment = comments.get(n);
    return comment ? `<w:commentRangeStart w:id="${comment.id}"/>${bookmarkedContent}<w:commentRangeEnd w:id="${comment.id}"/><w:r><w:commentReference w:id="${comment.id}"/></w:r>` : bookmarkedContent;
  }).join("");
}
function para(n: JNode, extra = "", style = "", links: LinkRef[] = [], comments: Map<JNode, { id: number }> = new Map(), inheritedLocale: { lang?: string; dir?: string } = {}, emittedBookmarks: Set<string> = new Set()): string {
  const al = n.attrs?.textAlign; const jc = al === "left" || al === "start" ? "left" : al === "center" ? "center" : al === "right" || al === "end" ? "right" : al === "justify" ? "both" : "";
  const indent = Number(n.attrs?.indent) || 0;
  const spacing = n.attrs?.paragraphSpacing ? Math.round(parseFloat(n.attrs.paragraphSpacing) * 20) : null;
  const beforeSpacing = n.attrs?.paragraphBefore ? Math.round(parseFloat(n.attrs.paragraphBefore) * 20) : null;
  const firstLineIndent = Number(n.attrs?.firstLineIndent) || 0;
  const rightIndent = Number(n.attrs?.rightIndent) || 0;
  const indentPr = (indent || firstLineIndent || rightIndent) ? '<w:ind' + (indent ? ' w:left="' + Math.round(indent * 1.25 * 567) + '"' : '') + (firstLineIndent > 0 ? ' w:firstLine="' + Math.round(firstLineIndent * 567) + '"' : firstLineIndent < 0 ? ' w:hanging="' + Math.round(Math.abs(firstLineIndent) * 567) + '"' : '') + (rightIndent ? ' w:right="' + Math.round(rightIndent * 567) + '"' : '') + '/>' : '';
  const lineRaw = n.attrs?.paragraphLine ? String(n.attrs.paragraphLine) : "";
  const fixedLine = /pt$/i.test(lineRaw);
  const parsedLine = parseFloat(lineRaw);
  const line = lineRaw && Number.isFinite(parsedLine) ? Math.round(parsedLine * (fixedLine ? 20 : 240)) : null;
  const lineRule = fixedLine ? "exact" : "auto";
  const spacingPr = (beforeSpacing !== null || spacing !== null || line !== null) ? '<w:spacing' + (beforeSpacing !== null ? ' w:before="' + beforeSpacing + '"' : '') + (spacing !== null ? ' w:after="' + spacing + '"' : '') + (line !== null ? ' w:line="' + line + '" w:lineRule="' + lineRule + '"' : '') + '/>' : '';
  const keep = (n.attrs?.keepTogether ? '<w:keepLines/>' : "") + (n.attrs?.keepWithNext ? '<w:keepNext/>' : "");
  const widow = n.attrs?.widowControl === false ? '<w:widowControl w:val="0"/>' : n.attrs?.widowControl ? "<w:widowControl/>" : "";
  const pageBreakBefore = n.attrs?.pageBreakBefore ? "<w:pageBreakBefore/>" : "";
  const tabSizeRaw = String(n.attrs?.paragraphTabSize || "");
  const tabSizeCm = Number.parseFloat(tabSizeRaw);
  const tabs = Number.isFinite(tabSizeCm) && tabSizeCm >= 0.5 && tabSizeCm <= 15 ? `<w:tabs><w:tab w:val="left" w:pos="${Math.round(tabSizeCm * 567)}"/></w:tabs>` : "";
  const frame = n.attrs?.dropCap ? '<w:framePr w:dropCap="drop" w:lines="3"/>' : "";
  const borderColor = hex(String(n.attrs?.paragraphBorderColor || "808080")) || "808080";
  const borderWidth = Math.max(1, Math.min(24, Math.round((parseFloat(String(n.attrs?.paragraphBorderWidth || "1pt")) || 1) * 8)));
  const borderStyleRaw = String(n.attrs?.paragraphBorderStyle || "solid");
  const borderStyle = borderStyleRaw === "double" ? "double" : borderStyleRaw === "dashed" ? "dashed" : borderStyleRaw === "dotted" ? "dotted" : "single";
  const border = n.attrs?.paragraphBorder || n.attrs?.textBox ? '<w:pBdr><w:top w:val="' + borderStyle + '" w:sz="' + borderWidth + '" w:space="4" w:color="' + borderColor + '"/><w:left w:val="' + borderStyle + '" w:sz="' + borderWidth + '" w:space="4" w:color="' + borderColor + '"/><w:bottom w:val="' + borderStyle + '" w:sz="' + borderWidth + '" w:space="4" w:color="' + borderColor + '"/><w:right w:val="' + borderStyle + '" w:sz="' + borderWidth + '" w:space="4" w:color="' + borderColor + '"/></w:pBdr>' : "";
  const shading = n.attrs?.textBox ? '<w:shd w:fill="F8FAFC"/>' : "";
  const blockCss = parseBlockCss(n.attrs?.blockStyle);
  const blockFill = hex(blockCss["background-color"]);
  const paragraphFill = hex(String(n.attrs?.paragraphBackground || ""));
  const blockShading = paragraphFill ? `<w:shd w:val="clear" w:color="auto" w:fill="${paragraphFill}"/>` : blockFill ? `<w:shd w:val="clear" w:color="auto" w:fill="${blockFill}"/>` : "";
  const bidi = n.attrs?.paragraphDirection === "rtl" || n.attrs?.dir === "rtl" || inheritedLocale.dir === "rtl" ? "<w:bidi/>" : "";
  const pPr = `${style ? `<w:pStyle w:val="${style}"/>` : ""}${keep}${widow}${pageBreakBefore}${tabs}${frame}${extra}${border}${shading}${blockShading}${spacingPr}${indentPr}${bidi}${jc ? `<w:jc w:val="${jc}"/>` : ""}`;
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${runs(n.content, links, n.attrs?.blockStyle, comments, String(n.attrs?.lang || inheritedLocale.lang || ""), emittedBookmarks)}</w:p>`;
}

function isEmptyDocxParagraph(node: JNode | undefined): boolean {
  return node?.type === "paragraph"
    && !(node.content ?? []).some(child => child.type !== "text" || Boolean(child.text?.trim()));
}

function blocks(nodes: JNode[] = [], ctx: { imgs: Img[]; links: LinkRef[]; comments: Map<JNode, { id: number }>; bookmarks: Set<string>; list?: { num: number; lvl: number } | undefined; numberingInstances?: Array<{ id: number; abstractId: number; start: number; level: number }>; nextNumberingId?: { value: number }; widthTwips: number; shapeCounter?: { value: number }; inheritedLocale?: { lang?: string; dir?: string }; pageGeometry?: { width: number; height: number; top: number; right: number; bottom: number; left: number; header: number; footer: number; gutter: number }; sectionCounter?: { value: number }; pageBorderFallback?: DocxOptions }): string {
  return nodes.map((n, index) => {
    switch (n.type) {
      case "writerPage": {
        const currentSectionIndex = ctx.sectionCounter ? ctx.sectionCounter.value++ : index;
        const previous = nodes[index - 1];
        const previousMeaningful = [...(previous?.content ?? [])].reverse().find(item => !isEmptyDocxParagraph(item));
        const nextMeaningful = (n.content ?? []).find(item => !isEmptyDocxParagraph(item));
        const alreadyHasBoundary = previousMeaningful?.type === "pageBreak"
          || nextMeaningful?.type === "pageBreak"
          || Boolean(nextMeaningful?.attrs?.pageBreakBefore);
        const previousSettings = previous?.type === "writerPage"
          && previous.attrs?.pageSettings && typeof previous.attrs.pageSettings === "object"
          ? previous.attrs.pageSettings as Record<string, unknown>
          : null;
        let sectionBoundary = "";
        if (index > 0 && previousSettings) {
          const sectionLayout = JSON.parse(buildWriterSectionLayout(previousSettings)) as Record<string, unknown>;
          sectionLayout["_sectionIndex"] = currentSectionIndex - 1;
          sectionLayout["_sectionSettings"] = previousSettings;
          // Un saut manuel déjà présent assure la pagination : terminer la section en continu
          // conserve ses propriétés sans ajouter un second saut de page.
          if (alreadyHasBoundary) sectionLayout["type"] = "continuous";
          sectionBoundary = blocks([{
            type: "pageBreak",
            attrs: { sectionBreak: true, sectionLayout: JSON.stringify(sectionLayout) },
          }], ctx);
        } else if (index > 0 && !alreadyHasBoundary) {
          sectionBoundary = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
        }
        return `${sectionBoundary}${blocks(n.content, ctx)}`;
      }
      case "paragraph": return para(n, ctx.list ? `<w:numPr><w:ilvl w:val="${ctx.list.lvl}"/><w:numId w:val="${ctx.list.num}"/></w:numPr>` : "", "", ctx.links, ctx.comments, ctx.inheritedLocale, ctx.bookmarks);
      case "heading": return para(n, "", `Heading${Math.min(6, Math.max(1, Number(n.attrs?.level) || 1))}`, ctx.links, ctx.comments, ctx.inheritedLocale, ctx.bookmarks);
      case "blockquote": return blocks(n.content, ctx).replace(/<w:p>(<w:pPr>)?/g, (_m, p) => `<w:p><w:pPr><w:ind w:left="720"/>${p ? "" : "</w:pPr>"}`);
      case "codeBlock": {
        const codeLanguageRaw = String(n.attrs?.lang || ctx.inheritedLocale?.lang || "");
        const codeLanguage = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(codeLanguageRaw) ? `<w:lang w:val="${esc(codeLanguageRaw)}" w:eastAsia="${esc(codeLanguageRaw)}" w:bidi="${esc(codeLanguageRaw)}"/>` : "";
        const codeBidi = n.attrs?.dir === "rtl" || ctx.inheritedLocale?.dir === "rtl" ? "<w:bidi/>" : "";
        return (n.content?.[0]?.text ?? "").split("\n").map(line => `<w:p><w:pPr>${codeBidi}</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>${codeLanguage}</w:rPr><w:t xml:space="preserve">${esc(line)}</w:t></w:r></w:p>`).join("");
      }
      case "bulletList": case "orderedList": {
        const lvl = ctx.list ? Math.min(ctx.list.lvl + 1, 8) : 0;
        const orderedType = String(n.attrs?.type || "1");
        const orderedNum = ({ "1": 2, a: 3, i: 4, A: 5, I: 6 } as Record<string, number>)[orderedType] || 2;
        let num = n.type === "bulletList" ? 1 : orderedNum;
        const requestedStart = Number(n.attrs?.start);
        if (n.type === "orderedList" && Number.isInteger(requestedStart) && requestedStart > 1 && requestedStart <= 32767) {
          const id = ctx.nextNumberingId?.value ?? 7;
          if (ctx.nextNumberingId) ctx.nextNumberingId.value = id + 1;
          ctx.numberingInstances?.push({ id, abstractId: orderedNum - 1, start: requestedStart, level: lvl });
          num = id;
        }
        return (n.content ?? []).map(li => blocks(li.content, { ...ctx, list: { num, lvl }, inheritedLocale: { lang: String(li.attrs?.lang || ctx.inheritedLocale?.lang || ""), dir: String(li.attrs?.dir || ctx.inheritedLocale?.dir || "") } })).join("");
      }
      case "horizontalRule": return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr></w:pPr></w:p>';
      case "pageBreak": {
        if (!n.attrs?.["sectionBreak"]) return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
        let section: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(String(n.attrs?.["sectionLayout"] || "{}"));
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) section = parsed;
        } catch { /* Les anciens marqueurs gardent les valeurs Word par défaut. */ }
        const safeTwips = (value: unknown, fallback: number) => {
          const number = Number(value);
          return Number.isFinite(number) && number >= 0 && number <= 31680 ? Math.round(number) : fallback;
        };
        // Les dimensions explicites de la section sont prioritaires sur les
        // réglages globaux du document. Le contexte ne sert que de valeur de repli.
        const width = safeTwips(section["width"], safeTwips(ctx.pageGeometry?.width, 12240));
        const height = safeTwips(section["height"], safeTwips(ctx.pageGeometry?.height, 15840));
        const type = ["nextPage", "oddPage", "evenPage", "continuous"].includes(String(section["type"])) ? String(section["type"]) : "nextPage";
        const orientation = section["orientation"] === "landscape" || width > height ? ' w:orient="landscape"' : "";
        const marginFallbacks: Record<string, number> = { top: 1440, right: 1440, bottom: 1440, left: 1440, header: 708, footer: 708, gutter: 0 };
        const margins = ["top", "right", "bottom", "left", "header", "footer", "gutter"].map(key => {
          const selected = section[key] ?? ctx.pageGeometry?.[key as keyof NonNullable<typeof ctx.pageGeometry>];
          return `w:${key}="${safeTwips(selected, marginFallbacks[key] ?? 0)}"`;
        }).join(" ");
        const columnCount = Math.max(1, Math.min(12, safeTwips(section["columns"], 1)));
        const columnSpace = safeTwips(section["columnSpace"], 720);
        const rawColumnDefinitions = Array.isArray(section["columnDefinitions"])
          ? section["columnDefinitions"].slice(0, 12) : [];
        const columnDefinitions = rawColumnDefinitions.map(value => {
          if (!value || typeof value !== "object" || Array.isArray(value)) return null;
          const definition = value as Record<string, unknown>;
          const width = safeTwips(definition["width"], 0);
          const space = safeTwips(definition["space"], columnSpace);
          return width > 0 ? { width, space } : null;
        });
        const hasCustomColumns = columnCount > 1
          && columnDefinitions.length === columnCount
          && columnDefinitions.every((definition): definition is { width: number; space: number } => definition !== null);
        const columns = columnCount > 1
          ? hasCustomColumns
            ? `<w:cols w:num="${columnCount}" w:equalWidth="0"${section["columnSeparator"] === "1" ? ' w:sep="1"' : ""}>${columnDefinitions.map(definition => `<w:col w:w="${definition.width}" w:space="${definition.space}"/>`).join("")}</w:cols>`
            : `<w:cols w:num="${columnCount}" w:space="${columnSpace}"${section["columnSeparator"] === "1" ? ' w:sep="1"' : ""}/>`
          : "";
        const titlePage = section["titlePage"] === true ? "<w:titlePg/>" : "";
        const sectionFormat = String(section["pageNumberFormatWord"] || "");
        const safeSectionFormat = /^[A-Za-z][A-Za-z0-9]{0,31}$/.test(sectionFormat) ? sectionFormat : "";
        const sectionStart = Number(section["pageNumberStart"]);
        const pageNumbering = safeSectionFormat || (Number.isInteger(sectionStart) && sectionStart > 0 && sectionStart <= 32767)
          ? `<w:pgNumType${safeSectionFormat ? ` w:fmt="${esc(safeSectionFormat)}"` : ""}${Number.isInteger(sectionStart) && sectionStart > 0 && sectionStart <= 32767 ? ` w:start="${sectionStart}"` : ""}/>`
          : "";
        const sectionIndex = Number(section["_sectionIndex"]);
        const sectionSettings = section["_sectionSettings"] && typeof section["_sectionSettings"] === "object" ? section["_sectionSettings"] as Record<string, unknown> : null;
        const sectionPageBorders = writerPageBordersXml(sectionSettings, { ...(ctx.pageBorderFallback || {}), ...section });
        const sectionRefs = sectionSettings && Number.isInteger(sectionIndex) && sectionIndex >= 0 ? (["headerText", "firstHeaderText", "evenHeaderText"] as const).map((field, i) => Object.prototype.hasOwnProperty.call(sectionSettings, field) ? `<w:headerReference w:type="${i === 0 ? "default" : i === 1 ? "first" : "even"}" r:id="rIdSection${sectionIndex}Header${i}"/>` : "").join("") + (["footerText", "firstFooterText", "evenFooterText"] as const).map((field, i) => Object.prototype.hasOwnProperty.call(sectionSettings, field) ? `<w:footerReference w:type="${i === 0 ? "default" : i === 1 ? "first" : "even"}" r:id="rIdSection${sectionIndex}Footer${i}"/>` : "").join("") : "";
        return `<w:p><w:pPr><w:sectPr>${sectionRefs}<w:type w:val="${type}"/>${pageNumbering}<w:pgSz w:w="${width}" w:h="${height}"${orientation}/><w:pgMar ${margins}/>${sectionPageBorders}${columns}${titlePage}</w:sectPr></w:pPr></w:p>`;
      }
      case "writerShape": {
        const names: Record<string, string> = {
          "Rectangle": "rect", "Rectangle arrondi": "roundRect", "Carré": "rect",
          "Cercle": "ellipse", "Ovale": "ellipse", "Triangle": "triangle",
          "Losange": "diamond", "Pentagone": "pentagon", "Hexagone": "hexagon",
          "Étoile": "star5", "Cœur": "heart", "Bulle": "wedgeRectCallout",
          "Flèche": "rightArrow", "Double flèche": "leftRightArrow",
          "Flèche vers le haut": "upArrow", "Ligne": "line",
          "Heptagone": "heptagon", "Octogone": "octagon", "Ennéagone": "decagon",
          "Décagone": "decagon", "Dodécagone": "dodecagon",
          "Polygone à 13 côtés": "dodecagon", "Polygone à 16 côtés": "dodecagon",
          "Polygone à 20 côtés": "dodecagon", "Trapèze": "trapezoid",
          "Parallélogramme": "parallelogram", "Trapèze inversé": "nonIsoscelesTrapezoid",
          "Quadrilatère": "irregularSeal1",
          "Étoile à 4 branches": "star4", "Étoile à 5 branches": "star5",
          "Étoile à 6 branches": "star6", "Étoile à 7 branches": "star7",
          "Étoile à 8 branches": "star8", "Étoile à 10 branches": "star10",
          "Étoile à 12 branches": "star12", "Étoile fine": "star16",
          "Étoile large": "star5", "Étoile concave": "star6",
          "Étoile asymétrique": "irregularSeal1", "Étoile éclat": "irregularSeal2",
          "Étoile double": "star8", "Étoile rayonnante": "star24",
          "Étoile à 5 pointes inclinée": "star5", "Étoile à 8 pointes inclinée": "star8",
          "Flèche vers la gauche": "leftArrow", "Flèche vers le bas": "downArrow",
          "Flèche diagonale haut-droite": "bentArrow", "Flèche diagonale bas-droite": "bentArrow",
          "Flèche diagonale haut-gauche": "leftUpArrow", "Flèche diagonale bas-gauche": "leftUpArrow",
          "Flèche épaisse": "rightArrow", "Flèche étroite": "rightArrow",
          "Flèche longue": "rightArrow", "Flèche courte": "rightArrow",
          "Flèche à deux pointes": "leftRightArrow", "Flèche haut-bas": "upDownArrow",
          "Flèche quatre directions": "quadArrow", "Flèche coudée droite": "bentArrow",
          "Flèche coudée gauche": "leftUpArrow", "Flèche en U": "uturnArrow",
          "Flèche circulaire": "circularArrow", "Flèche de retour": "leftArrow",
          "Flèche de progression": "rightArrow", "Flèche de renvoi": "upArrow",
          "Bulle rectangulaire": "wedgeRectCallout", "Bulle rectangulaire arrondie": "wedgeRoundRectCallout",
          "Bulle ovale": "wedgeEllipseCallout", "Bulle de pensée": "cloudCallout",
          "Bulle nuage": "cloudCallout", "Bulle vers le haut": "wedgeRectCallout",
          "Bulle vers le bas": "wedgeRectCallout", "Bulle vers la gauche": "wedgeRectCallout",
          "Bulle vers la droite": "wedgeRectCallout", "Bulle double": "wedgeRoundRectCallout",
          "Bulle de dialogue": "wedgeRectCallout", "Bulle de légende": "wedgeRectCallout",
          "Processus": "flowChartProcess", "Processus alternatif": "roundRect",
          "Décision": "flowChartDecision", "Données": "flowChartInputOutput",
          "Document": "flowChartDocument", "Documents multiples": "flowChartMultidocument",
          "Terminaison": "flowChartTerminator", "Préparation": "flowChartPreparation",
          "Entrée manuelle": "flowChartManualInput", "Opération manuelle": "flowChartManualOperation",
          "Retard": "flowChartDelay", "Affichage": "flowChartDisplay",
          "Stockage": "flowChartStoredData", "Stockage interne": "flowChartInternalStorage",
          "Disque magnétique": "flowChartMagneticDisk", "Connecteur": "flowChartConnector",
          "Connecteur pentagone": "flowChartOffpageConnector", "Jonction": "flowChartSummingJunction",
          "Somme": "flowChartOr", "Fusion": "flowChartMerge",
          "Bannière": "ribbon", "Bannière ondulée": "wave", "Ruban": "ribbon2",
          "Ruban plié": "ribbon", "Parenthèse gauche": "leftBracket",
          "Parenthèse droite": "rightBracket", "Accolade gauche": "leftBrace",
          "Accolade droite": "rightBrace",
        };
        const name = String(n.attrs?.shape || "Rectangle");
        const geometry = names[name] || "rect";
        const rawWidth = Math.max(24, Math.min(1200, Number(n.attrs?.width) || 240));
        const rawHeight = Math.max(24, Math.min(1200, Number(n.attrs?.height) || 150));
        const maxW = ctx.widthTwips * 635;
        const cx = Math.min(rawWidth * 9525, maxW);
        const cy = Math.max(1, Math.round(rawHeight * 9525 * cx / (rawWidth * 9525)));
        const fillValue = String(n.attrs?.fill || "none");
        const shapeImage = ctx.imgs.find(image => image.name === n.attrs?.imageSrc);
        const fill = shapeImage
          ? `<a:blipFill><a:blip r:embed="${shapeImage.id}"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>`
          : /^#[0-9a-f]{6}$/i.test(fillValue)
            ? `<a:solidFill><a:srgbClr val="${fillValue.slice(1).toUpperCase()}"/></a:solidFill>`
            : "<a:noFill/>";
        const strokeValue = String(n.attrs?.stroke || "#1e3a8a");
        const stroke = /^#[0-9a-f]{6}$/i.test(strokeValue) ? strokeValue.slice(1).toUpperCase() : "1E3A8A";
        const strokeWidth = Math.round(Math.max(1, Math.min(12, Number(n.attrs?.strokeWidth) || 2)) * 9525);
        const rotation = Math.round((((Number(n.attrs?.rotation) || 0) % 360 + 360) % 360) * 60000);
        const alignment = ["left", "center", "right"].includes(String(n.attrs?.align)) ? String(n.attrs?.align) : "center";
        const shapeId = ctx.shapeCounter ? ctx.shapeCounter.value++ : index + 1;
        const description = esc(name);
        // Ne pas tronquer le texte d'une forme à 160 caractères : les formes importées
        // peuvent contenir plusieurs paragraphes et un texte bien plus long.
        const shapeText = String(n.attrs?.text || "");
        const shapeLanguageRaw = String(n.attrs?.lang || ctx.inheritedLocale?.lang || "fr-FR");
        const shapeLanguage = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(shapeLanguageRaw) ? esc(shapeLanguageRaw) : "fr-FR";
        const rawTextColor = String(n.attrs?.textColor || "#172033");
        const textColor = /^#[0-9a-f]{6}$/i.test(rawTextColor) ? rawTextColor.slice(1).toUpperCase() : "172033";
        const textSize = Math.round(Math.max(8, Math.min(32, Number(n.attrs?.textSize) || 12)) * 100);
        const rawTextFontFamily = String(n.attrs?.textFontFamily || "Arial").trim().slice(0, 120);
        const textFontFamily = esc(rawTextFontFamily.replace(/[\u0000-\u001f]/g, "") || "Arial");
        const textAlignment = String(n.attrs?.textAlign || "center");
        const drawingAlignment = textAlignment === "left" ? "l" : textAlignment === "right" ? "r" : "ctr";
        // Exporter chaque segment avec son propre rPr DrawingML, sans aplatir
        // les différences de police, taille, couleur, gras, italique ou souligné.
        const storedRuns = Array.isArray(n.attrs?.textRuns) ? n.attrs.textRuns.slice(0, 50000) : [];
        const normalizedRuns = storedRuns.map((item: unknown) => {
          const run = item && typeof item === "object" ? item as Record<string, unknown> : {};
          const familyRaw = typeof run["fontFamily"] === "string" ? String(run["fontFamily"]).trim().slice(0,120) : rawTextFontFamily;
          const family = esc(familyRaw.replace(/[\u0000-\u001f]/g, "") || "Arial");
          const rawSize = Number(run["fontSize"]);
          const sizePx = Number.isFinite(rawSize) && rawSize > 0 ? rawSize : Number(n.attrs?.textSize) || 12;
          const size = Math.round(Math.max(6, Math.min(96, sizePx)) * 75);
          const rawColor = typeof run["color"] === "string" ? String(run["color"]) : rawTextColor;
          const color = /^#[0-9a-f]{6}$/i.test(rawColor) ? rawColor.slice(1).toUpperCase() : "172033";
          return { text: String(run["text"] || ""), family, size, color, bold: run["bold"] === true, italic: run["italic"] === true, underline: run["underline"] === true };
        }).filter((run: {text:string}) => run.text.length > 0);
        const exportRuns = normalizedRuns.length ? normalizedRuns : [{ text: shapeText, family: textFontFamily, size: textSize, color: textColor, bold: false, italic: false, underline: false }];
        const paragraphRuns: string[][] = [[]];
        exportRuns.forEach((run: {text:string;family:string;size:number;color:string;bold:boolean;italic:boolean;underline:boolean}) => {
          const parts = run.text.split(/\r?\n/);
          parts.forEach((part, partIndex) => {
            if (part) {
              const flags = `${run.bold ? ' b="1"' : ""}${run.italic ? ' i="1"' : ""}${run.underline ? ' u="sng"' : ""}`;
              const textContent = part.split("\t").map((segment, index) => `${index ? "<a:tab/>" : ""}${segment ? `<a:t xml:space="preserve">${esc(segment)}</a:t>` : ""}`).join("");
              paragraphRuns[paragraphRuns.length - 1]!.push(`<a:r><a:rPr lang="${shapeLanguage}" sz="${run.size}"${flags}><a:solidFill><a:srgbClr val="${run.color}"/></a:solidFill><a:latin typeface="${run.family}"/></a:rPr>${textContent}</a:r>`);
            }
            if (partIndex < parts.length - 1) paragraphRuns.push([]);
          });
        });
        const textParagraphs = paragraphRuns.map(paragraph =>
          `<a:p><a:pPr algn="${drawingAlignment}"/>${paragraph.join("")}<a:endParaRPr lang="${shapeLanguage}"/></a:p>`
        ).join("");
        const textBody = shapeText ? `<wps:txBody><a:bodyPr wrap="square" anchor="ctr"/><a:lstStyle/>${textParagraphs}</wps:txBody>` : "";
        const offsetX = Math.round((Number(n.attrs?.offsetX) || 0) * 9525);
        const offsetY = Math.round((Number(n.attrs?.offsetY) || 0) * 9525);
        const shapeGraphic = `<wp:docPr id="${shapeId}" name="${description}" descr="Forme vectorielle BERSA Writer"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr/><wps:spPr><a:xfrm rot="${rotation}"><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="${geometry}"><a:avLst/></a:prstGeom>${fill}<a:ln w="${strokeWidth}"><a:solidFill><a:srgbClr val="${stroke}"/></a:solidFill></a:ln></wps:spPr>${textBody}</wps:wsp></a:graphicData></a:graphic>`;
        const shapeHorizontalOffset = alignment === "center"
          ? Math.round((ctx.widthTwips * 635 - cx) / 2) + offsetX : offsetX;
        const shapePlacement = offsetX || offsetY
          ? `<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="${alignment === "right" ? "rightMargin" : alignment === "center" ? "column" : "leftMargin"}"><wp:posOffset>${shapeHorizontalOffset}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>${offsetY}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>${shapeGraphic}</wp:anchor>`
          : `<wp:inline><wp:extent cx="${cx}" cy="${cy}"/>${shapeGraphic}</wp:inline>`;
        return `<w:p><w:pPr><w:jc w:val="${alignment}"/></w:pPr><w:r><w:drawing>${shapePlacement}</w:drawing></w:r></w:p>`;
      }
      case "image": {
        const img = ctx.imgs.find(i => i.name === n.attrs?.src);
        if (!img) return "";
        const maxW = ctx.widthTwips * 635; // twips→EMU
        const rawCrop = String(n.attrs?.writerCrop || "0,0,0,0").split(",").map(Number);
        const crop = rawCrop.map(value => Number.isFinite(value) ? Math.max(0, Math.min(90, value)) : 0);
        let [top = 0, right = 0, bottom = 0, left = 0] = crop;
        if (left + right > 90) { const scale = 90 / (left + right); left *= scale; right *= scale; }
        if (top + bottom > 90) { const scale = 90 / (top + bottom); top *= scale; bottom *= scale; }
        // Word doit recevoir la taille réellement affichée dans Writer, pas seulement
        // les dimensions intrinsèques du fichier image. Sinon une image redimensionnée
        // dans le document reprend sa taille d'origine à l'export et déforme la page.
        const contentWidthPx = ctx.widthTwips / 15;
        const declaredWidth = resolveWriterImageDimension(n.attrs?.width, contentWidthPx);
        const declaredHeight = resolveWriterImageDimension(n.attrs?.height, img.h);
        let requestedWidth = declaredWidth ?? (declaredHeight != null ? declaredHeight * img.w / img.h : img.w);
        let requestedHeight = declaredHeight ?? requestedWidth * img.h / img.w;
        if (!Number.isFinite(requestedWidth) || requestedWidth <= 0) requestedWidth = img.w;
        if (!Number.isFinite(requestedHeight) || requestedHeight <= 0) requestedHeight = img.h;
        const scale = Math.min(1, maxW / Math.max(1, requestedWidth * 9525));
        requestedWidth *= scale;
        requestedHeight *= scale;
        // wp:extent décrit la taille du cadre affiché. a:srcRect rogne ensuite
        // l'image source à l'intérieur de ce cadre : réduire aussi l'extent
        // appliquerait le rognage deux fois et ferait rétrécir l'image à chaque aller-retour.
        const cx = Math.max(1, Math.round(requestedWidth * 9525));
        const cy = Math.max(1, Math.round(requestedHeight * 9525));
        const sourceCrop = left || right || top || bottom
          ? `<a:srcRect l="${Math.round(left * 1000)}" t="${Math.round(top * 1000)}" r="${Math.round(right * 1000)}" b="${Math.round(bottom * 1000)}"/>`
          : "";
        const rotation = ((Number(n.attrs?.writerRotation) || 0) % 360 + 360) % 360;
        const shape = String(n.attrs?.writerShape || "original");
        const geometry = shape === "circle" || shape === "oval" ? "ellipse" : shape === "rounded" ? "roundRect" : "rect";
        const grayscale = n.attrs?.writerFilter === "grayscale" ? "<a:grayscl/>" : "";
        const transform = rotation ? ` rot="${rotation * 60000}"` : "";
        const position = String(n.attrs?.writerPosition || "inline");
        const wrap = String(n.attrs?.writerWrap || "inline");
        const offsetX = Number.isFinite(Number(n.attrs?.writerOffsetX)) ? Math.round(Number(n.attrs?.writerOffsetX) * 9525) : 0;
        const offsetY = Number.isFinite(Number(n.attrs?.writerOffsetY)) ? Math.round(Number(n.attrs?.writerOffsetY) * 9525) : 0;
        const floating = position !== "inline" || wrap !== "inline" || offsetX !== 0 || offsetY !== 0;
        const anchorPosition = (axis: "H" | "V", align: string, offset: number) => {
          const relativeFrom = axis === "V" ? "paragraph"
            : align === "right" ? "rightMargin" : align === "left" ? "leftMargin" : "column";
          const resolvedOffset = axis === "H" && align === "center"
            ? Math.round((ctx.widthTwips * 635 - cx) / 2) + offset
            : offset;
          return `<wp:position${axis} relativeFrom="${relativeFrom}"><wp:posOffset>${resolvedOffset}</wp:posOffset></wp:position>`;
        };
        const wrapXml = wrap === "top-bottom" ? '<wp:wrapTopAndBottom/>'
          : wrap === "tight" ? '<wp:wrapTight wrap="both"><wp:wrapPolygon edited="0"><wp:start x="0" y="0"/><wp:lineTo x="21600" y="0"/><wp:lineTo x="21600" y="21600"/><wp:lineTo x="0" y="21600"/><wp:lineTo x="0" y="0"/></wp:wrapPolygon></wp:wrapTight>'
          : wrap === "through" ? '<wp:wrapThrough wrap="both"><wp:wrapPolygon edited="0"><wp:start x="0" y="0"/><wp:lineTo x="21600" y="0"/><wp:lineTo x="21600" y="21600"/><wp:lineTo x="0" y="21600"/><wp:lineTo x="0" y="0"/></wp:wrapPolygon></wp:wrapThrough>'
          : wrap === "square" ? '<wp:wrapSquare wrap="both"/>'
          : '<wp:wrapNone/>';
        const placement = floating
          ? `<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="${n.attrs?.writerLayer === "back" ? 0 : 251658240}" behindDoc="${n.attrs?.writerLayer === "back" ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>${anchorPosition("H", position, offsetX)}${anchorPosition("V", "", offsetY)}<wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>${wrapXml}<wp:docPr id="${img.id.replace("rIdImg", "")}" name="Image"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="img"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${img.id}">${grayscale}</a:blip>${sourceCrop}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm${transform}><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="${geometry}"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor>`
          : `<wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${img.id.replace("rIdImg", "")}" name="Image"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="img"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${img.id}">${grayscale}</a:blip>${sourceCrop}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm${transform}><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="${geometry}"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline>`;
        const paragraphAlign = position === "right" || position === "center" || position === "left" ? position : "left";
        return `<w:p><w:pPr><w:jc w:val="${paragraphAlign}"/></w:pPr><w:r><w:drawing>${placement}</w:drawing></w:r></w:p>`;
      }
      case "writerTextBox": {
        const border = /^#[0-9a-f]{6}$/i.test(String(n.attrs?.borderColor || "")) ? String(n.attrs.borderColor).slice(1) : "64748B";
        const fill = /^#[0-9a-f]{6}$/i.test(String(n.attrs?.background || "")) ? String(n.attrs.background).slice(1) : "FFFFFF";
        const inner = blocks(n.content ?? [], ctx);
        return `<w:tbl><w:tblPr><w:tblW w:w="${ctx.widthTwips}" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="8" w:color="${border}"/><w:left w:val="single" w:sz="8" w:color="${border}"/><w:bottom w:val="single" w:sz="8" w:color="${border}"/><w:right w:val="single" w:sz="8" w:color="${border}"/></w:tblBorders><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:tblCellMar><w:top w:w="120" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="${ctx.widthTwips}"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="${ctx.widthTwips}" w:type="dxa"/></w:tcPr>${inner || "<w:p/>"}</w:tc></w:tr></w:tbl><w:p/>`;
      }
      case "table": {
        const rows = n.content ?? [];
        const cols = Math.max(1, ...rows.map(r => (r.content ?? []).reduce((sum, cell) => sum + Math.max(1, Number(cell.attrs?.colspan) || 1), 0)));
        // Tiptap stocke les largeurs de colonnes dans tableCell.attrs.colwidth.
        // Les ignorer force toutes les colonnes à la même largeur et déforme les
        // tableaux importés ou redimensionnés dans Writer.
        const columnWeights = Array.from({ length: cols }, () => 0);
        for (const row of rows) {
          let column = 0;
          for (const cell of row.content ?? []) {
            const span = Math.max(1, Math.min(cols - column, Number(cell.attrs?.colspan) || 1));
            const widths = Array.isArray(cell.attrs?.colwidth) ? cell.attrs.colwidth : [];
            for (let offset = 0; offset < span; offset++) {
              const value = Number(widths[offset]);
              if (Number.isFinite(value) && value > 0 && columnWeights[column + offset] === 0) columnWeights[column + offset] = value;
            }
            column += span;
          }
        }
        const specifiedWeights = columnWeights.filter(value => value > 0);
        const fallbackWeight = specifiedWeights.length ? specifiedWeights.reduce((sum, value) => sum + value, 0) / specifiedWeights.length : 1;
        const effectiveWeights = columnWeights.map(value => value > 0 ? value : fallbackWeight);
        const totalWeight = effectiveWeights.reduce((sum, value) => sum + value, 0);
        const requestedTableWidth = Number(n.attrs?.tableWidth);
        const tableWidthTwips = Number.isFinite(requestedTableWidth) && requestedTableWidth > 0
          ? Math.max(1, Math.min(31680, Math.round(requestedTableWidth * 15)))
          : ctx.widthTwips;
        const gridWidths = effectiveWeights.map(value => Math.max(1, Math.floor(tableWidthTwips * value / totalWeight)));
        // Corrige l'arrondi pour que la grille Word corresponde exactement à la largeur réelle du tableau.
        gridWidths[gridWidths.length - 1] = Math.max(1, gridWidths[gridWidths.length - 1]! + tableWidthTwips - gridWidths.reduce((sum, value) => sum + value, 0));
        const cellGridWidth = (start: number, span: number) => gridWidths.slice(start, start + span).reduce((sum, value) => sum + value, 0);
        const b = '<w:top w:val="single" w:sz="4" w:color="888888"/><w:left w:val="single" w:sz="4" w:color="888888"/><w:bottom w:val="single" w:sz="4" w:color="888888"/><w:right w:val="single" w:sz="4" w:color="888888"/><w:insideH w:val="single" w:sz="4" w:color="888888"/><w:insideV w:val="single" w:sz="4" w:color="888888"/>';
        const active = new Map<number, { span: number; remaining: number }>();
        const renderedRows = rows.map((r, rowIndex) => {
          const repeatHeader = rowIndex === 0 && (r.content ?? []).some(c => c.type === "tableHeader");
          const rowHeight = Number(r.attrs?.rowHeight);
          const rowHeightRule = r.attrs?.rowHeightRule === "exact" ? "exact" : "atLeast";
          const rowHeightXml = Number.isFinite(rowHeight) && rowHeight > 0 && rowHeight <= 2112
            ? '<w:trHeight w:val="' + Math.round(rowHeight * 15) + '" w:hRule="' + rowHeightRule + '"/>'
            : "";
          const next = new Map<number, { span: number; remaining: number }>();
          const cells: string[] = [];
          let col = 0;
          let cellIndex = 0;
          while (col < cols) {
            const merged = active.get(col);
            if (merged) {
              const width = cellGridWidth(col, merged.span);
              cells.push('<w:tc><w:tcPr><w:tcW w:w="' + width + '" w:type="dxa"/>' + (merged.span > 1 ? '<w:gridSpan w:val="' + merged.span + '"/>' : '') + '<w:vMerge w:val="continue"/></w:tcPr><w:p/></w:tc>');
              if (merged.remaining > 1) next.set(col, { span: merged.span, remaining: merged.remaining - 1 });
              col += merged.span;
              continue;
            }
            const c = r.content?.[cellIndex++];
            if (!c) {
              cells.push('<w:tc><w:tcPr><w:tcW w:w="' + cellGridWidth(col, 1) + '" w:type="dxa"/></w:tcPr><w:p/></w:tc>');
              col++;
              continue;
            }
            const span = Math.max(1, Math.min(cols - col, Number(c.attrs?.colspan) || 1));
            const rowSpan = Math.max(1, Math.min(rows.length - rowIndex, Number(c.attrs?.rowspan) || 1));
            const width = cellGridWidth(col, span);
            if (rowSpan > 1) next.set(col, { span, remaining: rowSpan - 1 });
            const cellFill = hex(c.attrs?.["backgroundColor"]) || (c.type === "tableHeader" ? "DBEAFE" : "");
            const shading = cellFill ? '<w:shd w:val="clear" w:color="auto" w:fill="' + cellFill + '"/>' : "";
            const borderColor = hex(c.attrs?.["borderColor"]);
            const borderSize = Math.round(Math.max(0.5, Math.min(8, Number(c.attrs?.["borderWidth"]) || 1)) * 6);
            const borderValue = ({ solid: "single", dashed: "dashed", dotted: "dotted", double: "double" } as Record<string, string>)[String(c.attrs?.["borderStyle"] || "solid")] || "single";
            const edgeBorders = (["top", "left", "bottom", "right"] as const).map(edge => {
              const cap = edge[0]!.toUpperCase() + edge.slice(1);
              const specificColor = hex(c.attrs?.["border" + cap + "Color"]);
              const specificStyle = String(c.attrs?.["border" + cap + "Style"] || "");
              const rawWidth = c.attrs?.["border" + cap + "Width"];
              const specific = Boolean(specificColor || specificStyle || rawWidth !== undefined && rawWidth !== null);
              const color = specific ? specificColor : borderColor;
              const styleRaw = specificStyle || String(c.attrs?.["borderStyle"] || "solid");
              if (styleRaw === "none") return '<w:' + edge + ' w:val="nil"/>';
              if (!color) return "";
              const style = ({ solid: "single", dashed: "dashed", dotted: "dotted", double: "double" } as Record<string, string>)[styleRaw] || "single";
              const width = specific && rawWidth !== undefined && rawWidth !== null
                ? Math.max(0, Math.min(8, Number(rawWidth) || 0))
                : Math.max(0.5, Math.min(8, Number(c.attrs?.["borderWidth"]) || 1));
              const size = Math.round(width * 6);
              return '<w:' + edge + ' w:val="' + style + '" w:sz="' + size + '" w:color="' + color + '"/>';
            }).filter(Boolean);
            const cellBorders = edgeBorders.length || borderColor
              ? '<w:tcBorders>' + edgeBorders.join("") + (borderColor ? ["insideH", "insideV"].map(edge => '<w:' + edge + ' w:val="' + borderValue + '" w:sz="' + borderSize + '" w:color="' + borderColor + '"/>').join("") : "") + '</w:tcBorders>'
              : "";
            cells.push('<w:tc><w:tcPr><w:tcW w:w="' + width + '" w:type="dxa"/>' + (span > 1 ? '<w:gridSpan w:val="' + span + '"/>' : '') + (rowSpan > 1 ? '<w:vMerge w:val="restart"/>' : '') + cellBorders + shading + '</w:tcPr>' + (blocks(c.content, { ...ctx, list: undefined, widthTwips: width }) || '<w:p/>') + '</w:tc>');
            col += span;
          }
          active.clear();
          next.forEach((value, key) => active.set(key, value));
          return '<w:tr><w:trPr>' + rowHeightXml + (repeatHeader ? '<w:tblHeader w:val="true"/>' : '') + '</w:trPr>' + cells.join('') + '</w:tr>';
        }).join('');
        return '<w:tbl><w:tblPr><w:tblW w:w="' + tableWidthTwips + '" w:type="dxa"/><w:tblBorders>' + b + '</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' + gridWidths.map(width => '<w:gridCol w:w="' + width + '"/>').join('') + '</w:tblGrid>' + renderedRows + '</w:tbl><w:p/>';
      }
      default: return n.content ? blocks(n.content, ctx) : "";
    }
  }).join("");
}

function collectImages(n: JNode, out: string[]) { if (n.type === "image" && n.attrs?.src) out.push(n.attrs.src); if (n.type === "writerShape" && n.attrs?.imageSrc) out.push(n.attrs.imageSrc); n.content?.forEach(c => collectImages(c, out)); }

async function loadImage(src: string, idx: number): Promise<Img | null> {
  try {
    const blob = await (await fetch(src)).blob();
    let ext = (blob.type.split("/")[1] || "png").replace("jpeg", "jpg");
    let data = new Uint8Array(await blob.arrayBuffer());
    const bmp = await createImageBitmap(blob);
    if (!["png", "jpg", "gif"].includes(ext)) { // convert webp/svg etc. to PNG
      const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
      const context = c.getContext("2d"); if (!context) return null;
      context.drawImage(bmp, 0, 0);
      const converted = await new Promise<Blob | null>(resolve => c.toBlob(resolve, "image/png"));
      if (!converted) return null;
      data = new Uint8Array(await converted.arrayBuffer()); ext = "png";
    }
    return { id: `rIdImg${idx + 1}`, name: src, data, ext, w: bmp.width, h: bmp.height };
  } catch { return null; }
}

export async function buildDocx(doc: JNode, opts: DocxOptions = {}): Promise<Blob> {
  const srcs: string[] = []; collectImages(doc, srcs);
  const imgs = typeof window === "undefined" ? [] : (await Promise.all([...new Set(srcs)].map(loadImage))).filter(Boolean) as Img[];
  return new Blob([buildDocxBytes(doc, opts, imgs) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

/** Supprime les sauts manuels qui ne sont suivis d'aucun contenu imprimable. */
export function stripTrailingPageBreaks(doc: JNode): JNode {
  const hasMeaningfulContent = (node: JNode): boolean => {
    if (node.type === "pageBreak") return false;
    if (node.type === "text") return Boolean(node.text?.trim());
    if (node.type === "image" || node.type === "table" || node.type === "horizontalRule") return true;
    return (node.content ?? []).some(hasMeaningfulContent);
  };
  const visit = (node: JNode, hasContentAfter: boolean): { node: JNode; hasContent: boolean } => {
    const children = [...(node.content ?? [])];
    let later = hasContentAfter;
    for (let index = children.length - 1; index >= 0; index--) {
      const child = children[index]!;
      if (child.type === "pageBreak" && !later) {
        children.splice(index, 1);
        continue;
      }
      const cleaned = visit(child, later);
      children[index] = cleaned.node;
      if (cleaned.hasContent) later = true;
    }
    const cleanedNode = node.content ? { ...node, content: children } : { ...node };
    return { node: cleanedNode, hasContent: hasMeaningfulContent(cleanedNode) };
  };
  return visit(doc, false).node;
}

function normalizeDocxFootnoteIds(doc: JNode): JNode {
  // Le numéro visible peut recommencer à chaque section Word. L'identifiant
  // OOXML, lui, doit rester unique dans tout le fichier : ne jamais réécrire
  // attrs.number pour résoudre une collision de w:id.
  const used = new Set<number>();
  let nextId = 1;
  const collectMaximum = (node: JNode) => {
    if (node.type === "footnote") {
      const value = Number(node.attrs?.docxId ?? node.attrs?.number);
      if (Number.isSafeInteger(value) && value > 0 && value <= 2147483647) nextId = Math.max(nextId, value + 1);
    }
    node.content?.forEach(collectMaximum);
  };
  collectMaximum(doc);
  const visit = (node: JNode): JNode => {
    const children = node.content?.map(visit);
    if (node.type !== "footnote") return { ...node, ...(children ? { content: children } : {}) };
    const raw = Number(node.attrs?.docxId ?? node.attrs?.number);
    let docxId = Number.isSafeInteger(raw) && raw > 0 && raw <= 2147483647 && !used.has(raw) ? raw : 0;
    if (!docxId) {
      while (used.has(nextId) && nextId <= 2147483647) nextId++;
      docxId = nextId <= 2147483647 ? nextId++ : used.size + 1;
    }
    used.add(docxId);
    return { ...node, attrs: { ...(node.attrs ?? {}), docxId }, ...(children ? { content: children } : {}) };
  };
  return visit(doc);
}

function docxNodeText(node: JNode): string {
  return node.type === "text" ? String(node.text || "") : (node.content || []).map(docxNodeText).join("");
}
function hasDocxEndnoteBookmark(node: JNode): boolean {
  if ((node.marks || []).some(mark => mark.type === "bookmark" && /^endnote-(?:ref-)?\d+$/.test(String(mark.attrs?.name || "")))) return true;
  return (node.content || []).some(hasDocxEndnoteBookmark);
}
function stripDocxEndnoteSection(node: JNode): JNode {
  const content = node.content || [];
  const next: JNode[] = [];
  for (let index = 0; index < content.length; index++) {
    const current = content[index]!;
    const isHeading = current.type === "heading" && docxNodeText(current).trim().toLocaleLowerCase() === "notes de fin";
    if (isHeading) {
      // Writer peut aplatir la liste des notes en paragraphes numérotés.
      // Les signets endnote-* et endnote-ref-* identifient alors les blocs
      // de notes de manière stable, indépendamment du type de liste.
      let endnoteSectionEnd = index + 1;
      let foundEndnoteContent = false;
      while (endnoteSectionEnd < content.length && hasDocxEndnoteBookmark(content[endnoteSectionEnd]!)) {
        foundEndnoteContent = true;
        endnoteSectionEnd++;
      }
      if (foundEndnoteContent) {
        index = endnoteSectionEnd - 1;
        continue;
      }
    }
    next.push(stripDocxEndnoteSection(current));
  }
  return { ...node, ...(node.content ? { content: next } : {}) };
}
function collectDocxEndnotes(node: JNode, output: JNode[] = []): JNode[] {
  if (node.type === "endnote") output.push(node);
  (node.content || []).forEach(child => collectDocxEndnotes(child, output));
  const noteContent = node.attrs?.noteContent;
  if (Array.isArray(noteContent)) noteContent.forEach((child: JNode) => collectDocxEndnotes(child, output));
  return output;
}

export function buildDocxBytes(doc: JNode, opts: DocxOptions = {}, imgs: Img[] = []): Uint8Array {
  doc = normalizeDocxFootnoteIds(stripTrailingPageBreaks(doc));
  const endnotes = collectDocxEndnotes(doc);
  if (endnotes.length) doc = stripDocxEndnoteSection(doc);
  const [baseWidth, baseHeight] = WRITER_PAPER_DIMENSIONS_TWIPS[opts.format ?? "A4"] ?? WRITER_PAPER_DIMENSIONS_TWIPS.A4;
  const [pw, ph] = opts.landscape ? [baseHeight, baseWidth] : [baseWidth, baseHeight];
  const marginPx = (opts.marginCm ?? 2.54) * 96 / 2.54;
  const rawInsets = opts.pageInsets && typeof opts.pageInsets === "object" ? opts.pageInsets : {};
  const insetTwips = (side: "top" | "right" | "bottom" | "left") => {
    const value = rawInsets[side];
    const px = value === undefined || value === null || !Number.isFinite(Number(value)) ? marginPx : Math.max(0, Number(value));
    return Math.round(px * 15);
  };
  const topInsetTwips = insetTwips("top");
  const rightInsetTwips = insetTwips("right");
  const bottomInsetTwips = insetTwips("bottom");
  const leftInsetTwips = insetTwips("left");
  const printableWidthTwips = Math.max(1, pw - leftInsetTwips - rightInsetTwips);
  const printableWidthPt = Math.max(1, printableWidthTwips / 20);
  const maxMarginChars = Math.max(8, Math.floor(printableWidthPt / 4.5));
  const headerTextLines = Math.max(0, ...[opts.headerText, opts.firstHeaderText, opts.evenHeaderText].filter(Boolean).map(value => estimateMarginTextLines(value, maxMarginChars)));
  const footerTextLines = Math.max(0, ...[opts.footerText, opts.firstFooterText, opts.evenFooterText].filter(Boolean).map(value => estimateMarginTextLines(value, maxMarginChars)));
  const pageNumberInHeader = opts.pageNumberPosition === "header";
  const headerSharesLineWithPageNumber = opts.pageNumbers === true && pageNumberInHeader
    && opts.pageNumberAlign === "right" && opts.headerAlign === "left" && headerTextLines > 0;
  const footerSharesLineWithPageNumber = opts.pageNumbers === true && !pageNumberInHeader
    && opts.pageNumberAlign === "right" && opts.footerAlign === "left" && footerTextLines > 0;
  const headerLines = Math.max(1, headerTextLines + (opts.pageNumbers && pageNumberInHeader && headerTextLines > 0 && !headerSharesLineWithPageNumber ? 1 : 0));
  const footerLines = Math.max(1, footerTextLines + (opts.pageNumbers && !pageNumberInHeader && footerTextLines > 0 && !footerSharesLineWithPageNumber ? 1 : 0));
  const frame = resolveWriterPageFrame({
    width: pw / 15,
    height: ph / 15,
    insets: { top: topInsetTwips / 15, right: rightInsetTwips / 15, bottom: bottomInsetTwips / 15, left: leftInsetTwips / 15 },
    headerDistance: distanceToTwips(opts.headerDistance ?? "1.25cm") / 15,
    footerDistance: distanceToTwips(opts.footerDistance ?? "1.25cm") / 15,
    headerHeight: Math.max(30, headerLines * 14.4 + 14.7),
    footerHeight: Math.max(30, footerLines * 14.4 + 14.7),
  });
  const topMargin = Math.round(frame.body.y * 15);
  const bottomMargin = Math.round((ph / 15 - frame.body.y - frame.body.height) * 15);
  const line = Math.round((opts.lineSpacing ?? 1.15) * 240);
  const notes: JNode[] = [];
  const collectNotes = (n: JNode) => { if (n.type === "footnote") notes.push(n); n.content?.forEach(collectNotes); }; collectNotes(doc);
  const links: LinkRef[] = [];
  const collectLinks = (node: JNode) => {
    for (const mark of node.marks ?? []) {
      if (mark.type !== "link") continue;
      const href = safeHyperlink(String(mark.attrs?.href ?? ""));
      if (href && !href.startsWith("#") && !links.some(item => item.href === href)) links.push({ id: `rIdLink${links.length + 1}`, href });
    }
    node.content?.forEach(collectLinks);
    const noteContent = node.attrs?.noteContent;
    if (Array.isArray(noteContent)) noteContent.forEach(child => collectLinks(child));
  };
  collectLinks(doc);
  const emittedBookmarks = new Set<string>();
  const commentMap = new Map<JNode, { id: number }>();
  const comments: Array<{ id: number; author: string; text: string }> = [];
  const collectComments = (node: JNode) => {
    const mark = node.type === "text" ? (node.marks ?? []).find(item => item.type === "comment") : undefined;
    if (mark) {
      const raw = String(mark.attrs?.text ?? "").trim();
      const separator = raw.indexOf(" : ");
      const author = separator > 0 ? raw.slice(0, separator).trim() : "BERSA";
      const text = separator > 0 ? raw.slice(separator + 3).trim() : raw;
      const id = comments.length;
      comments.push({ id, author: author || "BERSA", text });
      commentMap.set(node, { id });
    }
    node.content?.forEach(collectComments);
  };
  collectComments(doc);
  const numberingInstances: Array<{ id: number; abstractId: number; start: number; level: number }> = [];
  const nextNumberingId = { value: 7 };
  const body = blocks(doc.content, {
    imgs, links, bookmarks: emittedBookmarks, comments: commentMap, numberingInstances, nextNumberingId, widthTwips: printableWidthTwips, shapeCounter: { value: 1 }, pageBorderFallback: opts,
    pageGeometry: {
      width: pw, height: ph, top: topMargin, right: rightInsetTwips, bottom: bottomMargin, left: leftInsetTwips,
      header: distanceToTwips(opts.headerDistance ?? "1.25cm"),
      footer: distanceToTwips(opts.footerDistance ?? "1.25cm"), gutter: 0,
    },
    sectionCounter: { value: 0 },
  }) || "<w:p/>";
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
  const hasHeader = !!opts.headerText || !!opts.firstHeaderText || !!opts.evenHeaderText || !!opts.watermark?.trim() || (!!opts.pageNumbers && pageNumberInHeader);
  const hasFooter = !!opts.footerText || !!opts.firstFooterText || !!opts.evenFooterText || (!!opts.pageNumbers && !pageNumberInHeader);
  const hasFirstHeader = !!opts.differentFirstPage && hasHeader;
  const hasFirstFooter = !!opts.differentFirstPage && hasFooter;
  const hasEvenHeader = !!opts.differentOddEvenPages && hasHeader;
  const hasEvenFooter = !!opts.differentOddEvenPages && hasFooter;
  const requestedColumns = Number(opts.columns ?? 1);
  const columns = Math.max(1, Math.min(12, Number.isFinite(requestedColumns) ? Math.floor(requestedColumns) : 1));
  const requestedColumnGap = Number(opts.columnGap ?? 24);
  const columnSpace = Math.max(120, Math.min(1080, Math.round((Number.isFinite(requestedColumnGap) ? requestedColumnGap : 24) * 15)));
  const columnSeparator = opts.columnSeparator ? ' w:sep="1"' : "";
  const columnDefinitions = (opts.columnDefinitions || []).filter(column => {
    const width = Number(column.width);
    const space = Number(column.space);
    return Number.isFinite(width) && width > 0 && width <= 31680
      && Number.isFinite(space) && space >= 0 && space <= 31680;
  });
  const columnsXml = columns > 1
    ? opts.columnEqualWidth === false && columnDefinitions.length === columns
      ? `<w:cols w:num="${columns}" w:equalWidth="0"${columnSeparator}>${columnDefinitions.map(column =>
          `<w:col w:w="${Math.round(Number(column.width))}" w:space="${Math.round(Number(column.space))}"/>`,
        ).join("")}</w:cols>`
      : `<w:cols w:num="${columns}" w:space="${columnSpace}"${columnSeparator}/>`
    : "";
  const lineNumbers = opts.lineNumbers ? '<w:lnNumType w:countBy="1" w:restart="continuous" w:distance="360"/>' : "";

  const footnoteFormat = String(notes[0]?.attrs?.numberFormat || "arabic");
  const footnoteNumFmt = ({ arabic: "decimal", roman: "lowerRoman", letters: "lowerLetter" } as Record<string, string>)[footnoteFormat] || "decimal";
  const footnoteStart = Math.max(1, Math.min(999, Number(notes[0]?.attrs?.startAt) || 1));
  const footnotePr = notes.length ? `<w:footnotePr><w:numFmt w:val="${footnoteNumFmt}"/><w:numStart w:val="${footnoteStart}"/></w:footnotePr>` : "";
  const writerPages = (doc.content ?? []).filter(node => node.type === "writerPage");
  const useEvenOddHeaders = Boolean(opts.differentOddEvenPages || writerPages.some(page => page.attrs?.pageSettings?.differentOddEvenPages));
  const finalPageSettings = writerPages.at(-1)?.attrs?.pageSettings;
  const finalPageBorders = writerPageBordersXml(
    finalPageSettings && typeof finalPageSettings === "object" && !Array.isArray(finalPageSettings)
      ? finalPageSettings as Record<string, unknown>
      : undefined,
    opts,
  );
  let finalPageLayout: Record<string, unknown> | null = null;
  if (finalPageSettings && typeof finalPageSettings === "object" && !Array.isArray(finalPageSettings)) {
    try { finalPageLayout = JSON.parse(buildWriterSectionLayout(finalPageSettings)); }
    catch { finalPageLayout = null; }
  }
  const finalWidth = Number(finalPageLayout?.["width"]) || pw;
  const finalHeight = Number(finalPageLayout?.["height"]) || ph;
  const finalTop = Number(finalPageLayout?.["top"] ?? topMargin);
  const finalRight = Number(finalPageLayout?.["right"] ?? rightInsetTwips);
  const finalBottom = Number(finalPageLayout?.["bottom"] ?? bottomMargin);
  const finalLeft = Number(finalPageLayout?.["left"] ?? leftInsetTwips);
  const finalHeaderValue = Number(finalPageLayout?.["header"]);
  const finalFooterValue = Number(finalPageLayout?.["footer"]);
  const finalHeader = Number.isFinite(finalHeaderValue) && finalHeaderValue >= 0
    ? finalHeaderValue : distanceToTwips(opts.headerDistance ?? "1.27cm");
  const finalFooter = Number.isFinite(finalFooterValue) && finalFooterValue >= 0
    ? finalFooterValue : distanceToTwips(opts.footerDistance ?? "1.27cm");
  const finalColumns = Math.max(1, Math.min(12, Number(finalPageLayout?.["columns"]) || columns));
  const finalColumnSpace = Number(finalPageLayout?.["columnSpace"]) || columnSpace;
  const finalColumnDefinitions = Array.isArray(finalPageLayout?.["columnDefinitions"])
    ? finalPageLayout["columnDefinitions"].slice(0, 12).map(value => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return null;
        const definition = value as Record<string, unknown>;
        const width = Number(definition["width"]);
        const space = Number(definition["space"]);
        return Number.isFinite(width) && width > 0 && width <= 31680 && Number.isFinite(space) && space >= 0 && space <= 31680
          ? { width: Math.round(width), space: Math.round(space) } : null;
      }) : [];
  const hasFinalCustomColumns = finalPageLayout?.["columnEqualWidth"] === "0"
    && finalColumnDefinitions.length === finalColumns
    && finalColumnDefinitions.every((definition): definition is { width: number; space: number } => definition !== null);
  const finalPageNumberFormat = String(finalPageLayout?.["pageNumberFormatWord"] || "");
  const safeFinalPageNumberFormat = /^[A-Za-z][A-Za-z0-9]{0,31}$/.test(finalPageNumberFormat) ? finalPageNumberFormat : "";
  const finalPageNumberStart = Number(finalPageLayout?.["pageNumberStart"]);
  const finalPageNumbering = safeFinalPageNumberFormat || (Number.isInteger(finalPageNumberStart) && finalPageNumberStart > 0 && finalPageNumberStart <= 32767)
    ? `<w:pgNumType${safeFinalPageNumberFormat ? ` w:fmt="${esc(safeFinalPageNumberFormat)}"` : ""}${Number.isInteger(finalPageNumberStart) && finalPageNumberStart > 0 && finalPageNumberStart <= 32767 ? ` w:start="${finalPageNumberStart}"` : ""}/>`
    : "";
  const finalColumnXml = finalColumns > 1
    ? hasFinalCustomColumns
      ? `<w:cols w:num="${finalColumns}" w:equalWidth="0"${finalPageLayout?.["columnSeparator"] === "1" ? ' w:sep="1"' : ""}>${finalColumnDefinitions.map(definition => `<w:col w:w="${definition.width}" w:space="${definition.space}"/>`).join("")}</w:cols>`
      : `<w:cols w:num="${finalColumns}" w:space="${finalColumnSpace}"${finalPageLayout?.["columnSeparator"] === "1" ? ' w:sep="1"' : ""}/>`
    : "";
  const sectionPartFiles: Array<{ name: string; data: Uint8Array }> = [];
  const sectionRelationships: string[] = [];
  const sectionContentTypes: string[] = [];
  const sectionFields = [
    { kind: "header", fields: ["headerText", "firstHeaderText", "evenHeaderText"], align: "headerAlign", root: "hdr" },
    { kind: "footer", fields: ["footerText", "firstFooterText", "evenFooterText"], align: "footerAlign", root: "ftr" },
  ] as const;
  const buildSectionRefs = (settings: Record<string, unknown> | undefined, sectionIndex: number) => {
    if (!settings) return "";
    return sectionFields.map(group => group.fields.map((field, variant) => {
      if (!Object.prototype.hasOwnProperty.call(settings, field)) return "";
      const relationId = `rIdSection${sectionIndex}${group.kind === "header" ? "Header" : "Footer"}${variant}`;
      const partName = `section${sectionIndex}${group.kind === "header" ? "Header" : "Footer"}${variant}.xml`;
      const value = String(settings[field] ?? "");
      const alignValue = String(settings[group.align] || "center");
      const align = alignValue === "left" || alignValue === "right" ? alignValue : "center";
      const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:${group.root} ${NS}>${value ? marginParagraph(value, align) : "<w:p/>"}</w:${group.root}>`;
      sectionPartFiles.push({ name: `word/${partName}`, data: enc.encode(xml) });
      sectionRelationships.push(`<Relationship Id="${relationId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${group.kind}" Target="${partName}"/>`);
      sectionContentTypes.push(`<Override PartName="/word/${partName}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${group.kind}+xml"/>`);
      return `<w:${group.kind}Reference w:type="${variant === 0 ? "default" : variant === 1 ? "first" : "even"}" r:id="${relationId}"/>`;
    }).join("")).join("");
  };
  const sectionRefsByIndex = writerPages.map((page, index) => {
    const settings = page.attrs?.pageSettings && typeof page.attrs.pageSettings === "object" && !Array.isArray(page.attrs.pageSettings)
      ? page.attrs.pageSettings as Record<string, unknown> : undefined;
    return buildSectionRefs(settings, index);
  });
  const finalSectionIndex = Math.max(0, writerPages.length - 1);
  const finalSectionRefs = writerPages.length ? sectionRefsByIndex[finalSectionIndex] || "" : "";
  const sect = `<w:sectPr>${finalSectionRefs}${!writerPages.length && hasHeader ? '<w:headerReference w:type="default" r:id="rIdHeader"/>' : ""}${!writerPages.length && hasFirstHeader ? '<w:headerReference w:type="first" r:id="rIdFirstHeader"/>' : ""}${!writerPages.length && hasEvenHeader ? '<w:headerReference w:type="even" r:id="rIdEvenHeader"/>' : ""}${!writerPages.length && hasFooter ? '<w:footerReference w:type="default" r:id="rIdFooter"/>' : ""}${!writerPages.length && hasFirstFooter ? '<w:footerReference w:type="first" r:id="rIdFirstFooter"/>' : ""}${!writerPages.length && hasEvenFooter ? '<w:footerReference w:type="even" r:id="rIdEvenFooter"/>' : ""}${footnotePr}${finalPageNumbering}<w:pgSz w:w="${finalWidth}" w:h="${finalHeight}"${finalWidth > finalHeight ? ' w:orient="landscape"' : ""}/><w:pgMar w:top="${finalTop}" w:right="${finalRight}" w:bottom="${finalBottom}" w:left="${finalLeft}" w:header="${finalHeader}" w:footer="${finalFooter}" w:gutter="${Number(finalPageLayout?.["gutter"]) || 0}"/>${finalPageBorders}${lineNumbers}${finalPageLayout ? finalColumnXml : columnsXml}${finalPageLayout?.["titlePage"] === true || !finalPageLayout && opts.differentFirstPage ? "<w:titlePg/>" : ""}</w:sectPr>`;
  const pageBackground = hex(opts.pageColor);
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}>${pageBackground ? `<w:background w:color="${pageBackground}"/>` : ""}<w:body>${body}${sect}</w:body></w:document>`;
  const commentsXml = comments.length ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments ${NS}>${comments.map(comment => `<w:comment w:id="${comment.id}" w:author="${esc(comment.author)}" w:initials="${esc(comment.author.slice(0, 2).toUpperCase())}"><w:p><w:r><w:t xml:space="preserve">${esc(comment.text)}</w:t></w:r></w:p></w:comment>`).join("")}</w:comments>` : "";
  const pageField = `<w:r><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:instrText xml:space="preserve"> PAGE${opts.pageNumberFormat === "roman" && !writerPages.length ? " \\* roman" : ""} </w:instrText></w:r><w:r><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:t>1</w:t></w:r><w:r><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r>`;
  const separatorStyle = String(notes[0]?.attrs?.separatorStyle || "solid");
  const separatorValue = ({ solid: "single", dotted: "dotted", double: "double", none: "nil" } as Record<string, string>)[separatorStyle] || "single";
  const rawSeparatorColor = String(opts.footnoteSeparatorColor || "");
  const separatorColor = /^#?[0-9a-f]{6}$/i.test(rawSeparatorColor) ? rawSeparatorColor.replace(/^#/, "").toUpperCase() : "auto";
  const rawSeparatorWidth = Number(opts.footnoteSeparatorWidth);
  const separatorWidth = Number.isFinite(rawSeparatorWidth) && rawSeparatorWidth > 0 ? Math.min(96, Math.round(rawSeparatorWidth)) : 6;
  const rawSeparatorSpace = Number(opts.footnoteSeparatorSpace);
  const separatorSpace = Number.isFinite(rawSeparatorSpace) && rawSeparatorSpace >= 0 ? Math.min(31, Math.round(rawSeparatorSpace)) : 1;
  const separatorXml = separatorStyle === "none"
    ? '<w:footnote w:type="separator" w:id="-1"><w:p/></w:footnote>'
    : `<w:footnote w:type="separator" w:id="-1"><w:p><w:pPr><w:pBdr><w:bottom w:val="${separatorValue}" w:sz="${separatorWidth}" w:space="${separatorSpace}" w:color="${separatorColor}"/></w:pBdr></w:pPr><w:r><w:separator/></w:r></w:p></w:footnote>`;
  const footnotes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:footnotes ${NS}>${separatorXml}<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${notes.map(n => `<w:footnote w:id="${Number(n.attrs?.docxId) || Number(n.attrs?.number) || 1}">${structuredFootnoteParagraphsXml(n.attrs?.noteContent, links) || footnoteParagraphsXml(" " + String(n.attrs?.note || ""))}</w:footnote>`).join("")}</w:footnotes>`;
  const footnotesRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${links.map(link => `<Relationship Id="${link.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${esc(link.href)}" TargetMode="External"/>`).join("")}</Relationships>`;
  const endnotesXml = endnotes.length ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:endnotes ${NS}><w:endnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:endnote><w:endnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:endnote>${endnotes.map(note => { const id = Math.max(1, Number(note.attrs?.number) || 1); const content = structuredFootnoteParagraphsXml(note.attrs?.noteContent, links, "endnoteRef") || `<w:p><w:r><w:endnoteRef/></w:r><w:r><w:t xml:space="preserve">${esc(String(note.attrs?.note || ""))}</w:t></w:r></w:p>`; return `<w:endnote w:id="${id}">${content}</w:endnote>`; }).join("")}</w:endnotes>` : "";
  const endnotesRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${links.map(link => `<Relationship Id="${link.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${esc(link.href)}" TargetMode="External"/>`).join("")}</Relationships>`;
  const watermark = opts.watermark?.trim() ? `<w:p><w:r><w:pict><v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@5,21600e"><v:formulas><v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/><v:f eqn="sum 0 0 @2"/><v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/><v:f eqn="if @0 21600 @1"/><v:f eqn="if @0 0 @2"/><v:f eqn="if @0 @4 21600"/><v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/><v:f eqn="mid @7 @8"/><v:f eqn="mid @6 @7"/><v:f eqn="sum @6 0 @5"/></v:formulas><v:path textpathok="t" o:connecttype="none"/><o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype><v:shape id="PowerPlusWaterMarkObject" o:spid="_x0000_s2049" type="#_x0000_t136" style="position:absolute;margin-left:0;margin-top:0;width:468pt;height:117pt;rotation:315;z-index:-251654144;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin" fillcolor="#D8D8D8" stroked="f"><v:fill opacity=".35"/><v:textpath style="font-family:'Calibri';font-size:1pt" string="${esc(opts.watermark)}"/><o:lock v:ext="edit" rotation="t"/></v:shape></w:pict></w:r></w:p>` : "";
  const headerContent = (value: string | undefined, align: string) => {
    if (opts.pageNumbers && pageNumberInHeader && opts.pageNumberAlign === "right" && align === "left" && value && estimateMarginTextLines(value, maxMarginChars) === 1) {
      return `<w:p><w:pPr><w:jc w:val="left"/><w:tabs><w:tab w:val="right" w:pos="${Math.max(1, printableWidthTwips)}"/></w:tabs></w:pPr>${runsWithLineBreaks(value, 18)}<w:r><w:tab/></w:r>${pageField}</w:p>`;
    }
    return `${value ? marginParagraph(value, align) : ""}${opts.pageNumbers && pageNumberInHeader ? `<w:p><w:pPr><w:jc w:val="${opts.pageNumberAlign === "left" ? "left" : opts.pageNumberAlign === "right" ? "right" : "center"}"/></w:pPr>${pageField}</w:p>` : (value ? "" : "<w:p/>")}`;
  };
  const header = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS} xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">${watermark}${headerContent(opts.headerText, opts.headerAlign || "center")}</w:hdr>`;

  const firstHeader = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS} xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">${watermark}${headerContent(opts.firstHeaderText, opts.headerAlign || "center")}</w:hdr>`;
  const evenHeader = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS} xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">${watermark}${headerContent(opts.evenHeaderText ?? opts.headerText, opts.headerAlign || "center")}</w:hdr>`;
  const footerContent = (value: string | undefined, align: string) => {
    if (opts.pageNumbers && !pageNumberInHeader && opts.pageNumberAlign === "right" && align === "left" && value) {
      // Un seul paragraphe Word : texte d'auteur à gauche, tabulation droite,
      // puis champ PAGE. La position est calculée sur la largeur imprimable.
      return `<w:p><w:pPr><w:jc w:val="left"/><w:tabs><w:tab w:val="right" w:pos="${Math.max(1, printableWidthTwips)}"/></w:tabs></w:pPr>${runsWithLineBreaks(value, 18)}<w:r><w:tab/></w:r>${pageField}</w:p>`;
    }
    return `${value ? marginParagraph(value, align) : ""}${opts.pageNumbers && !pageNumberInHeader ? `<w:p><w:pPr><w:jc w:val="${opts.pageNumberAlign === "left" ? "left" : opts.pageNumberAlign === "right" ? "right" : "center"}"/></w:pPr>${pageField}</w:p>` : (value ? "" : "<w:p/>")}`;
  };
  const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}>${footerContent(opts.footerText, opts.footerAlign || "center")}</w:ftr>`;
  const firstFooter = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}>${footerContent(opts.firstFooterText, opts.footerAlign || "center")}</w:ftr>`;
  const evenFooter = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}>${footerContent(opts.evenFooterText ?? opts.footerText, opts.footerAlign || "center")}</w:ftr>`;
  const hStyle = (i: number, sz: number) => `<w:style w:type="paragraph" w:styleId="Heading${i}"><w:name w:val="heading ${i}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${i - 1}"/></w:pPr><w:rPr><w:b/><w:color w:val="${headingColor}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`;
  const defaultFont = (opts.fontFamily || "Aptos").replace(/[<>&"\\]/g, "");
  const writerInk = writerInkForColor(opts.pageColor || "#ffffff").replace("#", "").toUpperCase();
  const headingColor = writerInk === "F8FAFC" ? "F8FAFC" : "1E3A8A";
  const borderColor = writerInk === "F8FAFC" ? "F8FAFC" : "1E3A8A";
  const defaultSize = ptSize(opts.fontSize || "11pt") || 22;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${defaultFont}" w:hAnsi="${defaultFont}" w:cs="${defaultFont}" w:eastAsia="${defaultFont}"/><w:color w:val="${writerInk}"/><w:sz w:val="${defaultSize}"/><w:szCs w:val="${defaultSize}"/><w:lang w:val="${/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(String(opts.language || "")) ? esc(String(opts.language)) : "fr-FR"}" w:eastAsia="${/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(String(opts.language || "")) ? esc(String(opts.language)) : "fr-FR"}" w:bidi="${/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(String(opts.language || "")) ? esc(String(opts.language)) : "fr-FR"}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>${opts.direction === "rtl" ? "<w:bidi/>" : ""}<w:spacing w:after="${Math.round((defaultSize / 2) * 0.65 * 20)}" w:line="${line}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${hStyle(1, 36)}${hStyle(2, 30)}${hStyle(3, 27)}${hStyle(4, 24)}${hStyle(5, 22)}${hStyle(6, 20)}</w:styles>`;
  const lvls = (fmt: string) => Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${fmt === "bullet" ? (i % 2 ? "◦" : "•") : `%${i + 1}.` }"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join("");
  const numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0">${lvls("bullet")}</w:abstractNum><w:abstractNum w:abstractNumId="1">${lvls("decimal")}</w:abstractNum><w:abstractNum w:abstractNumId="2">${lvls("lowerLetter")}</w:abstractNum><w:abstractNum w:abstractNumId="3">${lvls("lowerRoman")}</w:abstractNum><w:abstractNum w:abstractNumId="4">${lvls("upperLetter")}</w:abstractNum><w:abstractNum w:abstractNumId="5">${lvls("upperRoman")}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num><w:num w:numId="4"><w:abstractNumId w:val="3"/></w:num><w:num w:numId="5"><w:abstractNumId w:val="4"/></w:num><w:num w:numId="6"><w:abstractNumId w:val="5"/></w:num>${numberingInstances.map(item => `<w:num w:numId="${item.id}"><w:abstractNumId w:val="${item.abstractId}"/><w:lvlOverride w:ilvl="${item.level}"><w:startOverride w:val="${item.start}"/></w:lvlOverride></w:num>`).join("")}</w:numbering>`;

  const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rIdNum" Type="${R}/numbering" Target="numbering.xml"/>${hasHeader ? `<Relationship Id="rIdHeader" Type="${R}/header" Target="header1.xml"/>` : ""}${hasFirstHeader ? `<Relationship Id="rIdFirstHeader" Type="${R}/header" Target="headerFirst.xml"/>` : ""}${hasFooter ? `<Relationship Id="rIdFooter" Type="${R}/footer" Target="footer1.xml"/>` : ""}${hasFirstFooter ? `<Relationship Id="rIdFirstFooter" Type="${R}/footer" Target="footerFirst.xml"/>` : ""}${hasEvenHeader ? `<Relationship Id="rIdEvenHeader" Type="${R}/header" Target="headerEven.xml"/>` : ""}${hasEvenFooter ? `<Relationship Id="rIdEvenFooter" Type="${R}/footer" Target="footerEven.xml"/>` : ""}<Relationship Id="rIdSettings" Type="${R}/settings" Target="settings.xml"/>${notes.length ? `<Relationship Id="rIdFootnotes" Type="${R}/footnotes" Target="footnotes.xml"/>` : ""}${endnotes.length ? `<Relationship Id="rIdEndnotes" Type="${R}/endnotes" Target="endnotes.xml"/>` : ""}${comments.length ? `<Relationship Id="rIdComments" Type="${R}/comments" Target="comments.xml"/>` : ""}${imgs.map(i => `<Relationship Id="${i.id}" Type="${R}/image" Target="media/${i.id}.${i.ext}"/>`).join("")}${links.map(link => `<Relationship Id="${link.id}" Type="${R}/hyperlink" Target="${esc(link.href)}" TargetMode="External"/>`).join("")}${sectionRelationships.join("")}</Relationships>`;
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>${hasHeader ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ""}${hasFirstHeader ? '<Override PartName="/word/headerFirst.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ""}${hasFooter ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ""}${hasFirstFooter ? '<Override PartName="/word/footerFirst.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ""}${hasEvenHeader ? '<Override PartName="/word/headerEven.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ""}${hasEvenFooter ? '<Override PartName="/word/footerEven.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ""}${sectionContentTypes.join("")}<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>${notes.length ? '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>' : ""}${endnotes.length ? '<Override PartName="/word/endnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml"/>' : ""}${comments.length ? '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>' : ""}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
  const root = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(opts.title ?? "Document BERSA")}</dc:title><dc:creator>BERSA</dc:creator></cp:coreProperties>`;
  const files = [
    { name: "[Content_Types].xml", data: enc.encode(ct) },
    { name: "_rels/.rels", data: enc.encode(root) },
    { name: "docProps/core.xml", data: enc.encode(core) },
    { name: "word/document.xml", data: enc.encode(document) },
    { name: "word/styles.xml", data: enc.encode(styles) },
    { name: "word/numbering.xml", data: enc.encode(numbering) },
    { name: "word/_rels/document.xml.rels", data: enc.encode(rels) },
    ...(hasHeader ? [{ name: "word/header1.xml", data: enc.encode(header) }] : []),
    ...(hasFirstHeader ? [{ name: "word/headerFirst.xml", data: enc.encode(firstHeader) }] : []),
    ...(hasFooter ? [{ name: "word/footer1.xml", data: enc.encode(footer) }] : []),
    ...(hasFirstFooter ? [{ name: "word/footerFirst.xml", data: enc.encode(firstFooter) }] : []),
    ...(hasEvenHeader ? [{ name: "word/headerEven.xml", data: enc.encode(evenHeader) }] : []),
    ...(hasEvenFooter ? [{ name: "word/footerEven.xml", data: enc.encode(evenFooter) }] : []),
    ...sectionPartFiles,
    { name: "word/settings.xml", data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:updateFields w:val="true"/>${useEvenOddHeaders ? "<w:evenAndOddHeaders/>" : ""}</w:settings>`) },
    ...(notes.length ? [{ name: "word/footnotes.xml", data: enc.encode(footnotes) }, { name: "word/_rels/footnotes.xml.rels", data: enc.encode(footnotesRels) }] : []),
    ...(endnotes.length ? [{ name: "word/endnotes.xml", data: enc.encode(endnotesXml) }, { name: "word/_rels/endnotes.xml.rels", data: enc.encode(endnotesRels) }] : []),
    ...(comments.length ? [{ name: "word/comments.xml", data: enc.encode(commentsXml) }] : []),
    ...imgs.map(i => ({ name: `word/media/${i.id}.${i.ext}`, data: i.data })),
  ];
  return zip(files);
}
