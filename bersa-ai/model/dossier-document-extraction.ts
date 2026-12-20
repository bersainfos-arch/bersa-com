/**
 * BERSA-LM document text extraction for public HTML and scholarly XML.
 *
 * Extraction is not a licence decision. Results are quarantined metadata/text
 * and are never emitted as CorpusInputRecord or marked trainable.
 */
export type BersaDocumentFormat = "html" | "jats-xml" | "tei-xml" | "plain-text";

export interface BersaExtractedDocument {
  readonly format: BersaDocumentFormat;
  readonly title?: string;
  readonly authors: readonly string[];
  readonly publicationDate?: string;
  readonly doi?: string;
  readonly abstract?: string;
  readonly metadataText?: string;
  readonly text: string;
  readonly characterCount: number;
  readonly paragraphCount: number;
  /** Known physical page count; omitted when the source format does not expose it. */
  readonly pageCount?: number;
  readonly extractionStatus: "extracted" | "insufficient_text" | "unsupported";
  readonly trainingEligible: false;
  readonly warnings: readonly string[];
}

export interface BersaDocumentExtractionOptions {
  readonly maximumInputCharacters?: number;
  readonly maximumOutputCharacters?: number;
  readonly minimumTextCharacters?: number;
}

function decodeXmlEntities(value: string): string {
  return value.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => {
      const code = Number(n);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => {
      const code = parseInt(n, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    });
}

function stripMarkup(value: string): string {
  return decodeXmlEntities(value
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\?xml[\s\S]*?\?>/gi, " ")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, " ")
    .replace(/<(script|style|noscript|svg|math|nav|footer|header)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/sec|\/abstract|\/title|\/p|\/l)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " "))
    .replace(/[\u00a0\t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function firstTag(xml: string, names: readonly string[]): string | undefined {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = xml.match(new RegExp("<" + escaped + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/" + escaped + "\\s*>", "i"));
    if (match?.[1]) {
      const text = stripMarkup(match[1]);
      if (text) return text.slice(0, 1000);
    }
  }
  return undefined;
}

function allTags(xml: string, names: readonly string[], maximum: number): string[] {
  const output: string[] = [];
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp("<" + escaped + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/" + escaped + "\\s*>", "gi");
    for (const match of xml.matchAll(pattern)) {
      const value = stripMarkup(match[1] ?? "");
      if (value && !output.includes(value)) output.push(value.slice(0, 300));
      if (output.length >= maximum) return output;
    }
  }
  return output;
}

function normalizePlainText(value: string): string {
  return decodeXmlEntities(value).replace(/\r\n?/g, "\n")
    .replace(/[\t\f\v ]+/g, " ").replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n").trim();
}

/** Extract article body text and basic citation metadata from HTML/JATS/TEI XML. */
export function extractBersaDocumentText(
  input: string,
  contentType: string,
  options: BersaDocumentExtractionOptions = {},
): BersaExtractedDocument {
  const maximumInput = options.maximumInputCharacters ?? 2_000_000;
  const maximumOutput = options.maximumOutputCharacters ?? 500_000;
  const minimumText = options.minimumTextCharacters ?? 200;
  if (!Number.isSafeInteger(maximumInput) || maximumInput < 1_000 || maximumInput > 50_000_000
    || !Number.isSafeInteger(maximumOutput) || maximumOutput < 200 || maximumOutput > 500_000
    || !Number.isSafeInteger(minimumText) || minimumText < 1 || minimumText > maximumOutput) {
    throw new Error("Invalid BERSA document extraction limits.");
  }
  if (typeof input !== "string" || !input.trim()) {
    return { format: "plain-text", authors: [], text: "", characterCount: 0,
      paragraphCount: 0, extractionStatus: "insufficient_text", trainingEligible: false,
      warnings: ["Document vide ou illisible."] };
  }
  if (input.length > maximumInput) {
    return { format: "plain-text", authors: [], text: "", characterCount: 0,
      paragraphCount: 0, extractionStatus: "unsupported", trainingEligible: false,
      warnings: ["Document supérieur à la limite d'extraction ; aucun texte tronqué n'est admis."] };
  }
  const mime = contentType.toLowerCase().split(";")[0]?.trim() ?? "";
  const prefix = input.trimStart().slice(0, 500).toLowerCase();
  const isXml = mime.includes("xml") || prefix.startsWith("<?xml") || /<(article|TEI|teiCorpus)(?:\s|>)/i.test(prefix);
  const isHtml = mime.includes("html") || /<(html|!doctype html)(?:\s|>)/i.test(prefix);
  let format: BersaDocumentFormat;
  let title: string | undefined;
  let authors: string[] = [];
  let publicationDate: string | undefined;
  let doi: string | undefined;
  let abstract: string | undefined;
  let text: string;
  if (isXml) {
    const isTei = /<TEI(?:\s|>)/i.test(prefix) || mime.includes("tei");
    format = isTei ? "tei-xml" : "jats-xml";
    title = firstTag(input, ["article-title", "titleStmt", "title"]);
    authors = allTags(input, isTei ? ["author"] : ["contrib-group", "name"], 30);
    publicationDate = firstTag(input, ["pub-date", "date"]);
    doi = input.match(/<pub-id[^>]*pub-id-type=["']doi["'][^>]*>([^<]+)<\/pub-id>/i)?.[1]?.trim()
      ?? input.match(/\b10\.\d{4,9}\/[A-Za-z0-9._;()/:+-]+/i)?.[0];
    abstract = firstTag(input, ["abstract"]);
    const body = firstTag(input, ["body", "text"]);
    text = body ?? stripMarkup(input);
  } else if (isHtml) {
    format = "html";
    title = input.match(/<meta[^>]+(?:name|property)=["'](?:citation_title|og:title)["'][^>]+content=["']([^"']+)["']/i)?.[1]
      ?? input.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    const authorMeta = [...input.matchAll(/<meta[^>]+(?:name|property)=["'](?:citation_author|author)["'][^>]+content=["']([^"']+)["']/gi)]
      .map((match) => decodeXmlEntities(match[1] ?? "").trim()).filter(Boolean);
    authors = [...new Set(authorMeta)].slice(0, 30);
    publicationDate = input.match(/<meta[^>]+(?:name|property)=["'](?:citation_publication_date|datePublished)["'][^>]+content=["']([^"']+)["']/i)?.[1];
    doi = input.match(/<meta[^>]+name=["']citation_doi["'][^>]+content=["']([^"']+)["']/i)?.[1]
      ?? input.match(/\b10\.\d{4,9}\/[A-Za-z0-9._;()/:+-]+/i)?.[0];
    abstract = input.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1];
    const main = input.match(/<(?:article|main)\b[^>]*>([\s\S]*?)<\/(?:article|main)\s*>/i)?.[1];
    text = stripMarkup(main ?? input);
  } else if (mime.startsWith("text/") || mime === "application/json" || mime.endsWith("+json") || (!mime && !/[<>]/.test(prefix))) {
    format = "plain-text";
    text = normalizePlainText(input);
  } else {
    return { format: "plain-text", authors: [], text: "", characterCount: 0,
      paragraphCount: 0, extractionStatus: "unsupported", trainingEligible: false,
      warnings: ["Format non pris en charge par cet extracteur."] };
  }
  text = (text ?? "").slice(0, maximumOutput).trim();
  const paragraphCount = text.split(/\n\s*\n/).filter((part) => part.trim().length >= 30).length;
  const warnings: string[] = [];
  if (!title) warnings.push("Titre bibliographique non détecté.");
  if (!authors.length) warnings.push("Auteur(s) non détecté(s) ; vérifier la notice originale.");
  if (text.length < minimumText) warnings.push("Texte extrait trop court pour constituer un document d'entraînement.");
  if (text.length >= maximumOutput) warnings.push("Texte limité au plafond configuré ; vérifier que le document n'est pas incomplet.");
  return {
    format, ...(title ? { title: stripMarkup(title).slice(0, 500) } : {}),
    authors, ...(publicationDate ? { publicationDate: publicationDate.slice(0, 100) } : {}),
    ...(doi ? { doi: doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").slice(0, 200) } : {}),
    ...(abstract ? { abstract: stripMarkup(abstract).slice(0, 5000) } : {}),
    text, characterCount: text.length, paragraphCount,
    extractionStatus: text.length >= minimumText ? "extracted" : "insufficient_text",
    trainingEligible: false, warnings,
  };
}
