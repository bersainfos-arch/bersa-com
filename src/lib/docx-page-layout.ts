import JSZip from "jszip";

export type ImportedWordPageLayout = {
  format?: "A4" | "A5" | "B5" | "Letter" | "A3" | "Legal";
  orientation?: "Portrait" | "Paysage";
  margin?: "Normales" | "Étroites" | "Larges";
  pageColor?: string;
  fontFamily?: string;
  fontSize?: string;
};

const TWIPS_PER_INCH = 1440;
const inches = (twips: number) => twips / TWIPS_PER_INCH;
const mm = (twips: number) => inches(twips) * 25.4;

function readAttribute(element: Element | null, name: string) {
  if (!element) return null;
  for (const attribute of Array.from(element.attributes)) {
    if (attribute.localName === name) return attribute.value;
  }
  return null;
}

function readNumber(element: Element | null, name: string, fallback: number) {
  const value = Number(readAttribute(element, name));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Lit les paramètres de section Word directement dans le paquet DOCX.
 * Mammoth convertit le contenu en HTML, mais ne transporte pas pgSz/pgMar.
 */
export async function readDocxPageLayout(file: File): Promise<ImportedWordPageLayout> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const documentXml = await zip.file("word/document.xml")?.async("text");
  if (!documentXml) return {};
  const xml = new DOMParser().parseFromString(documentXml, "application/xml");
  if (xml.querySelector("parsererror")) return {};

  const sections = Array.from(xml.getElementsByTagNameNS("*", "sectPr"));
  const section = sections.at(-1) ?? null;
  const size = section?.getElementsByTagNameNS("*", "pgSz").item(0) ?? null;
  const margins = section?.getElementsByTagNameNS("*", "pgMar").item(0) ?? null;
  const width = readNumber(size, "w", 11906);
  const height = readNumber(size, "h", 16838);
  const orientation = readAttribute(size, "orient") === "landscape" || width > height ? "Paysage" : "Portrait";
  const short = Math.min(mm(width), mm(height));
  const long = Math.max(mm(width), mm(height));
  const known: Array<[ImportedWordPageLayout["format"], number, number]> = [
    ["A4", 210, 297], ["A5", 148, 210], ["B5", 176, 250],
    ["Letter", 215.9, 279.4], ["A3", 297, 420], ["Legal", 215.9, 355.6],
  ];
  const match = known.find(([, w, h]) => Math.abs(short - w) < 2.5 && Math.abs(long - h) < 2.5);
  const top = readNumber(margins, "top", 1440);
  const right = readNumber(margins, "right", 1440);
  const bottom = readNumber(margins, "bottom", 1440);
  const left = readNumber(margins, "left", 1440);
  const averageMargin = (inches(top) + inches(right) + inches(bottom) + inches(left)) / 4;
  const margin = averageMargin < 0.55 ? "Étroites" : averageMargin > 1.15 ? "Larges" : "Normales";

  const result: ImportedWordPageLayout = { orientation, margin };
  if (match?.[0]) result.format = match[0];

  const background = xml.getElementsByTagNameNS("*", "background").item(0);
  const backgroundColor = readAttribute(background, "color");
  if (backgroundColor && /^[0-9a-f]{6}$/i.test(backgroundColor)) result.pageColor = "#" + backgroundColor;

  const stylesXml = await zip.file("word/styles.xml")?.async("text");
  if (stylesXml) {
    const styles = new DOMParser().parseFromString(stylesXml, "application/xml");
    const defaults = styles.getElementsByTagNameNS("*", "docDefaults").item(0);
    const fonts = defaults?.getElementsByTagNameNS("*", "rFonts").item(0);
    const font = readAttribute(fonts, "ascii");
    if (font) result.fontFamily = font;
    const sizeNode = defaults?.getElementsByTagNameNS("*", "sz").item(0);
    const halfPoints = Number(readAttribute(sizeNode, "val"));
    if (Number.isFinite(halfPoints) && halfPoints > 0) result.fontSize = (halfPoints / 2) + "pt";
  }
  return result;
}
