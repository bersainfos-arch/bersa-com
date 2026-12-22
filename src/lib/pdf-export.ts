import { formatPageNumber } from "./writer-layout";

/** Convert a physical header/footer distance to CSS pixels (96 dpi). */
export function distanceToPixels(value = "1.25cm") {
  const match = String(value).trim().match(/^([\d.]+)\s*(cm|mm|in|px)?$/i);
  if (!match) return 1.25 * 96 / 2.54;
  const amount = Math.max(0, Number(match[1]) || 0);
  const unit = (match[2] || "cm").toLowerCase();
  return unit === "mm" ? amount * 96 / 25.4 : unit === "in" ? amount * 96 : unit === "px" ? amount : amount * 96 / 2.54;
}

/** Keep the printable text area clear of the header, footer and footnotes. */
export function pageContentReserves(marginPx: number, headerDistance = "1.25cm", footerDistance = "1.25cm", headerExtraPx = 30, footerExtraPx = 30) {
  const margin = Math.max(0, Number.isFinite(marginPx) ? marginPx : 0);
  return {
    top: Math.max(margin, distanceToPixels(headerDistance) + Math.max(30, headerExtraPx)),
    bottom: Math.max(margin, distanceToPixels(footerDistance) + Math.max(30, footerExtraPx)),
  };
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
  const previousSpace = fullText.lastIndexOf(" ", best - 1);
  const splitAt = previousSpace > Math.max(0, best - 40) ? previousSpace + 1 : best;
  return splitParagraphAtOffset(paragraph, splitAt);
}

/** Split a long ordered/unordered list without dropping list attributes or item markup. */
export function splitListAtItem(list: HTMLElement, requestedIndex: number): [HTMLElement, HTMLElement] | null {
  if (!["OL", "UL"].includes(list.tagName)) return null;
  const items = Array.from(list.children).filter((child): child is HTMLElement => child instanceof HTMLElement && child.tagName === "LI");
  if (items.length < 2) return null;
  const index = Math.max(1, Math.min(items.length - 1, Math.floor(requestedIndex)));
  const first = list.cloneNode(false) as HTMLElement;
  const second = list.cloneNode(false) as HTMLElement;
  items.slice(0, index).forEach(item => first.appendChild(item.cloneNode(true)));
  items.slice(index).forEach(item => second.appendChild(item.cloneNode(true)));
  return [first, second];
}

/** Split a table at row boundaries, retaining captions, column groups and repeated header rows. */
export function splitTableAtRow(tableOrWrapper: HTMLElement, requestedIndex: number): [HTMLElement, HTMLElement] | null {
  const originalTable = (tableOrWrapper.matches("table") ? tableOrWrapper : tableOrWrapper.querySelector("table")) as HTMLTableElement | null;
  if (!originalTable) return null;
  const body = originalTable.tBodies[0];
  if (!body || body.rows.length < 2) return null;
  const rows = Array.from(body.rows);
  const index = Math.max(1, Math.min(rows.length - 1, Math.floor(requestedIndex)));
  const makePart = (partRows: HTMLTableRowElement[]) => {
    const wrapper = tableOrWrapper.cloneNode(true) as HTMLElement;
    const table = (wrapper.matches("table") ? wrapper : wrapper.querySelector("table")) as HTMLTableElement | null;
    if (!table) return null;
    const targetBody = table.tBodies[0];
    if (!targetBody) return null;
    targetBody.replaceChildren(...partRows.map(row => row.cloneNode(true)));
    return wrapper;
  };
  const first = makePart(rows.slice(0, index));
  const second = makePart(rows.slice(index));
  return first && second ? [first, second] : null;
}

