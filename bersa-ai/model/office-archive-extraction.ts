import { BERSA_MAX_DOCUMENT_CHARACTERS } from "./document-limits";
/**
 * BERSA-LM extraction for common office/OpenDocument/archive publishing formats.
 * Runs server-side on the original bytes; the original is kept separately.
 */
import JSZip from "jszip";
import { extractBersaDocumentText, type BersaExtractedDocument } from "./dossier-document-extraction";

const MAX_SELECTED_UNCOMPRESSED_BYTES = 32 * 1024 * 1024;
const MAX_EXTRACTED_CHARACTERS = BERSA_MAX_DOCUMENT_CHARACTERS;

function decodeEntities(value: string): string {
  return value.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_match, digits: string) => {
      const code = Number(digits);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_match, digits: string) => {
      const code = Number.parseInt(digits, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    });
}

function xmlText(xml: string): string {
  return decodeEntities(xml
    .replace(/<\?xml[\s\S]*?\?>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(?:w:p|a:p|text:p|text:h|table:table-row|row|p|h[1-6])\s*>/gi, "\n")
    .replace(/<\/(?:table:table-cell|c)\s*>/gi, "\t")
    .replace(/<(?:w:tab|a:br|text:tab)\s*\/?\s*>/gi, "\t")
    .replace(/<(?:w:br|text:line-break)\s*\/?\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " "))
    .replace(/[\u00a0\t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function rtfText(rtf: string): string {
  const protectedEscapes: string[] = [];
  let text = rtf.replace(/\\([{}\\])/g, (_match, character: string) => {
    const marker = "\u0000" + protectedEscapes.length + "\u0000";
    protectedEscapes.push(character);
    return marker;
  });
  text = text
    .replace(/\\'[0-9a-f]{2}/gi, (match) => {
      const byte = Number.parseInt(match.slice(2), 16);
      return new TextDecoder("windows-1252").decode(Uint8Array.of(byte));
    })
    .replace(/\\u(-?\d+)\??/g, (_match, value: string) => {
      const code = Number(value);
      return String.fromCharCode(code < 0 ? code + 65536 : code);
    })
    .replace(/\\(?:par[d]?|line)\b ?/gi, "\n")
    .replace(/\\tab\b ?/gi, "\t")
    .replace(/\\(?:page|column)\b ?/gi, "\n\n")
    .replace(/\\[a-zA-Z]+-?\d* ?/g, "")
    .replace(/\\[^a-zA-Z]/g, "")
    .replace(/[{}]/g, "");
  text = text.replace(/\u0000(\d+)\u0000/g, (_match, index: string) => protectedEscapes[Number(index)] ?? "");
  return text.replace(/\r\n?/g, "\n").replace(/[\t ]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n").trim();
}

function makeResult(text: string, format: string, warnings: string[] = []): BersaExtractedDocument {
  const clean = text.replace(/\r\n?/g, "\n").replace(/[\u00a0\t ]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n").trim();
  const truncated = clean.length > MAX_EXTRACTED_CHARACTERS;
  const output = clean.slice(0, MAX_EXTRACTED_CHARACTERS);
  const finalWarnings = [...warnings];
  if (truncated) finalWarnings.push("Texte limité à 10 000 000 caractères par document ; le document original reste conservé et l'extraction est signalée comme incomplète.");
  return {
    format: "plain-text",
    authors: [],
    text: output,
    characterCount: output.length,
    paragraphCount: output.split(/\n\s*\n/).filter((part) => part.trim()).length,
    extractionStatus: output.trim() ? "extracted" : "insufficient_text",
    trainingEligible: false,
    warnings: finalWarnings,
    metadataText: "Format source : " + format,
  };
}

function archiveEntrySize(file: JSZip.JSZipObject): number {
  const internal = file as unknown as { _data?: { uncompressedSize?: number } };
  return Number(internal._data?.uncompressedSize) || 0;
}

async function readEntry(zip: JSZip, path: string): Promise<string> {
  const file = zip.file(path);
  if (!file) return "";
  const size = archiveEntrySize(file);
  if (size > MAX_SELECTED_UNCOMPRESSED_BYTES) {
    throw new Error("Une partie du fichier compressé dépasse la limite de décompression BERSA de 32 Mio.");
  }
  // XML/HTML markup counts toward the decompression safety budget, not the
  // extracted-text ceiling. A valid archive may contain more than 1M source
  // characters of markup while yielding <=10M readable characters per document.
  return file.async("string");
}

function sortedFiles(zip: JSZip, pattern: RegExp): string[] {
  return Object.keys(zip.files).filter((name) => pattern.test(name) && !zip.files[name]?.dir)
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
}

function cellValue(cell: string, sharedStrings: string[]): string {
  const type = cell.match(/\bt=["']([^"']+)["']/i)?.[1] || "";
  if (type === "s") {
    const index = Number(cell.match(/<v[^>]*>(\d+)<\/v>/i)?.[1]);
    return Number.isSafeInteger(index) ? sharedStrings[index] || "" : "";
  }
  if (type === "inlineStr") {
    return [...cell.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi)]
      .map((match) => decodeEntities(match[1] || "")).join("");
  }
  const value = cell.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/i)?.[1];
  return value ? decodeEntities(value) : "";
}

async function extractXlsx(zip: JSZip): Promise<BersaExtractedDocument> {
  const sharedXml = await readEntry(zip, "xl/sharedStrings.xml");
  const sharedStrings = [...sharedXml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/gi)]
    .map((item) => [...(item[1] || "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi)]
      .map((match) => decodeEntities(match[1] || "")).join(""));
  const sheets = sortedFiles(zip, /^xl\/worksheets\/sheet\d+\.xml$/i);
  const sections: string[] = [];
  for (const sheet of sheets) {
    const xml = await readEntry(zip, sheet);
    const rows = [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi)].map((row) =>
      [...(row[1] || "").matchAll(/<c\b[^>]*>[\s\S]*?<\/c>/gi)]
        .map((cell) => cellValue(cell[0], sharedStrings)).join("\t"));
    if (rows.length) sections.push("Feuille " + sheet.split("/").pop() + "\n" + rows.join("\n"));
  }
  return makeResult(sections.join("\n\n"), "XLSX");
}

async function extractPptx(zip: JSZip): Promise<BersaExtractedDocument> {
  const slides = sortedFiles(zip, /^ppt\/slides\/slide\d+\.xml$/i);
  const sections: string[] = [];
  for (const slide of slides) {
    const xml = await readEntry(zip, slide);
    const paragraphs = [...xml.matchAll(/<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/gi)].map((paragraph) =>
      [...(paragraph[1] || "").matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/gi)]
        .map((match) => decodeEntities(match[1] || "")).join(""));
    if (paragraphs.some(Boolean)) sections.push("Diapositive " + slide.match(/slide(\d+)/i)?.[1] + "\n" + paragraphs.join("\n"));
  }
  return makeResult(sections.join("\n\n"), "PPTX");
}

/**
 * Extract readable text from DOCX-adjacent OpenDocument, presentation,
 * spreadsheet and EPUB ZIP packages. Legacy binary Office formats are not ZIP
 * and are deliberately reported unsupported instead of being stored as text.
 */
export async function extractBersaOfficeArchiveText(
  input: Uint8Array,
  format: "odt" | "ods" | "odp" | "xlsx" | "pptx" | "epub",
): Promise<BersaExtractedDocument> {
  if (!(input instanceof Uint8Array) || input.byteLength < 4
    || input[0] !== 0x50 || input[1] !== 0x4b) {
    return makeResult("", format.toUpperCase(), ["Signature d'archive invalide : le fichier original est conservé mais son texte n'a pas été extrait."]);
  }
  const zip = await JSZip.loadAsync(input, { checkCRC32: false, createFolders: false });
  const selected = format === "xlsx" ? sortedFiles(zip, /^xl\/(?:sharedStrings|worksheets\/sheet\d+)\.xml$/i)
    : format === "pptx" ? sortedFiles(zip, /^ppt\/slides\/slide\d+\.xml$/i)
    : format === "epub" ? sortedFiles(zip, /\.(?:xhtml|html)$/i)
    : ["content.xml"].filter((path) => Boolean(zip.file(path)));
  const selectedSize = selected.reduce((total, path) => total + archiveEntrySize(zip.file(path)!), 0);
  if (selectedSize > MAX_SELECTED_UNCOMPRESSED_BYTES) {
    throw new Error("Le contenu textuel décompressé dépasse 32 Mio ; l'original est conservé sans texte tronqué.");
  }
  if (format === "xlsx") return extractXlsx(zip);
  if (format === "pptx") return extractPptx(zip);
  if (format === "epub") {
    const sections: string[] = [];
    for (const path of selected) {
      const xml = await readEntry(zip, path);
      const text = xmlText(xml);
      if (text) sections.push(text);
    }
    return makeResult(sections.join("\n\n"), "EPUB");
  }
  const xml = await readEntry(zip, "content.xml");
  const structured = xml
    .replace(/<\/table:table-cell\s*>/gi, "\t")
    .replace(/<\/table:table-row\s*>/gi, "\n");
  return makeResult(xmlText(structured), format.toUpperCase());
}

/** Decode RTF without discarding Unicode escapes or Windows-1252 text. */
export function extractBersaRtfText(input: string): BersaExtractedDocument {
  if (!/^\s*\{\\rtf/i.test(input)) {
    return makeResult("", "RTF", ["En-tête RTF invalide ; le fichier original est conservé."]);
  }
  return makeResult(rtfText(input), "RTF");
}
