import { sanitizeDocumentHtml } from "@/lib/document-html-sanitizer";
import { distanceToPixels, extractLayout, writerMarginPixels } from "@/lib/writer-layout";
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

/** Stable layout key used to reflow already-paginated documents only when every page shares the same physical layout. */
export function readerPageLayoutSignature(settings: Settings) {
  const geometry = readerPageGeometry(settings);
  return JSON.stringify({
    ...geometry,
    columns: number(settings["columns"], 1),
    columnGap: number(settings["columnGap"], 24),
    fontFamily: settings["fontFamily"] ?? null,
    fontSize: settings["fontSize"] ?? null,
    lineSpacing: settings["lineSpacing"] ?? null,
    pageColor: settings["pageColor"] ?? null,
    headerText: settings["headerText"] ?? null,
    footerText: settings["footerText"] ?? null,
    firstHeaderText: settings["firstHeaderText"] ?? null,
    firstFooterText: settings["firstFooterText"] ?? null,
    evenHeaderText: settings["evenHeaderText"] ?? null,
    evenFooterText: settings["evenFooterText"] ?? null,
    differentFirstPage: settings["differentFirstPage"] === true,
    differentOddEvenPages: settings["differentOddEvenPages"] === true,
    headerDistance: settings["headerDistance"] ?? "1.25cm",
    footerDistance: settings["footerDistance"] ?? "1.25cm",
    headerAlign: settings["headerAlign"] ?? null,
    footerAlign: settings["footerAlign"] ?? null,
  });
}

export const READER_PAPER_CSS = `
*{box-sizing:border-box}html,body{margin:0;padding:0;background:#e9eef5}
.reader-paper-stack{display:flex;flex-direction:column;align-items:center;gap:16px;width:max-content;margin:0 auto}
.reader-paper{position:relative;background:white;color:#111;overflow-wrap:break-word;
font-family:Aptos,Arial,sans-serif;font-size:11pt;line-height:1.15;margin:0}
p{margin:0;white-space:pre-wrap}h1,h2,h3,h4,h5,h6{break-after:avoid}
table{border-collapse:collapse;max-width:100%}td,th{white-space:pre-wrap}
img{max-width:100%;max-height:var(--reader-content-height,100%);object-fit:contain}pre{white-space:pre-wrap}ul{list-style:disc}ol{list-style:decimal}
.page-break{break-after:page}.reader-header,.reader-footer{position:absolute;left:0;right:0;white-space:pre-wrap}
.reader-footnotes{position:absolute;left:0;right:0;display:flex;flex-direction:column;gap:3px;
border-top:1px solid #777;padding-top:5px;background:white;font-size:9pt;line-height:1.12}
.reader-footnote-item{display:flex;align-items:flex-start;gap:5px;min-width:0}
.reader-footnote-number{flex:0 0 auto;font-size:8pt}
.reader-footnote-content{min-width:0;overflow-wrap:anywhere}
.reader-footnote-content p{margin:0 0 2px;white-space:pre-wrap}
.reader-footnote-content a{color:inherit;text-decoration:underline}
@media print{html,body{background:white}.reader-paper-stack{zoom:1!important}
.reader-paper{margin:0;break-after:page;print-color-adjust:exact}.reader-paper:last-child{break-after:auto}}
`;

