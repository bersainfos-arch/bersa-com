import type { PageSettings } from "@/components/EditorRibbon";

export type ImportedDocumentLayout = Pick<PageSettings, "format" | "orientation" | "margin" | "pageColor">;
export type DocumentImportResult = { html: string; layout?: Partial<ImportedDocumentLayout> };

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

export function sanitizeDocumentHtml(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,iframe,object,embed,form,input,button,link,meta").forEach(el => el.remove());

  for (const el of doc.body.querySelectorAll("*")) {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.startsWith("on")) {
        el.removeAttribute(attr.name);
      } else if (attr.name === "style") {
        const safeStyles = attr.value
          .split(";")
          .filter(rule => /^(text-align|text-indent|font-weight|font-style|font-size|font-family|color|background-color|margin|padding|border|line-height|width|height|vertical-align|break-before|page-break-before|break-after|page-break-after)/i.test(rule.trim()))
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
  return Number.isFinite(twips) && twips > 0 ? twips / 1440 * 2.54 : 2.54;
}

export function readDocxPageLayout(documentXml: string): Partial<ImportedDocumentLayout> {
  const xml = new DOMParser().parseFromString(documentXml, "application/xml");
  if (xml.querySelector("parsererror")) return {};
  const sections = Array.from(xml.getElementsByTagNameNS("*", "sectPr"));
  const section = sections.at(-1);
  if (!section) return {};
  const pageSize = Array.from(section.getElementsByTagNameNS("*", "pgSz")).at(-1);
  const pageMargins = Array.from(section.getElementsByTagNameNS("*", "pgMar")).at(-1);
  const width = Number(pageSize?.getAttribute("w:w") ?? pageSize?.getAttribute("w"));
  const height = Number(pageSize?.getAttribute("w:h") ?? pageSize?.getAttribute("h"));
  const orientation = pageSize?.getAttribute("w:orient") === "landscape" || (width > height)
    ? "Paysage" : "Portrait";
  const layout: Partial<ImportedDocumentLayout> = {
    orientation,
    format: width > 0 && height > 0 ? nearestPaperFormat(width, height) : "A4",
  };
  if (pageMargins) {
    const left = twipsToCm(pageMargins.getAttribute("w:left"));
    const right = twipsToCm(pageMargins.getAttribute("w:right"));
    const average = (left + right) / 2;
    layout.margin = average < 1.8 ? "Étroites" : average > 3.1 ? "Larges" : "Normales";
  }
  const background = Array.from(xml.getElementsByTagNameNS("*", "background")).at(0);
  const color = background?.getAttribute("w:color");
  if (color && /^[0-9a-f]{6}$/i.test(color)) layout.pageColor = "#" + color;
  return layout;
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
    const hasAfter = Array.from(source.getElementsByTagNameNS("*", "br")).some(node => node.getAttribute("w:type") === "page")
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
  try {
    const JSZip = (await import("jszip")).default;
    const archive = await JSZip.loadAsync(bytes);
    const xmlFile = archive.file("word/document.xml");
    if (xmlFile) {
      const documentXml = await xmlFile.async("string");
      layout = readDocxPageLayout(documentXml);
      html = preserveDocxPageBreaks(html, documentXml);
    }
  } catch {
    // Une conversion textuelle reste possible si les métadonnées DOCX sont endommagées.
  }
  return { html: sanitizeDocumentHtml(html), ...(Object.keys(layout).length ? { layout } : {}) };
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
    return { html: `<figure style="text-align:center"><img src="${dataUrl}" alt="${file.name.replace(/[<>&"]/g, "")}" style="max-width:100%;height:auto" /></figure>` };
  }

  if (/\.docx$/i.test(file.name)) return importDocx(file);

  if (/\.(html|htm|doc)$/i.test(file.name)) {
    const text = await file.text();
    if (/<(?:!doctype\s+html|html|body|p|div)\b/i.test(text)) return { html: sanitizeDocumentHtml(text) };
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
    const layout: Partial<ImportedDocumentLayout> = {};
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
  throw new Error("Formats acceptés : Word .docx, PDF, HTML, CSV, Markdown, TXT et images PNG/JPEG/WebP.");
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