function splitStructuredBlockToFit(block: HTMLElement, maxHeight: number, width: number): [HTMLElement, HTMLElement] | null {
  if (maxHeight <= 0 || width <= 0) return null;
  const isList = ["OL", "UL"].includes(block.tagName);
  const isTable = block.tagName === "TABLE" || Boolean(block.querySelector("table"));
  if (!isList && !isTable) return null;
  const count = isList
    ? Array.from(block.children).filter(child => child.tagName === "LI").length
    : block.querySelector("tbody")?.rows.length || 0;
  if (count < 2) return null;
  const computed = getComputedStyle(block);
  const probe = block.ownerDocument.createElement("div");
  probe.style.cssText = "position:fixed;left:-10000px;top:0;visibility:hidden;width:" + width + "px;box-sizing:border-box;font-family:" + computed.fontFamily + ";font-size:" + computed.fontSize + ";line-height:" + computed.lineHeight + ";";
  document.body.appendChild(probe);
  let low = 1, high = count - 1, best = 0;
  try {
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      const parts = isList ? splitListAtItem(block, middle) : splitTableAtRow(block, middle);
      if (!parts) break;
      probe.replaceChildren(parts[0]);
      if (probe.getBoundingClientRect().height <= maxHeight) { best = middle; low = middle + 1; }
      else high = middle - 1;
    }
  } finally { probe.remove(); }
  if (!best) return null;
  return isList ? splitListAtItem(block, best) : splitTableAtRow(block, best);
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
  for (const node of Array.from(source.childNodes)) {
    if (!(node instanceof HTMLElement) || !node.matches("section[data-writer-page]")) {
      result.push(node);
      continue;
    }
    if (sawPage && !previousPageEndedWithBreak) {
      const boundary = source.ownerDocument.createElement("div");
      boundary.className = "page-break";
      boundary.dataset["writerPageBoundary"] = "true";
      result.push(boundary);
    }
    const children = Array.from(node.childNodes);
    result.push(...children);
    const lastMeaningful = [...children].reverse().find(child =>
      child.nodeType !== Node.TEXT_NODE || Boolean(child.textContent?.trim()),
    );
    previousPageEndedWithBreak = lastMeaningful instanceof HTMLElement &&
      (lastMeaningful.classList.contains("page-break") || lastMeaningful.dataset["type"] === "page-break");
    sawPage = true;
  }
  return result;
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
/** Paginate exported blocks and keep each note with its reference page. */
export async function buildPdf(html: string, opts: { marginPx: number; lineSpacing: number; headerText?: string; footerText?: string; firstHeaderText?: string | undefined; firstFooterText?: string | undefined; headerAlign?: "left" | "center" | "right" | undefined; footerAlign?: "left" | "center" | "right" | undefined; headerDistance?: string | undefined; footerDistance?: string | undefined; differentFirstPage?: boolean | undefined; pageNumbers?: boolean; pageNumberAlign?: "left" | "center" | "right" | undefined; pageNumberFormat?: "arabic" | "roman" | undefined; fontFamily?: string; fontSize?: string; columns?: number | undefined; landscape?: boolean; format?: "A4" | "A5" | "B5" | "Letter" | "A3" | "Legal"; pageBorder?: boolean | undefined; pageColor?: string | undefined; watermark?: string | undefined }) {
  const [{ toPng }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  const paperSizes: Record<string, [number, number, number, number]> = {
    A4: [794, 1123, 210, 297], A5: [559, 559 * 210 / 148, 148, 210], B5: [665, 945, 176, 250], Letter: [816, 1056, 215.9, 279.4],
    A3: [1123, 1123 * 420 / 297, 297, 420], Legal: [816, 1344, 215.9, 355.6],
  };
  const [portraitWidth, portraitHeight, portraitWmm, portraitHmm] = paperSizes[opts.format ?? "A4"] ?? paperSizes["A4"]!;
  const width = opts.landscape ? portraitHeight : portraitWidth;
  const pageH = opts.landscape ? portraitWidth : portraitHeight;
  const wmm = opts.landscape ? portraitHmm : portraitWmm;
  const hmm = opts.landscape ? portraitWmm : portraitHmm;
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;color:#000;font-family:'${(opts.fontFamily || "Aptos").replace(/[';]/g, "")}',Arial,sans-serif;font-size:${opts.fontSize || "11pt"};line-height:${opts.lineSpacing || 1.15};`;
  const source = document.createElement("div"); source.innerHTML = html;
  document.body.appendChild(host);
  const pages: { sheet: HTMLDivElement; body: HTMLDivElement; notes: HTMLDivElement }[] = [];
  const headerLines = Math.max(1, ...[opts.headerText, opts.firstHeaderText].filter(Boolean).map(value => String(value).split(/\r?\n/).length));
  const footerTextLines = Math.max(0, ...[opts.footerText, opts.firstFooterText].filter(Boolean).map(value => String(value).split(/\r?\n/).length));
  const footerLines = Math.max(1, footerTextLines + (opts.pageNumbers && footerTextLines ? 1 : 0));
  const headerExtraPx = Math.max(30, headerLines * 14.4 + 14.7);
  const footerExtraPx = Math.max(30, footerLines * 14.4 + 14.7);
  const reserves = pageContentReserves(opts.marginPx, opts.headerDistance, opts.footerDistance, headerExtraPx, footerExtraPx);
  const makePage = () => {
    const sheet = document.createElement("div");
    sheet.style.cssText = `position:relative;width:${width}px;height:${pageH}px;background:${opts.pageColor || "#ffffff"};padding:${reserves.top}px ${opts.marginPx}px ${reserves.bottom}px;box-sizing:border-box;${opts.pageBorder ? "outline:2px solid #1e3a8a;outline-offset:-28px;" : ""}`;
    const body = document.createElement("div");
    body.style.cssText = "overflow-wrap:anywhere;";
    const notes = document.createElement("div");
    notes.style.cssText = `position:absolute;bottom:${reserves.bottom}px;left:${opts.marginPx}px;right:${opts.marginPx}px;font-size:9pt;line-height:1.2;`;
    sheet.append(body, notes); host.appendChild(sheet);
    const page = { sheet, body, notes }; pages.push(page); return page;
  };
  const refreshNotes = (page: typeof pages[number]) => {
    page.notes.replaceChildren();
    const refs = page.body.querySelectorAll<HTMLElement>("sup.footnote-ref");
    if (!refs.length) return;
    const rule = document.createElement("hr"); rule.style.cssText = "width:30%;margin:0 0 8px;border:0;border-top:1px solid currentColor;"; page.notes.appendChild(rule);
    refs.forEach(ref => { const p = document.createElement("p"); p.style.margin = "2px 0"; p.textContent = `${ref.dataset["fnNum"]}. ${ref.dataset["note"] || ""}`; page.notes.appendChild(p); });
  };
  try {
    let page = makePage();
    const sourceNodes = flattenWriterPageNodes(source);
    for (const [nodeIndex, node] of sourceNodes.entries()) {
      if (node instanceof HTMLElement && (node.classList.contains("page-break") || node.dataset["type"] === "page-break")) {
        if (hasContentAfterPageBreak(sourceNodes, nodeIndex)) page = makePage();
        continue;
      }
      page.body.appendChild(node);
      if (node instanceof HTMLElement) {
        const printableWidth = Math.max(1, width - opts.marginPx * 2);
        const printableHeight = Math.max(120, pageH - reserves.top - reserves.bottom - 64);
        const images = Array.from(node.querySelectorAll("img"));
        await Promise.all(images.map(img => img.decode().catch(() => undefined)));
        if (node.tagName === "P") {
          if (!node.style.marginTop) node.style.marginTop = "0";
          if (!node.style.marginBottom) node.style.marginBottom = "8pt";
        }
        images.forEach(img => {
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
      if (page.body.getBoundingClientRect().height > capacity && page.body.childNodes.length > 1) {
        node.remove(); refreshNotes(page); page = makePage(); page.body.appendChild(node); refreshNotes(page);
        capacity = pageH - reserves.top - reserves.bottom - page.notes.offsetHeight;
      }
      if (node instanceof HTMLElement && page.body.childNodes.length === 1 && page.body.getBoundingClientRect().height > capacity) {
        const splitBlock = (block: HTMLElement, available: number) =>
          block.tagName === "P"
            ? splitParagraphToFit(block, available, page.body.clientWidth)
            : splitStructuredBlockToFit(block, available, page.body.clientWidth);
        const parts = splitBlock(node, capacity);
        if (parts) {
          node.replaceWith(parts[0]);
          refreshNotes(page);
          let remainder = parts[1];
          while (remainder.textContent?.trim()) {
            page = makePage(); page.body.appendChild(remainder); refreshNotes(page);
            const nextCapacity = pageH - reserves.top - reserves.bottom - page.notes.offsetHeight;
            if (page.body.getBoundingClientRect().height <= nextCapacity) break;
            const nextParts = splitBlock(remainder, nextCapacity);
            if (!nextParts) break;
            remainder.replaceWith(nextParts[0]); remainder = nextParts[1];
          }
        }
      }
    }
    const pdf = new jsPDF({ unit: "mm", format: [wmm, hmm], orientation: opts.landscape ? "landscape" : "portrait" });
    for (const [i, page] of pages.entries()) {
      if (i) pdf.addPage();
      const url = await toPng(page.sheet, { pixelRatio: 2, backgroundColor: opts.pageColor || "#ffffff", width, height: pageH });
      pdf.addImage(url, "PNG", 0, 0, wmm, hmm);
      if (opts.watermark?.trim()) {
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(Math.min(52, Math.max(24, wmm * 0.18)));
        pdf.setTextColor(175, 175, 175);
        pdf.text(opts.watermark.trim(), wmm / 2, hmm / 2, { align: "center", angle: 315 });
        pdf.setTextColor(0, 0, 0);
      }
      pdf.setFontSize(9);
      const firstPage = !!opts.differentFirstPage && i === 0;
      const headerText = firstPage ? opts.firstHeaderText : opts.headerText;
      const footerText = firstPage ? opts.firstFooterText : opts.footerText;
      const headerAlign = opts.headerAlign || "center";
      const footerAlign = opts.footerAlign || "center";
      const marginMm = opts.marginPx * wmm / width;
      const headerX = headerAlign === "left" ? marginMm : headerAlign === "right" ? wmm - marginMm : wmm / 2;
      const footerX = footerAlign === "left" ? marginMm : footerAlign === "right" ? wmm - marginMm : wmm / 2;
      const headerY = Math.max(5, distanceToPixels(opts.headerDistance) * 25.4 / 96);
      const footerY = hmm - Math.max(5, distanceToPixels(opts.footerDistance) * 25.4 / 96);
      if (headerText) pdf.text(headerText, headerX, headerY, { align: headerAlign });
      if (footerText) pdf.text(footerText, footerX, footerY, { align: footerAlign });
      if (opts.pageNumbers) {
        const align = opts.pageNumberAlign || "center";
        const x = align === "left" ? marginMm : align === "right" ? wmm - marginMm : wmm / 2;
        const footerTextLineCount = footerText ? String(footerText).split(String.fromCharCode(10)).length : 0;
        const y = footerTextLineCount ? Math.max(5, footerY - footerTextLineCount * 4.5) : footerY;
        pdf.text(formatPageNumber(i + 1, opts.pageNumberFormat), x, y, { align });
      }
    }
    return pdf.output("blob");
  } finally { host.remove(); }
}