/** Browser-only: sanitize first, then add trusted page geometry in an isolated document. */
export function buildReaderPaper(raw: string, title: string, availableWidth?: number, zoomFactor = 1, suppliedLayout?: import("@/lib/writer-layout").SavedLayout) {
  const { html, layout: embeddedLayout } = extractLayout(raw);
  // Imported DOCX/ODT/RTF/PDF geometry is returned separately from HTML.
  // Prefer that authoritative metadata while retaining embedded layout as fallback.
  const layout = suppliedLayout ?? embeddedLayout;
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
    page.dataset["readerPageSettings"] = JSON.stringify(settings);
    page.dataset["readerSectionIndex"] = page.getAttribute("data-section-index") || "default";
    const geometry = readerPageGeometry(settings);
    page.setAttribute("data-reader-geometry", readerPageLayoutSignature(settings));
    maxWidth = Math.max(maxWidth, geometry.width);
    page.classList.add("reader-paper");
    // Une section structurelle unique représente souvent une section Word entière,
    // pas une feuille physique. Elle doit donc passer par le même moteur de découpage
    // que les contenus HTML/texte sans pages structurelles.
    if (!structured || sections.length === 1) page.setAttribute("data-reader-generated", "true");
    page.style.width = `${geometry.width}px`;
    page.style.height = `${geometry.height}px`;
    page.style.minHeight = `${geometry.height}px`;
    page.style.setProperty("--reader-content-height", `${Math.max(1, geometry.height - geometry.top - geometry.bottom)}px`);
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
      if (index === 0 && settings["differentFirstPage"]) band.dataset["firstPageOnly"] = "true";
      band.textContent = text;
      band.style.paddingInline = `${geometry.left}px ${geometry.right}px`;
      const distanceKey = kind === "header" ? "headerDistance" : "footerDistance";
      const distance = typeof settings[distanceKey] === "string"
        ? settings[distanceKey] as string : "1.25cm";
      band.style.setProperty(kind === "header" ? "top" : "bottom", `${distanceToPixels(distance)}px`);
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
  const pagination = doc.createElement("script");
  pagination.dataset["bersaReaderPagination"] = "true";
  pagination.textContent = String.raw`(async () => {
  const stack = document.querySelector(".reader-paper-stack");
  if (!stack) return;
  // Wait for web fonts and embedded images before measuring page breaks; otherwise later
  // font/image reflow can push the bottom of a page outside its physical sheet.
  try { if (document.fonts?.ready) await document.fonts.ready; } catch { /* use fallback fonts */ }
  const pendingImages = Array.from(stack.querySelectorAll("img")).filter(image => !image.complete);
  if (pendingImages.length) {
    await Promise.race([
      Promise.all(pendingImages.map(image => new Promise(resolve => {
        image.addEventListener("load", resolve, { once: true });
        image.addEventListener("error", resolve, { once: true });
      }))),
      new Promise(resolve => setTimeout(resolve, 2500))
    ]);
  }
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const first = stack.firstElementChild;
  if (!first) return;
  const isBand = node => node.nodeType === 1 && (
    node.classList.contains("reader-header")
    || node.classList.contains("reader-footer")
    || node.classList.contains("reader-footnotes")
  );
  let repeatBands = Array.from(first.children).filter(node => isBand(node) && node.dataset["firstPageOnly"] !== "true");
  const originalPages = Array.from(stack.children);
  const sharedGeometry = originalPages.length > 1 && originalPages.every(page =>
    page.getAttribute("data-reader-geometry") === first.getAttribute("data-reader-geometry")
    && page.dataset["readerSectionIndex"] === first.dataset["readerSectionIndex"]
  );
  // Existing Writer pages with identical geometry are reflowed as one continuous text flow.
  // Pages with different section geometry remain untouched to avoid imposing the first page's layout.
  if (sharedGeometry) {
    repeatBands = Array.from(originalPages[1].children).filter(isBand);
    const bodyNodes = originalPages.flatMap(page => Array.from(page.childNodes).filter(node => !isBand(node)));
    const firstBands = Array.from(first.children).filter(isBand);
    first.replaceChildren(...firstBands, ...bodyNodes);
    originalPages.slice(1).forEach(page => page.remove());
    first.setAttribute("data-reader-generated", "true");
  }
  const makePage = (bands = repeatBands) => {
    const next = first.cloneNode(false);
    next.removeAttribute("data-reader-generated");
    next.setAttribute("data-reader-generated", "true");
    next.replaceChildren(...bands.map(band => band.cloneNode(true)));
    stack.append(next);
    return next;
  };
  // LibreOffice models footnotes as page-owned layout frames, not as a
  // detached list at the end of the document. Rebuild the page-local note area
  // from imported anchors, keep its backlink target, and reserve its measured
  // height before measuring the remaining body space for pagination.
  const appendFootnoteNodes = (parent, nodes) => {
    for (const node of Array.isArray(nodes) ? nodes : []) {
      if (!node || typeof node !== "object") continue;
      if (node.type === "hardBreak") { parent.append(document.createElement("br")); continue; }
      if (node.type === "paragraph") {
        const paragraph = document.createElement("p");
        const attrs = node.attrs && typeof node.attrs === "object" ? node.attrs : {};
        if (["left","right","center","justify"].includes(attrs.textAlign)) paragraph.style.textAlign = attrs.textAlign;
        if (typeof attrs.fontSize === "string" && /^\d+(?:\.\d+)?(?:pt|px)$/.test(attrs.fontSize)) paragraph.style.fontSize = attrs.fontSize;
        if (typeof attrs.fontFamily === "string" && /^[\w ,'-]{1,80}$/.test(attrs.fontFamily)) paragraph.style.fontFamily = attrs.fontFamily;
        appendFootnoteNodes(paragraph, node.content);
        parent.append(paragraph);
        continue;
      }
      if (node.type !== "text") continue;
      let target = parent;
      for (const mark of Array.isArray(node.marks) ? node.marks : []) {
        if (!mark || typeof mark !== "object") continue;
        const attrs = mark.attrs && typeof mark.attrs === "object" ? mark.attrs : {};
        let tag = "";
        if (mark.type === "bold") tag = "strong";
        else if (mark.type === "italic") tag = "em";
        else if (mark.type === "underline") tag = "u";
        else if (mark.type === "strike") tag = "s";
        else if (mark.type === "superscript") tag = "sup";
        else if (mark.type === "subscript") tag = "sub";
        else if (mark.type === "link" && /^(https?:\/\/|mailto:|tel:)/i.test(String(attrs.href || ""))) {
          const link = document.createElement("a"); link.href = String(attrs.href); target.append(link); target = link; continue;
        } else if (mark.type === "highlight" && /^#[0-9a-f]{6}$/i.test(String(attrs.color || ""))) {
          const highlight = document.createElement("mark"); highlight.style.backgroundColor = attrs.color; target.append(highlight); target = highlight; continue;
        } else if (mark.type === "textStyle") {
          const span = document.createElement("span");
          if (/^#[0-9a-f]{6}$/i.test(String(attrs.color || ""))) span.style.color = attrs.color;
          if (/^[\w ,'-]{1,80}$/.test(String(attrs.fontFamily || ""))) span.style.fontFamily = attrs.fontFamily;
          if (/^\d+(?:\.\d+)?(?:pt|px|em|rem)$/.test(String(attrs.fontSize || ""))) span.style.fontSize = attrs.fontSize;
          if (span.style.cssText) { target.append(span); target = span; }
          continue;
        }
        if (tag) { const wrapper = document.createElement(tag); target.append(wrapper); target = wrapper; }
      }
      target.append(document.createTextNode(String(node.text || "")));
    }
  };
  const refreshFootnotes = page => {
    const refs = Array.from(page.querySelectorAll("sup.footnote-ref[data-note]"));
    const unique = new Map();
    for (const ref of refs) {
      const id = ref.dataset["fnId"] || ref.dataset["fnDocxId"] || ref.id || String(unique.size);
      if (!unique.has(id)) unique.set(id, ref);
    }
    const entries = Array.from(unique.entries()).map(([id, ref]) => ({
      id, number: ref.dataset["fnNum"] || ref.textContent.trim(),
      target: (ref.querySelector("a.footnote-link")?.getAttribute("href") || "").replace(/^#/, ""),
      note: ref.getAttribute("data-note") || "",
      rich: ref.getAttribute("data-note-content") || ""
    })).filter(entry => entry.note || entry.rich);
    const signature = JSON.stringify(entries);
    if (page.dataset["readerFootnotesSignature"] === signature) return page.querySelector(":scope > .reader-footnotes");
    page.querySelector(":scope > .reader-footnotes")?.remove();
    page.dataset["readerFootnotesSignature"] = signature;
    if (!entries.length) return null;
    const area = document.createElement("aside");
    area.className = "reader-footnotes";
    area.setAttribute("aria-label", "Notes de bas de page");
    const style = getComputedStyle(page);
    area.style.left = style.paddingLeft;
    area.style.right = style.paddingRight;
    area.style.bottom = style.paddingBottom;
    // A page-owned footnote frame must leave usable room for the main text.
    // Long notes are continued in linked page-local frames after body pagination.
    const pageHeight = Number.parseFloat(page.style.height) || page.getBoundingClientRect().height;
    const pageTop = Number.parseFloat(style.paddingTop) || 0;
    const pageBottom = Number.parseFloat(style.paddingBottom) || 0;
    area.style.maxHeight = Math.max(72, (pageHeight - pageTop - pageBottom) * 0.42) + "px";
    area.style.overflow = "hidden";
    for (const entry of entries) {
      const item = document.createElement("div");
      item.className = "reader-footnote-item";
      item.id = entry.target || "fn-" + entry.id;
      const number = document.createElement("span");
      number.className = "reader-footnote-number";
      number.textContent = entry.number + ".";
      const content = document.createElement("div");
      content.className = "reader-footnote-content";
      let parsed = null;
      try { parsed = entry.rich ? JSON.parse(entry.rich) : null; } catch { parsed = null; }
      if (Array.isArray(parsed) && parsed.length) appendFootnoteNodes(content, parsed);
      else { const paragraph = document.createElement("p"); paragraph.textContent = entry.note; content.append(paragraph); }
      item.append(number, content);
      area.append(item);
    }
    page.append(area);
    return area;
  };
  const geometry = page => {
    const rect = page.getBoundingClientRect();
    const scale = rect.height / (Number.parseFloat(page.style.height) || rect.height);
    const style = getComputedStyle(page);
    const footnotes = refreshFootnotes(page);
    const footnoteHeight = footnotes ? footnotes.getBoundingClientRect().height : 0;
    return {
      top: rect.top + (Number.parseFloat(style.paddingTop) || 0) * scale,
      // getBoundingClientRect() already includes the mobile zoom scale.
      bottom: rect.bottom - (Number.parseFloat(style.paddingBottom) || 0) * scale - footnoteHeight - 8 * scale,
      scale
    };
  };
  const textLength = node => (node.textContent || "").length;
  const splitBlock = (block, page) => {
    // A footnote reference is an atomic document anchor. Range.cloneContents()
    // can duplicate its id and note payload when a cut crosses the superscript.
    // Keep the whole paragraph together; move it to the next page instead.
    if (block.matches("sup.footnote-ref") || block.querySelector("sup.footnote-ref")) return null;
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let total = 0;
    while (walker.nextNode()) { nodes.push(walker.currentNode); total += walker.currentNode.data.length; }
    if (total < 2) return null;
    const makePart = offset => {
      let left = offset, target = null, local = 0;
      for (const text of nodes) {
        if (left <= text.data.length) { target = text; local = left; break; }
        left -= text.data.length;
      }
      if (!target || local <= 0 || local >= target.data.length) return null;
      const before = document.createRange();
      before.setStart(block, 0); before.setEnd(target, local);
      const after = document.createRange();
      after.setStart(target, local); after.setEnd(block, block.childNodes.length);
      const a = block.cloneNode(false), b = block.cloneNode(false);
      a.append(before.cloneContents()); b.append(after.cloneContents());
      return [a, b];
    };
    const bounds = geometry(page);
    let low = 1, high = total - 1, best = null, bestOffset = 0;
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const parts = makePart(mid);
      if (!parts) { low = mid + 1; continue; }
      page.append(parts[0]);
      const fits = parts[0].getBoundingClientRect().bottom <= bounds.bottom + 1;
      page.removeChild(parts[0]);
      if (fits) { best = parts; bestOffset = mid; low = mid + 1; } else high = mid - 1;
    }
    if (!best) return null;
    const fullText = block.textContent || "";
    let cut = Math.min(total - 1, bestOffset);
    while (cut > 0 && !/\s/u.test(fullText[cut - 1] || "")) cut--;
    return cut > 0 ? makePart(cut) : best;
  };
  // Tables are not text blocks: move complete rows to the next physical sheet instead
  // of allowing a tall table to paint through the page boundary.
  const splitTableAtPage = (table, page) => {
    const sections = Array.from(table.children).filter(child => /^(THEAD|TBODY|TFOOT)$/.test(child.nodeName));
    if (!sections.length) return null;
    const firstTable = table.cloneNode(false);
    const nextTable = table.cloneNode(false);
    let firstRows = 0, nextRows = 0, overflowed = false, repeatedHeader = false;
    const headerSections = sections.filter(section => section.nodeName === "THEAD");
    const bounds = geometry(page);
    page.append(firstTable);
    for (const section of sections) {
      const firstGroup = section.cloneNode(false);
      const nextGroup = section.cloneNode(false);
      for (const row of Array.from(section.children)) {
        if (overflowed) {
          nextGroup.append(row.cloneNode(true));
          nextRows++;
          continue;
        }
        firstGroup.append(row.cloneNode(true));
        firstTable.append(firstGroup);
        if (firstTable.getBoundingClientRect().bottom > bounds.bottom + 1 && firstRows > 0) {
          firstGroup.removeChild(firstGroup.lastElementChild);
          if (!firstGroup.children.length) firstGroup.remove();
          overflowed = true;
          // WPS-like continuation: repeat semantic table headers on the next page.
          // Clone only THEAD sections, never body/footer rows, and do it once.
          if (!repeatedHeader && headerSections.length) {
            for (const headerSection of headerSections) {
              nextTable.append(headerSection.cloneNode(true));
            }
            repeatedHeader = true;
          }
          nextGroup.append(row.cloneNode(true));
          nextRows++;
        } else {
          firstRows++;
        }
      }
      if (firstGroup.children.length && !firstTable.contains(firstGroup)) firstTable.append(firstGroup);
      if (nextGroup.children.length) nextTable.append(nextGroup);
    }
    if (!overflowed || !nextRows) {
      page.removeChild(firstTable);
      return null;
    }
    return [firstTable, nextTable];
  };
  // Heterogeneous Word sections must paginate independently: each continuation
  // inherits that section's own physical size, margins, typography and page bands.
  // Never merge their content into the first section or measure it against the first page.
  if (!sharedGeometry && originalPages.length > 1) {
    for (const sectionPage of originalPages) {
      const sectionBands = Array.from(sectionPage.children).filter(isBand);
      const sectionRepeatBands = sectionBands.filter(band => band.dataset["firstPageOnly"] !== "true");
      const sectionNodes = Array.from(sectionPage.childNodes).filter(node => !isBand(node));
      sectionPage.replaceChildren(...sectionBands);
      let currentSectionPage = sectionPage;
      // Keep each continuation immediately after its predecessor. Inserting
      // every page after the original section reverses page order when a section
      // spans several sheets and can interleave adjacent sections.
      let sectionInsertionAnchor = sectionPage;
      const makeSectionPage = () => {
        const next = sectionPage.cloneNode(false);
        next.removeAttribute("data-reader-generated");
        next.setAttribute("data-reader-generated", "true");
        next.replaceChildren(...sectionRepeatBands.map(band => band.cloneNode(true)));
        stack.insertBefore(next, sectionInsertionAnchor.nextSibling);
        sectionInsertionAnchor = next;
        return next;
      };
      for (const originalNode of sectionNodes) {
        let node = originalNode;
        const forcedBefore = node.nodeType === 1 && node.matches("[data-page-break-before='true']");
        if (forcedBefore && Array.from(currentSectionPage.childNodes).some(item => !isBand(item))) {
          currentSectionPage = makeSectionPage();
        }
        while (node) {
          currentSectionPage.append(node);
          const bounds = geometry(currentSectionPage);
          const rect = node.nodeType === 1 ? node.getBoundingClientRect() : null;
          if (!rect || rect.bottom <= bounds.bottom + 1) {
            const forcedAfter = node.nodeType === 1 && (node.matches(".page-break,[data-imported-page-break='true'],[data-page-break-after='true']") || node.style.breakAfter === "page" || node.style.pageBreakAfter === "always");
            if (forcedAfter) currentSectionPage = makeSectionPage();
            break;
          }
          currentSectionPage.removeChild(node);
          const hasBody = Array.from(currentSectionPage.childNodes).some(item => !isBand(item));
          if (node.nodeType === 1 && node.nodeName === "TABLE") {
            const tableParts = splitTableAtPage(node, currentSectionPage);
            if (tableParts) {
              currentSectionPage = makeSectionPage();
              node = tableParts[1];
              continue;
            }
            if (hasBody) {
              currentSectionPage = makeSectionPage();
              continue;
            }
            currentSectionPage.append(node);
            break;
          }
          const splittable = node.nodeType === 1 && /^(P|DIV)$/.test(node.nodeName) && textLength(node) > 1;
          const parts = splittable ? splitBlock(node, currentSectionPage) : null;
          if (parts) {
            const [firstPart, remainder] = parts;
            const verify = geometry(currentSectionPage);
            currentSectionPage.append(firstPart);
            if (firstPart.getBoundingClientRect().bottom <= verify.bottom + 1) {
              node = remainder;
              currentSectionPage = makeSectionPage();
              continue;
            }
            currentSectionPage.removeChild(firstPart);
          }
          if (hasBody) {
            currentSectionPage = makeSectionPage();
            continue;
          }
          // A single unbreakable object taller than the usable page is retained intact.
          currentSectionPage.append(node);
          break;
        }
      }
    }
  }
  if (stack.children.length === 1 && first.hasAttribute("data-reader-generated")) {
    const bands = Array.from(first.children).filter(isBand);
    let nodes = Array.from(first.childNodes).filter(node => !isBand(node));
    if (nodes.length === 1 && nodes[0].nodeType === 1 && nodes[0].nodeName === "DIV" && nodes[0].attributes.length === 0) {
      nodes = Array.from(nodes[0].childNodes);
    }
    first.replaceChildren(...bands.map(band => band.cloneNode(true)));
    let current = first;
    for (const original of nodes) {
      let node = original;
      const explicitBreak = node.nodeType === 1 && node.matches(".page-break,[data-imported-page-break='true'],[data-page-break-before='true']");
      if (explicitBreak) {
        const hasContent = Array.from(current.childNodes).some(item => !isBand(item));
        if (hasContent) current = makePage(repeatBands);
        if (node.nodeType === 1 && node.matches(".page-break,[data-imported-page-break='true']")) continue;
      }
      while (node) {
        current.append(node);
        const bounds = geometry(current);
        const rect = node.nodeType === 1 ? node.getBoundingClientRect() : null;
        if (!rect || rect.bottom <= bounds.bottom + 1) {
          const forcedAfter = node.nodeType === 1 && (node.matches("[data-page-break-after='true']") || node.style.breakAfter === "page" || node.style.pageBreakAfter === "always");
          if (forcedAfter) current = makePage(repeatBands);
          break;
        }
        current.removeChild(node);
        const blocks = Array.from(current.childNodes).filter(item => !isBand(item));
        if (node.nodeType === 1 && node.nodeName === "TABLE") {
          const tableParts = splitTableAtPage(node, current);
          if (tableParts) {
            current = makePage(repeatBands);
            node = tableParts[1];
            continue;
          }
          if (blocks.length) {
            current = makePage(repeatBands);
            continue;
          }
          current.append(node);
          break;
        }
        const splittable = node.nodeType === 1 && /^(P|DIV)$/.test(node.nodeName) && textLength(node) > 1;
        const parts = splittable ? splitBlock(node, current) : null;
        if (parts && blocks.length >= 0) {
          const firstPart = parts[0], remainder = parts[1];
          const verify = geometry(current);
          current.append(firstPart);
          if (firstPart.getBoundingClientRect().bottom <= verify.bottom + 1) {
            node = remainder;
            current = makePage(repeatBands);
            continue;
          }
          current.removeChild(firstPart);
        }
        if (blocks.length) {
          current = makePage(repeatBands);
          continue;
        }
        current.append(node);
        break;
      }
    }
  }
  // LibreOffice Writer compatibility reference: page-style header/footer semantics
  // (first-page and even/odd variants) are behaviorally adapted from the public
  // OOXML/page-style model; this TypeScript implementation is not copied C++.
  // Rebuild page margin content after pagination. This keeps first-page and
  // odd/even headers, footers and page numbers aligned with each physical sheet.
  const roman = value => {
    const table = [[1000,"m"],[900,"cm"],[500,"d"],[400,"cd"],[100,"c"],[90,"xc"],[50,"l"],[40,"xl"],[10,"x"],[9,"ix"],[5,"v"],[4,"iv"],[1,"i"]];
    let remaining = Math.max(1, Math.floor(value)), output = "";
    for (const [amount, symbol] of table) while (remaining >= amount) { output += symbol; remaining -= amount; }
    return output;
  };
  const alphabetic = value => {
    let remaining = Math.max(1, Math.floor(value)), output = "";
    while (remaining > 0) { remaining--; output = String.fromCharCode(97 + remaining % 26) + output; remaining = Math.floor(remaining / 26); }
    return output;
  };
  const pageNumberText = (value, format) => {
    if (format === "roman" || format === "lowerRoman") return roman(value);
    if (format === "upperRoman") return roman(value).toUpperCase();
    if (format === "lowerLetter") return alphabetic(value);
    if (format === "upperLetter") return alphabetic(value).toUpperCase();
    if (format === "decimalZero") return String(value).padStart(2, "0");
    return String(value);
  };
  // Split a rich footnote at a text boundary while preserving nested marks/links.
  // The resulting fragments retain one logical note identity and are laid out in
  // page-owned continuation frames, mirroring Writer's Master/Follow frame chain.
  const splitFootnoteItem = (item, area, maxHeight) => {
    const content = item.querySelector(".reader-footnote-content");
    if (!content) return null;
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let total = 0;
    while (walker.nextNode()) { textNodes.push(walker.currentNode); total += walker.currentNode.data.length; }
    if (total < 2) return null;
    const makeParts = offset => {
      let left = offset, target = null, local = 0;
      for (const text of textNodes) {
        if (left < text.data.length) { target = text; local = left; break; }
        left -= text.data.length;
      }
      if (!target || local <= 0 || local >= target.data.length) return null;
      const before = document.createRange();
      before.setStart(content, 0); before.setEnd(target, local);
      const after = document.createRange();
      after.setStart(target, local); after.setEnd(content, content.childNodes.length);
      // Keep the number and content descendants so the ranges can replace
      // the note body without losing its semantic wrappers or inline marks.
      const first = item.cloneNode(true);
      const follow = item.cloneNode(true);
      const masterId = item.dataset["footnoteMasterId"] || item.id || item.dataset["footnoteContinuationOf"] || "";
      const partIndex = Math.max(0, Number.parseInt(item.dataset["footnotePart"] || "0", 10) || 0);
      const followPart = partIndex + 1;
      const followId = masterId ? masterId + "--continuation-" + followPart : "";
      first.dataset["footnoteMasterId"] = masterId;
      first.dataset["footnotePart"] = String(partIndex);
      first.dataset["footnoteFollowId"] = followId;
      if (masterId) follow.id = followId;
      else follow.removeAttribute("id");
      follow.dataset["footnoteMasterId"] = masterId;
      follow.dataset["footnotePart"] = String(followPart);
      follow.dataset["footnoteContinuationOf"] = masterId;
      follow.removeAttribute("data-footnote-follow-id");
      const firstContent = first.querySelector(".reader-footnote-content");
      const followContent = follow.querySelector(".reader-footnote-content");
      if (!firstContent || !followContent) return null;
      firstContent.replaceChildren(before.cloneContents());
      followContent.replaceChildren(after.cloneContents());
      const followNumber = follow.querySelector(".reader-footnote-number");
      if (followNumber && !followNumber.textContent.includes("(suite)")) {
        followNumber.textContent = followNumber.textContent.replace(/\.$/, "") + " (suite).";
      }
      return [first, follow];
    };
    let low = 1, high = total - 1, best = null, bestOffset = 0;
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const parts = makeParts(mid);
      if (!parts) { low = mid + 1; continue; }
      area.append(parts[0]);
      const fits = area.scrollHeight <= maxHeight + 1;
      area.removeChild(parts[0]);
      if (fits) { best = parts; bestOffset = mid; low = mid + 1; }
      else high = mid - 1;
    }
    if (!best) return null;
    let cut = bestOffset;
    const allText = content.textContent || "";
    while (cut > 1 && !/\s/u.test(allText[cut - 1] || "")) cut--;
    const preferred = makeParts(cut);
    if (preferred) {
      area.append(preferred[0]);
      const fits = area.scrollHeight <= maxHeight + 1;
      area.removeChild(preferred[0]);
      if (fits) return preferred;
    }
    return best;
  };
  const paginateFootnoteContinuations = () => {
    // LibreOffice reduces body space as a page's footnote frame grows. This
    // reader has already completed body pagination at this point, so only use
    // space that was reserved before that pass. If the next physical page has
    // no reserved note frame (or too little room), continue on a dedicated
    // page at the end of that section rather than overlap its body text.
    const pages = Array.from(stack.children);
    const pageItems = new Map();
    const reservedHeights = new Map();
    const groups = [];
    let activeGroup = null;
    for (const page of pages) {
      const sectionKey = (page.dataset["readerSectionIndex"] || "default") + "|" +
        (page.getAttribute("data-reader-geometry") || "");
      if (!activeGroup || activeGroup.key !== sectionKey) {
        activeGroup = { key: sectionKey, pages: [] };
        groups.push(activeGroup);
      }
      activeGroup.pages.push(page);
      const area = page.querySelector(":scope > .reader-footnotes");
      pageItems.set(page, area
        ? Array.from(area.children).filter(item => item.classList.contains("reader-footnote-item"))
        : []);
      reservedHeights.set(page, area ? area.getBoundingClientRect().height : 0);
      if (area) area.replaceChildren();
    }
    const templateArea = pages.map(page => page.querySelector(":scope > .reader-footnotes")).find(Boolean);
    if (!templateArea) return;
    const createArea = (page, continuation = false) => {
      const area = document.createElement("aside");
      area.className = "reader-footnotes";
      area.setAttribute("aria-label", continuation ? "Suite des notes de bas de page" : "Notes de bas de page");
      const style = getComputedStyle(page);
      area.style.left = style.paddingLeft;
      area.style.right = style.paddingRight;
      area.style.bottom = style.paddingBottom;
      const pageHeight = Number.parseFloat(page.style.height) || page.getBoundingClientRect().height;
      const top = Number.parseFloat(style.paddingTop) || 0;
      const bottom = Number.parseFloat(style.paddingBottom) || 0;
      area.style.maxHeight = Math.max(72, (pageHeight - top - bottom) * 0.42) + "px";
      area.style.overflow = "hidden";
      page.append(area);
      return area;
    };
    const placeQueue = (queue, area, capacity) => {
      const carry = [];
      let blocked = false;
      for (const item of queue) {
        if (blocked || !area || capacity <= 0) {
          carry.push(item);
          blocked = true;
          continue;
        }
        area.append(item);
        if (area.scrollHeight <= capacity + 1) continue;
        area.removeChild(item);
        const parts = splitFootnoteItem(item, area, capacity);
        if (parts) {
          area.append(parts[0]);
          carry.push(parts[1]);
        } else if (area.children.length) {
          carry.push(item);
        } else {
          // An indivisible object must remain visible, even if it exceeds the
          // preferred note-frame height. It is isolated on its own continuation.
          area.style.maxHeight = "none";
          area.style.overflow = "visible";
          area.append(item);
        }
        blocked = true;
      }
      return carry;
    };
    for (const group of groups) {
      let carry = [];
      for (const page of group.pages) {
        const queue = carry.concat(pageItems.get(page) || []);
        carry = [];
        if (!queue.length) continue;
        const area = page.querySelector(":scope > .reader-footnotes");
        // Existing body pages may accept continuation text only within the
        // exact note-frame height that their body pagination already reserved.
        carry = placeQueue(queue, area, reservedHeights.get(page) || 0);
      }
      if (!carry.length) continue;
      const lastPage = group.pages[group.pages.length - 1];
      const followingGroupPage = lastPage.nextElementSibling;
      while (carry.length) {
        const next = lastPage.cloneNode(false);
        next.removeAttribute("id");
        next.removeAttribute("data-reader-footnotes-signature");
        next.setAttribute("data-reader-generated", "true");
        next.replaceChildren();
        const area = createArea(next, true);
        if (followingGroupPage) stack.insertBefore(next, followingGroupPage);
        else stack.append(next);
        const capacity = Math.max(72, Number.parseFloat(area.style.maxHeight) || 72);
        carry = placeQueue(carry, area, capacity);
      }
    }
  };
  const refreshMarginContent = () => {
    // Page numbering is continuous by default and restarts only when the
    // physical page stream enters a new OOXML section carrying w:start.
    let nextPageNumber = 1;
    let previousSectionKey = null;
    Array.from(stack.children).forEach((page, index) => {
      let settings = {};
      try { settings = JSON.parse(page.dataset["readerPageSettings"] || "{}") || {}; } catch { settings = {}; }
      const sectionKey = page.dataset["readerSectionIndex"] || "default";
      const sectionStart = index === 0 || sectionKey !== previousSectionKey;
      const rawStart = Number(settings.pageNumberStart);
      if (sectionStart && Number.isInteger(rawStart) && rawStart > 0 && rawStart <= 32767) {
        nextPageNumber = rawStart;
      }
      const pageNumber = nextPageNumber;
      nextPageNumber = pageNumber + 1;
      previousSectionKey = sectionKey;
      const firstPage = sectionStart && settings.differentFirstPage === true;
      const evenPage = pageNumber % 2 === 0;
      const useEven = settings.differentOddEvenPages === true && evenPage && !firstPage;
      const headerKey = firstPage ? "firstHeaderText" : useEven ? "evenHeaderText" : "headerText";
      const footerKey = firstPage ? "firstFooterText" : useEven ? "evenFooterText" : "footerText";
      const header = typeof settings[headerKey] === "string" ? settings[headerKey] : "";
      const footer = typeof settings[footerKey] === "string" ? settings[footerKey] : "";
      page.querySelectorAll(":scope > .reader-header, :scope > .reader-footer, :scope > .reader-page-number").forEach(node => node.remove());
      const inset = settings.pageInsets && typeof settings.pageInsets === "object" ? settings.pageInsets : {};
      const computedPageStyle = getComputedStyle(page);
      const left = Number.parseFloat(computedPageStyle.paddingLeft) || (Number.isFinite(Number(inset.left)) ? Number(inset.left) : 96);
      const right = Number.parseFloat(computedPageStyle.paddingRight) || (Number.isFinite(Number(inset.right)) ? Number(inset.right) : 96);
      const makeBand = (kind, value, distanceKey, alignKey, fallback) => {
        if (!value) return null;
        const band = document.createElement("div");
        band.className = "reader-" + kind;
        band.textContent = value;
        band.style.position = "absolute";
        band.style.left = "0";
        band.style.right = "0";
        band.style.whiteSpace = "pre-wrap";
        band.style.paddingInline = left + "px " + right + "px";
        band.style.setProperty(kind === "header" ? "top" : "bottom", String(settings[distanceKey] || "1.25cm").endsWith("cm") ? (Number.parseFloat(settings[distanceKey] || "1.25") * 96 / 2.54) + "px" : String(settings[distanceKey] || "48px"));
        const align = settings[alignKey];
        band.style.textAlign = align === "left" || align === "right" ? align : fallback;
        page.append(band);
        return band;
      };
      const headerBand = makeBand("header", header, "headerDistance", "headerAlign", "center");
      makeBand("footer", footer, "footerDistance", "footerAlign", "center");
      if (settings.pageNumbers === true) {
        const value = pageNumber;
        const format = typeof settings.pageNumberFormatWord === "string" && settings.pageNumberFormatWord
          ? settings.pageNumberFormatWord : settings.pageNumberFormat;
        const number = document.createElement("div");
        number.className = "reader-page-number";
        number.textContent = pageNumberText(value, format);
        number.style.position = "absolute";
        number.style.left = "0";
        number.style.right = "0";
        number.style.paddingInline = left + "px " + right + "px";
        number.style.whiteSpace = "nowrap";
        const align = settings.pageNumberAlign;
        number.style.textAlign = align === "left" || align === "right" ? align : "center";
        if (settings.pageNumberPosition === "header") {
          const sharesLine = settings.headerAlign === "left" && align === "right" && !header.includes("\n");
          const distance = String(settings.headerDistance || "1.25cm");
          const top = distance.endsWith("cm") ? Number.parseFloat(distance) * 96 / 2.54 : Number.parseFloat(distance) || 48;
          number.style.top = (top + (header.trim() && !sharesLine ? Math.max(16, header.split("\n").length * 16) : 0)) + "px";
        } else if (settings.pageNumberPosition === "footer" || !settings.pageNumberPosition) {
          const distance = String(settings.footerDistance || "1.25cm");
          const offset = distance.endsWith("cm") ? Number.parseFloat(distance) * 96 / 2.54 : Number.parseFloat(distance) || 48;
          number.style.bottom = (offset + (footer.trim() ? Math.max(16, footer.split("\n").length * 16) : 0)) + "px";
        }
        page.append(number);
      }
      if (headerBand && settings.pageNumbers === true && settings.pageNumberPosition === "header"
          && settings.headerAlign === "left" && settings.pageNumberAlign === "right" && !header.includes("\n")) {
        headerBand.style.paddingRight = (right + 40) + "px";
      }
    });
  };
  Array.from(stack.children).forEach(refreshFootnotes);
  paginateFootnoteContinuations();
  refreshMarginContent();
  // One height reporter is shared by the initial pass, resize, and late asset loads.
  // The child reports the measured height once; the parent adds its single safety margin.
  let lastReportedHeight = 0;
  const reportHeight = () => {
    const rect = stack.getBoundingClientRect();
    const css = getComputedStyle(stack);
    const gap = Number.parseFloat(css.rowGap || css.gap) || 0;
    const height = Math.ceil(rect.height + gap);
    if (height > 0 && height !== lastReportedHeight) {
      lastReportedHeight = height;
      parent.postMessage({ type: "bersa-reader-document-height", height }, "*");
    }
  };
  const report = () => {
    const pages = Array.from(stack.children);
    parent.postMessage({ type: "bersa-reader-page-count", count: pages.length }, "*");
    reportHeight();
    const marker = Math.max(40, window.innerHeight * 0.22);
    let current = 1;
    pages.forEach((page, index) => { if (page.getBoundingClientRect().top <= marker) current = index + 1; });
    parent.postMessage({ type: "bersa-reader-current-page", page: current }, "*");
  };
  if (typeof ResizeObserver !== "undefined") {
    const stackObserver = new ResizeObserver(reportHeight);
    stackObserver.observe(stack);
  }
  stack.addEventListener("load", reportHeight, true);
  document.fonts?.addEventListener?.("loadingdone", reportHeight);
  const findText = query => {
    if (!query) { getSelection()?.removeAllRanges(); return; }
    const walker = document.createTreeWalker(stack, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if ((node.parentElement?.closest("script,style,mark.reader-search-hit"))) continue;
      const index = node.data.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
      if (index >= 0) {
        const range = document.createRange();
        range.setStart(node, index); range.setEnd(node, index + query.length);
        range.getBoundingClientRect();
        const selection = getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
        node.parentElement?.scrollIntoView({ block: "center", behavior: "smooth" });
        return;
      }
    }
  };
  addEventListener("message", event => {
    if (event.source !== parent || !event.data || event.data.type !== "bersa-reader-search") return;
    findText(String(event.data.query || "").trim());
  });
  addEventListener("scroll", report, { passive: true });
  addEventListener("resize", report);
  requestAnimationFrame(() => requestAnimationFrame(report));
})();`;
  doc.body.append(pagination);
  return "<!doctype html>" + doc.documentElement.outerHTML;
}